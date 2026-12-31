import { useEffect, useState } from "react";
import { Spinner } from "@7ovr/ui/spinner";
import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { api, endpoint, languageName, message } from "@/admin/client";
import { responses } from "@/admin/responses";
import { useAdminLanguage } from "@/admin/i18n";
import type { Field } from "@/schema";

export type ImageGuide = Extract<Field, { type: "image" }>;
function ratioText(ratio: number, language: string) {
  for (let height = 1; height <= 20; height++) {
    const width = Math.round(ratio * height);
    if (Math.abs(width / height - ratio) < 0.002) return width + ":" + height;
  }
  return new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(ratio) + ":1";
}

export function ImageInfo({
  guide,
  width,
  height,
  bytes,
}: {
  guide?: ImageGuide | undefined;
  width?: number | undefined;
  height?: number | undefined;
  bytes?: number | undefined;
}) {
  const { t, uiLanguage } = useAdminLanguage();
  if (!width || !height) return null;
  const small = guide?.recommendedWidth && width < guide.recommendedWidth;
  const mismatch = guide?.aspectRatio && Math.abs(width / height / guide.aspectRatio - 1) > 0.02;
  const format = new Intl.NumberFormat(uiLanguage, { maximumFractionDigits: 1 });
  return (
    <span className="grid w-full gap-1 text-xs whitespace-normal text-muted-foreground">
      <span>
        {width} × {height}
        {bytes !== undefined &&
          " · " +
            (bytes < 1048576
              ? format.format(bytes / 1024) + " KB"
              : format.format(bytes / 1048576) + " MB")}
      </span>
      {small && (
        <span className="text-warning">
          {t("Suggested width: {{size}} px", { size: guide?.recommendedWidth })}
        </span>
      )}
      {mismatch && (
        <span className="text-warning">
          {t("Suggested ratio: {{ratio}}", {
            ratio: ratioText(guide!.aspectRatio!, uiLanguage),
          })}
        </span>
      )}
    </span>
  );
}
export function ImageUsage({ id, filename }: { id: string; filename?: string | null | undefined }) {
  const { t, uiLanguage } = useAdminLanguage();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ReturnType<typeof responses.usage.parse>>();
  const [error, setError] = useState("");
  const lifetime = useSessionSignal();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const signals = [controller.signal, AbortSignal.timeout(15000)];
    if (lifetime) signals.push(lifetime);
    api(responses.usage, endpoint + "?view=usage&id=" + encodeURIComponent(id), {
      signal: AbortSignal.any(signals),
    })
      .then((value) => {
        if (!controller.signal.aborted && !lifetime?.aborted) setData(value);
      })
      .catch((reason) => {
        if (!controller.signal.aborted && !lifetime?.aborted) setError(message(reason));
      });
    return () => controller.abort();
  }, [id, open, lifetime]);
  return (
    <details
      onToggle={(event) => {
        setData(undefined);
        setError("");
        setOpen(event.currentTarget.open);
      }}
      className="min-w-0 flex-1 text-xs wrap-anywhere"
    >
      <summary
        aria-label={t("Where used") + " · " + (filename || id.slice(0, 8))}
        className="cursor-pointer py-2 max-md:min-h-11"
      >
        {t("Where used")}
      </summary>
      <div aria-live="polite">
        {error ? (
          <p role="alert">{t(error)}</p>
        ) : !data ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Spinner aria-hidden="true" />
            {t("Loading")}
          </p>
        ) : (
          <ul className="grid gap-2 pb-2">
            {data.items.length === 0 && <li>{t("No saved uses found.")}</li>}
            {data.items.map((item) => (
              <li key={item.entryId + ":" + item.scope + ":" + item.status}>
                {item.title} ·{" "}
                {item.scope ? languageName(item.scope, uiLanguage) : t("Shared fields")} ·{" "}
                {t(item.status === "live" ? "Live" : item.status === "draft" ? "Draft" : "Trash")}
              </li>
            ))}
            {data.more && <li>{t("Showing the first 50 uses.")}</li>}
          </ul>
        )}
      </div>
    </details>
  );
}

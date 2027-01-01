import { useEffect, useState } from "react";
import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { Button } from "@7ovr/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  SelectGroup,
} from "@7ovr/ui/select";
import { api, endpoint, draftReadTimeout, RequestError, message, fieldLabel } from "@/admin/client";
import { ConfirmDialog } from "@/admin/confirm-dialog";
import { useAdminLanguage } from "@/admin/i18n";
import { languageLabel } from "@/admin/language-select";
import { responses } from "@/admin/responses";
import { Spinner } from "@7ovr/ui/spinner";
import { HistoryValue } from "@/admin/publication-history";
import { translatedValue, translationFields } from "@/admin/translation";
import type { ContentObject, Fields } from "@/schema";

import type { LinkTarget } from "@/admin/link-input";
interface Props {
  linkTargets: readonly LinkTarget[];
  entryId: string;
  locale: string;
  sources: string[];
  saved: number;
  fields: Fields;
  target: ContentObject;
  disabled: boolean;
  onCopy: (values: ContentObject) => void;
  onExpired: (error: RequestError) => void;
}
export function TranslationPanel(props: Props) {
  const { t, uiLanguage } = useAdminLanguage();
  const [open, setOpen] = useState(false);
  const [selected, select] = useState("");
  const items = props.sources.map((value) => ({ value, label: languageLabel(value, uiLanguage) }));
  const source = props.sources.includes(selected) ? selected : props.sources[0];
  if (!source) return null;
  return (
    <details
      className="mt-4 border-t px-4 py-2 text-sm lg:px-3 [dl+&]:-mt-3 [dl+&]:border-t-0"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer py-2 font-medium max-md:min-h-11">
        {t("Compare translations")}
      </summary>
      {open && (
        <div className="grid min-w-0 gap-3 pb-3">
          <Select
            value={source}
            items={items}
            onValueChange={(value) => {
              if (value) select(value);
            }}
          >
            <SelectTrigger aria-label={t("Source language")} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {items.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Source key={source + ":" + props.saved} {...props} source={source} />
        </div>
      )}
    </details>
  );
}
function Source({
  source,
  linkTargets,
  entryId,
  locale,
  fields,
  target,
  onCopy,
  disabled,
  onExpired,
}: Props & { source: string }) {
  const { t } = useAdminLanguage();
  const signal = useSessionSignal();
  const [data, setData] = useState<ReturnType<typeof responses.translation.parse>>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const [replacing, setReplacing] = useState<{ name: string; values: ContentObject } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const signals = [controller.signal, AbortSignal.timeout(draftReadTimeout)];
    if (signal) signals.push(signal);
    api(
      responses.translation,
      endpoint + "?" + new URLSearchParams({ view: "translation", entryId, locale, source }),
      { signal: AbortSignal.any(signals) },
    )
      .then((value) => {
        if (!controller.signal.aborted && !signal?.aborted) setData(value);
      })
      .catch((reason) => {
        if (controller.signal.aborted || signal?.aborted) return;
        if (reason instanceof RequestError && reason.status === 401) onExpired(reason);
        else setError(message(reason));
      });
    return () => controller.abort();
  }, [entryId, source, locale, attempt, signal]);
  if (error)
    return (
      <div role="alert">
        {t(error)}
        <Button
          variant="secondary"
          onClick={() => {
            setError("");
            retry((n) => n + 1);
          }}
        >
          {t("Retry")}
        </Button>
      </div>
    );
  if (!data)
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" />
        {t("Loading")}
      </p>
    );
  const rows = translationFields(fields, data.content, target);
  const missing = rows.filter((r) => r.compatible && !r.present);
  return (
    <>
      <p role="status" className="text-xs text-muted-foreground">
        {t("Filled in this translation: {{filled}} of {{total}}", {
          filled: rows.filter((row) => row.present).length,
          total: rows.length,
        })}
      </p>
      {data.changed && (
        <p className="text-xs text-warning">
          {t("The source differs from when this translation went live.")}
        </p>
      )}
      <Button
        disabled={disabled || !missing.length}
        variant="secondary"
        className="h-auto min-h-9 whitespace-normal"
        onClick={() =>
          onCopy(
            Object.fromEntries(
              missing.map(({ key, field, value }) => [key, translatedValue(field, value)]),
            ),
          )
        }
      >
        {t("Copy to empty fields")}
      </Button>
      {rows.map(({ key, field, value, present, compatible }) => {
        const name = field.label ?? t(fieldLabel(key));
        return (
          <div key={key} className="grid min-w-0 gap-1 border-t pt-2 wrap-anywhere">
            <strong>{name}</strong>
            {!compatible ? (
              <p className="text-warning">
                {t("This value no longer fits the field. Enter a new value instead.")}
              </p>
            ) : (
              <>
                <div className="max-h-52 overflow-auto whitespace-pre-wrap text-muted-foreground">
                  <HistoryValue linkTargets={linkTargets} field={field} value={value} />
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="justify-self-start"
                  disabled={disabled}
                  aria-label={t("Copy {{field}}", { field: name })}
                  onClick={() => {
                    const values = { [key]: translatedValue(field, value) };
                    if (present) setReplacing({ name, values });
                    else onCopy(values);
                  }}
                >
                  {t("Copy field")}
                </Button>
              </>
            )}
          </div>
        );
      })}
      <ConfirmDialog
        open={replacing !== null}
        title={t("Replace the current value of {{field}}?", { field: replacing?.name ?? "" })}
        description={t("The copied text is not saved until you save the draft.")}
        confirmLabel={t("Replace")}
        onCancel={() => setReplacing(null)}
        onConfirm={() => {
          if (replacing) onCopy(replacing.values);
          setReplacing(null);
        }}
      />
    </>
  );
}

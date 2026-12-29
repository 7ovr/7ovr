import { InfoPopover } from "@7ovr/ui/info-popover";
import { PopoverTitle } from "@7ovr/ui/popover";
import type { PublicationState } from "@/admin/client";
import { useAdminLanguage } from "@/admin/i18n";
import { LanguageFlag, type LanguageFlags } from "@/admin/language-flag";
import { StatusBadge, useStatusText } from "@/admin/status-badge";

const isLive = (status: PublicationState) => status === "Published" || status === "Changed";

export function LanguageStatus({
  languages,
  shared,
  flags,
}: {
  languages: { code: string; name: string; status: PublicationState }[];
  shared: PublicationState;
  flags?: LanguageFlags | undefined;
}) {
  const { t } = useAdminLanguage();
  const statusText = useStatusText();
  const sharedPending = shared === "Changed" || shared === "Draft";
  const title = t("Languages");
  const summary = languages.map(
    ({ code, name, status }) => `${name} (${code.toUpperCase()}) · ${statusText(status)}`,
  );
  if (sharedPending) summary.push(t("Shared fields") + " · " + statusText(shared));
  const flag = ({ code, status }: (typeof languages)[number]) => (
    <LanguageFlag key={code} code={code} source={flags?.[code]} live={isLive(status)} />
  );
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {languages.map(flag)}
      <InfoPopover label={title + ": " + summary.join(", ")}>
        <PopoverTitle>{title}</PopoverTitle>
        <dl className="grid gap-2">
          {languages.map((language) => (
            <div key={language.code} className="flex items-center justify-between gap-6">
              <dt className="flex min-w-0 items-center gap-2 wrap-anywhere">
                {flag(language)}
                {language.name}
              </dt>
              <dd>
                <StatusBadge status={language.status} />
              </dd>
            </div>
          ))}
          {sharedPending && (
            <div className="flex items-center justify-between gap-6">
              <dt className="min-w-0 wrap-anywhere">{t("Shared fields")}</dt>
              <dd>
                <StatusBadge status={shared} />
              </dd>
            </div>
          )}
        </dl>
      </InfoPopover>
    </div>
  );
}

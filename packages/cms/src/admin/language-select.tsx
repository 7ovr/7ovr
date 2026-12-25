import { useAdminLanguage } from "@/admin/i18n";
import { LanguagesIcon } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@7ovr/ui/select";
import { StatusBadge } from "@/admin/status-badge";
import { languageName, state, type Row } from "@/admin/client";

interface LanguageSelectProps {
  locales: readonly string[];
  scopes: ReadonlyMap<string, Row>;
  value: string;
  onChange: (locale: string) => void;
  disabled?: boolean;
  label?: string;
}

export function languageLabel(locale: string, uiLanguage = "en") {
  const name = languageName(locale, uiLanguage);
  return name.charAt(0).toLocaleUpperCase(uiLanguage) + name.slice(1);
}

export function LanguageSelect({
  locales,
  scopes,
  value,
  onChange,
  disabled,
  label,
}: LanguageSelectProps) {
  const { t, uiLanguage } = useAdminLanguage();
  const items = locales.map((locale) => ({
    value: locale,
    label: languageLabel(locale, uiLanguage),
  }));
  return (
    <Select
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === "string" && next !== value) onChange(next);
      }}
    >
      <SelectTrigger aria-label={label ?? t("Language")} className="min-w-0">
        <LanguagesIcon aria-hidden="true" className="text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false} className="w-max">
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value} label={item.label}>
              <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-1.5">
                <span className="wrap-anywhere">{item.label}</span>
                <StatusBadge status={state(scopes.get(item.value))} />
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

import { useState } from "react";
import { FieldError } from "@7ovr/ui/field";
import { Input } from "@7ovr/ui/input";
import { useAdminLanguage } from "@/admin/i18n";
import { numberText, parseNumber } from "@/admin/number-value";

export function NumberInput({
  id,
  value,
  required,
  invalid,
  described,
  onChange,
}: {
  id: string;
  value: unknown;
  required: boolean;
  invalid: boolean;
  described: boolean;
  onChange: (value: number | string | undefined) => void;
}) {
  const { t, uiLanguage } = useAdminLanguage();
  const [typed, setTyped] = useState<{ text: string; value: unknown } | null>(null);
  const editing = typed && Object.is(typed.value, value);
  const text = editing ? typed.text : numberText(value, uiLanguage);
  const wrong = typeof value === "string";
  function change(text: string) {
    const next = parseNumber(text, uiLanguage) ?? (text.trim() ? text : undefined);
    setTyped({ text, value: next });
    onChange(next);
  }
  return (
    <>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        aria-required={required || undefined}
        aria-invalid={invalid || wrong || undefined}
        aria-describedby={described ? id + "-help" : undefined}
        aria-errormessage={invalid ? id + "-error" : wrong ? id + "-number" : undefined}
        value={text}
        onChange={(event) => change(event.target.value)}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData("text").trim();
          if (!/[\t\r\n]/.test(pasted)) return;
          event.preventDefault();
          change(pasted.split(/\s*[\t\r\n]\s*/).join(" / "));
        }}
        onBlur={() => {
          if (!wrong) setTyped(null);
        }}
      />
      {wrong && !invalid && (
        <FieldError id={id + "-number"}>{t("Enter a number, such as 12.50.")}</FieldError>
      )}
    </>
  );
}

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
  onChange: (value: number | undefined) => void;
}) {
  const { t, uiLanguage } = useAdminLanguage();
  const [typed, setTyped] = useState<{ text: string; value: unknown } | null>(null);
  const editing = typed && Object.is(typed.value, value);
  const text = editing ? typed.text : numberText(value, uiLanguage);
  const wrong = text.trim() !== "" && value === undefined;
  return (
    <>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        aria-required={required || undefined}
        aria-invalid={invalid || wrong || undefined}
        aria-describedby={described ? id + "-help" : undefined}
        aria-errormessage={wrong ? id + "-number" : invalid ? id + "-error" : undefined}
        value={text}
        onChange={(event) => {
          const next = parseNumber(event.target.value, uiLanguage);
          setTyped({ text: event.target.value, value: next });
          onChange(next);
        }}
        onBlur={() => {
          if (!wrong) setTyped(null);
        }}
      />
      {wrong && <FieldError id={id + "-number"}>{t("Enter a number, such as 12.50.")}</FieldError>}
    </>
  );
}

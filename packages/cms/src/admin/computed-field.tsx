import { CalculatorIcon } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@7ovr/ui/input-group";
import { FieldShell, fieldId } from "@/admin/content-field";
import { fieldLabel } from "@/admin/client";
import { useAdminLanguage } from "@/admin/i18n";
import type { Field, Fields } from "@/schema";

export function computedText(value: unknown, language: string) {
  if (typeof value === "number")
    return new Intl.NumberFormat(language, { maximumFractionDigits: 10 }).format(value);
  return typeof value === "string" ? value : "";
}

export function ComputedField({
  name,
  field,
  fields,
  value,
}: {
  name: string;
  field: Extract<Field, { type: "computed" }>;
  fields: Fields;
  value: unknown;
}) {
  const { t, uiLanguage } = useAdminLanguage();
  const operands = new Intl.ListFormat(uiLanguage, { type: "conjunction" }).format(
    field.operands.map((key) => fields[key]?.label ?? t(fieldLabel(key))),
  );
  const source = t("Calculated from {{fields}}.", { fields: operands });
  return (
    <FieldShell
      name={name}
      title={field.label}
      description={field.help ? field.help + " " + source : source}
    >
      <InputGroup>
        <InputGroupAddon>
          <CalculatorIcon aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          id={fieldId(name)}
          aria-describedby={fieldId(name) + "-help"}
          readOnly
          className="tabular-nums"
          value={computedText(value, uiLanguage)}
          placeholder="-"
        />
      </InputGroup>
    </FieldShell>
  );
}

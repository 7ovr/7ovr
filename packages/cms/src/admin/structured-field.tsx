import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useAdminLanguage } from "@/admin/i18n";
import { InlineCopy } from "@/admin/inline-copy";
import { fieldLabel } from "@/admin/client";
import { ContentField, fieldId, type FieldValue } from "@/admin/content-field";
import { Button } from "@7ovr/ui/button";
import { FieldDescription, FieldError, FieldGroup, FieldLegend, FieldSet } from "@7ovr/ui/field";
import { fieldValue } from "@/admin/merge-draft";
import type { Draft } from "@/postgres/index";
import type { Field } from "@/schema";
import type { LinkTarget } from "@/admin/link-input";

interface Props {
  linkTargets: readonly LinkTarget[];
  name: string;
  field: Field;
  content: Draft["content"];
  loading: boolean;
  disabled: boolean;
  uploading: string;
  errors: Record<string, string>;
  onUpload: (name: string, file: File) => void;
  onChange: (name: string, value: unknown) => void;
}

export function StructuredField(props: Props) {
  const { t } = useAdminLanguage();
  const { name, field, content, errors, onChange } = props;
  const value = fieldValue(content, name);
  const title = field.label ?? t(fieldLabel(name.split(".").at(-1)!));
  if (field.type !== "group" && field.type !== "array")
    return (
      <ContentField
        linkTargets={props.linkTargets}
        name={name}
        field={{ ...field, label: title }}
        value={value as FieldValue}
        error={errors[name]}
        loading={props.loading}
        disabled={props.disabled}
        uploading={props.uploading === name}
        onUpload={(file) => props.onUpload(name, file)}
        onChange={(v) => onChange(name, v)}
      />
    );
  const children = (prefix: string) => (
    <FieldGroup>
      {Object.entries(field.fields).map(([key, definition]) => (
        <StructuredField key={key} {...props} name={prefix + "." + key} field={definition} />
      ))}
    </FieldGroup>
  );
  const caption = (obj: unknown, fallback: string) => {
    const label = field.rowLabel && (obj as Record<string, unknown> | undefined)?.[field.rowLabel];
    return typeof label === "string" && label.trim() ? label : fallback;
  };
  if (field.type === "group" && field.rowLabel)
    return (
      <details className="border-b">
        <summary id={fieldId(name)} className="cursor-pointer max-md:min-h-11 py-3 font-medium">
          {caption(value, title)}
        </summary>
        {errors[name] && <FieldError>{t(errors[name])}</FieldError>}
        {field.help && (
          <FieldDescription>
            <InlineCopy>{field.help}</InlineCopy>
          </FieldDescription>
        )}
        <div className="pb-4">{children(name)}</div>
      </details>
    );
  const rows = Array.isArray(value) ? value : [];
  function move(index: number, offset: number) {
    const ordered = rows.slice();
    [ordered[index], ordered[index + offset]] = [ordered[index + offset], ordered[index]];
    onChange(name, ordered);
  }
  return (
    <FieldSet className="min-w-0 gap-3 border border-dashed border-input px-3 pt-2 pb-3 sm:px-4 sm:pb-4">
      <FieldLegend id={fieldId(name)} tabIndex={-1} className="max-w-full px-1.5">
        {title}
      </FieldLegend>
      {field.help && (
        <FieldDescription>
          <InlineCopy>{field.help}</InlineCopy>
        </FieldDescription>
      )}
      {errors[name] && <FieldError>{t(errors[name])}</FieldError>}
      {field.type === "group" ? (
        children(name)
      ) : (
        <>
          {rows.map((row, index) => (
            <div key={row.id} className="border-b">
              <details>
                <summary className="cursor-pointer max-md:min-h-11 py-2 font-medium">
                  {caption(row, title + " " + (index + 1))}
                </summary>
                {children(name + "." + row.id)}
                <div className="my-3 flex gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={t("Move up")}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUpIcon />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={t("Move down")}
                    disabled={index === rows.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDownIcon />
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={rows.length <= (field.minRows ?? 0)}
                    onClick={() =>
                      onChange(
                        name,
                        rows.filter((item) => item.id !== row.id),
                      )
                    }
                  >
                    <Trash2Icon />
                    {t("Remove")}
                  </Button>
                </div>
              </details>
            </div>
          ))}
          <Button
            type="button"
            className="w-fit"
            variant="secondary"
            disabled={field.maxRows !== undefined && rows.length >= field.maxRows}
            onClick={() => onChange(name, [...rows, { id: crypto.randomUUID() }])}
          >
            <PlusIcon />
            {t("Add item")}
          </Button>
        </>
      )}
    </FieldSet>
  );
}

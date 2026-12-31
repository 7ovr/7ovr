import { useEffect, useRef } from "react";
import { duplicateRow, restoreRow, type Removal } from "@/admin/field-tools";
import {
  CopyIcon,
  Undo2Icon,
  ArrowDownIcon,
  ArrowUpIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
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
  removals: ReadonlyMap<string, Removal[]>;
  onRemoval: (name: string, stack: Removal[]) => void;
  onUpload: (name: string, file: File) => void;
  onChange: (name: string, value: unknown) => void;
}

export function StructuredField(props: Props) {
  const { t } = useAdminLanguage();
  const container = useRef<HTMLDivElement>(null);
  const added = useRef<string>(undefined);
  const removing = useRef(false);
  const undo = useRef<HTMLButtonElement>(null);
  const { name, field, content, errors, onChange } = props;
  const value = fieldValue(content, name);
  const title = field.label ?? t(fieldLabel(name.split(".").at(-1)!));
  useEffect(() => {
    const row =
      added.current && container.current?.querySelector(`[data-row="${added.current}"] > details`);
    if (!(row instanceof HTMLDetailsElement)) return;
    added.current = undefined;
    row.open = true;
    row.querySelector<HTMLElement>("input, textarea, [contenteditable], button")?.focus();
  }, [value]);
  useEffect(() => {
    if (!removing.current) return;
    removing.current = false;
    undo.current?.focus();
  }, [value]);
  function insert(rows: unknown[], id: string) {
    added.current = id;
    onChange(name, rows);
  }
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
        uploadLocked={props.uploading !== ""}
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
  const removed = props.removals.get(name) ?? [];
  const last = removed.at(-1);
  function expand(open: boolean) {
    for (const element of container.current?.querySelectorAll("details") ?? []) element.open = open;
  }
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
          {rows.length > 1 && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => expand(true)}>
                {t("Expand all")}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => expand(false)}>
                {t("Collapse all")}
              </Button>
            </div>
          )}
          <div className="grid min-w-0" ref={container}>
            {rows.map((row, index) => (
              <div key={row.id} data-row={row.id} className="border-b">
                <details>
                  <summary className="cursor-pointer max-md:min-h-11 py-2 font-medium">
                    {caption(row, title + " " + (index + 1))}
                  </summary>
                  {children(name + "." + row.id)}
                  <div className="my-3 flex flex-wrap gap-2">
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
                      variant="secondary"
                      disabled={field.maxRows !== undefined && rows.length >= field.maxRows}
                      onClick={() => {
                        const next = rows.slice();
                        const id = crypto.randomUUID();
                        next.splice(index + 1, 0, { ...duplicateRow(row, field.fields), id });
                        insert(next, id);
                      }}
                    >
                      <CopyIcon />
                      {t("Duplicate")}
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={rows.length <= (field.minRows ?? 0)}
                      onClick={() => {
                        removing.current = true;
                        props.onRemoval(name, [...removed, { row, index }]);
                        onChange(
                          name,
                          rows.filter((item) => item.id !== row.id),
                        );
                      }}
                    >
                      <Trash2Icon />
                      {t("Remove")}
                    </Button>
                  </div>
                </details>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              className="w-fit"
              variant="secondary"
              disabled={field.maxRows !== undefined && rows.length >= field.maxRows}
              onClick={() => {
                const id = crypto.randomUUID();
                insert([...rows, { id }], id);
              }}
            >
              <PlusIcon />
              {t("Add item")}
            </Button>
            {last && (
              <Button
                ref={undo}
                type="button"
                variant="ghost"
                disabled={field.maxRows !== undefined && rows.length >= field.maxRows}
                onClick={() => {
                  const next = restoreRow(rows, last, field.maxRows);
                  if (!next) return;
                  insert(next, String(last.row.id));
                  props.onRemoval(name, removed.slice(0, -1));
                }}
              >
                <Undo2Icon />
                {t("Undo removal")}
              </Button>
            )}
          </div>
        </>
      )}
    </FieldSet>
  );
}

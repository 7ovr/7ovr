import { useAdminLanguage } from "@/admin/i18n";
import { InlineCopy } from "@/admin/inline-copy";
import { LibraryDialog } from "@/admin/library-dialog";
import { LinkInput, type LinkTarget } from "@/admin/link-input";
import { DateInput } from "@/admin/date-input";
import { StatePanel } from "@/admin/state-panel";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { ImageIcon, ImageUpIcon, LinkIcon, Trash2Icon } from "lucide-react";
import { ClearFieldButton } from "@/admin/clear-field-button";
import { Button } from "@/admin/ui/button";
import { Checkbox } from "@/admin/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/admin/ui/field";
import { Input } from "@/admin/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/admin/ui/input-group";
import { Label } from "@/admin/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/admin/ui/select";
import { Skeleton } from "@/admin/ui/skeleton";
import { Spinner } from "@/admin/ui/spinner";
import { Textarea } from "@/admin/ui/textarea";
import { api, endpoint, fieldLabel } from "@/admin/client";
import type { Field as FieldDefinition, ImageValue } from "@/schema";

export type FieldValue = string | number | boolean | ImageValue | undefined;
const MarkdownInput = lazy(() =>
  import("@/admin/markdown-input").then((m) => ({ default: m.MarkdownInput })),
);

export function fieldId(name: string) {
  return "cms-field-" + name;
}

const longText = /body|summary|description|intro|content|excerpt|text|bio/i;

interface FieldShellProps {
  name: string;
  title?: string | undefined;
  required?: boolean;
  error?: string | undefined;
  description?: ReactNode;
  labelEnd?: ReactNode;
  descriptionEnd?: ReactNode;
  children: ReactNode;
}

export function FieldShell({
  name,
  title,
  required,
  error,
  description,
  labelEnd,
  descriptionEnd,
  children,
}: FieldShellProps) {
  const { t } = useAdminLanguage();
  return (
    <Field data-invalid={error ? true : undefined}>
      <div className="flex items-center justify-between gap-3">
        <FieldLabel id={fieldId(name) + "-label"} htmlFor={fieldId(name)} className="gap-1 text-xs">
          {title ?? t(fieldLabel(name))}
          {required && (
            <span aria-hidden="true" className="text-destructive">
              *
            </span>
          )}
        </FieldLabel>
        {labelEnd}
      </div>
      {children}
      {(description || descriptionEnd) && (
        <div className="flex items-start justify-between gap-3">
          {description && (
            <FieldDescription id={fieldId(name) + "-help"}>
              {typeof description === "string" ? (
                <InlineCopy>{description}</InlineCopy>
              ) : (
                description
              )}
            </FieldDescription>
          )}
          {descriptionEnd}
        </div>
      )}
      {error && <FieldError id={fieldId(name) + "-error"}>{t(error)}</FieldError>}
    </Field>
  );
}

interface TextInputProps {
  disabled?: boolean;
  name: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  format?: "markdown";
  required?: boolean;
  invalid?: boolean;
  placeholder?: string;
  described?: boolean;
}

export function TextInput({
  disabled = false,
  name,
  value,
  onChange,
  multiline,
  format,
  required,
  invalid,
  placeholder,
  described,
}: TextInputProps) {
  const shared = {
    id: fieldId(name),
    value,
    placeholder,
    "aria-required": required || undefined,
    "aria-invalid": invalid || undefined,
    "aria-describedby": described ? fieldId(name) + "-help" : undefined,
    "aria-errormessage": invalid ? fieldId(name) + "-error" : undefined,
  };
  if (format === "markdown")
    return (
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <MarkdownInput {...shared} disabled={disabled} onEdit={onChange} />
      </Suspense>
    );
  return multiline ? (
    <Textarea {...shared} rows={3} onChange={(event) => onChange(event.target.value)} />
  ) : (
    <Input {...shared} onChange={(event) => onChange(event.target.value)} />
  );
}

export function ImagePreview({ image, className }: { image: ImageValue; className?: string }) {
  const { t } = useAdminLanguage();
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setSource("");
    setFailed(false);
    api<{ url: string }>(endpoint + "?view=media&id=" + encodeURIComponent(image.id))
      .then((media) => {
        if (active) setSource(media.url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [image.id]);
  if (failed)
    return (
      <StatePanel
        title={t("Image unavailable")}
        description={t("The image could not be loaded.")}
      />
    );
  if (!source) return <Skeleton className="h-32 w-full max-w-xs" />;
  return (
    <img
      className={className ?? "max-h-60 max-w-full rounded-md object-contain"}
      src={source}
      onError={() => setFailed(true)}
      alt={image.decorative ? "" : image.alt}
    />
  );
}

interface ImageFieldProps {
  name: string;
  title: string | undefined;
  help: string;
  image: ImageValue | null;
  required: boolean;
  error: string | undefined;
  uploading: boolean;
  onUpload: (file: File) => void;
  onChange: (value: ImageValue | undefined) => void;
}

function ImageField({
  name,
  image,
  title,
  help,
  required,
  error,
  uploading,
  onUpload,
  onChange,
}: ImageFieldProps) {
  const { t } = useAdminLanguage();
  const picker = useRef<HTMLInputElement>(null);
  const altId = fieldId(name) + "-alt";
  const library = (
    <LibraryDialog
      view="images"
      size={image ? "sm" : "default"}
      disabled={uploading}
      choose={(id) => {
        if (id !== image?.id) onChange({ id, alt: "", decorative: false });
      }}
    />
  );
  return (
    <FieldShell name={name} required={required} error={error} title={title} description={help}>
      <Input
        ref={picker}
        id={fieldId(name)}
        disabled={uploading}
        aria-describedby={fieldId(name) + "-help"}
        type="file"
        className="sr-only"
        accept="image/png,image/webp,image/jpeg"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onUpload(file);
        }}
      />
      {image ? (
        <div className="grid gap-4 rounded-lg border p-3 sm:grid-cols-[160px_minmax(0,1fr)]">
          <ImagePreview image={image} className="max-h-40 w-full self-start object-contain" />
          <div className="flex flex-col gap-3">
            <Field>
              <FieldLabel htmlFor={altId}>{t("Alt text")}</FieldLabel>
              <Input
                id={altId}
                value={image.alt}
                disabled={image.decorative}
                placeholder={t("Describe the image for people who cannot see it")}
                aria-invalid={error ? true : undefined}
                onChange={(event) => onChange({ ...image, alt: event.target.value })}
              />
            </Field>
            <div className="flex items-center gap-2">
              <Checkbox
                id={altId + "-decorative"}
                checked={image.decorative ?? false}
                onCheckedChange={(checked) => onChange({ ...image, decorative: checked === true })}
              />
              <Label htmlFor={altId + "-decorative"} className="font-normal">
                {t("Decorative image")}
              </Label>
            </div>
            <div className="mt-auto flex flex-wrap gap-2">
              <Button size="sm" disabled={uploading} onClick={() => picker.current?.click()}>
                {uploading ? <Spinner /> : <ImageUpIcon />}
                {t("Replace")}
              </Button>
              <Button variant="destructive" size="sm" onClick={() => onChange(undefined)}>
                <Trash2Icon />
                {t("Remove")}
              </Button>
              {library}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={uploading} onClick={() => picker.current?.click()} className="w-fit">
            {uploading ? <Spinner /> : <ImageIcon className="size-5" />}
            <span>{uploading ? t("Uploading…") : t("Upload image")}</span>
          </Button>
          {library}
        </div>
      )}
    </FieldShell>
  );
}

interface ContentFieldProps {
  linkTargets?: readonly LinkTarget[];
  disabled?: boolean;
  name: string;
  field: FieldDefinition;
  loading?: boolean;
  value: FieldValue;
  error: string | undefined;
  uploading: boolean;
  onUpload: (file: File) => void;
  onChange: (value: FieldValue) => void;
}

export function ContentField({
  linkTargets,
  disabled = false,
  name,
  field,
  loading = false,
  value,
  error,
  uploading,
  onUpload,
  onChange,
}: ContentFieldProps) {
  const { t } = useAdminLanguage();
  const selectTrigger = useRef<HTMLButtonElement>(null);
  const required = field.required ?? false;
  const canClear =
    field.type === "select" && !field.required && typeof value === "string" && value !== "";
  if (field.type === "image") {
    const help = [field.help, t("You can upload `PNG`, `WebP`, or `JPEG` images.")]
      .filter(Boolean)
      .join(" ");
    if (loading)
      return (
        <FieldShell name={name} title={field.label} required={required} description={help}>
          <Skeleton className="h-24 w-full" />
        </FieldShell>
      );
    return (
      <ImageField
        name={name}
        title={field.label}
        help={help}
        image={typeof value === "object" ? value : null}
        required={required}
        error={error}
        uploading={uploading}
        onUpload={onUpload}
        onChange={onChange}
      />
    );
  }
  return (
    <FieldShell
      name={name}
      title={field.label}
      description={field.help}
      required={required}
      error={error}
    >
      {field.type === "checkbox" ? (
        <div className="flex">
          {loading ? (
            <Skeleton aria-hidden="true" className="size-4 shrink-0" />
          ) : (
            <Checkbox
              id={fieldId(name)}
              checked={value === true}
              aria-invalid={error ? true : undefined}
              aria-describedby={field.help ? fieldId(name) + "-help" : undefined}
              onCheckedChange={(checked) => onChange(checked === true)}
            />
          )}
        </div>
      ) : field.type === "select" ? (
        <Select
          items={field.options}
          value={typeof value === "string" ? value : null}
          disabled={disabled || loading}
          onValueChange={(next) => onChange(next || undefined)}
        >
          <div className="relative">
            <SelectTrigger
              ref={selectTrigger}
              id={fieldId(name)}
              className="w-full"
              aria-required={field.required}
              aria-invalid={Boolean(error)}
              aria-describedby={field.help ? fieldId(name) + "-help" : undefined}
              aria-errormessage={error ? fieldId(name) + "-error" : undefined}
            >
              <SelectValue
                className={canClear ? "min-w-0 pr-12 pointer-fine:md:pr-7" : undefined}
                placeholder={t("Choose an option")}
              />
            </SelectTrigger>
            {canClear && (
              <ClearFieldButton
                className="right-7"
                disabled={disabled || loading}
                field={field.label ?? t(fieldLabel(name))}
                onClick={() => {
                  selectTrigger.current?.focus();
                  onChange(undefined);
                }}
              />
            )}
          </div>
          <SelectContent>
            <SelectGroup>
              {field.options.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      ) : field.type === "link" ? (
        <LinkInput
          id={fieldId(name)}
          value={typeof value === "string" ? value : ""}
          targets={linkTargets ?? []}
          disabled={disabled || loading}
          required={required}
          invalid={Boolean(error)}
          describedBy={field.help ? fieldId(name) + "-help" : undefined}
          onChange={onChange}
        />
      ) : field.type === "url" ? (
        <InputGroup>
          <InputGroupAddon>
            <LinkIcon aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            id={fieldId(name)}
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            disabled={disabled || loading}
            aria-required={field.required || undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={field.help ? fieldId(name) + "-help" : undefined}
            aria-errormessage={error ? fieldId(name) + "-error" : undefined}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => onChange(event.target.value)}
          />
        </InputGroup>
      ) : field.type === "date" ? (
        <DateInput
          id={fieldId(name)}
          label={field.label ?? t(fieldLabel(name))}
          required={required}
          disabled={disabled || loading}
          aria-required={field.required}
          aria-invalid={Boolean(error)}
          aria-describedby={field.help ? fieldId(name) + "-help" : undefined}
          aria-errormessage={error ? fieldId(name) + "-error" : undefined}
          value={typeof value === "string" ? value : ""}
          onChange={onChange}
        />
      ) : field.type === "number" ? (
        <Input
          id={fieldId(name)}
          aria-describedby={field.help ? fieldId(name) + "-help" : undefined}
          type="number"
          step="any"
          aria-required={field.required || undefined}
          aria-invalid={error ? true : undefined}
          value={typeof value === "number" ? value : ""}
          onChange={(event) =>
            onChange(event.target.value === "" ? undefined : event.target.valueAsNumber)
          }
        />
      ) : (
        <TextInput
          disabled={disabled}
          name={name}
          value={typeof value === "string" ? value : ""}
          described={Boolean(field.help)}
          {...(field.type === "text" && field.format && { format: field.format })}
          multiline={field.multiline ?? longText.test(name)}
          required={required}
          invalid={Boolean(error)}
          onChange={onChange}
        />
      )}
    </FieldShell>
  );
}

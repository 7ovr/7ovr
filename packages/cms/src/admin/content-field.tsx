import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { ImageInfo, type ImageGuide } from "@/admin/image-info";
import { responses } from "@/admin/responses";
import { useAdminLanguage } from "@/admin/i18n";
import { InlineCopy } from "@/admin/inline-copy";
import { LibraryDialog } from "@/admin/library-dialog";
import { NumberInput } from "@/admin/number-input";
import { numberText } from "@/admin/number-value";
import { LinkInput, type LinkTarget } from "@/admin/link-input";
import { DateInput } from "@/admin/date-input";
import { StatePanel } from "@7ovr/ui/state-panel";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { ImageIcon, ImageUpIcon, LinkIcon, Trash2Icon } from "lucide-react";
import { ClearFieldButton } from "@/admin/clear-field-button";
import { Button } from "@7ovr/ui/button";
import { Checkbox } from "@7ovr/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@7ovr/ui/field";
import { Input } from "@7ovr/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@7ovr/ui/input-group";
import { Label } from "@7ovr/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@7ovr/ui/select";
import { Skeleton } from "@7ovr/ui/skeleton";
import { Spinner } from "@7ovr/ui/spinner";
import { Textarea } from "@7ovr/ui/textarea";
import { api, endpoint, fieldLabel } from "@/admin/client";
import { characterCount, type Field as FieldDefinition, type ImageValue } from "@/schema";

export type FieldValue = string | number | boolean | ImageValue | undefined;
const MarkdownInput = lazy(() =>
  import("@/admin/markdown-input").then((m) => ({ default: m.MarkdownInput })),
);

export function fieldId(name: string) {
  return "cms-field-" + name;
}

let returnTo = "";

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
        <FieldLabel id={fieldId(name) + ":label"} htmlFor={fieldId(name)} className="gap-1 text-xs">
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
            <FieldDescription id={fieldId(name) + ":help"}>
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
      {error && <FieldError id={fieldId(name) + ":error"}>{t(error)}</FieldError>}
    </Field>
  );
}

export function LimitHint({
  name,
  field,
  value,
}: {
  name: string;
  field: FieldDefinition;
  value: unknown;
}) {
  const { t, uiLanguage } = useAdminLanguage();
  if (field.type === "number" && field.min !== undefined)
    return (
      <FieldDescription
        id={"cms-limit-" + name}
        className={typeof value === "number" && value < field.min ? "text-destructive" : undefined}
      >
        {t("Minimum: {{limit}}", { limit: numberText(field.min, uiLanguage) })}
      </FieldDescription>
    );
  if (field.type !== "text" || (!field.maxLength && !field.recommendedLength)) return null;
  const count = characterCount(typeof value === "string" ? value : "");
  return (
    <FieldDescription
      className={
        field.maxLength && count > field.maxLength
          ? "text-destructive"
          : field.recommendedLength && count > field.recommendedLength
            ? "text-warning"
            : undefined
      }
    >
      {t("Characters: {{count}}", { count })}
      {field.recommendedLength &&
        " · " + t("Suggested: {{limit}}", { limit: field.recommendedLength })}
      {field.maxLength && " · " + t("Limit: {{limit}}", { limit: field.maxLength })}
    </FieldDescription>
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
  const [broken, setBroken] = useState(false);
  if (!broken && value.includes("\n")) setBroken(true);
  const shared = {
    id: fieldId(name),
    value,
    placeholder,
    "aria-required": required || undefined,
    "aria-invalid": invalid || undefined,
    "aria-describedby": described ? fieldId(name) + ":help" : undefined,
    "aria-errormessage": invalid ? fieldId(name) + ":error" : undefined,
  };
  if (format === "markdown")
    return (
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <MarkdownInput {...shared} disabled={disabled} onEdit={onChange} />
      </Suspense>
    );
  return multiline || broken ? (
    <Textarea {...shared} rows={3} onChange={(event) => onChange(event.target.value)} />
  ) : (
    <Input {...shared} onChange={(event) => onChange(event.target.value)} />
  );
}

export function ImagePreview({
  image,
  className,
  guide,
}: {
  image: ImageValue;
  className?: string;
  guide?: ImageGuide | undefined;
}) {
  const { t } = useAdminLanguage();
  const signal = useSessionSignal();
  const [source, setSource] = useState<ReturnType<typeof responses.media.parse>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setSource(undefined);
    setFailed(false);
    api(responses.media, endpoint + "?view=media&id=" + encodeURIComponent(image.id), {
      signal: signal ?? null,
    })
      .then((media) => {
        if (active) setSource(media);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [image.id, signal]);
  if (failed)
    return (
      <StatePanel
        title={t("Image unavailable")}
        description={t("The image could not be loaded.")}
      />
    );
  const size = className ?? "h-60 w-full object-contain";
  if (!source) return <Skeleton className={size} />;
  return (
    <>
      <img
        className={size}
        src={source.url}
        srcSet={source.srcSet}
        sizes="(max-width: 640px) 100vw, 600px"
        loading="lazy"
        onError={() => setFailed(true)}
        alt={image.decorative ? "" : image.alt}
      />
      {guide && <ImageInfo guide={guide} {...source} />}
    </>
  );
}

interface ImageFieldProps {
  guide: ImageGuide;
  name: string;
  title: string | undefined;
  help: string;
  image: ImageValue | null;
  required: boolean;
  error: string | undefined;
  uploading: boolean;
  uploadLocked: boolean;
  loading?: boolean;
  onUpload: (file: File) => void;
  onChange: (value: ImageValue | undefined) => void;
}

function ImageField({
  guide,
  name,
  image,
  title,
  help,
  required,
  error,
  uploading,
  uploadLocked,
  loading = false,
  onUpload,
  onChange,
}: ImageFieldProps) {
  const { t } = useAdminLanguage();
  const picker = useRef<HTMLInputElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const leaving = useRef(false);
  useEffect(() => {
    leaving.current = false;
    if (uploadLocked || returnTo !== name) return;
    returnTo = "";
    if (document.activeElement === document.body)
      uploadButton.current?.focus({ preventScroll: true });
  }, [image, uploadLocked]);
  const altId = fieldId(name) + ":alt";
  function remove() {
    returnTo = name;
    onChange(undefined);
  }
  const library = (
    <LibraryDialog
      returnFocus={() => !leaving.current}
      view="images"
      guide={guide}
      size={image || loading ? "sm" : "default"}
      disabled={uploading || loading}
      choose={(id) => {
        if (id === image?.id) return;
        if (!image) {
          returnTo = name;
          leaving.current = true;
        }
        onChange({ id, alt: "", decorative: false });
      }}
      deleted={(id) => {
        if (id !== image?.id) return;
        leaving.current = true;
        remove();
      }}
    />
  );
  return (
    <FieldShell name={name} required={required} error={error} title={title} description={help}>
      <Input
        ref={picker}
        id={fieldId(name)}
        disabled={uploadLocked || loading}
        aria-describedby={fieldId(name) + ":help"}
        type="file"
        hidden
        accept="image/png,image/webp,image/jpeg"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          returnTo = name;
          onUpload(file);
        }}
      />
      {image || loading ? (
        <div className="grid gap-4 rounded-lg border p-3 sm:grid-cols-[160px_minmax(0,1fr)]">
          {image ? (
            <div className="grid gap-2">
              <ImagePreview
                guide={guide}
                image={image}
                className="h-40 w-full self-start object-contain"
              />
            </div>
          ) : (
            <Skeleton aria-hidden="true" className="h-40 w-full self-start" />
          )}
          <div className="flex flex-col gap-3">
            <Field>
              <FieldLabel htmlFor={altId}>{t("Alt text")}</FieldLabel>
              <Input
                id={altId}
                value={image?.alt ?? ""}
                disabled={!image || image.decorative}
                placeholder={t("Describe the image")}
                aria-invalid={error ? true : undefined}
                onChange={(event) => image && onChange({ ...image, alt: event.target.value })}
              />
            </Field>
            <div className="flex items-center gap-2">
              <Checkbox
                id={altId + ":decorative"}
                checked={image?.decorative ?? false}
                disabled={!image}
                onCheckedChange={(checked) =>
                  image && onChange({ ...image, decorative: checked === true })
                }
              />
              <Label
                htmlFor={altId + ":decorative"}
                className="font-normal max-md:-my-3 max-md:min-h-11 max-md:flex-1"
              >
                {t("Decorative image")}
              </Label>
            </div>
            <div className="mt-auto flex flex-wrap gap-2 max-md:grid max-md:grid-cols-2 max-md:[&>button:last-child]:col-span-full">
              <Button
                ref={uploadButton}
                size="sm"
                disabled={uploadLocked || !image}
                onClick={() => picker.current?.click()}
              >
                {uploading ? <Spinner /> : <ImageUpIcon />}
                {t("Replace")}
              </Button>
              <Button variant="destructive" size="sm" disabled={!image} onClick={remove}>
                <Trash2Icon />
                {t("Remove")}
              </Button>
              {library}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 max-md:[&>button]:grow">
          <Button
            ref={uploadButton}
            disabled={uploadLocked}
            onClick={() => picker.current?.click()}
            className="w-fit"
          >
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
  uploadLocked: boolean;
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
  uploadLocked,
  onUpload,
  onChange,
}: ContentFieldProps) {
  const { t } = useAdminLanguage();
  const selectTrigger = useRef<HTMLButtonElement>(null);
  const required = field.required ?? false;
  const canClear =
    field.type === "select" && !field.required && typeof value === "string" && value !== "";
  if (field.type === "image") {
    const help = [
      field.help,
      t("You can upload `PNG`, `WebP`, or `JPEG` images. Photos over 3 MB are made smaller."),
    ]
      .filter(Boolean)
      .join(" ");
    return (
      <ImageField
        guide={field}
        name={name}
        title={field.label}
        help={help}
        loading={loading}
        image={!loading && typeof value === "object" ? value : null}
        required={required}
        error={error}
        uploading={uploading}
        uploadLocked={uploadLocked}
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
              aria-describedby={field.help ? fieldId(name) + ":help" : undefined}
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
              aria-describedby={field.help ? fieldId(name) + ":help" : undefined}
              aria-errormessage={error ? fieldId(name) + ":error" : undefined}
            >
              <SelectValue className={canClear ? "min-w-0 pr-12 pointer-fine:md:pr-7" : "min-w-0"}>
                {(current: string | null) => (
                  <span className="min-w-0 truncate">
                    {field.options.find((option) => option.value === current)?.label ??
                      t("Choose an option")}
                  </span>
                )}
              </SelectValue>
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
          describedBy={field.help ? fieldId(name) + ":help" : undefined}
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
            aria-describedby={field.help ? fieldId(name) + ":help" : undefined}
            aria-errormessage={error ? fieldId(name) + ":error" : undefined}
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
          aria-describedby={field.help ? fieldId(name) + ":help" : undefined}
          aria-errormessage={error ? fieldId(name) + ":error" : undefined}
          value={typeof value === "string" ? value : ""}
          onChange={onChange}
        />
      ) : field.type === "number" ? (
        <NumberInput
          id={fieldId(name)}
          value={value}
          required={required}
          invalid={Boolean(error)}
          describedBy={
            [field.help && fieldId(name) + ":help", field.min !== undefined && "cms-limit-" + name]
              .filter(Boolean)
              .join(" ") || undefined
          }
          onChange={onChange}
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
      {!loading && <LimitHint name={name} field={field} value={value} />}
    </FieldShell>
  );
}

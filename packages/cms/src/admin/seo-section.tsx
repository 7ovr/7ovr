import { useEffect, useState, type ReactNode } from "react";
import { useAdminLanguage } from "@/admin/i18n";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  GlobeIcon,
  ChevronRightIcon,
} from "lucide-react";
import { cn } from "cn";
import { Progress } from "@7ovr/ui/progress";
import { Button } from "@7ovr/ui/button";
import { Skeleton } from "@7ovr/ui/skeleton";
import { FieldGroup } from "@7ovr/ui/field";
import { fieldId, FieldShell, LimitHint, TextInput } from "@/admin/content-field";
import { characterCount, type Fields } from "@/schema";
import { languageName } from "@/admin/client";
import {
  seoGuide,
  lengthVerdict,
  searchSnippet,
  type LengthVerdict,
  type SeoTextFieldName,
  type SnippetInput,
} from "@/admin/seo";

const verdictTone: Record<LengthVerdict, string> = {
  empty: "[&_[data-slot=progress-indicator]]:bg-muted-foreground/30",
  short: "[&_[data-slot=progress-indicator]]:bg-warning",
  good: "[&_[data-slot=progress-indicator]]:bg-success",
  long: "[&_[data-slot=progress-indicator]]:bg-warning",
};

type CheckTone = "done" | "warn" | "todo";

const checkIcons = {
  done: CircleCheckIcon,
  warn: CircleAlertIcon,
  todo: CircleDashedIcon,
};

const checkTone: Record<CheckTone, string> = {
  done: "text-success",
  warn: "text-warning",
  todo: "text-muted-foreground",
};

function LengthMeter({
  name,
  value,
  fields,
}: {
  name: SeoTextFieldName;
  value: string;
  fields: Fields;
}) {
  const { t } = useAdminLanguage();
  const guide = seoGuide(fields, name);
  const verdict = lengthVerdict(value, guide);
  const length = characterCount(value);
  return (
    <Progress
      data-verdict={verdict}
      aria-label={name === "seoTitle" ? t("SEO title length") : t("SEO description length")}
      value={Math.min(length, guide.max)}
      max={guide.max}
      className={cn("w-24 shrink-0", verdictTone[verdict])}
    />
  );
}

function SiteFavicon({ origin }: { origin: string }) {
  const [sources, setSources] = useState<string[]>([]);
  useEffect(() => {
    const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon" i]'));
    const icons = links
      .reverse()
      .filter((link) => !link.media || window.matchMedia(link.media).matches)
      .map((link) => link.href);
    setSources([...new Set([...icons, new URL("/favicon.ico", origin).href])]);
  }, [origin]);
  const source = sources[0];
  return source ? (
    <img
      key={source}
      alt=""
      src={source}
      className="size-5 object-contain"
      onError={() => setSources((items) => (items[0] === source ? items.slice(1) : items))}
    />
  ) : (
    <GlobeIcon aria-hidden="true" className="size-4 text-muted-foreground" />
  );
}

interface SeoSectionProps extends SnippetInput {
  status: ReactNode;
  fields: Fields;
  names: readonly SeoTextFieldName[];
  imageField: ReactNode;
  errors: Readonly<Record<string, string>>;
  disabled: boolean;
  loading: boolean;
  onChange: (name: SeoTextFieldName, value: string) => void;
  onEditPath: (() => void) | undefined;
  showPath: boolean;
}

export function SeoSection({
  status,
  names,
  imageField,
  fields,
  errors,
  disabled,
  loading,
  onChange,
  onEditPath,
  showPath,
  ...snippetInput
}: SeoSectionProps) {
  const { t, uiLanguage } = useAdminLanguage();
  const snippet = searchSnippet(snippetInput);
  const language = languageName(snippetInput.locale, uiLanguage);
  const checks = names.map((name) => {
    const guide = seoGuide(fields, name);
    const fallback =
      name === "seoTitle" && !snippetInput.seoTitle.trim() && snippetInput.title.trim();
    const value = fallback || snippetInput[name];
    const verdict = lengthVerdict(value, guide);
    const tone: CheckTone = verdict === "good" ? "done" : verdict === "empty" ? "todo" : "warn";
    const description =
      verdict === "empty"
        ? t(
            name === "seoTitle"
              ? "Add a title for this page."
              : "Summarize this page in one or two sentences.",
          )
        : t(
            guide.min > 1
              ? "{{count}} characters / Suggested {{min}}–{{max}}"
              : "{{count}} characters / Suggested up to {{max}}",
            {
              count: characterCount(value),
              ...guide,
            },
          );
    return {
      key: String(name),
      title: t(name === "seoTitle" ? "SEO Title" : "SEO Description"),
      text: fallback
        ? t("Using the page title. {{details}}", { details: description })
        : description,
      tone,
      edit: () => document.getElementById(fieldId(name))?.focus(),
    };
  });
  if (showPath)
    checks.push({
      key: "path",
      title: t("Page URL"),
      text: snippetInput.path ? new URL(snippet.url).pathname : t("Set a URL to publish"),
      tone: snippetInput.path ? "done" : "todo",
      edit: () => onEditPath?.(),
    });
  return (
    <div className="grid min-h-full min-w-0 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,22rem)]">
      <section className="min-w-0 px-4 py-6 md:px-8">
        <div className="mx-auto grid max-w-[38rem] gap-6">
          <header className="grid gap-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-lg font-medium">{t("Search appearance")}</h2>
              {status}
            </div>
            <p className="text-sm text-muted-foreground">
              {t("Search settings for the {{language}} page.", { language })}
            </p>
          </header>
          <fieldset disabled={disabled} className="contents">
            <FieldGroup>
              {names.includes("seoTitle") && fields.seoTitle && (
                <FieldShell
                  name="seoTitle"
                  title={fields.seoTitle.label}
                  required={fields.seoTitle.required ?? false}
                  error={errors.seoTitle}
                  description={[
                    fields.seoTitle.help,
                    t("Leave blank to use the page title as the SEO title."),
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  descriptionEnd={
                    loading ? (
                      <Skeleton className="h-4 w-10" />
                    ) : seoGuide(fields, "seoTitle").min === 1 ? null : (
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {characterCount(snippetInput.seoTitle)}/{seoGuide(fields, "seoTitle").max}
                      </span>
                    )
                  }
                  labelEnd={
                    loading ? (
                      <Skeleton className="h-1 w-24" />
                    ) : (
                      <LengthMeter fields={fields} name="seoTitle" value={snippetInput.seoTitle} />
                    )
                  }
                >
                  <TextInput
                    described
                    name="seoTitle"
                    value={snippetInput.seoTitle}
                    multiline={fields.seoTitle.multiline ?? false}
                    required={fields.seoTitle.required ?? false}
                    invalid={Boolean(errors.seoTitle)}
                    onChange={(value) => onChange("seoTitle", value)}
                  />
                  {!loading && (
                    <LimitHint
                      name="seoTitle"
                      field={fields.seoTitle}
                      value={snippetInput.seoTitle}
                    />
                  )}
                </FieldShell>
              )}
              {names.includes("seoDescription") && fields.seoDescription && (
                <FieldShell
                  name="seoDescription"
                  title={fields.seoDescription.label}
                  required={fields.seoDescription.required ?? false}
                  error={errors.seoDescription}
                  description={
                    fields.seoDescription.help ??
                    t(
                      seoGuide(fields, "seoDescription").min > 1
                        ? "Summarize the page in `{{min}}–{{max}}` characters."
                        : "Summarize the page in up to `{{max}}` characters.",
                      {
                        ...seoGuide(fields, "seoDescription"),
                      },
                    )
                  }
                  descriptionEnd={
                    loading ? (
                      <Skeleton className="h-4 w-10" />
                    ) : seoGuide(fields, "seoDescription").min === 1 ? null : (
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {characterCount(snippetInput.seoDescription)}/
                        {seoGuide(fields, "seoDescription").max}
                      </span>
                    )
                  }
                  labelEnd={
                    loading ? (
                      <Skeleton className="h-1 w-24" />
                    ) : (
                      <LengthMeter
                        fields={fields}
                        name="seoDescription"
                        value={snippetInput.seoDescription}
                      />
                    )
                  }
                >
                  <TextInput
                    described
                    name="seoDescription"
                    multiline={fields.seoDescription.multiline ?? true}
                    required={fields.seoDescription.required ?? false}
                    value={snippetInput.seoDescription}
                    invalid={Boolean(errors.seoDescription)}
                    onChange={(value) => onChange("seoDescription", value)}
                  />
                  {!loading && (
                    <LimitHint
                      name="seoDescription"
                      field={fields.seoDescription}
                      value={snippetInput.seoDescription}
                    />
                  )}
                </FieldShell>
              )}
              {imageField}
            </FieldGroup>
          </fieldset>
        </div>
      </section>
      <aside aria-busy={loading} className="min-w-0 border-t lg:border-t-0 lg:border-l">
        <section aria-label={t("Search result preview")} className="min-w-0">
          <h3 className="border-b px-4 py-3 font-semibold">{t("Search result preview")}</h3>
          <div className="p-4">
            {loading ? (
              <Skeleton className="h-32 w-full" />
            ) : (
              <div className="border bg-background p-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-7 shrink-0 items-center justify-center border bg-muted">
                    <SiteFavicon origin={snippetInput.origin} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-foreground">
                      {new URL(snippet.url).host}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {snippet.breadcrumb}
                    </span>
                  </span>
                </div>
                <p
                  className="mt-2 text-xl leading-snug text-info wrap-anywhere"
                  data-source={snippet.titleSource}
                >
                  {snippet.titleSource === "none" ? t("Untitled page") : snippet.title}
                </p>
                <p className="mt-1 text-sm leading-normal text-muted-foreground">
                  {snippet.description || (
                    <span className="italic">
                      {t("No SEO description. Search engines will pick text from the page.")}
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>
        </section>
        <section className="border-t">
          <h3 className="border-b px-4 py-3 font-semibold">{t("Checklist")}</h3>
          <ul aria-label={t("Checklist")} className="divide-y">
            {loading
              ? checks.map(({ title: name }) => (
                  <li key={name} className="px-4 py-3">
                    <Skeleton className="h-5 w-3/4" />
                  </li>
                ))
              : checks.map((check) => {
                  const Icon = checkIcons[check.tone];
                  return (
                    <li key={check.key} data-tone={check.tone}>
                      <Button
                        variant="ghost"
                        id={check.key === "path" ? "cms-edit-page-url" : undefined}
                        aria-haspopup={check.key === "path" && onEditPath ? "dialog" : undefined}
                        onClick={check.edit}
                        disabled={disabled || (check.key === "path" && !onEditPath)}
                        className="h-auto w-full justify-start gap-3 px-4 py-3 text-left whitespace-normal"
                      >
                        <Icon
                          aria-hidden="true"
                          className={cn("shrink-0", checkTone[check.tone])}
                        />
                        <span className="grid min-w-0 flex-1 gap-0.5">
                          <span>{check.title}</span>
                          <span
                            title={check.text}
                            className="line-clamp-1 text-xs font-normal text-muted-foreground wrap-anywhere"
                          >
                            {check.text}
                          </span>
                        </span>
                        {(check.key !== "path" || onEditPath) && (
                          <ChevronRightIcon aria-hidden="true" className="text-muted-foreground" />
                        )}
                      </Button>
                    </li>
                  );
                })}
          </ul>
        </section>
      </aside>
    </div>
  );
}

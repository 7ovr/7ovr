import { useMemo, useState, type ReactNode } from "react";
import { diffChars, diffWordsWithSpace, type Change } from "diff";
import {
  CheckIcon,
  HistoryIcon,
  RotateCcwIcon,
  LanguagesIcon,
  ListFilterIcon,
  PencilLineIcon,
} from "lucide-react";
import type { LinkTarget } from "@/admin/link-input";
import { fieldLabel } from "@/admin/client";
import { fieldIndex } from "@/admin/field-tools";
import { computedText } from "@/admin/computed-field";
import { isValid, parseISO } from "date-fns";
import { linkedEntryId } from "@/url";
import { ImagePreview } from "@/admin/content-field";
import { useAdminLanguage } from "@/admin/i18n";
import { changedContentFields, fieldValue } from "@/admin/merge-draft";
import { EmptyState } from "@7ovr/ui/empty-state";
import { StatePanel } from "@7ovr/ui/state-panel";
import { Badge } from "@7ovr/ui/badge";
import { Button } from "@7ovr/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@7ovr/ui/select";
import { Skeleton } from "@7ovr/ui/skeleton";
import type { Draft, Publication } from "@/postgres/index";
import type { Field, Fields, ImageValue } from "@/schema";

type Value = unknown;
interface FieldChange {
  field?: Field | undefined;
  key: string;
  title: string;
  before: Value;
  after: Value;
}

export function fieldOrder(fields: object, value: object) {
  return [
    ...Object.keys(fields).filter((key) => Object.hasOwn(value, key)),
    ...Object.keys(value).filter((key) => !Object.hasOwn(fields, key)),
  ];
}

export function HistoryValue({
  value,
  field,
  linkTargets = [],
}: {
  value: Value;
  linkTargets?: readonly LinkTarget[];
  field?: Field | undefined;
}) {
  const { t, uiLanguage } = useAdminLanguage();
  if (value == null || value === "")
    return <span className="text-muted-foreground">{t("Not set")}</span>;
  if (typeof value === "number") return <>{computedText(value, uiLanguage)}</>;
  if (field?.type === "date" && typeof value === "string" && isValid(parseISO(value)))
    return <>{parseISO(value).toLocaleDateString(uiLanguage, { dateStyle: "medium" })}</>;
  if (typeof value === "boolean") return <>{t(value ? "Yes" : "No")}</>;
  if (field?.type === "select")
    return <>{field.options.find((o) => o.value === value)?.label ?? String(value)}</>;
  if (field?.type === "link" && typeof value === "string" && linkedEntryId(value)) {
    const target = linkTargets.find((target) => target.id === linkedEntryId(value));
    return <>{target ? target.title + " / " + target.path : t("Unavailable in this language")}</>;
  }
  if (typeof value !== "object") return <>{String(value)}</>;
  if (Array.isArray(value))
    return value.length ? (
      <ol className="grid gap-3">
        {value.map((row, index) => (
          <li key={index}>
            <strong>{t("Item {{number}}", { number: index + 1 })}</strong>
            <HistoryValue linkTargets={linkTargets} field={field} value={row} />
          </li>
        ))}
      </ol>
    ) : (
      <>{t("Not set")}</>
    );
  if (
    field?.type !== "image" &&
    !(
      !field &&
      "alt" in value &&
      typeof value.alt === "string" &&
      "id" in value &&
      typeof value.id === "string"
    )
  ) {
    const children = field?.type === "array" || field?.type === "group" ? field.fields : {};
    return (
      <dl className="grid gap-2">
        {fieldOrder(children, value)
          .filter((key) => key !== "id" || (!!field && field.type !== "array"))
          .map((key) => (
            <div key={key}>
              <dt className="text-xs text-muted-foreground">
                {children[key]?.label ?? t(fieldLabel(key))}
              </dt>
              <dd>
                <HistoryValue
                  linkTargets={linkTargets}
                  field={children[key]}
                  value={(value as Record<string, Value>)[key]}
                />
              </dd>
            </div>
          ))}
      </dl>
    );
  }
  const image = value as ImageValue;
  return (
    <div className="grid gap-1">
      <ImagePreview
        key={image.id}
        image={image}
        className="h-20 max-w-full object-contain object-left"
      />

      <span>
        {t("Alt text")}: {image.alt || t("Not set")}
      </span>
      {image.decorative && <span>{t("Decorative image")}</span>}
    </div>
  );
}

function textChanges(before: Value, after: Value) {
  if ((typeof before === "object" && before) || (typeof after === "object" && after)) return;
  const current = String(before ?? "");
  const restored = String(after ?? "");
  const compare = Math.max(current.length, restored.length) <= 512 ? diffChars : diffWordsWithSpace;
  return (
    compare(current, restored, { maxEditLength: 128 }) ?? [
      { value: current, removed: true, added: false, count: current.length },
      { value: restored, added: true, removed: false, count: restored.length },
    ]
  );
}

function HighlightedText({ parts, after }: { parts: Change[]; after: boolean }) {
  return parts.map((part, index) => {
    if (part.added)
      return (
        after && (
          <ins key={index} className="bg-success/20 text-foreground decoration-success">
            {part.value}
          </ins>
        )
      );
    if (part.removed)
      return (
        !after && (
          <del key={index} className="bg-destructive/15 text-foreground decoration-destructive">
            {part.value}
          </del>
        )
      );
    return part.value;
  });
}

function LiveLabel() {
  const { t } = useAdminLanguage();
  return (
    <Badge variant="success">
      <CheckIcon aria-hidden="true" />
      {t("Live")}
    </Badge>
  );
}

function ComparisonHeading({ side }: { side: "before" | "after" }) {
  const { t } = useAdminLanguage();
  const before = side === "before";
  const Icon = before ? PencilLineIcon : RotateCcwIcon;
  return (
    <span
      className={
        before
          ? "flex items-center gap-2 bg-info/10 px-3 py-2.5 font-semibold text-foreground"
          : "flex items-center gap-2 bg-success/10 px-3 py-2.5 font-semibold text-foreground"
      }
    >
      <Icon aria-hidden="true" className={before ? "size-4 text-info" : "size-4 text-success"} />
      {before ? t("Current draft") : t("After restore")}
    </span>
  );
}

function FieldComparison({
  change,
  linkTargets,
}: {
  change: FieldChange;
  linkTargets: readonly LinkTarget[];
}) {
  const parts = useMemo(
    () =>
      change.field && change.field.type !== "text"
        ? undefined
        : textChanges(change.before, change.after),
    [change.before, change.after, change.field],
  );
  return (
    <div className="min-w-0">
      <dt className="border-y bg-muted/50 px-3 py-2 font-medium">{change.title}</dt>
      <dd className="grid min-w-0 gap-px bg-border sm:grid-cols-2">
        {(["before", "after"] as const).map((side) => (
          <div
            key={side}
            className="min-w-0 bg-background px-3 py-3 whitespace-pre-wrap wrap-anywhere"
          >
            <div className="-mx-3 -mt-3 mb-2 sm:sr-only">
              <ComparisonHeading side={side} />
            </div>
            {parts && change[side] != null && change[side] !== "" ? (
              <HighlightedText parts={parts} after={side === "after"} />
            ) : (
              <HistoryValue linkTargets={linkTargets} value={change[side]} field={change.field} />
            )}
          </div>
        ))}
      </dd>
    </div>
  );
}

export function PublicationHistory({
  versions,
  pathLocked,
  draft,
  fields,
  liveRevision,
  disabled,
  onRestore,
  scope,
  scopePicker,
  linkTargets,
  failure,
}: {
  versions: Publication[] | null;
  pathLocked: boolean;
  draft: Draft | null;
  fields: Fields;
  liveRevision: number | null | undefined;
  disabled: boolean;
  onRestore: (version: Publication) => void;
  scope: string;
  scopePicker: ReactNode;
  linkTargets: readonly LinkTarget[];
  failure: ReactNode;
}) {
  const { t, uiLanguage } = useAdminLanguage();
  const [revision, setRevision] = useState<number | null>(null);
  const selected = versions?.find((item) => item.revision === revision) ?? versions?.[0];
  const index = fieldIndex(fields, draft?.content ?? {}, t);
  const changes: FieldChange[] =
    draft && selected
      ? changedContentFields(draft, selected, fields).map((key) => ({
          key: "field-" + key,
          title: index.get(key)?.title ?? t(fieldLabel(key.split(".")[0]!)),
          field: index.get(key)?.field,
          before: fieldValue(draft.content, key),
          after: fieldValue(selected.content, key),
        }))
      : [];
  if (!pathLocked && draft && selected && draft.path !== selected.path)
    changes.unshift({ key: "path", title: t("Path"), before: draft.path, after: selected.path });
  const versionName = (value: number) => t("Version {{revision}}", { revision: value });
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(uiLanguage, { dateStyle: "medium", timeStyle: "short" }),
    [uiLanguage],
  );
  const items = (versions ?? []).map((v) => ({
    value: v.revision,
    label: versionName(v.revision),
  }));
  return (
    <div className="grid min-w-0 md:grid-cols-[14rem_minmax(0,1fr)] xl:h-full xl:min-h-0 xl:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col border-b md:border-r md:border-b-0">
        <h2 className="border-b px-4 py-3 font-semibold">{t("Publication history")}</h2>
        {scopePicker && <div className="border-b p-3">{scopePicker}</div>}
        {selected && versions ? (
          <>
            <nav
              aria-label={t("Publication history")}
              className="hidden min-h-0 flex-col gap-1 p-3 md:flex xl:overflow-y-auto"
            >
              {versions.map((item) => (
                <Button
                  key={item.revision}
                  variant={item === selected ? "secondary" : "ghost"}
                  aria-pressed={item === selected}
                  className="h-auto min-w-0 justify-start gap-2 px-3 py-2 text-start"
                  onClick={() => setRevision(item.revision)}
                >
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      {versionName(item.revision)}
                      {item.revision === liveRevision && <LiveLabel />}
                    </span>
                    <time
                      dateTime={String(item.publishedAt)}
                      className="text-xs font-normal text-muted-foreground"
                    >
                      {dateFormat.format(new Date(item.publishedAt))}
                    </time>
                  </span>
                  {item === selected && <CheckIcon aria-hidden="true" />}
                </Button>
              ))}
            </nav>
            <div className="p-3 md:hidden">
              <Select items={items} value={selected.revision} onValueChange={setRevision}>
                <SelectTrigger className="w-full" aria-label={t("Selected version")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectGroup>
                    {items.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label} {item.value === liveRevision && <LiveLabel />}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </>
        ) : (
          !failure &&
          versions === null && (
            <div aria-hidden="true" className="grid gap-2 p-4">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-3 w-32" />
            </div>
          )
        )}
      </aside>
      <div className="min-w-0 xl:overflow-y-auto">
        <section
          aria-label={t("Restore preview")}
          className="mx-auto grid w-full max-w-4xl gap-5 px-4 py-5 sm:px-6 xl:px-8"
        >
          {failure ||
            (versions === null || !draft ? (
              <div role="status" aria-label={t("Loading")} className="grid gap-4">
                <Skeleton className="h-6 w-44" />
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : selected ? (
              <>
                <header className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid gap-2">
                    <h3 className="text-lg font-medium">{t("Restore preview")}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary">
                        <HistoryIcon aria-hidden="true" />
                        {versionName(selected.revision)}
                      </Badge>
                      <Badge variant="secondary">
                        <LanguagesIcon aria-hidden="true" />
                        {scope}
                      </Badge>
                      <Badge variant="secondary">
                        <ListFilterIcon aria-hidden="true" />
                        {t("Changed fields")}: {changes.length}
                      </Badge>
                    </div>
                  </div>
                  <Button
                    size="lg"
                    className="min-w-28"
                    disabled={disabled || !changes.length}
                    onClick={() => onRestore(selected)}
                  >
                    <RotateCcwIcon data-icon="inline-start" />
                    {t("Restore")}
                  </Button>
                </header>
                <div>
                  <div
                    className={
                      changes.length
                        ? "hidden grid-cols-2 border-t sm:grid"
                        : "grid grid-cols-2 border-t"
                    }
                  >
                    <ComparisonHeading side="before" />
                    <div className="border-l">
                      <ComparisonHeading side="after" />
                    </div>
                  </div>
                  {changes.length ? (
                    <>
                      <dl className="border-b">
                        {changes.map((change) => (
                          <FieldComparison
                            linkTargets={linkTargets}
                            key={change.key}
                            change={change}
                          />
                        ))}
                      </dl>
                      <p className="pt-3 text-xs text-muted-foreground">
                        {t("Restore updates the draft. Publish to update the live page.")}
                      </p>
                    </>
                  ) : (
                    <div className="relative isolate grid place-items-center border-y px-3 py-10">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 -z-10 grid grid-rows-3 divide-y opacity-60"
                      >
                        {["w-2/3", "w-1/2", "w-3/4"].map((width) => (
                          <div key={width} className="grid grid-cols-2 divide-x">
                            {["before", "after"].map((side) => (
                              <div key={side} className="flex items-center px-3">
                                <Skeleton className={`h-2 animate-none ${width}`} />
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                      <div className="max-w-full bg-background">
                        <StatePanel
                          title={t("Nothing to restore")}
                          description={t("This version matches your current draft.")}
                          media={<CheckIcon aria-hidden="true" className="size-4 text-success" />}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <EmptyState
                compact
                icon={HistoryIcon}
                title={t("No published versions")}
                description={t("Each time you publish, the version appears here.")}
              />
            ))}
        </section>
      </div>
    </div>
  );
}

import { ToggleGroup, ToggleGroupItem } from "@7ovr/ui/toggle-group";
import { useAdminLanguage } from "@/admin/i18n";
import { StatePanel } from "@7ovr/ui/state-panel";
import { type ReactNode, useState, useRef, useEffect, useMemo } from "react";
import { previewFields, enableEditing, type PreviewEditing } from "@/admin/preview-fields";
import { cn } from "cn";
import {
  ExternalLinkIcon,
  InfoIcon,
  LockIcon,
  MonitorIcon,
  MousePointer2Icon,
  RefreshCwIcon,
  SaveIcon,
  SmartphoneIcon,
} from "lucide-react";
import { StatusBadge } from "@/admin/status-badge";
import { Button, buttonVariants } from "@7ovr/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@7ovr/ui/alert";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@7ovr/ui/empty";
import { EmptyState } from "@7ovr/ui/empty-state";
import { Skeleton } from "@7ovr/ui/skeleton";
import { Spinner } from "@7ovr/ui/spinner";
import { fieldOrder, HistoryValue } from "@/admin/publication-history";
import type { LinkTarget } from "@/admin/link-input";
import { fieldLabel } from "@/admin/client";
import type { Snapshot } from "@/postgres/index";
import type { Fields } from "@/schema";

type Device = "desktop" | "mobile";

const devices: { value: Device; name: string; Icon: typeof MonitorIcon }[] = [
  { value: "desktop", name: "Fit to width", Icon: MonitorIcon },
  { value: "mobile", name: "Mobile", Icon: SmartphoneIcon },
];

interface PreviewPanelProps {
  editing?: PreviewEditing | undefined;
  language: string;
  publicUrl: string;
  source: string | null;
  snapshot: Snapshot | null | undefined;
  fields: Fields;
  linkTargets: readonly LinkTarget[];
  version: number;
  hasDraft: boolean;
  unpublished: boolean;
  loading: boolean;
  failure?: ReactNode;
  dirty: boolean;
  pendingShared: boolean;
  busy: boolean;
  saving: boolean;
  onSave: () => void;
}

export function PreviewPanel(props: PreviewPanelProps) {
  const { t } = useAdminLanguage();
  return (
    <div className="flex min-h-full min-w-0 flex-col">
      {props.pendingShared && (
        <p
          className="flex items-start gap-2 border-b px-4 py-3 text-sm text-muted-foreground"
          role="status"
        >
          <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t(
            "Preview uses published shared fields. Publish shared edits separately to show them here.",
          )}
        </p>
      )}
      {props.dirty && (
        <StatePanel
          role="status"
          title={t("The preview shows your last saved draft.")}
          description={t("Save your changes to see them here.")}
        >
          <Button size="sm" disabled={props.busy} onClick={props.onSave}>
            {props.saving ? <Spinner /> : <SaveIcon />}
            {t("Save and refresh")}
          </Button>
        </StatePanel>
      )}
      {props.source && !props.loading && !props.hasDraft ? (
        <div className="grid min-h-[75dvh] flex-1 place-items-center p-4 xl:min-h-0">
          <EmptyState
            icon={MonitorIcon}
            title={t("Nothing to preview yet")}
            description={t("Save the {{language}} draft to see the page as visitors will.", {
              language: props.language,
            })}
          />
        </div>
      ) : props.source ? (
        <PageFrame
          key={props.source}
          source={props.loading ? null : props.source}
          publicUrl={props.publicUrl}
          editing={props.editing}
          version={props.version}
          unpublished={props.unpublished}
        />
      ) : (
        props.failure || (
          <SnapshotPreview
            snapshot={props.snapshot}
            fields={props.fields}
            linkTargets={props.linkTargets}
          />
        )
      )}
    </div>
  );
}

function matchesPreview(doc: Document, source: string) {
  const url = new URL(doc.URL);
  url.hash = "";
  return url.href === new URL(source, window.location.href).href;
}

function PageFrame({
  editing,
  source,
  publicUrl,
  version,
  unpublished,
}: {
  editing: PreviewEditing | undefined;
  source: string | null;
  publicUrl: string;
  version: number;
  unpublished: boolean;
}) {
  const { t } = useAdminLanguage();
  const [device, setDevice] = useState<Device>("desktop");
  const [reloads, setReloads] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const frameKey = version + ":" + reloads;
  const loading = loadedKey !== frameKey;
  const [doc, setDoc] = useState<Document | null>(null);
  const [active, setActive] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const targets = useMemo(
    () => (doc && !loading && source && editing ? previewFields(doc, editing, t) : null),
    [doc, loading, source, editing, t],
  );
  useEffect(() => {
    if (!active || !doc || !source || !editing || !targets?.size) return;
    return enableEditing(
      doc,
      targets,
      (title) => t("Edit {{field}}", { field: title }),
      (name) => {
        setActive(false);
        if (!matchesPreview(doc, source)) {
          setDoc(null);
          return;
        }
        editing.onEdit(name);
      },
      () => {
        setActive(false);
        toggle.current?.focus();
      },
    );
  }, [active, doc, editing, targets, t, source]);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-muted/30">
      <div className="flex flex-wrap items-center gap-2 border-b bg-background px-4 py-2">
        <div className="flex min-w-0 items-center gap-2 max-sm:w-full sm:flex-1">
          <div className="flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground max-sm:min-h-11 pointer-coarse:min-h-11">
            <LockIcon aria-hidden="true" className="size-3 shrink-0" />
            <span className="min-w-0 wrap-anywhere" title={publicUrl}>
              {publicUrl}
            </span>
            {unpublished && <StatusBadge status="Draft" className="ml-auto" />}
          </div>
          <a
            href={source ?? undefined}
            target="_blank"
            rel="noopener"
            aria-label={t("Open preview in a new tab")}
            title={t("Open in a new tab")}
            className={buttonVariants({
              size: "icon-sm",
              variant: "ghost",
              className: "max-sm:size-11 pointer-coarse:size-11",
            })}
          >
            <ExternalLinkIcon />
          </a>
        </div>
        {!!targets?.size && (
          <Button
            ref={toggle}
            size="sm"
            className="bg-clip-border max-sm:h-11 max-sm:flex-1 pointer-coarse:h-11"
            variant="secondary"
            aria-pressed={active}
            onClick={() => setActive(!active)}
          >
            <MousePointer2Icon data-icon="inline-start" />
            {t("Select field")}
          </Button>
        )}
        <ToggleGroup<Device>
          aria-label={t("Preview size")}
          value={[device]}
          onValueChange={([next]) => {
            if (next) setDevice(next);
          }}
        >
          {devices.map(({ value, name, Icon }) => (
            <ToggleGroupItem
              className="bg-clip-border max-sm:size-11 pointer-coarse:size-11"
              key={value}
              value={value}
              aria-label={t(name)}
              title={t(name)}
            >
              <Icon aria-hidden="true" />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Button
          size="icon-sm"
          variant="ghost"
          className="max-sm:size-11 pointer-coarse:size-11"
          aria-label={t("Refresh preview")}
          aria-busy={loading}
          onClick={() => setReloads((value) => value + 1)}
        >
          <RefreshCwIcon aria-hidden="true" />
        </Button>
      </div>
      {active && !!targets?.size && (
        <p role="status" className="border-b bg-background px-4 py-2 text-sm text-muted-foreground">
          {t("Select a highlighted field to edit it. Press Escape in the preview to cancel.")}
        </p>
      )}
      <div
        className={cn(
          "relative flex min-h-[75dvh] flex-1 justify-center bg-background xl:min-h-64",
          device === "mobile" && "px-4 py-6",
        )}
        data-device={device}
      >
        {source && (
          <iframe
            key={frameKey}
            src={source}
            title={t("Page preview")}
            referrerPolicy="same-origin"
            onLoad={(event) => {
              setLoadedKey(frameKey);
              setActive(false);
              const document = event.currentTarget.contentDocument;
              setDoc(document && matchesPreview(document, source) ? document : null);
            }}
            className={cn(
              "block h-[75dvh] min-h-64 w-full bg-background xl:absolute xl:inset-y-0 xl:h-full",
              loading && "invisible",
              device === "mobile" && "w-[390px] max-w-full border-x",
            )}
          />
        )}
        {loading && (
          <div className="absolute inset-0 grid place-items-center bg-background p-4">
            <Empty role="status">
              <EmptyHeader className="max-w-xs">
                <EmptyMedia variant="icon" aria-hidden="true">
                  <Spinner />
                </EmptyMedia>
                <EmptyTitle>{t("Loading preview…")}</EmptyTitle>
                <EmptyDescription>{t("Opening your latest saved draft.")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        )}
      </div>
    </div>
  );
}

function SnapshotPreview({
  snapshot,
  fields,
  linkTargets,
}: Pick<PreviewPanelProps, "snapshot" | "fields" | "linkTargets">) {
  const { t } = useAdminLanguage();
  const content = snapshot?.content ?? {};
  if (snapshot === null)
    return (
      <EmptyState
        icon={MonitorIcon}
        title={t("Nothing to preview yet")}
        description={t("Save a draft to preview it.")}
      />
    );
  return (
    <div className="mx-auto grid w-full max-w-4xl gap-4 px-4 py-6 md:px-8">
      <Alert role="note">
        <InfoIcon aria-hidden="true" />
        <AlertTitle>{t("Page preview is not connected")}</AlertTitle>
        <AlertDescription>
          {t(
            "Your saved content is listed below. To see the page itself, ask your site developer to connect the preview.",
          )}
        </AlertDescription>
      </Alert>
      {snapshot ? (
        <dl className="divide-y border-y text-sm">
          <SnapshotRow label={t("Path")}>{snapshot.path ?? t("Not set")}</SnapshotRow>
          {fieldOrder(fields, content).map((key) => (
            <SnapshotRow key={key} label={fields[key]?.label ?? t(fieldLabel(key))}>
              <HistoryValue
                linkTargets={linkTargets}
                field={fields[key]}
                value={snapshot.content[key]}
              />
            </SnapshotRow>
          ))}
        </dl>
      ) : (
        <div role="status" aria-label={t("Loading preview…")} className="grid gap-4">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}
    </div>
  );
}

function SnapshotRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="font-medium text-muted-foreground wrap-anywhere">{label}</dt>
      <dd className="min-w-0 whitespace-pre-wrap wrap-anywhere [&_dl_dl]:mt-1 [&_dl_dl]:border-l [&_dl_dl]:pl-3 [&_li>dl]:mt-1 [&_li>dl]:border-l [&_li>dl]:pl-3">
        {children}
      </dd>
    </div>
  );
}

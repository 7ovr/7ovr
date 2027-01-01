"use client";
import { SessionBoundary, useSessionSignal, useSessionVeil } from "@7ovr/ui/session-boundary";
import { usePanelPaths, usePanelStart } from "@7ovr/ui/panel-router";
import { WorkspaceSkeleton } from "@7ovr/ui/workspace-skeleton";
import { notifySignOut } from "@7ovr/ui/cms-session";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CalendarRangeIcon,
  CircleAlertIcon,
  DatabaseIcon,
  GlobeIcon,
  HistoryIcon,
  InfoIcon,
  PauseCircleIcon,
} from "lucide-react";
import type { AdminBrand } from "@7ovr/ui/brand";
import { maxPasswordLength } from "@7ovr/core/limits";
import { AdminProvider, useAdminPreferences, useAdminUI } from "@7ovr/ui/provider";
import { WorkspaceRoot } from "@7ovr/ui/shell";
import { SignIn, AccountMenu } from "@7ovr/ui/account";
import { Alert, AlertDescription, AlertTitle } from "@7ovr/ui/alert";
import { Button } from "@7ovr/ui/button";
import { Badge } from "@7ovr/ui/badge";
import { InfoPopover } from "@7ovr/ui/info-popover";
import {
  HoverPopover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@7ovr/ui/popover";
import {
  useWorkspaceTitle,
  WorkspaceBrand,
  WorkspaceContent,
  WorkspaceError,
  WorkspaceHeader,
  WorkspacePane,
  WorkspaceStatus,
} from "@7ovr/ui/workspace";
import type { WorkspaceBase } from "@7ovr/ui/workspace-path";
import type { Report } from "@/contract";
import {
  endingYesterday,
  initial,
  downloadReport,
  loadReport,
  loadReportOrDefault,
  pageCount,
  readLocation,
  RequestError,
  sameData,
  signIn,
  signOut,
  viewUrl,
  type AuthMode,
  type View,
} from "@/admin/client";
import { NoTraffic, TrafficChart } from "@/admin/chart";
import { PathsTable } from "@/admin/paths-table";
import { RangeFilter } from "@/admin/range-filter";
import { AnalyticsLink } from "@/admin/navigation";
import { formatBytes, formatDay, periodLabel, timeZoneName, useCopy } from "@/admin/presentation";

export { AnalyticsLink } from "@/admin/navigation";

export interface AdminProps {
  pageLabels?: Readonly<Record<string, string>>;
  editPageHref?: (path: string) => string | undefined;
  basePath?: WorkspaceBase;
  brand?: AdminBrand;
  navigation?: ReactNode;
  defaultLanguage?: "en" | "pl";
}

export function Admin({ defaultLanguage = "en", ...props }: AdminProps = {}) {
  const [mode, setMode] = useState<AuthMode>();
  const { language, changeLanguage, themeKey } = useAdminPreferences("analytics", defaultLanguage);
  return (
    <AdminProvider lang={language} storageKey={themeKey}>
      <SessionBoundary owner={mode} brand={props.brand}>
        <Dashboard
          {...props}
          mode={mode ?? "analytics"}
          setMode={setMode}
          changeInterfaceLanguage={changeLanguage}
        />
      </SessionBoundary>
    </AdminProvider>
  );
}

function Dashboard({
  pageLabels,
  editPageHref,
  basePath,
  brand,
  navigation,
  changeInterfaceLanguage,
  mode,
  setMode,
}: AdminProps & {
  mode: AuthMode;
  setMode: (mode: AuthMode) => void;
  changeInterfaceLanguage: (next: "en" | "pl") => void;
}) {
  const t = useCopy();
  const { lang } = useAdminUI();
  const [view, setView] = useState<View>(initial);
  const [loaded, setLoaded] = useState<View>();
  const [data, setData] = useState<Report>();
  const sessionSignal = useSessionSignal();
  const veiled = useSessionVeil();
  const switching = !!usePanelStart();
  const here = usePanelPaths(basePath, ["analytics"]);
  const [expired, setExpired] = useState(false);
  const [failure, setFailure] = useState<"password" | "session">();
  const [login, setLogin] = useState(false);
  const [problem, setProblem] = useState<[string, string]>();
  const error = problem ? t(...problem) : "";
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const active = useRef<AbortController>(undefined);
  const pane = useRef<HTMLElement>(null);

  function navigate(next: View, replace: boolean) {
    const url = viewUrl(new URL(window.location.href), next, basePath);
    if (url.href !== window.location.href)
      window.history[replace ? "replaceState" : "pushState"](null, "", url);
  }
  async function run(task: (signal: AbortSignal) => Promise<void>, supersede = false) {
    if (pending.current && !supersede) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    pending.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      await task(
        sessionSignal ? AbortSignal.any([controller.signal, sessionSignal]) : controller.signal,
      );
    } catch (reason) {
      if (controller.signal.aborted || sessionSignal?.aborted) return;
      if (reason instanceof RequestError && reason.status === 401) {
        if (!login) setMode(reason.auth);
        if (data) setExpired(true);
        setLogin(true);
        setData(undefined);
      } else if (reason instanceof RequestError && reason.status === 413)
        setProblem([
          "More than 5,000 pages. Narrow the filter to export.",
          "Ponad 5000 stron. Zawęź filtr przed eksportem.",
        ]);
      else if (reason instanceof RequestError && reason.status === 429)
        setProblem([
          "Too many requests. Try again in a minute.",
          "Zbyt wiele prób. Spróbuj ponownie za minutę.",
        ]);
      else
        setProblem([
          "Could not load the statistics. Try again.",
          "Nie udało się wczytać statystyk. Spróbuj ponownie.",
        ]);
    } finally {
      if (active.current === controller) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function load(requested: View, replace: boolean, signal: AbortSignal, force = false) {
    let next = requested;
    if (!force && data && loaded && data.paths.complete && sameData(next, loaded)) {
      if (next.page > pageCount(data, next)) next = { ...next, page: 1 };
      navigate(next, replace);
      setView(next);
      return;
    }
    const answer = replace
      ? await loadReportOrDefault(next, signal)
      : { view: next, data: await loadReport(next, signal) };
    signal.throwIfAborted();
    const result = answer.data;
    next = answer.view;
    if (next.page > pageCount(result, next)) {
      next = { ...next, page: 1 };
    }
    navigate(next, replace);
    setData(result);
    setLoaded(next);
    setView(next);
    setMode(result.auth);
    setExpired(false);
    setLogin(false);
  }
  async function restore(signal: AbortSignal) {
    // History changes to local sorting and pagination need no new report.
    await load(readLocation(new URL(window.location.href)), true, signal);
  }
  const latest = useRef({ run, restore, here });
  useEffect(() => {
    latest.current = { run, restore, here };
  });
  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) void latest.current.run(latest.current.restore);
    });
    function onPop() {
      if (latest.current.here()) void latest.current.run(latest.current.restore, true);
    }
    window.addEventListener("popstate", onPop);
    return () => {
      mounted = false;
      active.current?.abort();
      active.current = undefined;
      pending.current = false;
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  const title = t("Analytics", "Statystyki");
  useWorkspaceTitle(login ? t("Sign in", "Zaloguj się") : data || switching ? title : null, brand);
  if (login)
    return (
      <SignIn
        brand={brand}
        passwordId="analytics-password"
        maxLength={maxPasswordLength}
        expired={expired}
        failure={failure}
        error={error}
        busy={busy}
        changeInterfaceLanguage={changeInterfaceLanguage}
        onSubmit={(password) =>
          void run(async (signal) => {
            setFailure(undefined);
            let accepted = false;
            try {
              await signIn(mode, password);
              accepted = true;
              await restore(signal);
            } catch (reason) {
              if (reason instanceof RequestError && reason.status === 401) {
                setFailure(accepted ? "session" : "password");
                return;
              }
              throw reason;
            }
          })
        }
      />
    );
  if (!data && (error || !switching))
    return (
      <WorkspaceStatus
        brand={brand}
        error={error}
        description={t(
          "Preparing your workspace and loading visit statistics.",
          "Przygotowujemy panel i wczytujemy statystyki odwiedzin.",
        )}
        onRetry={() => void run(restore)}
      />
    );
  const sidebar = (
    <>
      <WorkspaceBrand brand={brand} />
      {navigation}
      <AnalyticsLink current {...(basePath && { basePath })} />
    </>
  );
  const account = (
    <AccountMenu
      cmsSession={mode === "cms"}
      changeInterfaceLanguage={changeInterfaceLanguage}
      busy={busy}
      onSignOut={() =>
        void run(async () => {
          await signOut(mode);
          navigate(initial, true);
          notifySignOut(mode);
          setData(undefined);
          setLogin(true);
        })
      }
    />
  );
  if (!data || veiled)
    return (
      <WorkspaceRoot loading={!data} sidebar={sidebar}>
        <WorkspacePane ref={pane} tabIndex={-1} aria-busy aria-label={title}>
          <WorkspaceHeader>{account}</WorkspaceHeader>
          <WorkspaceSkeleton />
        </WorkspacePane>
      </WorkspaceRoot>
    );
  const change = (next: View) => void run((signal) => load(next, false, signal));
  const previous = data.comparison?.status === "available" ? data.comparison : undefined;
  const inProgress = data.range.to === data.today;
  const throughYesterday = endingYesterday(view, data);
  const usage = Math.min(100, Math.round((data.storage.bytes / data.storage.budgetBytes) * 100));
  const used = formatBytes(data.storage.bytes, lang);
  const budget = formatBytes(data.storage.budgetBytes, lang);
  const allocated = formatBytes(data.storage.allocatedBytes, lang);
  return (
    <WorkspaceRoot sidebar={sidebar}>
      <WorkspacePane ref={pane} tabIndex={-1} aria-busy={busy} aria-label={title}>
        <WorkspaceHeader>{account}</WorkspaceHeader>
        {error && (
          <WorkspaceError
            message={error}
            dismiss={t("Dismiss", "Zamknij")}
            onDismiss={() => setProblem(undefined)}
          />
        )}
        <WorkspaceContent>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="text-document-title">{title}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary" className="h-auto min-h-6 gap-1.5">
                  <CalendarRangeIcon data-icon="inline-start" aria-hidden="true" />
                  {periodLabel(data.range, lang)}
                </Badge>
                <Badge variant="secondary" className="h-auto min-h-6 gap-1.5">
                  <GlobeIcon data-icon="inline-start" aria-hidden="true" />
                  {timeZoneName(data.timeZone, lang)}
                </Badge>
                {inProgress && (
                  <Badge variant="secondary" className="h-auto min-h-6 overflow-visible py-0 pr-0">
                    {t("Today in progress", "Dziś w toku")}
                    <InfoPopover label={t("About today's numbers", "O dzisiejszych liczbach")}>
                      <p>
                        {t(
                          "Today is not over yet, so its numbers will change.",
                          "Dzisiejszy dzień jeszcze trwa, więc jego liczby się zmienią.",
                        )}
                      </p>
                      {throughYesterday && (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="self-start"
                          disabled={busy}
                          onClick={() => {
                            pane.current?.focus({ preventScroll: true });
                            change(throughYesterday);
                          }}
                        >
                          {t("Show up to yesterday", "Pokaż do wczoraj")}
                        </Button>
                      )}
                    </InfoPopover>
                  </Badge>
                )}
              </div>
              {data.range.clamped && (
                <p className="text-sm text-muted-foreground">
                  {t(
                    `The selected range was shortened. History is available from ${formatDay(data.retainedFrom, lang, true)}.`,
                    `Wybrany okres został skrócony. Historia jest dostępna od ${formatDay(data.retainedFrom, lang, true)}.`,
                  )}
                </p>
              )}
            </div>
            <RangeFilter
              key={loaded ? JSON.stringify([loaded.range, loaded.from, loaded.to]) : "initial"}
              view={view}
              data={data}
              busy={busy}
              onChange={change}
              onRefresh={() => void run((signal) => load(view, true, signal, true))}
            />
          </div>
          {!data.enabled && (
            <Alert className="border-warning/40 bg-warning/5">
              <PauseCircleIcon aria-hidden="true" className="text-warning" />
              <AlertTitle>
                {t("Collection is turned off", "Zbieranie danych jest wyłączone")}
              </AlertTitle>
              <AlertDescription>
                {t(
                  "New visits are not counted. Ask your site developer to turn statistics on again.",
                  "Nowe wizyty nie są liczone. Aby włączyć statystyki, skontaktuj się z twórcą witryny.",
                )}
              </AlertDescription>
            </Alert>
          )}
          {data.storage.state !== "ok" && (
            <Alert
              variant={data.storage.state === "full" ? "destructive" : "default"}
              className={
                data.storage.state === "full" ? undefined : "border-warning/40 bg-warning/5"
              }
            >
              <DatabaseIcon aria-hidden="true" />
              <AlertTitle>
                {data.storage.state === "full"
                  ? t("Storage is full", "Brak miejsca na dane")
                  : t("Storage is almost full", "Kończy się miejsce na dane")}
              </AlertTitle>
              <AlertDescription>
                {t(
                  `Statistics use about ${used} of ${budget}. ${data.storage.state === "full" ? "New visits are not being counted. Ask your site developer to free up space." : "Ask your site developer to free up space before counting stops."}`,
                  `Statystyki zajmują około ${used} z ${budget}. ${data.storage.state === "full" ? "Nowe wizyty nie są liczone. Poproś twórcę witryny o zwolnienie miejsca." : "Poproś twórcę witryny o zwolnienie miejsca, zanim liczenie się zatrzyma."}`,
                )}
              </AlertDescription>
            </Alert>
          )}
          {data.comparison?.status === "retention" && (
            <p className="text-sm text-muted-foreground">
              {t(
                "Comparison unavailable. The previous period extends beyond retained history.",
                "Porównanie niedostępne. Poprzedni okres wykracza poza zachowaną historię.",
              )}
            </p>
          )}
          {data.comparison?.status === "insufficient_history" && (
            <p className="text-sm text-muted-foreground">
              {t(
                "Comparison unavailable. There is not enough earlier data.",
                "Porównanie niedostępne. Brakuje wcześniejszych danych.",
              )}
            </p>
          )}
          {data.gaps.length > 0 && <GapAlert gaps={data.gaps} period="current" />}
          {previous && previous.gaps.length > 0 && (
            <GapAlert gaps={previous.gaps} period="previous" />
          )}
          {data.totals.views || data.gaps.length || previous ? (
            <TrafficChart
              key={data.range.from + data.range.to}
              days={data.days}
              totals={data.totals}
              gaps={data.gaps}
              comparison={data.comparison}
              range={data.range}
              today={data.today}
            />
          ) : data.enabled && data.storage.state !== "full" ? (
            <NoTraffic />
          ) : null}
          {(data.paths.total > 0 || view.filter || previous || view.comparePages) && (
            <PathsTable
              pageLabels={pageLabels}
              editPageHref={editPageHref}
              onExport={() => void run((signal) => downloadReport(view, signal, data, lang))}
              data={data}
              view={view}
              busy={busy}
              onChange={change}
            />
          )}
          <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
            <Badge variant="secondary" className="h-auto min-h-6 gap-1.5">
              <HistoryIcon data-icon="inline-start" aria-hidden="true" />
              {t(
                `${data.retentionDays}-day retention`,
                `Historia · ${data.retentionDays} ${data.retentionDays === 1 ? "dzień" : "dni"}`,
              )}
            </Badge>
            <HoverPopover>
              <PopoverTrigger
                openOnHover
                render={
                  <Badge
                    variant="secondary"
                    className="h-auto min-h-6 max-w-full cursor-pointer gap-1.5 whitespace-normal pointer-coarse:min-h-11"
                    render={<button type="button" />}
                  />
                }
              >
                <DatabaseIcon data-icon="inline-start" aria-hidden="true" />
                {t("Storage", "Miejsce")} ≈ {used} / {budget} · {usage}%
                <InfoIcon data-icon="inline-end" aria-hidden="true" />
              </PopoverTrigger>
              <PopoverContent side="top" className="max-w-(--available-width)">
                <PopoverTitle>
                  {t(`${allocated} allocated`, `Przydzielone miejsce · ${allocated}`)}
                </PopoverTitle>
                <PopoverDescription>
                  {t(
                    "This includes space the database can reuse once old statistics are deleted.",
                    "Ta wartość obejmuje miejsce, które baza danych wykorzysta ponownie po usunięciu starych statystyk.",
                  )}
                </PopoverDescription>
              </PopoverContent>
            </HoverPopover>
          </div>
        </WorkspaceContent>
      </WorkspacePane>
    </WorkspaceRoot>
  );
}

function GapAlert({ gaps, period }: { gaps: Report["gaps"]; period: "current" | "previous" }) {
  const t = useCopy();
  const { lang } = useAdminUI();
  const labels = {
    storage: t("Storage is full", "Brak miejsca na dane"),
    unavailable: t("Database unavailable or slow", "Baza danych niedostępna lub zbyt wolna"),
    overloaded: t("Some visits skipped during peak load", "Pominięto część wizyt w szczycie ruchu"),
  };
  return (
    <Alert className="border-warning/40 bg-warning/5">
      <CircleAlertIcon aria-hidden="true" className="text-warning" />
      <AlertTitle>
        {period === "previous"
          ? t("Incomplete counts in the previous period", "Niepełne dane w poprzednim okresie")
          : t("Incomplete counts in the selected period", "Niepełne dane w wybranym okresie")}
      </AlertTitle>
      <AlertDescription>
        {[...new Set(gaps.map((gap) => gap.reason))].map((reason) => {
          const dates = gaps
            .filter((gap) => gap.reason === reason)
            .map((gap) => formatDay(gap.day, lang, true));
          return (
            <div key={reason}>
              {labels[reason]} · {dates.slice(0, 5).join(", ")}
              {dates.length > 5 && (
                <details>
                  <summary className="cursor-pointer">
                    {t("More dates", "Więcej dat")} ({dates.length - 5})
                  </summary>
                  {dates.slice(5).join(", ")}
                </details>
              )}
            </div>
          );
        })}
      </AlertDescription>
    </Alert>
  );
}

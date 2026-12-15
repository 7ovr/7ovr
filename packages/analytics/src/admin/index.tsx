"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlertIcon, DatabaseIcon, PauseCircleIcon, RefreshCwIcon } from "lucide-react";
import type { AdminBrand } from "@7ovr/ui/brand";
import { maxPasswordLength } from "@7ovr/core/limits";
import { AdminProvider, useAdminPreferences, useAdminUI } from "@7ovr/ui/provider";
import { WorkspaceRoot } from "@7ovr/ui/shell";
import { Button } from "@7ovr/ui/button";
import { SignIn, AccountMenu } from "@7ovr/ui/account";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@7ovr/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@7ovr/ui/alert";
import { Spinner } from "@7ovr/ui/spinner";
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
  initial,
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
import { TrafficChart } from "@/admin/chart";
import { PathsTable } from "@/admin/paths-table";
import { RangeFilter } from "@/admin/range-filter";
import { AnalyticsLink } from "@/admin/navigation";
import { formatBytes, formatDay, formatNumber, useCopy } from "@/admin/presentation";

export { AnalyticsLink } from "@/admin/navigation";

export interface AdminProps {
  basePath?: WorkspaceBase;
  brand?: AdminBrand;
  navigation?: ReactNode;
  defaultLanguage?: "en" | "pl";
}

export function Admin({ defaultLanguage = "en", ...props }: AdminProps = {}) {
  const { language, changeLanguage, themeKey } = useAdminPreferences("analytics", defaultLanguage);
  return (
    <AdminProvider lang={language} storageKey={themeKey}>
      <Dashboard {...props} changeInterfaceLanguage={changeLanguage} />
    </AdminProvider>
  );
}

function Dashboard({
  basePath,
  brand,
  navigation,
  changeInterfaceLanguage,
}: AdminProps & { changeInterfaceLanguage: (next: "en" | "pl") => void }) {
  const t = useCopy();
  const { lang } = useAdminUI();
  const [mode, setMode] = useState<AuthMode>("analytics");
  const [view, setView] = useState<View>(initial);
  const [loaded, setLoaded] = useState<View>();
  const [data, setData] = useState<Report>();
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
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
    setError("");
    try {
      await task(controller.signal);
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason instanceof RequestError && reason.status === 401) {
        if (!login) setMode(reason.auth);
        if (login) setError(t("Incorrect password.", "Nieprawidłowe hasło."));
        setLogin(true);
        setData(undefined);
      } else if (reason instanceof RequestError && reason.status === 429)
        setError(
          t(
            "Too many requests. Try again in a minute.",
            "Zbyt wiele żądań. Spróbuj ponownie za minutę.",
          ),
        );
      else
        setError(
          t(
            "Could not load the statistics. Try again.",
            "Nie udało się wczytać statystyk. Spróbuj ponownie.",
          ),
        );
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
    setLogin(false);
  }
  async function restore(signal: AbortSignal) {
    await load(readLocation(new URL(window.location.href)), true, signal, true);
  }
  const latest = useRef({ run, restore });
  useEffect(() => {
    latest.current = { run, restore };
  });
  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) void latest.current.run(latest.current.restore);
    });
    function onPop() {
      void latest.current.run(latest.current.restore, true);
    }
    function onReturn(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("popstate", onPop);
    window.addEventListener("pageshow", onReturn);
    return () => {
      mounted = false;
      active.current?.abort();
      active.current = undefined;
      pending.current = false;
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("pageshow", onReturn);
    };
  }, []);

  const title = t("Analytics", "Statystyki");
  useWorkspaceTitle(login ? t("Sign in", "Zaloguj się") : data ? title : null, brand);
  if (login)
    return (
      <SignIn
        brand={brand}
        passwordId="analytics-password"
        maxLength={maxPasswordLength}
        error={error}
        busy={busy}
        changeInterfaceLanguage={changeInterfaceLanguage}
        onSubmit={(password) =>
          void run(async (signal) => {
            await signIn(mode, password);
            await restore(signal);
          })
        }
      />
    );
  if (!data)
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
  const change = (next: View) => void run((signal) => load(next, false, signal));
  const gapDays = new Set(data.gaps.map((gap) => gap.day));
  const reasons = new Set(data.gaps.map((gap) => gap.reason));
  const usage = Math.min(100, Math.round((data.storage.bytes / data.storage.budgetBytes) * 100));
  const rangeLabel =
    data.range.from === data.range.to
      ? formatDay(data.range.from, lang, true)
      : formatDay(data.range.from, lang, true) + " / " + formatDay(data.range.to, lang, true);
  const used = formatBytes(data.storage.bytes, lang);
  const budget = formatBytes(data.storage.budgetBytes, lang);
  const allocated = formatBytes(data.storage.allocatedBytes, lang);
  return (
    <WorkspaceRoot
      sidebar={
        <>
          <WorkspaceBrand brand={brand} />
          {navigation}
          <AnalyticsLink current {...(basePath && { basePath })} />
        </>
      }
    >
      <WorkspacePane ref={pane} tabIndex={-1} aria-busy={busy} aria-label={title}>
        <WorkspaceHeader>
          <span className="truncate font-medium text-foreground">{title}</span>
          <AccountMenu
            changeInterfaceLanguage={changeInterfaceLanguage}
            busy={busy}
            onSignOut={() =>
              void run(async () => {
                await signOut(mode);
                navigate(initial, true);
                setData(undefined);
                setLogin(true);
              })
            }
          />
        </WorkspaceHeader>
        {error && (
          <WorkspaceError
            message={error}
            dismiss={t("Dismiss", "Zamknij")}
            onDismiss={() => setError("")}
          />
        )}
        <WorkspaceContent>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="text-document-title">{title}</h1>
              <p className="text-sm text-muted-foreground">{rangeLabel + " / " + data.timeZone}</p>
              {data.range.clamped && (
                <p className="text-sm text-muted-foreground">
                  {t(
                    `History starts on ${formatDay(data.retainedFrom, lang, true)}. Older days were removed after ${data.retentionDays} days.`,
                    `Historia zaczyna się ${formatDay(data.retainedFrom, lang, true)}. Starsze dni usunięto po ${data.retentionDays} dniach.`,
                  )}
                </p>
              )}
            </div>
            <div className="flex min-w-0 flex-wrap items-end gap-2 max-sm:w-full">
              <RangeFilter
                key={loaded ? JSON.stringify([loaded.range, loaded.from, loaded.to]) : "initial"}
                view={view}
                data={data}
                busy={busy}
                onChange={change}
              />
              <Button
                variant="secondary"
                size="icon"
                className="size-9 max-md:size-11"
                aria-label={t("Refresh", "Odśwież")}
                title={t("Refresh", "Odśwież")}
                disabled={busy}
                onClick={() => void run((signal) => load(view, true, signal, true))}
              >
                {busy ? <Spinner /> : <RefreshCwIcon aria-hidden="true" />}
              </Button>
            </div>
          </div>
          {!data.enabled && (
            <Alert className="border-warning/40 bg-warning/5">
              <PauseCircleIcon aria-hidden="true" className="text-warning" />
              <AlertTitle>
                {t("Collection is turned off", "Zbieranie danych jest wyłączone")}
              </AlertTitle>
              <AlertDescription>
                {t(
                  "ANALYTICS_ENABLED is false, so new visits are not counted.",
                  "ANALYTICS_ENABLED ma wartość false, więc nowe wizyty nie są liczone.",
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
                  ? t("Storage budget reached", "Osiągnięto limit miejsca")
                  : t("Storage is almost full", "Kończy się miejsce na dane")}
              </AlertTitle>
              <AlertDescription>
                {t(
                  `Statistics use about ${used} of ${budget}, with ${allocated} allocated in the database. ${data.storage.state === "full" ? "New visits are paused until you prune old history or raise the budget." : "Prune old history or raise the budget before collection pauses."}`,
                  `Statystyki zajmują około ${used} z ${budget}, a w bazie przydzielono ${allocated}. ${data.storage.state === "full" ? "Nowe wizyty są wstrzymane, dopóki nie usuniesz starej historii lub nie zwiększysz limitu." : "Usuń starą historię lub zwiększ limit, zanim zbieranie zostanie wstrzymane."}`,
                )}
              </AlertDescription>
            </Alert>
          )}
          {gapDays.size > 0 && (
            <Alert className="border-warning/40 bg-warning/5">
              <CircleAlertIcon aria-hidden="true" className="text-warning" />
              <AlertTitle>
                {t(
                  `Incomplete counts on ${gapDays.size} ${gapDays.size === 1 ? "day" : "days"}`,
                  `Niepełne dane z ${gapDays.size} ${gapDays.size === 1 ? "dnia" : "dni"}`,
                )}
              </AlertTitle>
              <AlertDescription>
                {[
                  reasons.has("storage") &&
                    t(
                      "Collection paused at the storage budget.",
                      "Zbieranie wstrzymano po osiągnięciu limitu miejsca.",
                    ),
                  reasons.has("unavailable") &&
                    t(
                      "The database was unavailable or slow.",
                      "Baza danych była niedostępna lub zbyt wolna.",
                    ),
                  reasons.has("overloaded") &&
                    t(
                      "Some visits arrived during peak load and were skipped.",
                      "Część wizyt w szczycie ruchu została pominięta.",
                    ),
                ]
                  .filter(Boolean)
                  .join(" ")}{" "}
                {[...gapDays]
                  .slice(0, 10)
                  .map((day) => formatDay(day, lang, true))
                  .join(", ") + (gapDays.size > 10 ? "…" : "")}
              </AlertDescription>
            </Alert>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(
              [
                [
                  "visitors",
                  t("Unique visitors", "Unikalni odwiedzający"),
                  t(
                    "Consenting browsers counted once in this range.",
                    "Przeglądarki ze zgodą liczone raz w tym okresie.",
                  ),
                ],
                [
                  "views",
                  t("Page views", "Wyświetlenia stron"),
                  t(
                    "Approved public pages viewed with consent.",
                    "Wyświetlenia zatwierdzonych stron publicznych ze zgodą.",
                  ),
                ],
              ] as const
            ).map(([key, label, description]) => (
              <Card key={key} className="border bg-card p-4">
                <CardHeader className="gap-1">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    {label}
                  </CardTitle>
                  <CardDescription className="sr-only">{description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-semibold tabular-nums">
                    {formatNumber(data.totals[key], lang)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground" aria-hidden="true">
                    {description}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
          <Card className="border bg-card p-4">
            <TrafficChart key={data.range.from + data.range.to} days={data.days} />
          </Card>
          <PathsTable data={data} view={view} busy={busy} onChange={change} />
          <p className="text-xs text-muted-foreground">
            {t(
              `Days follow the ${data.timeZone} time zone. History is kept for ${data.retentionDays} days. Storage: about ${used} of ${budget} (${usage}%), ${allocated} allocated.`,
              `Dni liczone są w strefie ${data.timeZone}. Historia jest przechowywana przez ${data.retentionDays} dni. Miejsce: około ${used} z ${budget} (${usage}%), przydzielono ${allocated}.`,
            )}
          </p>
        </WorkspaceContent>
      </WorkspacePane>
    </WorkspaceRoot>
  );
}

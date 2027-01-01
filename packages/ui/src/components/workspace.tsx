"use client";
import { AdminRoot } from "@/components/shell";
import { useAdminUI } from "@/components/provider";
import { Spinner } from "@/components/spinner";
import { StatePanel } from "@/components/state-panel";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/breadcrumb";
import { cn } from "cn";
import {
  Fragment,
  useContext,
  useEffect,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import { CircleAlertIcon, XIcon, type LucideIcon } from "lucide-react";
import { Brand, type AdminBrand } from "@/components/brand";
import { Alert, AlertAction, AlertTitle } from "@/components/alert";
import { Button } from "@/components/button";
import { NavigationSheet } from "@/components/sheet";
import { usePanelRouter } from "@/components/panel-router";

import { MobileNavigation } from "@/components/shell";

// Remove old shared searches before a signed-out workspace starts loading.
export function useSearchPrivacy(searchInUrl: boolean) {
  useEffect(() => {
    if (searchInUrl) return;
    function scrub() {
      const url = new URL(window.location.href);
      if (!url.searchParams.has("q")) return;
      url.searchParams.delete("q");
      window.history.replaceState(window.history.state, "", url);
    }
    scrub();
    window.addEventListener("popstate", scrub);
    return () => window.removeEventListener("popstate", scrub);
  }, [searchInUrl]);
}

export function useWorkspaceTitle(title: string | null, brand: AdminBrand | undefined) {
  useEffect(() => {
    if (!title) return;
    const original = document.title;
    document.title = title + " - " + (brand?.name ?? "7Ovr");
    return () => {
      document.title = original;
    };
  }, [brand?.name, title]);
}

export function WorkspaceBrand({ brand }: { brand: AdminBrand | undefined }) {
  return (
    <div data-slot="workspace-brand" className="flex min-w-0 max-w-full items-center gap-2 px-2">
      <span aria-hidden="true" className="shrink-0">
        <Brand brand={brand} />
      </span>
      <span className="truncate font-medium">{brand?.name ?? "7Ovr"}</span>
    </div>
  );
}
export function WorkspacePane({ className, ...props }: ComponentProps<"section">) {
  return (
    <section
      tabIndex={-1}
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-y-auto bg-background focus:outline-none md:mt-2 md:border-t md:border-l",
        className,
      )}
      {...props}
    />
  );
}

export function WorkspaceHeader({ children }: { children: ReactNode }) {
  const navigation = useContext(MobileNavigation);
  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-1.5 border-b bg-background px-2 text-muted-foreground select-none md:px-4">
      {navigation && <NavigationSheet>{navigation}</NavigationSheet>}
      {children}
    </header>
  );
}
export function WorkspaceError({
  message,
  dismiss,
  onDismiss,
}: {
  message: string;
  dismiss: string;
  onDismiss: () => void;
}) {
  return (
    <div className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))] z-40 ml-auto max-w-md shadow-lg">
      <Alert
        variant="destructive"
        className="max-h-[45dvh] min-h-14 items-center overflow-y-auto overscroll-contain border-destructive/35 bg-[color-mix(in_srgb,var(--destructive)_8%,var(--popover))] pl-4 has-data-[slot=alert-action]:pr-14"
      >
        <CircleAlertIcon className="size-4" aria-hidden="true" />
        <AlertTitle className="row-span-2 min-w-0 text-pretty wrap-anywhere">{message}</AlertTitle>
        <AlertAction className="top-1/2 right-1.5 -translate-y-1/2">
          <Button size="icon" variant="ghost" aria-label={dismiss} onClick={onDismiss}>
            <XIcon aria-hidden="true" />
          </Button>
        </AlertAction>
      </Alert>
    </div>
  );
}
export function WorkspaceContent({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full min-w-0 flex-col gap-4 px-4 pt-4 pb-6 md:px-8 md:py-8 max-w-6xl">
      {children}
    </div>
  );
}
export function WorkspaceNavigation<K extends string>({
  label,
  groups,
  current,
  busy,
  onSelect,
}: {
  label: string;
  groups: {
    key: K;
    label: string;
    icon: LucideIcon;
    href: string;
    trailing?: ReactNode;
  }[];
  current?: K;
  busy?: boolean;
  onSelect?: (key: K) => void;
}) {
  const router = usePanelRouter();
  const prefetch = !onSelect && router?.prefetch;
  const links = groups.map(({ href }) => href).join("\n");
  useEffect(() => {
    if (prefetch) for (const href of links.split("\n")) prefetch(href);
  }, [prefetch, links]);
  function select(event: MouseEvent, key: K, href: string) {
    const open = onSelect ? () => onSelect(key) : router && (() => router.open(href));
    if (
      !open ||
      busy ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    open();
  }
  return (
    <nav aria-label={label} className="ovr-collections-nav flex min-w-0 flex-col gap-1">
      <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{label}</p>
      {groups.map(({ key, icon: Icon, label, href, trailing }) => (
        <a
          key={key}
          href={busy ? undefined : href}
          aria-disabled={busy || undefined}
          aria-current={key === current ? "page" : undefined}
          data-active={(router?.target ? href === router.target : key === current) || undefined}
          className="flex min-h-11 w-full items-center md:min-h-8 gap-2.5 border-l-2 border-transparent px-2.5 text-sm font-medium text-muted-foreground select-none hover:bg-foreground/5 hover:text-foreground focus-visible:-outline-offset-3 focus-visible:outline-2 focus-visible:outline-ring aria-disabled:opacity-50 data-active:border-l-foreground data-active:bg-foreground/10 data-active:font-semibold data-active:text-foreground data-active:hover:bg-foreground/15"
          onClick={(event) => select(event, key, href)}
        >
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          {label}
          {trailing && <span className="ml-auto flex items-center">{trailing}</span>}
        </a>
      ))}
    </nav>
  );
}

export function WorkspaceStatus({
  brand,
  description,
  error,
  onRetry,
  className,
}: {
  brand: AdminBrand | undefined;
  description: string;
  error: string;
  onRetry: () => void;
  className?: string;
}) {
  const pl = useAdminUI().lang === "pl";
  return (
    <AdminRoot
      className={cn(
        "flex min-h-dvh flex-col items-center justify-center gap-4 bg-background p-6 font-sans text-foreground antialiased",
        className,
      )}
    >
      <StatePanel
        role={error ? "alert" : "status"}
        media={<Brand brand={brand} />}
        title={
          error
            ? pl
              ? "Nie udało się wczytać panelu"
              : "Could not load your workspace"
            : pl
              ? "Wczytywanie panelu"
              : "Loading workspace"
        }
        description={error || description}
      >
        {error ? (
          <Button onClick={onRetry}>{pl ? "Spróbuj ponownie" : "Retry"}</Button>
        ) : (
          <Spinner aria-hidden="true" />
        )}
      </StatePanel>
    </AdminRoot>
  );
}

export function WorkspaceBreadcrumbs({
  label,
  parents,
  current,
  disabled,
}: {
  label: string;
  parents: readonly { label: ReactNode; onClick: () => void }[];
  current: ReactNode;
  disabled: boolean;
}) {
  return (
    <Breadcrumb aria-label={label} className="min-w-0 overflow-hidden">
      <BreadcrumbList className="flex-nowrap">
        {parents.map((parent, index) => {
          const visibility = index < parents.length - 1 ? "max-sm:hidden" : undefined;
          return (
            <Fragment key={index}>
              <BreadcrumbItem className={visibility}>
                <BreadcrumbLink
                  render={<button type="button" disabled={disabled} />}
                  onClick={parent.onClick}
                >
                  {parent.label}
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className={visibility} />
            </Fragment>
          );
        })}
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="truncate">{current}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}

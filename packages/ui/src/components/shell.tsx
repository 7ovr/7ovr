"use client";

import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from "react";
import { NavigationSheet } from "@/components/sheet";
import { cn } from "cn";
import { useSessionActive } from "@/components/session-boundary";
import { SessionMask, useAdminUI } from "@/components/provider";

export function AdminRoot({ className, ...props }: ComponentProps<"main">) {
  const { theme, lang } = useAdminUI();
  const masked = useContext(SessionMask);
  return (
    <main
      {...props}
      className={cn("ovr-root", masked && "ovr-masked", className)}
      data-ovr-theme={theme}
      lang={lang}
    />
  );
}
export const MobileNavigation = createContext<ReactNode>(null);

const mobileQuery = "(width < 48rem)";
function subscribeToWidth(notify: () => void) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

function useMobile() {
  return useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(mobileQuery).matches,
    () => false,
  );
}

export function WorkspaceRoot({
  className,
  sidebar,
  loading = false,
  children,
  ...props
}: ComponentProps<"main"> & {
  sidebar?: ReactNode;
  loading?: boolean;
}) {
  useSessionActive(!props.hidden && !loading);
  const mobile = useMobile();
  return (
    <AdminRoot
      {...props}
      className={cn(
        "ovr-workspace grid h-dvh grid-rows-[minmax(0,1fr)] overflow-hidden bg-background font-sans text-sm text-foreground antialiased md:grid-cols-[248px_minmax(0,1fr)] md:bg-muted max-md:has-[>aside]:grid-rows-[auto_minmax(0,1fr)]",
        className,
      )}
    >
      {sidebar && !mobile && <WorkspaceSidebar>{sidebar}</WorkspaceSidebar>}
      <MobileNavigation.Provider value={mobile && !props.hidden ? sidebar : null}>
        {children}
      </MobileNavigation.Provider>
    </AdminRoot>
  );
}
export function WorkspaceSidebar({ className, children, ...props }: ComponentProps<"aside">) {
  const mobile = useMobile();
  return (
    <aside
      {...props}
      className={cn(
        "flex min-w-0 flex-col gap-6 overflow-y-auto px-3 py-5 max-md:items-start max-md:border-b max-md:px-2 max-md:py-0.5",
        className,
      )}
    >
      {mobile ? <NavigationSheet>{children}</NavigationSheet> : children}
    </aside>
  );
}

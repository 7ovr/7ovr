"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
  type RefObject,
} from "react";
import { workspacePath, type WorkspaceBase } from "@/components/workspace-path";

export interface AdminRouter {
  push: (href: string) => void;
  prefetch?: (href: string) => void;
}

type LeaveGuard = (leave: () => void) => void;
type HistoryGuard = (event: PopStateEvent) => void;

interface PanelRouter {
  confirmed: RefObject<boolean>;
  destination: RefObject<string | null>;
  guard: RefObject<LeaveGuard | null>;
  historyGuard: RefObject<HistoryGuard | null>;
  memory: RefObject<Map<string, unknown>>;
  target: string | undefined;
  open: (href: string) => void;
  prefetch: (href: string) => void;
}

// Chrome runs window listeners in registration order, so ours must precede the site router's.
export const earlyHistoryScript =
  'window.ovrPop=null;addEventListener("popstate",e=>window.ovrPop?.(e),true);';

const PanelRouterContext = createContext<PanelRouter | null>(null);
export const usePanelRouter = () => useContext(PanelRouterContext);

export function PanelRouterProvider({
  router,
  children,
}: {
  router: AdminRouter | undefined;
  children: ReactNode;
}) {
  const confirmed = useRef(false);
  const destination = useRef<string | null>(null);
  const guard = useRef<LeaveGuard | null>(null);
  const historyGuard = useRef<HistoryGuard | null>(null);
  const memory = useRef(new Map<string, unknown>());
  const [target, setTarget] = useState<string>();
  const [pending, startTransition] = useTransition();
  const shown = pending ? target : undefined;
  const value = useMemo(() => {
    if (!router) return null;
    return {
      confirmed,
      destination,
      guard,
      historyGuard,
      memory,
      target: shown,
      open(href: string) {
        const leave = () => {
          destination.current = href;
          setTarget(href);
          startTransition(() => router.push(href));
        };
        if (guard.current) guard.current(leave);
        else leave();
      },
      prefetch: (href: string) => router.prefetch?.(href),
    };
  }, [router, shown]);
  useLayoutEffect(() => {
    const onPop = (event: PopStateEvent) => {
      destination.current = null;
      historyGuard.current?.(event);
    };
    const page = window as Window & { ovrPop?: HistoryGuard | null };
    if ("ovrPop" in page) {
      page.ovrPop = onPop;
      return () => {
        page.ovrPop = null;
      };
    }
    window.addEventListener("popstate", onPop, true);
    return () => window.removeEventListener("popstate", onPop, true);
  }, []);
  return <PanelRouterContext.Provider value={value}>{children}</PanelRouterContext.Provider>;
}

export function usePanelStart() {
  const router = usePanelRouter();
  const locate = () =>
    router?.confirmed.current
      ? new URL(router.destination.current ?? "", window.location.href).href
      : undefined;
  const [start, setStart] = useState(locate);
  useLayoutEffect(() => setStart(locate()), []);
  return useMemo(() => (start ? new URL(start) : undefined), [start]);
}

export function useLeaveGuard(guard: LeaveGuard, historyGuard: HistoryGuard) {
  const router = usePanelRouter();
  const links = router?.guard;
  const history = router?.historyGuard;
  useLayoutEffect(() => {
    if (!links || !history) return;
    links.current = guard;
    history.current = historyGuard;
    return () => {
      links.current = null;
      history.current = null;
    };
  }, [links, history, guard, historyGuard]);
}

const trimmed = (path: string) => path.replace(/(?<=.)\/+$/, "");

export function usePanelPaths(basePath: WorkspaceBase | undefined, sections: readonly string[]) {
  const home = useRef<string | null>(null);
  useEffect(() => {
    home.current ??= trimmed(window.location.pathname);
  }, []);
  const paths = basePath ? sections.map((section) => workspacePath(basePath, section)) : [];
  const key = paths.join("\n");
  return useCallback(() => {
    const path = trimmed(window.location.pathname);
    return path === home.current || key.split("\n").includes(path);
  }, [key]);
}

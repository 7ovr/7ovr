"use client";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogTitle,
} from "@/components/alert-dialog";
import { clearRecovery, hasSignOutStorage, onSignOut } from "@/components/cms-session";
import { SessionMask, useAdminUI, type AdminNamespace } from "@/components/provider";

const SessionExpiry = createContext<{ current: (() => void) | undefined } | null>(null);
export function useSessionExpiry(handler: (() => void) | undefined) {
  const expiry = useContext(SessionExpiry);
  useLayoutEffect(() => {
    if (!expiry) return;
    expiry.current = handler;
    return () => {
      expiry.current = undefined;
    };
  }, [expiry, handler]);
}

const SessionSignal = createContext<AbortSignal | undefined>(undefined);
const SessionActive = createContext<((active: boolean) => void) | undefined>(undefined);
export const useSessionSignal = () => useContext(SessionSignal);

export function useSessionActive(active: boolean) {
  const setActive = useContext(SessionActive);
  useLayoutEffect(() => {
    setActive?.(active);
    return () => setActive?.(false);
  }, [active, setActive]);
}

export function SessionBoundary({
  owner,
  children,
}: {
  owner: AdminNamespace | undefined;
  children: ReactNode;
}) {
  const { lang } = useAdminUI();
  const [session, setSession] = useState(() => ({ id: 0, controller: new AbortController() }));
  const expiry = useRef<(() => void) | undefined>(undefined);
  const [signedIn, setSignedIn] = useState(false);
  const [check, setCheck] = useState<"idle" | "pending" | "failed">("idle");
  const checkDialog = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (check === "pending") checkDialog.current?.focus({ preventScroll: true });
    if (check !== "idle") return;
    const target = previousFocus.current;
    previousFocus.current = null;
    if (signedIn && target?.isConnected) target.focus({ preventScroll: true });
  }, [check, signedIn]);
  const handlers = useRef<{
    owner: AdminNamespace | undefined;
    reset: () => void;
    verify: () => Promise<boolean>;
  } | null>(null);
  useLayoutEffect(() => {
    let active = true;
    let pending: AbortController | undefined;
    let previous: string | undefined;
    const reset = () => {
      if (!active || session.controller.signal.aborted) return;
      session.controller.abort();
      pending?.abort();
      setCheck("idle");
      setSignedIn(false);
      setSession({ id: session.id + 1, controller: new AbortController() });
    };
    const verify = async () => {
      if (!owner || !signedIn || !active || session.controller.signal.aborted) return false;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.closest(".ovr-workspace, .ovr-portal")) {
        previousFocus.current ??= focused;
      }
      setCheck("pending");
      try {
        const response = await fetch("/api/" + owner + "/auth/get-session", {
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (response.status !== 401 && !response.ok) throw new Error("Session check unavailable");
        const id = response.ok ? (await response.json())?.session?.id : null;
        if (!active || controller.signal.aborted || session.controller.signal.aborted) return false;
        if (!id || (previous && previous !== id)) {
          if (owner === "cms") clearRecovery();
          if (owner === "cms" && expiry.current && hasSignOutStorage(owner)) {
            setCheck("idle");
            expiry.current();
          } else reset();
          return false;
        }
        previous = id;
        setCheck("idle");
        return true;
      } catch {
        if (active && !controller.signal.aborted && !session.controller.signal.aborted)
          setCheck("failed");
        return false;
      } finally {
        if (pending === controller) pending = undefined;
      }
    };
    handlers.current = { owner, reset, verify };
    if (!signedIn) setCheck("idle");
    else if (owner) void verify();
    return () => {
      active = false;
      pending?.abort();
      handlers.current = null;
    };
  }, [session, owner, signedIn]);
  useLayoutEffect(() => {
    const owners: AdminNamespace[] = ["cms", "crm", "analytics"];
    const stops = owners.map((name) =>
      onSignOut(
        name,
        () => {
          const current = handlers.current;
          if (!current || (current.owner && current.owner !== name)) return;
          if (name === "cms") clearRecovery();
          current.reset();
        },
        async () => handlers.current?.owner === name && handlers.current.verify(),
      ),
    );
    const pageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      if (handlers.current?.owner === "cms") clearRecovery();
      handlers.current?.reset();
    };
    window.addEventListener("pageshow", pageShow);
    return () => {
      window.removeEventListener("pageshow", pageShow);
      for (const stop of stops) stop();
    };
  }, []);
  return (
    <>
      <SessionActive.Provider value={setSignedIn}>
        <SessionMask.Provider value={check !== "idle"}>
          <SessionSignal.Provider key={session.id} value={session.controller.signal}>
            <SessionExpiry.Provider value={expiry}>{children}</SessionExpiry.Provider>
          </SessionSignal.Provider>
        </SessionMask.Provider>
      </SessionActive.Provider>
      {check !== "idle" && (
        <AlertDialog open>
          <AlertDialogContent ref={checkDialog} finalFocus={false}>
            <AlertDialogTitle aria-live="polite">
              {check === "pending"
                ? lang === "pl"
                  ? "Sprawdzanie sesji…"
                  : "Checking your session…"
                : lang === "pl"
                  ? "Nie udało się sprawdzić sesji."
                  : "Could not check your session."}
            </AlertDialogTitle>
            {check === "failed" && (
              <AlertDialogAction autoFocus onClick={() => void handlers.current?.verify()}>
                {lang === "pl" ? "Spróbuj ponownie" : "Retry"}
              </AlertDialogAction>
            )}
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}

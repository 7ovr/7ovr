"use client";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import { cn } from "cn";
import { AlertDialog, AlertDialogPortal } from "@/components/alert-dialog";
import { Brand, type AdminBrand } from "@/components/brand";
import { Button } from "@/components/button";
import { clearRecovery, hasSignOutStorage, onSignOut } from "@/components/cms-session";
import { usePanelRouter } from "@/components/panel-router";
import { SessionMask, useAdminUI, type AdminNamespace } from "@/components/provider";
import { Spinner } from "@/components/spinner";
import { StatePanel } from "@/components/state-panel";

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
const SessionVeil = createContext(false);
export const useSessionVeil = () => useContext(SessionVeil);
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
  brand,
  children,
}: {
  owner: AdminNamespace | undefined;
  brand?: AdminBrand | undefined;
  children: ReactNode;
}) {
  const pl = useAdminUI().lang === "pl";
  const panels = usePanelRouter();
  const confirmed = panels?.confirmed;
  const memory = panels?.memory;
  const [session, setSession] = useState(() => ({
    id: 0,
    controller: new AbortController(),
    veiled: !!confirmed?.current,
  }));
  const expiry = useRef<(() => void) | undefined>(undefined);
  const [signedIn, setSignedIn] = useState(false);
  const [check, setCheck] = useState<"idle" | "quiet" | "pending" | "failed">("idle");
  const [returning, setReturning] = useState(false);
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
    let quiet = session.veiled;
    const reset = () => {
      if (!active || session.controller.signal.aborted) return;
      session.controller.abort();
      pending?.abort();
      setCheck("idle");
      setSignedIn(false);
      if (confirmed) confirmed.current = false;
      memory?.current.clear();
      setSession({ id: session.id + 1, controller: new AbortController(), veiled: false });
    };
    const verify = async () => {
      if (!owner || !signedIn || !active || session.controller.signal.aborted) return false;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      const focused = document.activeElement;
      if (
        !quiet &&
        focused instanceof HTMLElement &&
        focused.closest(".ovr-workspace, .ovr-portal")
      ) {
        previousFocus.current ??= focused;
      }
      setReturning(previous !== undefined);
      setCheck(quiet ? "quiet" : "pending");
      quiet = false;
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
        if (confirmed) confirmed.current = true;
        setSession((current) => (current.veiled ? { ...current, veiled: false } : current));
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
  }, [session.id, session.controller, owner, signedIn, confirmed, memory]);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (mounted.current) return;
        session.controller.abort();
        setCheck("idle");
        setSignedIn(false);
        setSession({
          id: session.id + 1,
          controller: new AbortController(),
          veiled: !!confirmed?.current,
        });
      });
    };
  }, [session.id, session.controller, confirmed]);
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
  const switched = useRef(false);
  useEffect(() => {
    if (session.veiled) switched.current = true;
    else if (switched.current) {
      switched.current = false;
      if (document.activeElement === document.body)
        Array.from(document.querySelectorAll<HTMLElement>(".ovr-workspace > section"))
          .find((pane) => pane.checkVisibility())
          ?.focus({ preventScroll: true });
    }
  }, [session.veiled]);
  const open = check === "pending" || check === "failed";
  return (
    <>
      <SessionActive.Provider value={setSignedIn}>
        <SessionMask.Provider value={open}>
          <SessionSignal.Provider key={session.id} value={session.controller.signal}>
            <SessionExpiry.Provider value={expiry}>
              <SessionVeil.Provider value={session.veiled}>{children}</SessionVeil.Provider>
            </SessionExpiry.Provider>
          </SessionSignal.Provider>
        </SessionMask.Provider>
      </SessionActive.Provider>
      {open && (
        <AlertDialog open>
          <AlertDialogPortal>
            <AlertDialogPrimitive.Popup
              ref={checkDialog}
              finalFocus={false}
              className="fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-background font-sans text-foreground antialiased outline-none"
            >
              <div
                className={cn(
                  "m-auto max-w-full p-6",
                  returning && "transition-opacity delay-300 duration-200 starting:opacity-0",
                )}
              >
                <StatePanel
                  role={check === "failed" ? "alert" : "status"}
                  media={<Brand brand={brand} />}
                  title={
                    <AlertDialogPrimitive.Title>
                      {check === "pending"
                        ? pl
                          ? "Sprawdzanie sesji…"
                          : "Checking your session…"
                        : pl
                          ? "Nie udało się sprawdzić sesji."
                          : "Could not check your session."}
                    </AlertDialogPrimitive.Title>
                  }
                  description={
                    <AlertDialogPrimitive.Description>
                      {check === "pending"
                        ? pl
                          ? "Upewniamy się, że nadal masz dostęp do panelu. To potrwa tylko chwilę."
                          : "Making sure you still have access to your workspace. This takes only a moment."
                        : pl
                          ? "Sprawdź połączenie i spróbuj ponownie."
                          : "Check your connection and try again."}
                    </AlertDialogPrimitive.Description>
                  }
                >
                  {check === "failed" ? (
                    <Button autoFocus onClick={() => void handlers.current?.verify()}>
                      {pl ? "Spróbuj ponownie" : "Retry"}
                    </Button>
                  ) : (
                    <Spinner aria-hidden="true" />
                  )}
                </StatePanel>
              </div>
            </AlertDialogPrimitive.Popup>
          </AlertDialogPortal>
        </AlertDialog>
      )}
    </>
  );
}

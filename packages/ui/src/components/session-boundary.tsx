"use client";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { clearRecovery, hasSignOutStorage, onSignOut } from "@/components/cms-session";
import { SessionMask, useAdminUI, type AdminNamespace } from "@/components/provider";
import { Button } from "@/components/button";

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
  const { lang, theme } = useAdminUI();
  const [session, setSession] = useState(() => ({ id: 0, controller: new AbortController() }));
  const [signedIn, setSignedIn] = useState(false);
  const [check, setCheck] = useState<"idle" | "pending" | "failed">("idle");
  const handlers = useRef<{
    owner: AdminNamespace | undefined;
    reset: () => void;
    verify: () => Promise<boolean>;
  } | null>(null);
  useLayoutEffect(() => {
    let active = true;
    let checking = false;
    let previous: string | undefined;
    const reset = () => {
      if (!active || session.controller.signal.aborted) return;
      session.controller.abort();
      setCheck("idle");
      setSignedIn(false);
      setSession({ id: session.id + 1, controller: new AbortController() });
    };
    const verify = async () => {
      if (!owner || !signedIn || checking || !active || session.controller.signal.aborted)
        return false;
      checking = true;
      setCheck("pending");
      try {
        const response = await fetch("/api/" + owner + "/auth/get-session", {
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(8000),
        });
        if (response.status !== 401 && !response.ok) throw new Error("Session check unavailable");
        const id = response.ok ? (await response.json())?.session?.id : null;
        if (!active || session.controller.signal.aborted) return false;
        if (!id || (previous && previous !== id)) {
          if (owner === "cms") clearRecovery();
          reset();
          return false;
        }
        previous = id;
        setCheck("idle");
        return true;
      } catch {
        if (active && !session.controller.signal.aborted) setCheck("failed");
        return false;
      } finally {
        checking = false;
      }
    };
    handlers.current = { owner, reset, verify };
    if (!signedIn) setCheck("idle");
    else if (owner && !hasSignOutStorage(owner)) void verify();
    return () => {
      active = false;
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
            {children}
          </SessionSignal.Provider>
        </SessionMask.Provider>
      </SessionActive.Provider>
      {check !== "idle" && (
        <div
          lang={lang}
          data-ovr-theme={theme}
          className="ovr-root fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-background p-6 text-center text-foreground"
        >
          {check === "pending" ? (
            <p role="status">{lang === "pl" ? "Sprawdzanie sesji…" : "Checking your session…"}</p>
          ) : (
            <>
              <p role="alert">
                {lang === "pl" ? "Nie udało się sprawdzić sesji." : "Could not check your session."}
              </p>
              <Button onClick={() => void handlers.current?.verify()}>
                {lang === "pl" ? "Spróbuj ponownie" : "Retry"}
              </Button>
            </>
          )}
        </div>
      )}
    </>
  );
}

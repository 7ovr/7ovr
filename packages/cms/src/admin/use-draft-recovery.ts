import { useEffect, useState } from "react";
import { z } from "zod";
import { clearRecovery, recoverySlot } from "@7ovr/ui/cms-session";
import {
  openRecovery,
  recoverySession,
  sealRecovery,
  type RecoverySession,
  type RecoveryData,
} from "@/admin/recovery";
import { recoveryKeyTimeout, RequestError } from "@/admin/client";

const storedCopy = z.object({
  value: z.string().min(1),
  expiresAt: z.int().refine((value) => value > Date.now()),
});
type Copy = z.infer<typeof storedCopy>;
type State =
  | {
      kind:
        | "off"
        | "unavailable"
        | "unverified"
        | "revoked"
        | "rejected"
        | "reauthenticated"
        | "starting"
        | "enabling";
    }
  | { kind: "checking" | "retry"; marker: string; copy: Copy }
  | { kind: "active"; marker: string; session: RecoverySession; copy: Copy | null };

function scopeFor(document: string, marker: string) {
  return JSON.stringify([location.origin, location.pathname, document, marker]);
}

export function readRecovery(raw: string, marker: unknown, navigation?: string): State {
  if (navigation !== "reload" || typeof marker !== "string" || !marker)
    return { kind: "unverified" };
  try {
    return { kind: "checking", marker, copy: storedCopy.parse(JSON.parse(raw)) };
  } catch {
    return { kind: "rejected" };
  }
}

function keepNotice(previous: State): State {
  switch (previous.kind) {
    case "unverified":
    case "rejected":
    case "revoked":
    case "reauthenticated":
      return previous;
    default:
      return { kind: "off" };
  }
}

export function afterSessionLoss(previous: State): State {
  if ("copy" in previous && previous.copy) return { kind: "revoked" };
  if (previous.kind === "active" || previous.kind === "enabling")
    return { kind: "reauthenticated" };
  return keepNotice(previous);
}

function markEntry(marker: string) {
  if (history.state?.cmsRecovery !== marker)
    history.replaceState({ ...history.state, cmsRecovery: marker }, "");
}

export function useDraftRecovery(
  enabled: boolean,
  document: string,
  baseline: RecoveryData["baseline"],
  edits: RecoveryData["drafts"] | null,
  report: (error: unknown) => void,
) {
  const [state, setState] = useState<State>({ kind: enabled ? "starting" : "off" });
  const [staged, setStaged] = useState<{
    edits: typeof edits;
    baseline: typeof baseline;
    state: State;
  }>();
  const ready =
    !!staged &&
    enabled &&
    staged.edits === edits &&
    staged.baseline === baseline &&
    staged.state === state;

  useEffect(() => {
    if (!enabled) {
      setState(afterSessionLoss);
      return;
    }
    try {
      const raw = sessionStorage.getItem(recoverySlot);
      if (!raw) {
        setState(keepNotice);
        return;
      }
      const navigation = performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined;
      const next = readRecovery(raw, history.state?.cmsRecovery, navigation?.type);
      if (next.kind !== "checking") clearRecovery();
      setState(next);
    } catch {
      setState({ kind: "unavailable" });
    }
  }, [enabled, document]);

  useEffect(() => {
    if (!enabled || (state.kind !== "checking" && state.kind !== "enabling")) return;
    let active = true;
    const request = state;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), recoveryKeyTimeout);
    async function start() {
      const session = await recoverySession(controller.signal);
      if (!active) return;
      if (request.kind === "checking") {
        const { marker, copy } = request;
        const data = await openRecovery(session, scopeFor(document, marker), copy.value);
        if (!active) return;
        clearRecovery();
        if (!data || data.expiresAt !== copy.expiresAt) {
          setState({ kind: "rejected" });
          return;
        }
        setState({ kind: "active", session, marker, copy });
      } else {
        const marker = crypto.randomUUID();
        sessionStorage.setItem(recoverySlot, "");
        sessionStorage.removeItem(recoverySlot);
        markEntry(marker);
        setState({ kind: "active", session, marker, copy: null });
      }
    }
    void start()
      .finally(() => window.clearTimeout(timeout))
      .catch((error) => {
        if (!active) return;
        if (request.kind === "enabling" && error instanceof RequestError && error.status === 401) {
          report(error);
          return;
        }
        if (
          request.kind === "checking" &&
          error instanceof RequestError &&
          error.status !== 401 &&
          error.status !== 403
        ) {
          setState({ ...request, kind: "retry" });
          return;
        }
        clearRecovery();
        setState({ kind: request.kind === "checking" ? "rejected" : "unavailable" });
      });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [enabled, document, state]);

  useEffect(() => {
    if (!enabled || (state.kind !== "checking" && state.kind !== "retry")) return;
    const timer = window.setTimeout(
      () => {
        clearRecovery();
        setState({ kind: "rejected" });
      },
      Math.max(0, state.copy.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [enabled, state]);

  const marker = "marker" in state ? state.marker : null;
  useEffect(() => {
    if (!enabled || !marker) return;
    const syncEntry = () => markEntry(marker);
    window.addEventListener("popstate", syncEntry);
    return () => window.removeEventListener("popstate", syncEntry);
  }, [enabled, marker]);

  useEffect(() => {
    setStaged(undefined);
    if (!enabled || state.kind !== "active") return;
    let active = true;
    const { session, copy: offer } = state;
    let copy = offer;
    let timer: number | undefined;
    function expire() {
      copy = null;
      setStaged(undefined);
      setState({
        kind: offer
          ? "rejected"
          : session.expiresAt <= Date.now()
            ? "reauthenticated"
            : "unavailable",
      });
    }
    function stage(next: Copy) {
      if (!active) return;
      copy = next;
      timer = window.setTimeout(expire, Math.max(0, next.expiresAt - Date.now()));
      setStaged({ edits, baseline, state });
    }
    if (copy) stage(copy);
    else if (edits) {
      void sealRecovery(session, scopeFor(document, state.marker), {
        baseline,
        drafts: edits,
      })
        .then(stage)
        .catch(() => {
          if (active) expire();
        });
    }
    function leave(event: PageTransitionEvent) {
      clearRecovery();
      if (!copy || event.persisted || copy.expiresAt <= Date.now()) return;
      try {
        sessionStorage.setItem(recoverySlot, JSON.stringify(copy));
      } catch {
        clearRecovery();
      }
    }
    window.addEventListener("pagehide", leave);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", leave);
    };
  }, [enabled, document, state, baseline, edits]);

  function discard() {
    clearRecovery();
    setState({ kind: "off" });
  }

  async function restore() {
    if (state.kind !== "active" || !state.copy) return null;
    const session = await recoverySession();
    const data = await openRecovery(session, scopeFor(document, state.marker), state.copy.value);
    if (!data) {
      discard();
      throw new RequestError(
        "The recovery copy has expired or belongs to a different sign-in.",
        400,
      );
    }
    return data;
  }

  return {
    checking: state.kind === "starting" || state.kind === "checking",
    enabling: state.kind === "enabling",
    ready,
    status: state.kind,
    active: state.kind === "active",
    pending: state.kind === "retry" || (state.kind === "active" && !!state.copy),
    enable: () => setState({ kind: "enabling" }),
    retry: () => {
      if (state.kind === "retry") setState({ ...state, kind: "checking" });
    },
    discard,
    restore,
    accepted: () =>
      setState((previous) => (previous.kind === "active" ? { ...previous, copy: null } : previous)),
  };
}

import { useEffect, useState } from "react";
import { clearRecovery, recoverySlot } from "@7ovr/ui/cms-session";
import {
  openRecovery,
  recoverySession,
  sealRecovery,
  type RecoverySession,
  type RecoveryData,
} from "@/admin/recovery";
import { RequestError } from "@/admin/client";

type Copy = { value: string; expiresAt: number };
type Protection = { session: RecoverySession; scope: string };

function scopeFor(document: string, marker: string) {
  return JSON.stringify([location.origin, location.pathname, document, marker]);
}

export function useDraftRecovery(
  enabled: boolean,
  document: string,
  baseline: RecoveryData["baseline"],
  edits: RecoveryData["drafts"] | null,
) {
  const [protection, setProtection] = useState<Protection | null>(null);
  const [offer, setOffer] = useState<Copy | null>(null);
  const [checking, setChecking] = useState(enabled);
  const [unavailable, setUnavailable] = useState(false);
  const [ready, setReady] = useState(false);
  const [requested, setRequested] = useState(0);

  useEffect(() => {
    let active = true;
    setProtection(null);
    setOffer(null);
    setUnavailable(false);
    setChecking(enabled);
    if (!enabled) {
      setRequested(0);
      return;
    }
    async function start() {
      const marker = history.state?.cmsRecovery;
      const navigation = performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined;
      const resume = !requested && typeof marker === "string" && navigation?.type === "reload";
      if (!requested && !resume) {
        clearRecovery();
        return;
      }
      if (resume && !sessionStorage.getItem(recoverySlot)) return;
      const session = await recoverySession();
      if (!active) return;
      if (resume) {
        const value = sessionStorage.getItem(recoverySlot);
        clearRecovery();
        if (!value) return;
        const scope = scopeFor(document, marker);
        const data = await openRecovery(session, scope, value);
        if (!active || !data) return;
        setProtection({ session, scope });
        setOffer({ value, expiresAt: data.expiresAt });
      } else {
        const id = crypto.randomUUID();
        sessionStorage.setItem(recoverySlot, "");
        sessionStorage.removeItem(recoverySlot);
        history.replaceState({ ...history.state, cmsRecovery: id }, "");
        setProtection({ session, scope: scopeFor(document, id) });
      }
    }
    void start()
      .catch(() => {
        if (active) {
          clearRecovery();
          setUnavailable(true);
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [enabled, document, requested]);

  useEffect(() => {
    setReady(false);
    if (!enabled || !protection) return;
    let active = true;
    let copy = offer;
    let timer: number | undefined;
    function expire() {
      copy = null;
      setReady(false);
      setOffer(null);
      setProtection(null);
      setUnavailable(true);
    }
    function stage(next: Copy) {
      if (!active) return;
      copy = next;
      timer = window.setTimeout(expire, Math.max(0, next.expiresAt - Date.now()));
      setReady(true);
    }
    if (offer) stage(offer);
    else if (edits) {
      void sealRecovery(protection.session, protection.scope, { baseline, drafts: edits })
        .then(stage)
        .catch(() => {
          if (active) expire();
        });
    }
    function leave(event: PageTransitionEvent) {
      clearRecovery();
      if (!copy || event.persisted || copy.expiresAt <= Date.now()) return;
      try {
        sessionStorage.setItem(recoverySlot, copy.value);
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
  }, [enabled, protection, offer, baseline, edits]);

  function discard() {
    clearRecovery();
    setProtection(null);
    setOffer(null);
    setRequested(0);
    setUnavailable(false);
  }

  async function restore() {
    if (!offer || !protection) return null;
    const session = await recoverySession();
    const data = await openRecovery(session, protection.scope, offer.value);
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
    checking,
    ready,
    unavailable,
    active: !!protection,
    pending: !!offer,
    enable: () => setRequested((attempt) => attempt + 1),
    discard,
    restore,
    accepted: () => setOffer(null),
  };
}

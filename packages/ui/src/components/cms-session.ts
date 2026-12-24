import type { AdminNamespace } from "@/components/provider";

export const recoverySlot = "7ovr:cms:recovery:v1";
const key = (owner: AdminNamespace) => "7ovr:" + owner + ":sign-out";

export function clearRecovery() {
  try {
    sessionStorage.removeItem(recoverySlot);
  } catch {
    return;
  }
}

function stamp(name: string) {
  try {
    return localStorage.getItem(name);
  } catch {
    return undefined;
  }
}

export function hasSignOutStorage(owner: AdminNamespace) {
  return stamp(key(owner)) !== undefined;
}

export function notifySignOut(owner: AdminNamespace) {
  if (owner === "cms") clearRecovery();
  const name = key(owner);
  const event = crypto.randomUUID();
  try {
    localStorage.setItem(name, event);
  } catch {}
  try {
    const channel = new BroadcastChannel(name);
    channel.postMessage(event);
    channel.close();
  } catch {}
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(name, { detail: event }));
}

export function onSignOut(
  owner: AdminNamespace,
  reset: () => void,
  verify?: () => Promise<boolean>,
) {
  const name = key(owner);
  let seen = stamp(name);
  let channel: BroadcastChannel | undefined;
  function receive(value: unknown) {
    if (typeof value !== "string" || !value || value === seen) return;
    seen = value;
    reset();
  }
  try {
    channel = new BroadcastChannel(name);
    channel.onmessage = (event) => receive(event.data);
  } catch {}
  const storage = (event: StorageEvent) => {
    if (event.key === name) receive(event.newValue);
  };
  const local = (event: Event) => receive((event as CustomEvent).detail);
  let lastEvent = "";
  let lastTime = 0;
  const away = () => {
    lastEvent = "";
  };
  const check = (event: Event) => {
    if (document.visibilityState === "hidden") {
      away();
      return;
    }
    const latest = stamp(name);
    const now = performance.now();
    const paired = lastEvent && lastEvent !== event.type && now - lastTime < 500;
    lastTime = now;
    lastEvent = event.type;
    if (latest && latest !== seen) receive(latest);
    else if (!paired || latest !== seen) {
      const prior = seen;
      void verify?.().then((valid) => {
        if (valid && latest === null && seen === prior) seen = null;
      });
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", storage);
    window.addEventListener(name, local);
    window.addEventListener("blur", away);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
  }
  return () => {
    channel?.close();
    if (typeof window === "undefined") return;
    window.removeEventListener("storage", storage);
    window.removeEventListener(name, local);
    window.removeEventListener("blur", away);
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}

export const notifyCmsSignOut = () => notifySignOut("cms");
export const onCmsSignOut = (reset: () => void) =>
  onSignOut("cms", () => {
    clearRecovery();
    reset();
  });

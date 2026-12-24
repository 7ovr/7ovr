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
  let away = false;
  let blurTimer: ReturnType<typeof setTimeout> | undefined;
  let frameWatch: AbortController | undefined;
  const blur = () => {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      if (!document.hasFocus()) {
        away = true;
        return;
      }
      const focused = document.activeElement;
      if (focused?.tagName !== "IFRAME") return;
      const frame = (focused as HTMLIFrameElement).contentDocument?.defaultView;
      if (!frame) return;
      frameWatch?.abort();
      frameWatch = new AbortController();
      const { signal } = frameWatch;
      focused.addEventListener("load", blur, { signal });
      frame.addEventListener("blur", blur, { signal });
      frame.addEventListener("focus", check, { signal });
    }, 0);
  };
  const check = (event: Event) => {
    if (event.target === window) frameWatch?.abort();
    clearTimeout(blurTimer);
    if (document.visibilityState === "hidden") {
      away = true;
      return;
    }
    const returned = away;
    away = false;
    const latest = stamp(name);
    if (latest && latest !== seen) receive(latest);
    else if (returned || latest !== seen) {
      const prior = seen;
      void verify?.().then((valid) => {
        if (valid && latest === null && seen === prior) seen = null;
      });
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", storage);
    window.addEventListener(name, local);
    window.addEventListener("blur", blur);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
  }
  return () => {
    clearTimeout(blurTimer);
    frameWatch?.abort();
    channel?.close();
    if (typeof window === "undefined") return;
    window.removeEventListener("storage", storage);
    window.removeEventListener(name, local);
    window.removeEventListener("blur", blur);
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

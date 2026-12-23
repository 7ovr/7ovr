export const recoverySlot = "7ovr:cms:recovery:v1";
const signOut = "7ovr:cms:sign-out";

export function clearRecovery() {
  try {
    sessionStorage.removeItem(recoverySlot);
  } catch {
    return;
  }
}

export function notifyCmsSignOut() {
  clearRecovery();
  try {
    const channel = new BroadcastChannel(signOut);
    channel.postMessage(signOut);
    channel.close();
  } catch {
    try {
      localStorage.setItem(signOut, "1");
      localStorage.removeItem(signOut);
    } catch {
      return;
    }
  }
}

export function onCmsSignOut(reset: () => void) {
  const receive = () => {
    clearRecovery();
    reset();
  };
  try {
    const channel = new BroadcastChannel(signOut);
    channel.onmessage = receive;
    return () => channel.close();
  } catch {
    const listener = (event: StorageEvent) => {
      if (event.key === signOut && event.newValue) receive();
    };
    window.addEventListener("storage", listener);
    return () => window.removeEventListener("storage", listener);
  }
}

export interface AnalyticsPage {
  readonly path: string;
  readonly signature: string;
}

export type ConsentDecision = "granted" | "denied";

export interface ConsentSnapshot {
  readonly ready: boolean;
  readonly decision: ConsentDecision | null;
  readonly expiresAt: number | null;
  readonly pending: boolean;
  readonly saving: boolean;
  readonly failed: boolean;
  readonly open: boolean;
}

export interface AnalyticsClientOptions {
  endpoint?: string;
  storageKey?: string;
  rejectionDays?: number;
  consentVersion?: number;
}

export interface AnalyticsClient {
  getSnapshot(): ConsentSnapshot;
  subscribe(listener: () => void): () => void;
  grant(): Promise<boolean>;
  deny(): Promise<void>;
  reopen(): void;
  close(): void;
  track(page: AnalyticsPage): () => void;
  start(): () => void;
}

interface Stored {
  decision: ConsentDecision;
  expiresAt: number;
  pending?: boolean;
  changedAt?: number;
  version?: number;
}

export const serverSnapshot: ConsentSnapshot = Object.freeze({
  ready: false,
  decision: null,
  expiresAt: null,
  pending: false,
  saving: false,
  failed: false,
  open: false,
});

const signal = "x-7ovr-analytics";
const defaultPauseMs = 300000;
const maxPauseMs = 3600000;

function parse(raw: string | null | undefined): Stored | null {
  try {
    const value: unknown = raw && JSON.parse(raw);
    if (
      value &&
      typeof value === "object" &&
      "decision" in value &&
      "expiresAt" in value &&
      (value.decision === "granted" || value.decision === "denied") &&
      typeof value.expiresAt === "number"
    )
      return {
        decision: value.decision,
        expiresAt: value.expiresAt,
        version: "version" in value && typeof value.version === "number" ? value.version : 0,
        pending: "pending" in value && value.pending === true,
        changedAt:
          "changedAt" in value && typeof value.changedAt === "number" ? value.changedAt : 0,
      };
  } catch {}
  return null;
}

export function createAnalyticsClient({
  endpoint = "/api/analytics",
  storageKey = "7ovr-analytics-consent",
  rejectionDays = 365,
  consentVersion = 1,
}: AnalyticsClientOptions = {}): AnalyticsClient {
  const listeners = new Set<() => void>();
  const pauseKey = storageKey + ":paused";
  const fallbackKey = storageKey + ":denied";
  let snapshot = serverSnapshot;
  let saving = false;
  let failed = false;
  let open = false;
  let dirty = false;
  let cancelPending: (() => void) | undefined;
  let revision = 0;
  let pausedUntil = 0;
  let current: AnalyticsPage | undefined;
  let sent: string | undefined;
  let override: Stored | null | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  function raw() {
    try {
      return localStorage.getItem(storageKey);
    } catch {
      return undefined;
    }
  }

  function read(input = raw()) {
    const stored = parse(input);
    let denial = override;
    if (denial === undefined) {
      try {
        denial = parse(sessionStorage.getItem(fallbackKey));
      } catch {}
    }
    if (denial?.decision === "denied" && (denial.changedAt ?? 0) >= (stored?.changedAt ?? 0))
      return denial;
    return override === null ? null : stored;
  }

  function mark() {
    const value = raw();
    if (value === undefined) return undefined;
    const decision = read(value);
    return decision ? decision.decision + decision.expiresAt + ":" + decision.changedAt : "";
  }

  function stored() {
    const value = read();
    if (value?.decision === "granted" && value.version !== consentVersion) return null;
    return value && value.expiresAt <= Date.now() ? null : value;
  }

  function granted() {
    const value = stored();
    return value?.decision === "granted" && value.expiresAt > Date.now();
  }

  function refresh() {
    const value = stored();
    const next: ConsentSnapshot = {
      ready: true,
      decision: value?.decision ?? null,
      expiresAt: value?.expiresAt ?? null,
      pending: value?.pending === true,
      saving,
      failed,
      open,
    };
    if (
      Object.entries(next).some(([key, item]) => snapshot[key as keyof ConsentSnapshot] !== item)
    ) {
      snapshot = next;
      for (const listener of listeners) listener();
    }
  }

  function store(value: Stored | null) {
    let saved = false;
    try {
      if (value) localStorage.setItem(storageKey, JSON.stringify(value));
      else localStorage.removeItem(storageKey);
      saved = true;
    } catch {
      try {
        localStorage.removeItem(storageKey);
      } catch {}
    }
    try {
      if (saved || !value) sessionStorage.removeItem(fallbackKey);
      else if (value.decision === "denied")
        sessionStorage.setItem(fallbackKey, JSON.stringify(value));
    } catch {}
    if (saved) override = undefined;
    else if (value?.decision !== "granted") override = value;
    refresh();
    return saved;
  }

  function changedAt() {
    return Math.max(Date.now(), (read()?.changedAt ?? 0) + 1);
  }

  // Older browsers lack Web Locks. Coordinate only cookie changes, never page views.
  async function fallback<T>(task: () => Promise<T>): Promise<T> {
    const key = storageKey + ":busy";
    // A grant can finish a DELETE before its POST. Both have a 10s timeout.
    const delay = () => new Promise((resolve) => setTimeout(resolve, 25));
    const owner = Date.now() + ":" + Math.random();
    let acquired = false;
    try {
      for (let tries = 0; tries < 80; tries++) {
        const busy = localStorage.getItem(key);
        if (!busy || Number(busy.split(":")[0]) < Date.now() - 30000) {
          localStorage.setItem(key, owner);
          await delay();
          if (localStorage.getItem(key) === owner) {
            acquired = true;
            break;
          }
        } else await delay();
      }
    } catch {
      // A withdrawal must still clear the cookie when site storage is blocked.
      if (withdrawing()) return task();
    }
    if (!acquired) throw new Error("Consent busy");
    try {
      return await task();
    } finally {
      try {
        if (localStorage.getItem(key) === owner) localStorage.removeItem(key);
      } catch {}
    }
  }

  function exclusive<T>(task: () => Promise<T>): Promise<T> {
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    const run = () => (locks ? locks.request(storageKey, task) : fallback(task));
    const next = queue.then(run, run);
    queue = next.catch(() => {});
    return next;
  }

  function request(path: string, init: RequestInit) {
    return fetch(endpoint + path, {
      cache: "no-store",
      credentials: "same-origin",
      referrerPolicy: "no-referrer",
      redirect: "error",
      ...(path === "/consent" &&
        typeof AbortSignal !== "undefined" &&
        AbortSignal.timeout && { signal: AbortSignal.timeout(10000) }),
      ...init,
    });
  }

  function pause(retryAfter: string | null) {
    const seconds = Number(retryAfter);
    pausedUntil = Date.now() + Math.min(maxPauseMs, seconds > 0 ? seconds * 1000 : defaultPauseMs);
    try {
      sessionStorage.setItem(pauseKey, String(pausedUntil));
    } catch {}
  }

  function paused() {
    try {
      pausedUntil = Math.max(pausedUntil, Number(sessionStorage.getItem(pauseKey)) || 0);
    } catch {}
    return Date.now() < pausedUntil;
  }

  function withdrawing() {
    const value = read();
    return value?.decision === "denied" && value.pending === true;
  }

  async function remove() {
    try {
      if (!(await request("/consent", { method: "DELETE", keepalive: true })).ok) return;
    } catch {
      return;
    }
    dirty = false;
    const value = read();
    if (value && withdrawing()) store({ ...value, pending: false });
  }

  function cleanup() {
    return exclusive(async () => {
      if (withdrawing()) await remove();
    }).catch(() => {});
  }

  function send(page: AnalyticsPage) {
    const before = mark();
    request("/view", {
      method: "POST",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: page.path, signature: page.signature }),
    })
      .then((response) => {
        const state = response.headers.get(signal);
        if (state === "consent-required" && mark() === before && granted()) store(null);
        if (state === "paused" || response.status === 503)
          pause(response.headers.get("retry-after"));
      })
      .catch(() => {});
  }

  function count(force = false) {
    const page = current;
    if (force) sent = undefined;
    if (!page || !granted() || paused() || sent === page.path) return;
    cancelPending?.();
    if (typeof document !== "undefined") {
      const event = (document as Document & { prerendering?: boolean }).prerendering
        ? "prerenderingchange"
        : document.visibilityState === "hidden"
          ? "visibilitychange"
          : undefined;
      if (event) {
        const resume = () => {
          cancelPending = undefined;
          count();
        };
        document.addEventListener(event, resume, { once: true });
        cancelPending = () => {
          document.removeEventListener(event, resume);
          cancelPending = undefined;
        };
        return;
      }
    }
    sent = page.path;
    send(page);
  }

  async function save(token: number, before: string) {
    if (token !== revision || mark() !== before) return false;
    if (withdrawing()) {
      await remove();
      if (withdrawing() || token !== revision || mark() !== before) return false;
    }
    dirty = true;
    try {
      const response = await request("/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: "granted", version: consentVersion }),
      });
      if (!response.ok) dirty = false;
      const body: unknown = await response.json();
      if (
        response.ok &&
        body &&
        typeof body === "object" &&
        "expiresAt" in body &&
        typeof body.expiresAt === "number" &&
        body.expiresAt > Date.now()
      ) {
        if (response.headers.get(signal) === "paused") {
          dirty = false;
          return false;
        }
        const superseded =
          token !== revision || (mark() !== before && read()?.decision !== "granted");
        if (
          !superseded &&
          store({
            decision: "granted",
            version: consentVersion,
            expiresAt: body.expiresAt,
            changedAt: changedAt(),
          })
        ) {
          dirty = false;
          return true;
        }
      }
    } catch {}
    const value = read();
    if (dirty && value?.decision !== "granted") {
      if (!value?.pending)
        store({
          decision: "denied",
          expiresAt: value?.expiresAt ?? Date.now(),
          changedAt: value?.changedAt ?? changedAt(),
          pending: true,
        });
      await remove();
    }
    return false;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async grant() {
      if (saving) return false;
      failed = false;
      if (granted()) {
        open = false;
        refresh();
        return true;
      }
      const before = mark();
      const token = ++revision;
      saving = true;
      failed = before === undefined;
      refresh();
      const saved =
        before !== undefined && (await exclusive(() => save(token, before)).catch(() => false));
      saving = false;
      failed = !saved && token === revision;
      if (saved) {
        open = false;
        sent = undefined;
        count();
      }
      refresh();
      return saved;
    },
    async deny() {
      cancelPending?.();
      revision++;
      const previous = read();
      const pending =
        previous?.decision !== "denied" || previous.pending === true || saving || dirty;
      failed = false;
      open = false;
      sent = undefined;
      store({
        decision: "denied",
        expiresAt: Date.now() + rejectionDays * 86400000,
        changedAt: changedAt(),
        pending,
      });
      if (pending) {
        await cleanup();
        if (withdrawing()) {
          open = true;
          refresh();
        }
      }
    },
    reopen() {
      open = true;
      refresh();
    },
    close() {
      open = false;
      failed = false;
      refresh();
    },
    track(page) {
      current = page;
      if (snapshot.ready) refresh();
      count();
      return () => {
        if (current !== page) return;
        cancelPending?.();
        current = undefined;
        queueMicrotask(() => {
          if (!current) sent = undefined;
        });
      };
    },
    start() {
      refresh();
      const sync = (event: StorageEvent) => {
        if (event.key === storageKey || event.key === null) {
          if (!granted()) {
            sent = undefined;
            cancelPending?.();
          }
          refresh();
          count();
        }
      };
      const online = () => {
        const value = read();
        if (value?.decision === "denied" && value.changedAt !== parse(raw())?.changedAt)
          store(value);
        if (withdrawing()) void cleanup();
      };
      const restored = (event: PageTransitionEvent) => {
        refresh();
        if (event.persisted) count(true);
      };
      const shown = () => {
        if (document.visibilityState === "hidden") return;
        refresh();
        count();
      };
      const page = typeof document === "undefined" ? undefined : document;
      window.addEventListener("storage", sync);
      window.addEventListener("online", online);
      window.addEventListener("pageshow", restored);
      page?.addEventListener("visibilitychange", shown);
      online();
      return () => {
        cancelPending?.();
        window.removeEventListener("storage", sync);
        window.removeEventListener("online", online);
        window.removeEventListener("pageshow", restored);
        page?.removeEventListener("visibilitychange", shown);
      };
    },
  };
}

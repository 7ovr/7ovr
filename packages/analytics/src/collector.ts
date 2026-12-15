import type { GapReason } from "@/contract";
import type { Gap, StorageMeasurement } from "@/postgres";

export const storageCheckMs = { ok: 30 * 60 * 1000, warning: 10 * 60 * 1000 } as const;
export const fullCheckMs = 10 * 60 * 1000;
export const maxFullCheckMs = 60 * 60 * 1000;
export const maxBackoffMs = 5 * 60 * 1000;
const maxPendingGaps = 16;

export type StorageState = "ok" | "warning" | "full";

export interface CollectorSettings {
  budgetBytes: number;
  warn: (message: string) => void;
  clock: () => number;
}

export function storageState(bytes: number, budgetBytes: number): StorageState {
  return bytes >= budgetBytes ? "full" : bytes >= budgetBytes * 0.8 ? "warning" : "ok";
}

function megabytes(bytes: number) {
  return (bytes / 1048576).toFixed(1) + " MB";
}

export type Measure = (gaps: readonly Gap[], day: string) => Promise<StorageMeasurement>;

export function createCollector({ budgetBytes, warn, clock }: CollectorSettings) {
  let failures = 0;
  let retryAt = 0;
  let nextCheck = 0;
  let fullInterval = fullCheckMs;
  let state: StorageState | undefined;
  let warned: StorageState = "ok";
  let checking: Promise<void> | undefined;
  const pending = new Map<string, Gap>();

  function noteGap(day: string, reason: GapReason) {
    const key = day + ":" + reason;
    if (pending.size < maxPendingGaps || pending.has(key)) pending.set(key, [day, reason]);
  }

  function takeGaps() {
    const gaps = [...pending.values()];
    pending.clear();
    return gaps;
  }

  function restoreGaps(gaps: readonly Gap[]) {
    for (const [day, reason] of gaps) noteGap(day, reason);
  }

  function failed(now: number, day: string) {
    failures = Math.min(failures + 1, 30);
    retryAt = now + Math.min(maxBackoffMs, 1000 * 2 ** (failures - 1));
    noteGap(day, "unavailable");
  }

  function observe({ allocated, used }: StorageMeasurement, now: number) {
    state = storageState(used, budgetBytes);
    if (state === "full") {
      nextCheck = now + fullInterval;
      fullInterval = Math.min(maxFullCheckMs, fullInterval * 2);
    } else {
      nextCheck = now + storageCheckMs[state];
      fullInterval = fullCheckMs;
    }
    if (state === warned) return;
    warned = state;
    const usage = `${megabytes(used)} of the ${megabytes(budgetBytes)} budget (${megabytes(allocated)} allocated)`;
    if (state === "full")
      warn(
        `7Ovr Analytics paused collection: storage uses about ${usage}. Prune expired history with the site retention and time zone, or raise the budget.`,
      );
    else if (state === "warning") warn(`7Ovr Analytics storage uses about ${usage}.`);
    else warn(`7Ovr Analytics storage is back under the budget: about ${usage}.`);
  }

  function check(now: number, day: string, measure: Measure) {
    if (checking) return checking;
    const gaps = takeGaps();
    checking = measure(gaps, day)
      .then(
        (measurement) => observe(measurement, Math.max(now, clock())),
        () => {
          restoreGaps(gaps);
          failed(Math.max(now, clock()), day);
        },
      )
      .finally(() => {
        checking = undefined;
      });
    return checking;
  }

  function blocked(now: number): GapReason | undefined {
    if (now < retryAt) return "unavailable";
    if (state === undefined) return "unavailable";
    if (state === "full") return "storage";
    return undefined;
  }

  return {
    async admit(now: number, day: string, measure: Measure): Promise<GapReason | undefined> {
      if (now < retryAt) return "unavailable";
      if (state === undefined || now >= nextCheck) await check(now, day, measure);
      return blocked(now);
    },
    retryAfterMs(now: number) {
      return Math.max(1000, Math.max(retryAt, state === "full" ? nextCheck : 0) - now);
    },
    noteGap,
    takeGaps,
    restoreGaps,
    observe,
    succeeded() {
      failures = 0;
      retryAt = 0;
    },
    failed,
    get state() {
      return state;
    },
  };
}

export type Collector = ReturnType<typeof createCollector>;

export type WorkKind = "view" | "report";

export type HoldWork = (work: Promise<unknown>) => void;

export function createWorkLimit(capacity: number) {
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 64)
    throw new RangeError("Expected traffic.concurrentRequests between 1 and 64");
  const limits: Record<WorkKind, number> = {
    view: capacity,
    report: Math.max(1, Math.floor(capacity / 2)),
  };
  const active: Record<WorkKind, number> = { view: 0, report: 0 };
  let total = 0;
  return async function run<T>(
    kind: WorkKind,
    task: (hold: HoldWork) => Promise<T>,
    busy: () => T,
  ): Promise<T> {
    if (total >= capacity || active[kind] >= limits[kind]) return busy();
    total++;
    active[kind]++;
    const held: Promise<unknown>[] = [];
    const hold: HoldWork = (work) => {
      held.push(work.then(undefined, () => {}));
    };
    try {
      return await task(hold);
    } finally {
      const release = () => {
        total--;
        active[kind]--;
      };
      if (held.length) void Promise.all(held).then(release);
      else release();
    }
  };
}

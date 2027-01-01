import { useEffect, useState } from "react";
import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { api, endpoint, RequestError } from "@/admin/client";
import { responses } from "@/admin/responses";

export type CollectionValues = ReadonlyMap<string, Readonly<Record<string, unknown>>>;

export function useCollectionValues(
  collection: string | null,
  locale: string,
  version: unknown,
  report: (error: unknown) => void,
): { values: CollectionValues | null; failed: boolean; retry: () => void } {
  const lifetime = useSessionSignal();
  const [loaded, setLoaded] = useState<{ key: string; values: CollectionValues } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = collection + "/" + locale;
  useEffect(() => {
    setFailed(null);
    if (!collection || !locale) {
      setLoaded(null);
      return;
    }
    let active = true;
    api(
      responses.items,
      endpoint + "?" + new URLSearchParams({ view: "items", collection, locale }),
      {
        signal: lifetime ?? null,
      },
    )
      .then(({ items }) => {
        if (active)
          setLoaded({ key, values: new Map(items.map((item) => [item.id, item.values])) });
      })
      .catch((error) => {
        if (!active) return;
        setLoaded(null);
        if (error instanceof RequestError && error.status === 401) report(error);
        else setFailed(key);
      });
    return () => {
      active = false;
    };
  }, [collection, locale, version, attempt]);
  return {
    values: loaded?.key === key ? loaded.values : null,
    failed: failed === key,
    retry: () => setAttempt((count) => count + 1),
  };
}

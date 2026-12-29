import { useEffect, useState } from "react";
import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { api, endpoint } from "@/admin/client";
import { responses } from "@/admin/responses";

export type CollectionValues = ReadonlyMap<string, Readonly<Record<string, unknown>>>;

export function useCollectionValues(
  collection: string | null,
  locale: string,
  version: unknown,
  report: (error: unknown) => void,
): CollectionValues | null {
  const lifetime = useSessionSignal();
  const [values, setValues] = useState<CollectionValues | null>(null);
  useEffect(() => {
    if (!collection || !locale) {
      setValues(null);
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
        if (active) setValues(new Map(items.map((item) => [item.id, item.values])));
      })
      .catch((error) => {
        if (active) report(error);
      });
    return () => {
      active = false;
    };
  }, [collection, locale, version]);
  return values;
}

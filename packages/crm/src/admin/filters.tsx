"use client";
import { useEffect, useRef, useState } from "react";
import { SearchInput } from "@7ovr/ui/search-input";
import { useCopy } from "@/admin/presentation";

export function InboxSearch({
  query,
  busy,
  label,
  onSearch,
  onPending,
}: {
  query: string;
  busy: boolean;
  label: string;
  onSearch: (value: string) => void;
  onPending: (pending: string | undefined) => void;
}) {
  const t = useCopy();
  const [draft, setDraft] = useState(query);
  const attempted = useRef(query);
  const newer = useRef(false);
  useEffect(() => {
    const next = draft.trim();
    onPending(next === query ? undefined : next);
  }, [draft, query, onPending]);
  useEffect(() => {
    if (attempted.current !== query) {
      attempted.current = query;
      if (!newer.current) setDraft(query);
      newer.current = false;
    }
  }, [query]);
  useEffect(() => {
    function onPop() {
      attempted.current = query;
      newer.current = false;
      setDraft(query);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [query]);
  useEffect(() => {
    const next = draft.trim();
    if (!busy && next === query) newer.current = false;
    if (busy || next === query || next === attempted.current) return;
    const timer = window.setTimeout(
      () => {
        attempted.current = next;
        newer.current = false;
        onSearch(next);
      },
      next ? 250 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [draft, busy, query, onSearch]);
  return (
    <SearchInput
      className="w-full min-w-0 bg-background lg:max-w-xs lg:flex-1"
      label={label}
      placeholder={t("Search…", "Szukaj…")}
      value={draft}
      maxLength={120}
      onChange={(value) => {
        if (busy) newer.current = true;
        else attempted.current = query;
        setDraft(value);
      }}
    />
  );
}

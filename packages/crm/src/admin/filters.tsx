"use client";
import { useEffect, useRef, useState } from "react";
import { type LucideIcon } from "lucide-react";
import { SearchInput } from "@7ovr/ui/search-input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@7ovr/ui/select";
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
  onPending: (pending: boolean) => void;
}) {
  const t = useCopy();
  const [draft, setDraft] = useState(query);
  const attempted = useRef(query);
  useEffect(() => onPending(draft.trim() !== query), [draft, query, onPending]);
  useEffect(() => {
    if (attempted.current !== query) {
      attempted.current = query;
      setDraft(query);
    }
  }, [query]);
  useEffect(() => {
    const next = draft.trim();
    if (busy || next === query || next === attempted.current) return;
    const timer = window.setTimeout(
      () => {
        attempted.current = next;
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
      placeholder={t("Search by name or email...", "Szukaj po nazwisku lub e-mailu...")}
      value={draft}
      maxLength={120}
      onChange={(value) => {
        if (!busy) attempted.current = query;
        setDraft(value);
      }}
    />
  );
}

export function InboxFilter<T extends string>({
  icon: Icon,
  label,
  value,
  items,
  onChange,
  disabled = false,
}: {
  icon: LucideIcon;
  label: string;
  value: T;
  items: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <Select<T>
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className="min-w-0 max-w-60 max-lg:data-[size=default]:h-auto max-lg:max-w-none max-lg:flex-[1_1_8rem] max-md:w-full max-sm:gap-1 max-sm:px-2 max-sm:py-1"
      >
        <Icon aria-hidden="true" className="text-muted-foreground max-[440px]:hidden" />
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left max-sm:flex-col max-sm:items-stretch max-sm:gap-0 max-sm:text-[0.8125rem]">
          <span className="shrink-0 text-muted-foreground max-sm:text-xs">{label}</span>
          <SelectValue className="min-w-0 truncate text-foreground max-sm:block max-sm:line-clamp-2 max-sm:flex-none max-sm:whitespace-normal max-sm:wrap-anywhere" />
        </span>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

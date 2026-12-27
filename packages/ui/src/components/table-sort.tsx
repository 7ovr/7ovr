"use client";

import { TableHead } from "@/components/table";
import type { MouseEventHandler } from "react";
import { cn } from "cn";
import {
  ChevronUpIcon,
  ChevronDownIcon,
  ChevronsUpDownIcon,
  ArrowDownWideNarrowIcon,
  ArrowUpNarrowWideIcon,
  ArrowUpDownIcon,
} from "lucide-react";
import { useAdminUI } from "@/components/provider";
import { Button } from "@/components/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/select";

export function TableSort<K extends string>({
  columns,
  column,
  descending,
  disabled,
  onChange,
}: {
  columns: { key: K; label: string }[];
  column: K;
  descending: boolean;
  disabled?: boolean;
  onChange: (column: K, descending: boolean) => void;
}) {
  const pl = useAdminUI().lang === "pl";
  const label = pl ? "Sortuj według" : "Sort by";
  const items = columns.map(({ key, label }) => ({ value: key, label }));
  const Icon = descending ? ArrowDownWideNarrowIcon : ArrowUpNarrowWideIcon;
  return (
    <div
      data-slot="list-sort"
      className="@container/sort flex min-w-0 items-center gap-2 lg:hidden"
    >
      <Select<K>
        value={column}
        items={items}
        disabled={disabled}
        onValueChange={(key) => {
          if (key !== null && key !== column) onChange(key, false);
        }}
      >
        <SelectTrigger
          aria-label={label}
          className="min-w-0 flex-1 text-left data-[size=default]:h-auto"
        >
          <ArrowUpDownIcon
            aria-hidden="true"
            className="text-muted-foreground @max-[20rem]/sort:hidden"
          />
          <span className="flex min-w-0 flex-1 gap-1.5 wrap-anywhere whitespace-normal @max-[20rem]/sort:flex-col @max-[20rem]/sort:gap-1">
            <span className="shrink-0 text-muted-foreground @max-[20rem]/sort:text-xs">
              {label}
            </span>
            <SelectValue
              title={items.find((item) => item.value === column)?.label}
              className="block min-w-0 max-w-full truncate text-foreground @max-[20rem]/sort:flex-none"
            />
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
      <Button
        variant="secondary"
        size="icon"
        className="size-11 @max-[20rem]/sort:size-[44px]"
        disabled={disabled || column === ""}
        aria-label={
          descending
            ? pl
              ? "Sortuj rosnąco"
              : "Sort ascending"
            : pl
              ? "Sortuj malejąco"
              : "Sort descending"
        }
        onClick={() => onChange(column, !descending)}
      >
        <Icon aria-hidden="true" />
      </Button>
    </div>
  );
}

export function SortableTableHead({
  direction,
  label,
  disabled,
  onClick,
  align = "left",
}: {
  direction: "asc" | "desc" | false | undefined;
  label: string;
  disabled?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
  align?: "left" | "right";
}) {
  const Icon =
    direction === "asc"
      ? ChevronUpIcon
      : direction === "desc"
        ? ChevronDownIcon
        : ChevronsUpDownIcon;
  return (
    <TableHead
      scope="col"
      className={align === "right" ? "text-right" : undefined}
      aria-sort={
        direction === "asc" ? "ascending" : direction === "desc" ? "descending" : undefined
      }
    >
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        className={cn(
          "flex w-fit px-0 leading-5 font-semibold",
          align === "right" && "ml-auto lg:mr-6",
        )}
        onClick={onClick}
      >
        {label}
        <Icon aria-hidden="true" />
      </Button>
    </TableHead>
  );
}

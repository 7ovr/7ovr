"use client";
import type { LucideIcon } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/select";

export function TableFilter<T extends string>({
  icon: Icon,
  label,
  accessibleLabel = label,
  value,
  items,
  onChange,
  disabled = false,
}: {
  icon: LucideIcon;
  label: string;
  accessibleLabel?: string;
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
        if (next !== null && next !== value) onChange(next);
      }}
    >
      <SelectTrigger
        aria-label={accessibleLabel}
        className="min-w-0 max-lg:data-[size=default]:h-auto max-lg:max-w-none max-lg:flex-[1_1_8rem] max-md:w-full max-sm:gap-1 max-sm:px-2 max-sm:py-1"
      >
        <Icon aria-hidden="true" className="text-muted-foreground max-[440px]:hidden" />
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left max-sm:flex-col max-sm:items-stretch max-sm:gap-0 max-sm:text-[0.8125rem]">
          <span className="shrink-0 text-muted-foreground max-sm:text-xs">{label}</span>
          <SelectValue
            title={items.find((item) => item.value === value)?.label}
            className="block min-w-0 max-w-full truncate text-foreground max-sm:flex-none"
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
  );
}

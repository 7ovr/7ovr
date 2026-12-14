"use client";
import { useAdminUI } from "@/components/provider";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/select";
import * as React from "react";
import { cn } from "cn";

import { Button } from "@/components/button";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

function Pagination({ className, ...props }: React.ComponentProps<"nav">) {
  return (
    <nav
      role="navigation"
      aria-label="pagination"
      data-slot="pagination"
      className={cn("mx-auto flex w-full justify-center", className)}
      {...props}
    />
  );
}

function PaginationContent({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn("flex items-center gap-0.5", className)}
      {...props}
    />
  );
}

function PaginationItem({ ...props }: React.ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />;
}

function PaginationPrevious({
  className,
  text = "Previous",
  ...props
}: React.ComponentProps<typeof Button> & { text?: string }) {
  return (
    <Button
      variant="secondary"
      aria-label="Go to previous page"
      className={cn("flex w-full", className)}
      {...props}
    >
      <ChevronLeftIcon data-icon="inline-start" />
      <span className="hidden sm:block">{text}</span>
    </Button>
  );
}

function PaginationNext({
  className,
  text = "Next",
  ...props
}: React.ComponentProps<typeof Button> & { text?: string }) {
  return (
    <Button
      variant="secondary"
      aria-label="Go to next page"
      className={cn("flex w-full", className)}
      {...props}
    >
      <span className="hidden sm:block">{text}</span>
      <ChevronRightIcon data-icon="inline-end" />
    </Button>
  );
}

export { Pagination, PaginationContent, PaginationItem, PaginationPrevious, PaginationNext };

export function TablePagination<Size extends number>({
  sizes,
  size,
  page,
  total,
  disabled = false,
  canNext,
  onSize,
  onPrevious,
  onNext,
}: {
  sizes: readonly Size[];
  size: Size;
  page: number;
  total?: number | undefined;
  disabled?: boolean;
  canNext: boolean;
  onSize: (size: Size) => void;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const pl = useAdminUI().lang === "pl";
  const rows = pl ? "Wierszy na stronę" : "Rows per page";
  const previous = pl ? "Poprzednia" : "Previous",
    next = pl ? "Następna" : "Next";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm leading-5 font-medium text-muted-foreground tabular-nums">
      <label className="flex items-center gap-2 max-lg:w-full max-lg:justify-between">
        {rows}
        <Select<Size>
          value={size}
          disabled={disabled}
          onValueChange={(value) => {
            if (value !== null) onSize(value);
          }}
        >
          <SelectTrigger aria-label={rows} className="w-18 py-0 text-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {sizes.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </label>
      <Pagination aria-label={pl ? "Stronicowanie" : "Pagination"} className="mx-0 w-auto">
        <PaginationContent className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <PaginationItem>
            <PaginationPrevious
              aria-label={previous}
              text={previous}
              disabled={disabled || page <= 1}
              onClick={onPrevious}
            />
          </PaginationItem>
          <PaginationItem aria-live="polite" className="px-1 text-center whitespace-nowrap">
            {total === undefined ? (
              <>
                {pl ? "Strona" : "Page"} {page}
                {!canNext && (pl ? " z " : " of ") + page}
              </>
            ) : pl ? (
              `Strona ${page} z ${total}`
            ) : (
              `Page ${page} of ${total}`
            )}
          </PaginationItem>
          <PaginationItem>
            <PaginationNext
              aria-label={next}
              text={next}
              disabled={disabled || !canNext}
              onClick={onNext}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
}

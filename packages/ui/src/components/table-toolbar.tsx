import type { ReactNode } from "react";
import { cn } from "cn";

export function TableToolbarActions({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="list-action-group"
      className="flex min-w-0 items-center gap-2 max-md:[&_button]:h-auto max-md:[&_button]:whitespace-normal"
    >
      {children}
    </div>
  );
}

export function TableToolbarFilters({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="list-filters"
      className="grid min-w-0 flex-auto grid-cols-2 gap-2 max-lg:w-full md:flex md:flex-wrap md:items-center"
    >
      {children}
    </div>
  );
}

// Wide tables keep the search, filters and list actions on a single line.
export function TableToolbar({
  title,
  search,
  filters,
  actions,
  sort,
  compactTitle = false,
}: {
  title: ReactNode;
  search: ReactNode;
  filters?: ReactNode;
  actions?: ReactNode;
  sort: ReactNode;
  compactTitle?: boolean;
}) {
  return (
    <div className="ovr-table-toolbar contents">
      <h1
        className={cn(
          "min-w-0 wrap-anywhere",
          compactTitle ? "text-lg font-semibold" : "text-document-title",
        )}
      >
        {title}
      </h1>
      <div
        data-slot="list-controls"
        className={cn(
          "flex flex-wrap items-center gap-2",
          !filters && "md:justify-between md:gap-3",
        )}
      >
        {search}
        {filters}
        {actions && (
          <div data-slot="list-actions" className="contents">
            {actions}
          </div>
        )}
      </div>
      {sort}
    </div>
  );
}

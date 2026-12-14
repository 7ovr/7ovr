import * as React from "react";
import { cn } from "cn";

function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div data-slot="table-container" className="relative w-full overflow-x-auto">
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead data-slot="table-header" className={cn("[&_tr]:border-b", className)} {...props} />;
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
        className,
      )}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  );
}

function TableCell({
  className,
  mobileLabel,
  children,
  ...props
}: React.ComponentProps<"td"> & { mobileLabel?: string }) {
  return (
    <td
      data-slot="table-cell"
      className={cn("p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0", className)}
      {...props}
    >
      {mobileLabel ? (
        <>
          <span data-slot="cell-label" className="hidden">
            {mobileLabel}
          </span>
          <div data-slot="cell-value" className="contents">
            {children}
          </div>
        </>
      ) : (
        children
      )}
    </td>
  );
}

export function ListTable({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <Table
      className={cn("ovr-document-table [&_td]:px-3 [&_td]:py-3 [&_th]:px-3", className)}
      {...props}
    />
  );
}

export function ListTableHeader({
  children,
  actionsLabel,
}: {
  children: React.ReactNode;
  actionsLabel: string;
}) {
  return (
    <TableHeader className="bg-muted text-[0.8rem] leading-5 [&_th]:font-semibold [&_tr]:border-foreground/25">
      <TableRow>
        {children}
        <TableHead scope="col" className="text-right">
          {actionsLabel}
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

const rowTones = {
  neutral: "odd:bg-muted/30 hover:bg-muted/60",
  info: "bg-info/10 hover:bg-info/15",
  warning: "bg-warning/5 hover:bg-warning/10",
};

export function ListTableRow({
  tone = "neutral",
  className,
  onClick,
  ...props
}: React.ComponentProps<"tr"> & { tone?: keyof typeof rowTones }) {
  return (
    <TableRow
      data-tone={tone}
      className={cn(onClick && "cursor-pointer", rowTones[tone], className)}
      onClick={onClick}
      {...props}
    />
  );
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };

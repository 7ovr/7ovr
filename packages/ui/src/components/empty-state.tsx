import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/empty";
import { TableRow, TableCell } from "@/components/table";

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
  tone = "neutral",
  compact = false,
}: {
  icon: LucideIcon;
  title: string;
  description?: string | undefined;
  children?: ReactNode;
  tone?: "neutral" | "success" | "destructive";
  compact?: boolean;
}) {
  return (
    <Empty role="status" className={compact ? "w-full gap-4 py-8" : "w-full gap-5 py-14 md:py-20"}>
      <EmptyHeader className="gap-1.5">
        <EmptyMedia
          variant="icon"
          className="ovr-state-art mb-3 size-12 border bg-background shadow-xs"
          data-tone={tone}
        >
          <Icon className="size-5" aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle className="text-base font-semibold">{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  );
}

export function EmptyTableRow({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <TableRow data-empty="" className="bg-muted/10 hover:bg-muted/10">
      <TableCell colSpan={columns} className="whitespace-normal">
        {children}
      </TableCell>
    </TableRow>
  );
}

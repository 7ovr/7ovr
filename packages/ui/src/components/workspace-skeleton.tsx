"use client";
import { useAdminUI } from "@/components/provider";
import { Skeleton } from "@/components/skeleton";
import { WorkspaceContent } from "@/components/workspace";

const rows = [48, 36, 56, 40, 52, 44];

export function WorkspaceSkeleton() {
  const { labels } = useAdminUI();
  return (
    <div role="status" className="transition-opacity delay-150 duration-200 starting:opacity-0">
      <span className="sr-only">{labels.loading}</span>
      <WorkspaceContent>
        <Skeleton className="h-8 w-40 max-w-full" />
        <Skeleton className="h-9 w-full" />
        <div aria-hidden="true" className="divide-y border">
          {rows.map((width) => (
            <div key={width} className="flex h-14 items-center justify-between gap-6 px-3">
              <Skeleton className="h-4" style={{ width: width + "%" }} />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      </WorkspaceContent>
    </div>
  );
}

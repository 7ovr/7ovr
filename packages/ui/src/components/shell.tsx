"use client";

import type { ComponentProps } from "react";
import { cn } from "cn";
import { useAdminUI } from "@/components/provider";

export function AdminRoot({ className, ...props }: ComponentProps<"main">) {
  const { theme, lang } = useAdminUI();
  return (
    <main {...props} className={cn("ovr-root", className)} data-ovr-theme={theme} lang={lang} />
  );
}
export function WorkspaceRoot({ className, ...props }: ComponentProps<"main">) {
  return (
    <AdminRoot
      {...props}
      className={cn(
        "ovr-workspace grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-background font-sans text-sm text-foreground antialiased md:grid-cols-[248px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:bg-muted",
        className,
      )}
    />
  );
}
export function WorkspaceSidebar({ className, ...props }: ComponentProps<"aside">) {
  return (
    <aside
      {...props}
      className={cn(
        "flex max-h-[50dvh] min-w-0 flex-wrap items-center gap-3 overflow-y-auto border-b bg-muted/40 px-3 py-2 md:max-h-none md:flex-col md:flex-nowrap md:items-stretch md:gap-6 md:border-b-0 md:bg-transparent md:py-5",
        className,
      )}
    />
  );
}

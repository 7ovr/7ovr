"use client";
import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { useEffect, useState, type ReactNode } from "react";
import { UsersIcon, InboxIcon } from "lucide-react";
import { Badge } from "@7ovr/ui/badge";
import { buttonVariants } from "@7ovr/ui/button";
import { WorkspaceNavigation } from "@7ovr/ui/workspace";
import { workspacePath, type WorkspaceBase } from "@7ovr/ui/workspace-path";
import { fetchUnread } from "@/admin/client";
import { useCopy, Count } from "@/admin/presentation";

function useUnreadCount(enabled = true) {
  const signal = useSessionSignal();
  const [count, setCount] = useState<number>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const unread = await fetchUnread(signal);
        if (active) setCount(unread);
      } catch {
        if (active) setCount(undefined);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, signal]);
  return enabled ? count : undefined;
}

export function useFolders() {
  const t = useCopy();
  return [
    { key: "inbox", label: t("Inbox", "Skrzynka"), icon: InboxIcon },
    { key: "contacts", label: t("Contacts", "Kontakty"), icon: UsersIcon },
  ] as const;
}

export function UnreadBadge({ count }: { count: number }) {
  const t = useCopy();
  return (
    <Badge
      variant="secondary"
      className="min-w-5 tabular-nums"
      aria-label={t("Unread", "Nieprzeczytane") + " " + count}
    >
      <Count value={count} />
    </Badge>
  );
}

export function FolderLinks({
  basePath = "/admin",
  unread = true,
}: { basePath?: WorkspaceBase; unread?: boolean } = {}) {
  const t = useCopy();
  const count = useUnreadCount(unread);
  const folders = useFolders();
  return (
    <WorkspaceNavigation
      label={t("Folders", "Foldery")}
      groups={folders.map((folder) => ({
        ...folder,
        href: workspacePath(basePath, folder.key),
        trailing: folder.key === "inbox" && count ? <UnreadBadge count={count} /> : null,
      }))}
    />
  );
}

export function InboxLink({
  href = "/admin/inbox",
  children,
}: {
  href?: string;
  children?: ReactNode;
}) {
  const t = useCopy();
  const count = useUnreadCount();
  return (
    <a href={href} data-slot="button" className={buttonVariants({ variant: "ghost" })}>
      <InboxIcon data-icon="inline-start" />
      {children ?? t("Inbox", "Skrzynka")}
      {count !== undefined && count > 0 && <UnreadBadge count={count} />}
    </a>
  );
}

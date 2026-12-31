"use client";
import type { MouseEvent } from "react";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CheckCheckIcon,
  ClockIcon,
  EllipsisIcon,
  FlagIcon,
  FlagOffIcon,
  InboxIcon,
  MailIcon,
  MailOpenIcon,
  ReplyIcon,
  ShieldCheckIcon,
  Trash2Icon,
  Undo2Icon,
  UserRoundIcon,
} from "lucide-react";
import { Button, buttonVariants } from "@7ovr/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@7ovr/ui/dropdown-menu";
import type { Mutation } from "@/contract";
import { useCopy, type Entry } from "@/admin/presentation";

export type Act = (action: Mutation["action"]) => void;

export function ReplyLink({ email }: { email: string }) {
  const t = useCopy();
  return (
    <a
      className={buttonVariants({
        className: "max-md:min-h-11 pointer-coarse:min-h-11",
      })}
      href={"mailto:" + encodeURIComponent(email).replace("%40", "@")}
    >
      <ReplyIcon data-icon="inline-start" aria-hidden="true" />
      {t("Reply", "Odpowiedz")}
    </a>
  );
}

export function DeleteItem({ onClick }: { onClick: () => void }) {
  const t = useCopy();
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={onClick}>
        <Trash2Icon />
        {t("Delete", "Usuń")}
      </DropdownMenuItem>
    </>
  );
}

function ArchiveItem({ entry, action }: { entry: Entry; action: Act }) {
  const t = useCopy();
  return (
    <DropdownMenuItem onClick={() => action(entry.archived ? "restore" : "archive")}>
      {entry.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
      {entry.archived ? t("Restore", "Przywróć") : t("Archive", "Archiwizuj")}
    </DropdownMenuItem>
  );
}

export function RowItems({ entry, open, action }: { entry: Entry; open: () => void; action: Act }) {
  const t = useCopy();
  return (
    <>
      <DropdownMenuItem onClick={open}>
        <InboxIcon />
        {t("Open submission", "Otwórz zgłoszenie")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => action(entry.read ? "unread" : "read")}>
        {entry.read ? <MailIcon /> : <MailOpenIcon />}
        {entry.read
          ? t("Mark as unread", "Oznacz jako nieprzeczytane")
          : t("Mark as read", "Oznacz jako przeczytane")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => action(entry.lastContactAt ? "uncontacted" : "contacted")}>
        {entry.lastContactAt ? <Undo2Icon /> : <CheckCheckIcon />}
        {entry.lastContactAt
          ? t("Mark as unanswered", "Oznacz, że nie odpowiedziano")
          : t("Mark as replied", "Oznacz, że odpowiedziano")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => action(entry.flagged ? "unflag" : "flag")}>
        {entry.flagged ? <FlagOffIcon /> : <FlagIcon />}
        {entry.flagged ? t("Remove flag", "Usuń flagę") : t("Flag", "Oznacz flagą")}
      </DropdownMenuItem>
      {entry.retentionMonths && (
        <DropdownMenuItem onClick={() => action(entry.retentionHold ? "release" : "hold")}>
          {entry.retentionHold ? <ClockIcon /> : <ShieldCheckIcon />}
          {entry.retentionHold
            ? t("Turn on auto-delete", "Włącz automatyczne usuwanie")
            : t("Turn off auto-delete", "Wyłącz automatyczne usuwanie")}
        </DropdownMenuItem>
      )}
      <ArchiveItem entry={entry} action={action} />
      <DeleteItem onClick={() => action("delete")} />
    </>
  );
}

export interface ContactTarget {
  href: string;
  open: () => void;
}

export function EnquiryMenu({
  entry,
  contact,
  busy,
  action,
}: {
  entry: Entry;
  contact: ContactTarget | undefined;
  busy: boolean;
  action: Act;
}) {
  const t = useCopy();
  function follow(event: MouseEvent, target: ContactTarget) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    event.preventDefault();
    if (!busy) target.open();
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="icon"
            variant="secondary"
            title={t("More actions", "Więcej akcji")}
            aria-label={t("More actions", "Więcej akcji")}
          />
        }
      >
        <EllipsisIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 max-w-[calc(100vw-2rem)]">
        <DropdownMenuGroup>
          {contact && (
            <DropdownMenuItem
              render={<a href={contact.href} />}
              onClick={(event) => follow(event, contact)}
            >
              <UserRoundIcon />
              {t("View contact", "Zobacz kontakt")}
            </DropdownMenuItem>
          )}
          {entry.lastContactAt && (
            <DropdownMenuItem onClick={() => action("contacted")}>
              <CheckCheckIcon />
              {t("Record another reply", "Zapisz kolejną odpowiedź")}
            </DropdownMenuItem>
          )}
          <ArchiveItem entry={entry} action={action} />
          <DeleteItem onClick={() => action("delete")} />
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

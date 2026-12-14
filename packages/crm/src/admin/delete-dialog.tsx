"use client";
import { InboxIcon } from "lucide-react";
import { Badge } from "@7ovr/ui/badge";
import { ConfirmDeleteDialog } from "@7ovr/ui/confirm-delete";
import { type Contact } from "@/admin/client";
import {
  useCopy,
  Count,
  Timestamp,
  FormBadge,
  senderLabel,
  type Entry,
} from "@/admin/presentation";

export type DeleteTarget =
  | { kind: "contact"; contact: Pick<Contact, "id" | "email" | "name" | "submissions"> }
  | { kind: "submission"; entry: Entry };

function DeleteSummary({ target }: { target: DeleteTarget }) {
  const t = useCopy();
  const email = target.kind === "contact" ? target.contact.email : target.entry.senderEmail;
  const name =
    target.kind === "contact"
      ? target.contact.name || target.contact.email
      : senderLabel(target.entry);
  return (
    <span className="flex min-w-0 flex-col gap-2.5 border bg-card p-3 text-card-foreground">
      <span className="flex flex-col gap-0.5 wrap-anywhere">
        <bdi className="font-medium">{name}</bdi>
        {email && email !== name && <bdi className="text-muted-foreground">{email}</bdi>}
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        {target.kind === "contact" ? (
          <Badge
            variant="secondary"
            className="h-auto min-h-5 max-w-full flex-wrap gap-x-1.5 gap-y-0.5 whitespace-normal tabular-nums"
          >
            <InboxIcon aria-hidden="true" className="text-muted-foreground" />
            <span className="text-muted-foreground">{t("Submissions", "Zgłoszenia")}</span>
            <Count value={target.contact.submissions} />
          </Badge>
        ) : (
          <>
            <FormBadge label={target.entry.label} />
            <Timestamp date={target.entry.createdAt} />
          </>
        )}
      </span>
    </span>
  );
}

export function DeleteDialog({
  deleting,
  busy,
  onCancel,
  confirmDelete,
}: {
  deleting: DeleteTarget | undefined;
  busy: boolean;
  onCancel: () => void;
  confirmDelete: (target: DeleteTarget) => void;
}) {
  const t = useCopy();
  const deletingContact = deleting?.kind === "contact";
  return (
    <ConfirmDeleteDialog
      open={!!deleting}
      busy={busy}
      title={
        deletingContact
          ? t("Delete contact?", "Usunąć kontakt?")
          : t("Delete submission?", "Usunąć zgłoszenie?")
      }
      description={
        (deletingContact
          ? t(
              "This permanently deletes the submissions grouped under this contact and their consent records, including archived submissions.",
              "Trwale usuniesz zgłoszenia przypisane do tego kontaktu i powiązane zgody, również z archiwum.",
            )
          : t(
              "This permanently deletes only this submission and its consent record.",
              "Trwale usuniesz tylko to zgłoszenie i powiązany z nim zapis zgody.",
            )) +
        " " +
        t("This action can’t be undone.", "Tej operacji nie można cofnąć.")
      }
      summary={deleting && <DeleteSummary target={deleting} />}
      confirmLabel={
        deletingContact
          ? t("Delete contact", "Usuń kontakt")
          : t("Delete submission", "Usuń zgłoszenie")
      }
      onCancel={onCancel}
      onConfirm={() => {
        if (deleting) confirmDelete(deleting);
      }}
    />
  );
}

"use client";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { Trash2Icon } from "lucide-react";
import { useAdminUI } from "@/components/provider";
import {
  AlertDialog,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/alert-dialog";

export function ConfirmDeleteDialog({
  open,
  busy,
  title,
  description,
  confirmLabel,
  summary,
  refused = false,
  finalFocus,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  summary?: ReactNode;
  refused?: boolean;
  finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"];
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const pl = useAdminUI().lang === "pl";
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open && refused) close.current?.focus();
  }, [open, refused]);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <AlertDialogContent
        finalFocus={finalFocus}
        className="data-[size=default]:max-w-md data-[size=default]:sm:max-w-md"
      >
        <AlertDialogHeader className="flex items-center gap-3 text-left sm:items-center">
          <AlertDialogMedia className="mb-0 shrink-0 bg-destructive/10 text-destructive">
            <Trash2Icon aria-hidden="true" />
          </AlertDialogMedia>
          <AlertDialogTitle className="min-w-0 wrap-anywhere">{title}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogDescription className="flex flex-col gap-3 text-pretty">
          {summary}
          {description && <span>{description}</span>}
        </AlertDialogDescription>
        <AlertDialogFooter className="flex-row flex-wrap justify-end gap-3 py-3">
          <AlertDialogCancel ref={close}>
            {refused ? (pl ? "Zamknij" : "Close") : pl ? "Anuluj" : "Cancel"}
          </AlertDialogCancel>
          {!refused && (
            <AlertDialogAction variant="destructive" disabled={busy || !open} onClick={onConfirm}>
              {confirmLabel}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

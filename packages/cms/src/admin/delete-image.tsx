import { useState } from "react";
import { Trash2Icon } from "lucide-react";
import { Button } from "@7ovr/ui/button";
import { ConfirmDeleteDialog } from "@7ovr/ui/confirm-delete";
import { message, post } from "@/admin/client";
import { responses } from "@/admin/responses";
import { useAdminLanguage } from "@/admin/i18n";

export function DeleteImage({
  id,
  filename,
  onDeleted,
}: {
  id: string;
  filename?: string | null | undefined;
  onDeleted: () => void;
}) {
  const { t } = useAdminLanguage();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = filename || t("Image {{id}}", { id: id.slice(0, 8) });
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await post(responses.done, { operation: "deleteImage", id });
      setOpen(false);
      onDeleted();
    } catch (reason) {
      setError(t(message(reason)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="shrink-0 text-destructive"
        aria-label={t("Delete {{title}}", { title: name })}
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        <Trash2Icon aria-hidden="true" />
      </Button>
      <ConfirmDeleteDialog
        open={open}
        busy={busy}
        title={t("Delete {{title}}?", { title: name })}
        description={
          error
            ? ""
            : t(
                "The image and its resized copies are removed for good. Fields with unsaved edits that use it will need another image.",
              )
        }
        summary={
          error && (
            <span role="alert" className="text-destructive">
              {error}
            </span>
          )
        }
        confirmLabel={t("Delete")}
        onCancel={() => {
          if (!busy) setOpen(false);
        }}
        onConfirm={() => void remove()}
      />
    </>
  );
}

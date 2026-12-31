import { useRef, useState, type RefObject } from "react";
import { ConfirmDeleteDialog } from "@7ovr/ui/confirm-delete";
import { message, post, RequestError } from "@/admin/client";
import { responses } from "@/admin/responses";
import { useAdminLanguage } from "@/admin/i18n";

export function DeleteImageDialog({
  image,
  onClose,
  onDeleted,
  focusAfterDelete,
}: {
  image: { id: string; name: string } | null;
  onClose: () => void;
  onDeleted: (id: string) => void;
  focusAfterDelete: RefObject<HTMLElement | null>;
}) {
  const { t } = useAdminLanguage();
  const [shown, setShown] = useState(image);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ text: string; refused: boolean } | null>(null);
  const deleted = useRef(false);
  if (image && image !== shown) {
    setShown(image);
    setFailure(null);
  }
  async function remove(id: string) {
    setBusy(true);
    setFailure(null);
    deleted.current = false;
    try {
      await post(responses.done, { operation: "deleteImage", id });
      deleted.current = true;
      onClose();
      onDeleted(id);
    } catch (reason) {
      setFailure({
        text: t(message(reason)),
        refused: reason instanceof RequestError && reason.status === 409,
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <ConfirmDeleteDialog
      open={image !== null}
      busy={busy}
      refused={failure?.refused ?? false}
      title={t("Delete “{{title}}”?", { title: shown?.name ?? "" })}
      description={
        failure
          ? ""
          : t(
              "The image and its resized copies are removed for good. Fields with unsaved edits that use it will need another image.",
            )
      }
      summary={
        failure && (
          <span role="alert" className="text-destructive">
            {failure.text}
          </span>
        )
      }
      confirmLabel={t("Delete")}
      finalFocus={() => {
        if (!deleted.current) return true;
        deleted.current = false;
        return focusAfterDelete.current ?? false;
      }}
      onCancel={() => {
        if (!busy) onClose();
      }}
      onConfirm={() => {
        if (image) void remove(image.id);
      }}
    />
  );
}

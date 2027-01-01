import { ConfirmDialog } from "@/admin/confirm-dialog";
import { useAdminLanguage } from "@/admin/i18n";

interface DiscardDialogProps {
  open: boolean;
  onKeepEditing: () => void;
  onDiscard: () => void;
}

export function DiscardDialog({ open, onKeepEditing, onDiscard }: DiscardDialogProps) {
  const { t } = useAdminLanguage();
  return (
    <ConfirmDialog
      open={open}
      title={t("Discard unsaved changes?")}
      description={t(
        "Your edits have not been saved as a draft. Discarding them cannot be undone.",
      )}
      cancelLabel={t("Keep editing")}
      confirmLabel={t("Discard changes")}
      onCancel={onKeepEditing}
      onConfirm={onDiscard}
    />
  );
}

import { Checkbox } from "@7ovr/ui/checkbox";
import { Alert, AlertAction, AlertTitle } from "@7ovr/ui/alert";
import { Spinner } from "@7ovr/ui/spinner";
import { Button } from "@7ovr/ui/button";
import { TriangleAlertIcon, XIcon } from "lucide-react";
import type { useDraftRecovery } from "@/admin/use-draft-recovery";
import { useAdminLanguage } from "@/admin/i18n";

const recoveryFailures: Partial<Record<ReturnType<typeof useDraftRecovery>["status"], string>> = {
  unverified: "The recovery copy could not be verified. Unsaved changes could not be restored.",
  revoked: "Your previous sign-in ended. The recovery copy was discarded.",
  rejected: "The recovery copy expired or no longer matches this draft or sign-in.",
  unavailable: "Recovery unavailable. Save your changes before refreshing.",
};

export function RecoveryControl({
  recovery,
  disabled,
  dirty,
  conflicts,
}: {
  recovery: ReturnType<typeof useDraftRecovery>;
  disabled: boolean;
  dirty: boolean;
  conflicts: boolean;
}) {
  const { t } = useAdminLanguage();
  const recoveryFailure = recoveryFailures[recovery.status];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-2 text-sm">
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
        <Checkbox
          checked={recovery.active}
          disabled={disabled || recovery.pending || recovery.enabling}
          onCheckedChange={(checked) => (checked ? recovery.enable() : recovery.discard())}
        />
        {t("Recover edits after a refresh")}
      </label>
      <span
        className="inline-flex items-center gap-1.5 text-muted-foreground"
        role={recovery.active && dirty ? undefined : "status"}
      >
        {recovery.enabling || recovery.checking ? (
          <>
            <Spinner />
            {recovery.enabling ? t("Turning on recovery…") : t("Checking recovery…")}
          </>
        ) : recovery.active && conflicts ? (
          t("Resolve conflicts to resume recovery.")
        ) : recovery.active && dirty ? (
          recovery.ready ? (
            t("Latest edits ready for recovery in this tab for up to 15 minutes.")
          ) : (
            t("Preparing a recovery copy. Wait before refreshing.")
          )
        ) : recovery.active ? (
          t("Recovery on for this tab and sign-in, up to 15 minutes.")
        ) : recovery.status === "reauthenticated" ? (
          t("Recovery is off for this sign-in. Select it again to protect your edits.")
        ) : (
          t("This tab and sign-in only, for up to 15 minutes.")
        )}
      </span>
      {recoveryFailure && (
        <Alert
          variant="warning"
          className="min-h-12 items-center has-data-[slot=alert-action]:pr-14"
        >
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>{t(recoveryFailure)}</AlertTitle>
          <AlertAction className="top-1/2 right-1 -translate-y-1/2">
            <Button
              size="icon"
              variant="ghost"
              className="size-11"
              aria-label={t("Dismiss recovery notice")}
              onClick={recovery.discard}
            >
              <XIcon />
            </Button>
          </AlertAction>
        </Alert>
      )}
    </div>
  );
}

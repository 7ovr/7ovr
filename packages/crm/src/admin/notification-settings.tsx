"use client";
import { useState } from "react";
import { BellIcon } from "lucide-react";
import { Button } from "@7ovr/ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
} from "@7ovr/ui/dialog";
import { notifications, RequestError } from "@/admin/client";
import { useCopy } from "@/admin/presentation";
import type { AlertSettings } from "@/contract";

export function NotificationSettings() {
  const t = useCopy();
  const [value, setValue] = useState<AlertSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = t("Email notifications", "Powiadomienia e-mail");
  async function update(current?: AlertSettings, enabled = !current?.enabled) {
    setError("");
    setBusy(true);
    try {
      setValue(
        await notifications(
          current ? { action: "setOwnerAlerts", enabled, revision: current.revision } : undefined,
        ),
      );
    } catch (reason) {
      if (reason instanceof RequestError && reason.status === 409) {
        setValue(undefined);
        setError(
          t(
            "Settings changed. Reload to continue.",
            "Ustawienia zmieniły się. Odśwież, aby kontynuować.",
          ),
        );
      } else {
        setError(
          t(
            "Could not update notification settings.",
            "Nie udało się zaktualizować ustawień powiadomień.",
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  }
  const status = {
    changed: t(
      "The address or site changed. Enable alerts here or turn them off for all deployments.",
      "Adres lub witryna uległy zmianie. Włącz powiadomienia tutaj albo wyłącz je wszędzie.",
    ),
    off: t("Notifications are off.", "Powiadomienia są wyłączone."),
    ready: t("Ready for new enquiries.", "Powiadomienia są włączone."),
    accepted: t("Last alert accepted for sending.", "Ostatnie powiadomienie przyjęte do wysyłki."),
    limit:
      t(
        "Daily limit reached. Alerts skipped: ",
        "Osiągnięto dzienny limit. Pominięte powiadomienia: ",
      ) + value?.suppressed,
    pending: t("Waiting to send.", "Oczekuje na wysyłkę."),
    failed: t(
      "Alerts are failing. Enquiries still reach your inbox.",
      "Błąd wysyłki. Zapytania nadal trafiają do skrzynki.",
    ),
  };
  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) {
          setValue(undefined);
          void update();
        }
      }}
    >
      <DialogTrigger
        render={<Button disabled={busy} size="icon" variant="ghost" aria-label={title} />}
      >
        <BellIcon />
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t(
              "Alerts link to your private inbox and omit message contents.",
              "Powiadomienia zawierają link do prywatnej skrzynki bez treści wiadomości.",
            )}
          </DialogDescription>
        </DialogHeader>
        {value && (
          <>
            <Button
              type="button"
              className="h-auto min-h-11 justify-between whitespace-normal"
              variant="secondary"
              role="switch"
              aria-checked={value.enabled}
              aria-busy={busy}
              disabled={busy}
              onClick={() => void update(value)}
            >
              {t("New enquiries", "Nowe zapytania")}
              <span
                aria-hidden="true"
                className="flex h-5 w-9 shrink-0 rounded-full bg-muted-foreground p-0.5 data-[on=true]:bg-primary"
                data-on={value.enabled}
              >
                <span
                  className="size-4 rounded-full bg-background data-[on=true]:ml-auto"
                  data-on={value.enabled}
                />
              </span>
            </Button>
            <p className="break-all">{value.recipient}</p>
            {value.status === "changed" && (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void update(value, false)}
              >
                {t("Turn off everywhere", "Wyłącz wszędzie")}
              </Button>
            )}
          </>
        )}
        <p role="status" className="text-sm text-muted-foreground">
          {busy ? t("Updating…", "Aktualizowanie…") : value ? status[value.status] : ""}
        </p>
        {error && (
          <div role="alert" className="flex flex-col gap-2">
            <p>{error}</p>
            <Button variant="secondary" disabled={busy} onClick={() => void update()}>
              {t("Reload", "Odśwież")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

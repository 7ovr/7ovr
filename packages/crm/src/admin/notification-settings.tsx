"use client";
import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { useEffect, useId, useRef, useState } from "react";
import {
  BellIcon,
  BellOffIcon,
  CheckCircle2Icon,
  CircleAlertIcon,
  ClockIcon,
  LockKeyholeIcon,
  MailIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Alert, AlertDescription } from "@7ovr/ui/alert";
import { Field, FieldGroup } from "@7ovr/ui/field";
import { Separator } from "@7ovr/ui/separator";
import { Skeleton } from "@7ovr/ui/skeleton";
import { Spinner } from "@7ovr/ui/spinner";
import { mailArt } from "@/mail-art";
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

const statusColor = {
  ready: "text-success",
  accepted: "text-success",
  pending: "text-info",
  failed: "text-destructive",
  limit: "text-warning",
  changed: "text-warning",
  off: "text-muted-foreground",
};

export function useNotificationControls(available: boolean, inbox: boolean) {
  const signal = useSessionSignal();
  const t = useCopy();
  const bell = useRef<HTMLButtonElement>(null);
  const [off, setOff] = useState(false);
  const pending = useRef<Promise<AlertSettings> | null>(null);

  useEffect(() => {
    if (!available || !inbox) return;
    const check = notifications(undefined, signal);
    pending.current = check;
    void check
      .catch(() => undefined)
      .then((settings) => {
        if (pending.current !== check) return;
        pending.current = null;
        setOff(settings?.status === "off");
      });
    return () => {
      pending.current = null;
      setOff(false);
    };
  }, [available, inbox, signal]);

  function showStatus(status: AlertSettings["status"] | undefined) {
    // A settings read or write supersedes the earlier background check.
    pending.current = null;
    setOff(inbox && status === "off");
  }

  return {
    bell: available && <NotificationSettings ref={bell} onStatus={showStatus} />,
    notice: available && inbox && off && (
      <Alert
        role="note"
        className="col-span-full basis-full border-info/30 bg-info/10 text-info md:mb-2"
      >
        <MailIcon aria-hidden="true" />
        <div className="flex min-w-0 flex-wrap items-center gap-x-3">
          <AlertDescription className="min-w-0 flex-1 basis-44 text-foreground">
            {t(
              "Get an email when a new enquiry arrives.",
              "Możesz otrzymywać e‑maile o nowych zapytaniach.",
            )}
          </AlertDescription>
          <Button
            type="button"
            variant="link"
            className="h-auto px-0 text-info max-md:min-h-11"
            onClick={() => bell.current?.click()}
          >
            {t("Set up notifications", "Ustaw powiadomienia")}
          </Button>
        </div>
      </Alert>
    ),
  };
}

function NotificationSettings({
  ref,
  onStatus,
}: {
  ref: React.RefObject<HTMLButtonElement | null>;
  onStatus: (status: AlertSettings["status"] | undefined) => void;
}) {
  const signal = useSessionSignal();
  const t = useCopy();
  const statusId = useId();
  const [value, setValue] = useState<AlertSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = t("Email notifications", "Powiadomienia e-mail");
  const updating = t("Updating…", "Aktualizowanie…");
  async function update(current?: AlertSettings, enabled = !current?.enabled) {
    setError("");
    setBusy(true);
    try {
      const settings = await notifications(
        current ? { action: "setOwnerAlerts", enabled, revision: current.revision } : undefined,
        signal,
      );
      setValue(settings);
      onStatus(settings.status);
    } catch (reason) {
      onStatus(undefined);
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
  const StatusIcon =
    value?.status === "failed"
      ? CircleAlertIcon
      : value?.status === "limit" || value?.status === "changed"
        ? TriangleAlertIcon
        : value?.status === "pending"
          ? ClockIcon
          : value?.enabled
            ? CheckCircle2Icon
            : BellOffIcon;
  const label = t("New enquiries", "Nowe zapytania");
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
        ref={ref}
        render={<Button disabled={busy} variant="ghost" size="icon" aria-label={title} />}
      >
        <BellIcon aria-hidden="true" />
      </DialogTrigger>
      <DialogContent finalFocus={ref} className="gap-0 p-0 shadow-xl sm:max-w-md">
        <DialogHeader className="gap-0">
          <div
            className="ovr-notification-art flex h-24 items-center justify-center"
            aria-hidden="true"
          >
            <svg width="63" height="45" viewBox="0 0 21 15" shapeRendering="crispEdges">
              {mailArt.map((row, y) => {
                let x = 0;
                return row.map(({ width, color }) => {
                  x += width;
                  return (
                    color && (
                      <rect key={x} x={x - width} y={y} width={width} height="1" fill={color} />
                    )
                  );
                });
              })}
            </svg>
          </div>
          <div className="flex flex-col items-center gap-2 px-5 pt-1 pb-5 text-center sm:px-7">
            <DialogTitle className="text-xl leading-tight tracking-tight">{title}</DialogTitle>
            <DialogDescription className="max-w-80 text-pretty leading-5">
              {t(
                "Get a private inbox link when someone sends an enquiry.",
                "Wyślemy Ci link do każdego nowego zapytania.",
              )}
            </DialogDescription>
          </div>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-3 px-4 pb-5 sm:px-6 sm:pb-6">
          {value && (
            <FieldGroup className="gap-0 border">
              <Field
                orientation="horizontal"
                className="relative min-h-16 gap-3 px-4 py-3 hover:bg-muted/50"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-sm font-medium">{label}</span>
                  <span
                    id={statusId}
                    role="status"
                    className="flex items-start gap-1.5 text-xs leading-4 text-muted-foreground"
                  >
                    {busy ? (
                      <Spinner aria-hidden="true" />
                    ) : (
                      <StatusIcon
                        aria-hidden="true"
                        className={`size-4 shrink-0 ${statusColor[value.status]}`}
                      />
                    )}
                    {busy ? updating : status[value.status]}
                  </span>
                </div>
                <Button
                  type="button"
                  className="static size-11 shrink-0 p-0 after:absolute after:inset-0"
                  variant="ghost"
                  role="switch"
                  aria-label={label}
                  aria-describedby={statusId}
                  aria-checked={value.enabled}
                  aria-busy={busy}
                  disabled={busy}
                  onClick={() => void update(value)}
                >
                  <span
                    aria-hidden="true"
                    className="ovr-notification-switch"
                    data-on={value.enabled}
                  >
                    <span />
                  </span>
                </Button>
              </Field>
              <Separator />
              <div className="flex min-w-0 items-center gap-3 bg-muted/50 px-4 py-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-xs text-muted-foreground">
                    {t("Send to", "Adres odbiorcy")}
                  </span>
                  <bdi className="text-sm font-medium wrap-anywhere">{value.recipient}</bdi>
                </div>
                <LockKeyholeIcon
                  className="size-4 shrink-0 text-muted-foreground"
                  role="img"
                  aria-label={t(
                    "Set by the site administrator",
                    "Adres ustawiony przez administratora",
                  )}
                />
              </div>
            </FieldGroup>
          )}
          {busy && !value && (
            <Skeleton className="h-32">
              <span role="status" className="sr-only">
                {updating}
              </span>
            </Skeleton>
          )}
          {value?.status === "changed" && (
            <Button
              type="button"
              className="h-auto min-h-11 whitespace-normal"
              variant="secondary"
              disabled={busy}
              onClick={() => void update(value, false)}
            >
              {t("Turn off everywhere", "Wyłącz wszędzie")}
            </Button>
          )}
          {error && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertDescription>{error}</AlertDescription>
              <Button
                className="mt-1 min-h-11"
                variant="secondary"
                disabled={busy}
                onClick={() => void update()}
              >
                {t("Reload", "Odśwież")}
              </Button>
            </Alert>
          )}
          <p className="flex items-start justify-center gap-2 pt-1 text-xs leading-5 text-muted-foreground">
            <ShieldCheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              {t(
                "Emails exclude visitor details and message content.",
                "E-mail nie zawiera danych nadawcy ani treści zapytania.",
              )}
            </span>
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

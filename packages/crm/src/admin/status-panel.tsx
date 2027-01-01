"use client";
import { useId, type ReactNode } from "react";
import { CheckCheckIcon, ClockIcon, FlagIcon, MailOpenIcon, type LucideIcon } from "lucide-react";
import type { Detail } from "@/contract";
import { overdue } from "@/admin/client";
import { Moment, useCopy } from "@/admin/presentation";
import { Switch } from "@/admin/switch";
import type { Act } from "@/admin/enquiry-actions";

function Setting({
  icon: Icon,
  label,
  checked,
  busy,
  on,
  off,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  checked: boolean;
  busy: boolean;
  on?: ReactNode;
  off?: ReactNode;
  onChange: () => void;
}) {
  const id = useId();
  const described = on || off;
  return (
    <div className="relative flex min-w-0 items-start gap-2 px-4 hover:bg-muted/50">
      <Icon aria-hidden="true" className="mt-3.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 py-3">
        <span id={id} className="block text-sm leading-5 font-medium wrap-anywhere">
          {label}
        </span>
        {described && (
          <span
            id={id + "-hint"}
            className="grid text-xs leading-4 text-muted-foreground *:col-start-1 *:row-start-1"
          >
            <span className={checked ? undefined : "invisible"}>{on}</span>
            <span className={checked ? "invisible" : undefined}>{off}</span>
          </span>
        )}
      </div>
      <Switch
        checked={checked}
        aria-labelledby={id}
        aria-describedby={described ? id + "-hint" : undefined}
        aria-disabled={busy}
        onClick={() => {
          if (!busy) onChange();
        }}
      />
    </div>
  );
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-b py-2 last:border-b-0">
      <h3 id={id} className="px-4 pt-2 pb-1 text-xs font-medium text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function StatusPanel({
  item,
  busy,
  action,
  children,
}: {
  item: Detail;
  busy: boolean;
  action: Act;
  children: ReactNode;
}) {
  const t = useCopy();
  const months = item.retentionMonths;
  return (
    <div className="min-w-0 border-t bg-card @min-[46rem]/enquiry:border-t-0 @min-[46rem]/enquiry:border-l">
      {children}
      <Group title={t("Status", "Status")}>
        <Setting
          icon={MailOpenIcon}
          label={t("Read", "Przeczytane")}
          checked={item.read}
          busy={busy}
          onChange={() => action(item.read ? "unread" : "read")}
        />
        <Setting
          icon={CheckCheckIcon}
          label={t("Replied", "Odpowiedziano")}
          checked={!!item.lastContactAt}
          busy={busy}
          on={item.lastContactAt && <Moment date={item.lastContactAt} />}
          off={t("Turn on after you reply.", "Włącz, gdy odpowiesz.")}
          onChange={() => action(item.lastContactAt ? "uncontacted" : "contacted")}
        />
        <Setting
          icon={FlagIcon}
          label={t("Flagged", "Z flagą")}
          checked={!!item.flagged}
          busy={busy}
          onChange={() => action(item.flagged ? "unflag" : "flag")}
        />
      </Group>
      {months && (
        <Group title={t("Storage", "Przechowywanie")}>
          <Setting
            icon={ClockIcon}
            label={t("Delete automatically", "Usuwaj automatycznie")}
            checked={!item.retentionHold}
            busy={busy}
            on={
              months === 1
                ? t(
                    "After 1 month without contact with this person.",
                    "Po miesiącu bez kontaktu z tą osobą.",
                  )
                : t(
                    `After ${months} months without contact with this person.`,
                    `Po ${months} miesiącach bez kontaktu z tą osobą.`,
                  )
            }
            off={
              overdue(item)
                ? t(
                    "Kept until you delete it. Turning this on may delete it soon.",
                    "Zostanie, dopóki go nie usuniesz. Po włączeniu może wkrótce zniknąć.",
                  )
                : t("Kept until you delete it.", "Zostanie, dopóki go nie usuniesz.")
            }
            onChange={() => action(item.retentionHold ? "release" : "hold")}
          />
        </Group>
      )}
    </div>
  );
}

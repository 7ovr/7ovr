"use client";

import { useEffect, useRef, useState } from "react";
import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { DownloadIcon } from "lucide-react";
import { Button } from "@7ovr/ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@7ovr/ui/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@7ovr/ui/select";
import { Spinner } from "@7ovr/ui/spinner";
import { useCopy } from "@/admin/presentation";
import { downloadCsv, type Page, RequestError } from "@/admin/client";
import { csvLimits, exportOptions, type Listing } from "@/contract";

interface Props {
  page: Page;
  forms: Listing["forms"];
  status: string;
  onExpired: () => void;
}

function Choice({
  label,
  value,
  items,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const t = useCopy();
  return (
    <div className="grid min-w-0 gap-1">
      <span className="text-sm font-medium">{label}</span>
      <Select
        items={items}
        value={value || null}
        disabled={disabled}
        onValueChange={(next) => {
          if (next) onChange(next);
        }}
      >
        <SelectTrigger aria-label={label} className="w-full min-w-0 max-md:min-h-11">
          <SelectValue className="min-w-0 truncate" placeholder={t("Choose…", "Wybierz…")} />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

function choices(fields: { name: string; label: string }[]) {
  return fields.map(({ name, label }) => ({ value: name, label: label + " (" + name + ")" }));
}

function ExportForm({ page, forms, status, onExpired, close }: Props & { close: () => void }) {
  const t = useCopy();
  const directory = page.folder === "contacts";
  const [kind, setKind] = useState(directory ? "contacts" : "enquiries");
  const eligible = forms.filter(
    (f) => f.consent?.length && f.emails?.length && (!page.form || f.name === page.form),
  );
  const [form, setForm] = useState(eligible.length === 1 ? eligible[0]!.name : "");
  const [field, setField] = useState("");
  const [email, setEmail] = useState("");
  const [delimiter, setDelimiter] = useState(t(",", ";"));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lifetime = useSessionSignal();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const selected = eligible.find((f) => f.name === form);
  const consent = kind === "consent";
  const source = selected?.emails?.length === 1 ? selected.emails[0]!.name : email;
  const title = directory ? t("Contacts", "Kontakty") : t("Submissions", "Zgłoszenia");
  const filters = [
    (consent ? selected?.label : forms.find((f) => f.name === page.form)?.label) ??
      t("All forms", "Wszystkie formularze"),
    status,
  ];
  if (page.search) filters.push("“" + page.search + "”");

  async function download() {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setError("");
    setBusy(true);
    try {
      const options = exportOptions.parse({
        kind,
        delimiter,
        language: t("en", "pl"),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        status: page.status,
        sort: page.sort.column,
        direction: page.sort.direction,
        ...(page.search && { query: page.search }),
        ...(page.form && { form: page.form }),
        ...(consent && { form, field, email: source }),
      });
      await downloadCsv(
        options,
        lifetime ? AbortSignal.any([lifetime, abort.signal]) : abort.signal,
      );
      if (!abort.signal.aborted) close();
    } catch (reason) {
      if (lifetime?.aborted || abort.signal.aborted) return;
      const code = reason instanceof RequestError ? reason.status : 0;
      if (code === 401) return onExpired();
      const messages: Record<number, string> = {
        404: t("Nothing matches these filters.", "Brak pasujących danych do eksportu."),
        413: t(
          "Too much data. Narrow the filters and try again.",
          "Za dużo danych. Zawęź filtry i spróbuj ponownie.",
        ),
        429: t(
          "Another export is in progress. Try again shortly.",
          "Inny eksport jest w toku. Spróbuj ponownie za chwilę.",
        ),
        504: t(
          "Export timed out. Narrow the filters and try again.",
          "Przekroczono czas eksportu. Zawęź filtry i spróbuj ponownie.",
        ),
      };
      setError(
        messages[code] ??
          t(
            "Could not export. Try again.",
            "Nie udało się wyeksportować danych. Spróbuj ponownie.",
          ),
      );
    } finally {
      controller.current = null;
      setBusy(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">{t("Export CSV", "Eksport CSV")}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {t("All filtered results", "Wszystkie wyniki po filtrowaniu")} · {filters.join(" · ")}
          <span className="block mt-1">
            {t(
              `Up to ${csvLimits.rows.toLocaleString("en")} rows and ${csvLimits.mebibytes} MB per file.`,
              `Maksymalnie ${csvLimits.rows.toLocaleString("pl")} wierszy i ${csvLimits.mebibytes} MB na plik.`,
            )}
          </span>
        </DialogDescription>
      </DialogHeader>
      {!directory && eligible.length ? (
        <Choice
          label={t("Records", "Dane")}
          value={kind}
          disabled={busy}
          onChange={(next) => {
            setKind(next);
            setError("");
          }}
          items={[
            { value: "enquiries", label: title },
            { value: "consent", label: t("Newsletter consent records", "Zgody na newsletter") },
          ]}
        />
      ) : (
        <p className="font-medium">{title}</p>
      )}
      {consent && (
        <>
          <Choice
            label={t("Newsletter form", "Formularz newslettera")}
            items={choices(eligible)}
            value={form}
            disabled={busy || eligible.length === 1}
            onChange={(next) => {
              setForm(next);
              setField("");
              setEmail("");
              setError("");
            }}
          />
          {selected?.consent && (
            <Choice
              label={t("Consent field", "Pole zgody")}
              items={choices(selected.consent)}
              value={field}
              disabled={busy}
              onChange={(next) => {
                setField(next);
                setError("");
              }}
            />
          )}
          {selected?.emails && selected.emails.length > 1 && (
            <Choice
              label={t("Email field", "Pole e-mail")}
              items={choices(selected.emails)}
              value={email}
              disabled={busy}
              onChange={(next) => {
                setEmail(next);
                setError("");
              }}
            />
          )}
          <p className="text-sm text-muted-foreground">
            {t(
              "Choose the newsletter opt-in only. Each row records a past choice. Verify current permission before sending email.",
              "Wybierz tylko zgodę na newsletter. Każdy wiersz dokumentuje wcześniejszy wybór. Przed wysyłką sprawdź aktualną zgodę.",
            )}
          </p>
        </>
      )}
      <Choice
        label={t("Delimiter", "Separator")}
        value={delimiter}
        disabled={busy}
        onChange={(next) => {
          setDelimiter(next);
          setError("");
        }}
        items={[
          { value: ",", label: t("Comma (,)", "Przecinek (,)") },
          { value: ";", label: t("Semicolon (;)", "Średnik (;)") },
        ]}
      />
      <p className="text-sm text-muted-foreground">
        {t(
          "The file contains personal data. Deleting something here won’t delete downloaded copies.",
          "Plik zawiera dane osobowe. Usunięcie danych w panelu nie usuwa pobranych kopii.",
        )}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="secondary" className="max-md:min-h-11!" />}>
          {t("Cancel", "Anuluj")}
        </DialogClose>
        <Button
          className="max-md:min-h-11!"
          disabled={busy || (consent && (!form || !field || !source))}
          onClick={() => void download()}
        >
          {busy ? <Spinner /> : <DownloadIcon data-icon="inline-start" />}
          {busy ? t("Preparing…", "Przygotowywanie…") : t("Download CSV", "Pobierz CSV")}
        </Button>
      </DialogFooter>
    </>
  );
}

export function ExportDialog({ disabled, ...props }: Props & { disabled: boolean }) {
  const t = useCopy();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            data-grow=""
            variant="secondary"
            className="max-[380px]:w-[var(--list-height)]"
            title={t("Export CSV", "Eksport CSV")}
            disabled={disabled}
          />
        }
      >
        <DownloadIcon data-icon="inline-start" />
        <span className="max-[380px]:sr-only">{t("Export CSV", "Eksport CSV")}</span>
      </DialogTrigger>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-md">
        {open && <ExportForm {...props} close={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

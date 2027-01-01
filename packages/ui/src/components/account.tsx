"use client";
import { useId, useState } from "react";
import {
  CircleAlertIcon,
  LanguagesIcon,
  SunMoonIcon,
  UserRoundIcon,
  LogOutIcon,
  type LucideIcon,
} from "lucide-react";
import { AdminRoot } from "@/components/shell";
import { useAdminUI, type AdminLanguage } from "@/components/provider";
import { Brand, type AdminBrand } from "@/components/brand";
import { Button } from "@/components/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/alert";
import { Spinner } from "@/components/spinner";
import { Separator } from "@/components/separator";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/select";
import { Avatar, AvatarFallback } from "@/components/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/popover";
import { Flag, type FlagCode } from "@/components/flag";
import { Field, FieldGroup, FieldLabel } from "@/components/field";
import { Input } from "@/components/input";

const polish = {
  "Account settings": "Ustawienia konta",
  "Sign out": "Wyloguj się",
  "Save your edits in all CMS tabs before signing out. Signing out discards unsaved edits and recovery copies.":
    "Przed wylogowaniem zapisz zmiany we wszystkich kartach CMS. Wylogowanie usuwa niezapisane zmiany i kopie do odzyskania.",
  "Interface language": "Język panelu",
  English: "Angielski",
  Polish: "Polski",
  Theme: "Motyw",
  System: "Systemowy",
  Light: "Jasny",
  Dark: "Ciemny",
  "Sign in": "Zaloguj się",
  "Enter the editor password for this site.": "Wpisz hasło redaktora tej witryny.",
  Password: "Hasło",
  "Password is required.": "Hasło jest wymagane.",
  "Your session ended. Sign in again to continue.":
    "Sesja zakończyła się. Zaloguj się ponownie, aby kontynuować.",
  "Could not start a session. Check that cookies are allowed.":
    "Nie udało się rozpocząć sesji. Sprawdź, czy przeglądarka zezwala na pliki cookie.",
  "Incorrect password.": "Nieprawidłowe hasło.",
  "Password required": "Wpisz hasło",
  "Sign-in failed": "Nie udało się zalogować",
};
function useAccountCopy() {
  const { lang } = useAdminUI();
  return (key: keyof typeof polish) => (lang === "pl" ? polish[key] : key);
}

export function SignIn({
  brand,
  passwordId,
  maxLength,
  changeInterfaceLanguage,
  error,
  expired = false,
  failure,
  busy,
  onSubmit,
}: {
  brand: AdminBrand | undefined;
  passwordId: string;
  maxLength?: number;
  changeInterfaceLanguage: (value: AdminLanguage) => void;
  error: string;
  expired?: boolean;
  failure?: "password" | "session" | undefined;
  busy: boolean;
  onSubmit: (password: string) => void;
}) {
  const t = useAccountCopy();
  const [passwordMissing, setPasswordMissing] = useState(false);
  const [edited, setEdited] = useState(false);
  const message = passwordMissing
    ? t("Password is required.")
    : edited
      ? ""
      : failure === "password"
        ? t("Incorrect password.")
        : failure === "session"
          ? t("Could not start a session. Check that cookies are allowed.")
          : error;
  const invalid = passwordMissing || (failure === "password" && !!message);
  const showExpiry = expired && !message && !busy;
  return (
    <AdminRoot className="flex min-h-dvh items-center justify-center bg-background p-6 max-md:ps-[max(1.25rem,env(safe-area-inset-left))] max-md:pe-[max(1.25rem,env(safe-area-inset-right))] max-md:pt-[max(1rem,env(safe-area-inset-top))] max-md:pb-[max(1rem,env(safe-area-inset-bottom))] font-sans text-foreground antialiased">
      <div className="flex w-full max-w-[22rem] flex-col items-stretch gap-5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const password = new FormData(event.currentTarget).get("password");
            if (typeof password === "string") {
              setEdited(false);
              onSubmit(password);
            }
          }}
        >
          <FieldGroup className="gap-4">
            {/* The prompt and error share a slot so validation keeps the brand and controls still. */}
            <header className="flex min-h-38 flex-col items-center justify-end gap-3 text-center">
              <Brand brand={brand} />
              <div className="flex min-h-[3.875rem] w-full flex-col justify-center gap-1">
                <h1 className={message ? "sr-only" : "text-document-title"}>{t("Sign in")}</h1>
                {message ? (
                  <Alert variant="destructive" id={passwordId + "-error"}>
                    <CircleAlertIcon aria-hidden="true" />
                    <AlertTitle>
                      {passwordMissing ? t("Password required") : t("Sign-in failed")}
                    </AlertTitle>
                    <AlertDescription className="min-w-0 wrap-anywhere">{message}</AlertDescription>
                  </Alert>
                ) : showExpiry ? (
                  <p
                    id={passwordId + "-notice"}
                    role="status"
                    className="text-sm text-muted-foreground"
                  >
                    {t("Your session ended. Sign in again to continue.")}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("Enter the editor password for this site.")}
                  </p>
                )}
              </div>
            </header>
            <Field data-invalid={invalid || undefined}>
              <FieldLabel htmlFor={passwordId}>{t("Password")}</FieldLabel>
              <Input
                id={passwordId}
                name="password"
                maxLength={maxLength}
                type="password"
                autoComplete="current-password"
                enterKeyHint="go"
                aria-invalid={invalid || undefined}
                aria-describedby={
                  message ? passwordId + "-error" : showExpiry ? passwordId + "-notice" : undefined
                }
                onInvalid={(event) => {
                  event.preventDefault();
                  setPasswordMissing(true);
                  event.currentTarget.focus();
                }}
                onChange={() => {
                  setPasswordMissing(false);
                  setEdited(true);
                }}
                required
                autoFocus
              />
            </Field>
            <Button type="submit" disabled={busy} className="relative w-full">
              {busy && <Spinner className="absolute left-3" />}
              {t("Sign in")}
            </Button>
          </FieldGroup>
        </form>

        <Separator />
        <Preferences onChange={changeInterfaceLanguage} />
      </div>
    </AdminRoot>
  );
}

export function AccountMenu({
  changeInterfaceLanguage,
  busy,
  onSignOut,
  cmsSession = false,
}: {
  cmsSession?: boolean;
  changeInterfaceLanguage: (value: AdminLanguage) => void;
  busy: boolean;
  onSignOut: () => void;
}) {
  const t = useAccountCopy();
  const warningId = useId();
  return (
    <Popover>
      <PopoverTrigger
        aria-label={t("Account settings")}
        className="ml-auto"
        render={<Button variant="ghost" size="icon" />}
      >
        <Avatar aria-hidden="true">
          <AvatarFallback>
            <UserRoundIcon />
          </AvatarFallback>
        </Avatar>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={t("Account settings")}
        className="w-84 max-w-[calc(100vw-1rem)] p-3 [&_[data-slot=preference-label]]:text-[0.8125rem] [&_[data-slot=preference-label]]:font-normal"
      >
        <Preferences onChange={changeInterfaceLanguage} />
        <Separator />
        {cmsSession && (
          <p id={warningId} className="text-sm text-muted-foreground">
            {t(
              "Save your edits in all CMS tabs before signing out. Signing out discards unsaved edits and recovery copies.",
            )}
          </p>
        )}
        <Button
          aria-describedby={cmsSession ? warningId : undefined}
          variant="destructive"
          size="sm"
          className="border-destructive/50"
          aria-label={t("Sign out")}
          title={t("Sign out")}
          disabled={busy}
          onClick={onSignOut}
        >
          <LogOutIcon aria-hidden="true" />
          {t("Sign out")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
function Preferences({ onChange }: { onChange: (value: AdminLanguage) => void }) {
  const t = useAccountCopy();
  const { lang: uiLanguage, theme, changeTheme } = useAdminUI();
  return (
    <div className="grid w-full gap-2">
      <PreferenceSelect
        label={t("Interface language")}
        icon={LanguagesIcon}
        value={uiLanguage}
        items={[
          { value: "en", label: t("English"), flag: "en" },
          { value: "pl", label: t("Polish"), flag: "pl" },
        ]}
        onChange={(value) => {
          if (value === "en" || value === "pl") onChange(value);
        }}
      />
      <PreferenceSelect
        label={t("Theme")}
        icon={SunMoonIcon}
        value={theme}
        items={[
          { value: "system", label: t("System") },
          { value: "light", label: t("Light") },
          { value: "dark", label: t("Dark") },
        ]}
        onChange={(value) => {
          if (value === "system" || value === "light" || value === "dark") changeTheme(value);
        }}
      />
    </div>
  );
}
function PreferenceSelect({
  label,
  icon: Icon,
  value,
  items,
  onChange,
}: {
  label: string;
  icon: LucideIcon;
  value: string;
  items: { value: string; label: string; flag?: FlagCode }[];
  onChange: (value: string) => void;
}) {
  const flag = items.find((item) => item.value === value)?.flag;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span data-slot="preference-label" className="text-[0.9375rem] font-medium text-foreground">
        {label}
      </span>
      <Select
        items={items}
        value={value}
        onValueChange={(v) => {
          if (v) onChange(v);
        }}
      >
        <SelectTrigger
          size="sm"
          aria-label={label}
          className="w-32 max-w-full shrink-0 gap-1 px-2 text-xs"
        >
          {flag ? <Flag code={flag} /> : <Icon aria-hidden="true" className="size-3.5" />}
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end" alignItemWithTrigger={false}>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.flag && <Flag code={item.flag} className="self-center" />}
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

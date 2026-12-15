"use client";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  createAnalyticsClient,
  serverSnapshot,
  type AnalyticsClient,
  type AnalyticsClientOptions,
  type AnalyticsPage,
} from "@/client";

export type { AnalyticsClient, AnalyticsPage, ConsentDecision, ConsentSnapshot } from "@/client";

const Analytics = createContext<AnalyticsClient | null>(null);

export function AnalyticsProvider({
  children,
  client,
  ...options
}: AnalyticsClientOptions & { children: ReactNode; client?: AnalyticsClient }) {
  const [value] = useState(() => client ?? createAnalyticsClient(options));
  useEffect(() => value.start(), [value]);
  return <Analytics.Provider value={value}>{children}</Analytics.Provider>;
}

function useClient() {
  const client = useContext(Analytics);
  if (!client) throw new Error("Render analytics components inside AnalyticsProvider");
  return client;
}

export function useAnalyticsConsent() {
  const client = useClient();
  const snapshot = useSyncExternalStore(client.subscribe, client.getSnapshot, () => serverSnapshot);
  return {
    ...snapshot,
    grant: client.grant,
    deny: client.deny,
    reopen: client.reopen,
    close: client.close,
  };
}

export function PageView({ page }: { page: AnalyticsPage | null | undefined }) {
  const client = useClient();
  const path = page?.path;
  const signature = page?.signature;
  useEffect(
    () => (path && signature ? client.track({ path, signature }) : undefined),
    [client, path, signature],
  );
  return null;
}

export interface ConsentCopy {
  title: string;
  description: string;
  accept: string;
  reject: string;
  policy: string;
  close: string;
  error: string;
}

export const consentCopy: Record<"en" | "pl", ConsentCopy> = {
  en: {
    title: "Visit statistics",
    description:
      "With your permission, we use a cookie with a random ID to count visits. We record which pages this browser views, on which days and how often. We don’t store your IP address. You can change your choice at any time.",
    accept: "Allow",
    reject: "Decline",
    policy: "Privacy policy",
    close: "Close",
    error:
      "Could not save your choice. Check your connection and that the browser allows site storage, then try again.",
  },
  pl: {
    title: "Statystyki odwiedzin",
    description:
      "Za Twoją zgodą używamy pliku cookie z losowym identyfikatorem. Zapisujemy, które strony wyświetla ta przeglądarka, w jakie dni i ile razy. Nie zapisujemy Twojego adresu IP. Decyzję możesz zmienić w każdej chwili.",
    accept: "Zezwól",
    reject: "Odrzuć",
    policy: "Polityka prywatności",
    close: "Zamknij",
    error:
      "Nie udało się zapisać wyboru. Sprawdź połączenie i czy przeglądarka pozwala witrynie zapisywać dane, a potem spróbuj ponownie.",
  },
};

export interface ConsentPanelProps {
  position?: "bottom-right" | "bottom-left" | "top-right" | "top-left" | "bottom-center";
  theme?: "auto" | "light" | "dark";
  language?: "en" | "pl";
  copy?: Partial<ConsentCopy>;
  policyUrl?: string;
  className?: string;
}

export function ConsentPanel({
  position = "bottom-right",
  theme = "auto",
  language = "en",
  copy,
  policyUrl,
  className,
}: ConsentPanelProps) {
  const consent = useAnalyticsConsent();
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const text = { ...consentCopy[language], ...copy };
  const visible = consent.ready && (consent.decision === null || consent.open);
  const reopened = visible && consent.open && consent.decision !== null;
  useEffect(() => {
    if (reopened) panel.current?.focus();
  }, [reopened]);
  if (!visible) return null;
  return (
    <section
      ref={panel}
      className={className ? "ovr-consent " + className : "ovr-consent"}
      data-position={position}
      data-theme={theme}
      lang={language}
      tabIndex={-1}
      aria-labelledby={id + "title"}
      aria-describedby={id + "text"}
      onKeyDown={(event) => {
        if (event.key === "Escape" && consent.decision !== null) consent.close();
      }}
    >
      <h2 id={id + "title"} className="ovr-consent-title">
        {text.title}
      </h2>
      <p id={id + "text"} className="ovr-consent-text">
        {text.description}
        {policyUrl && (
          <>
            {" "}
            <a href={policyUrl}>{text.policy}</a>
          </>
        )}
      </p>
      {consent.failed && (
        <p role="alert" className="ovr-consent-error">
          {text.error}
        </p>
      )}
      <div className="ovr-consent-actions">
        <button
          type="button"
          className="ovr-consent-button"
          aria-pressed={consent.decision === "denied"}
          disabled={consent.saving}
          onClick={() => void consent.deny()}
        >
          {text.reject}
        </button>
        <button
          type="button"
          className="ovr-consent-button"
          aria-pressed={consent.decision === "granted"}
          disabled={consent.saving}
          onClick={() => void consent.grant()}
        >
          {text.accept}
        </button>
      </div>
      {consent.decision !== null && (
        <button
          type="button"
          className="ovr-consent-close"
          aria-label={text.close}
          onClick={consent.close}
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </section>
  );
}

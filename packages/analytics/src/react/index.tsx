"use client";
import {
  cloneElement,
  createElement,
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactElement,
  type HTMLAttributes,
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
  active?: string;
  close: string;
  error: string;
  pending?: string;
}

export const consentCopy: Record<"en" | "pl", ConsentCopy> = {
  en: {
    title: "Visit statistics",
    pending:
      "Counting has stopped. We’ll retry removing this browser’s data when you reconnect or return.",
    description:
      "With your permission, we use a cookie with a random ID to count visits. We record which pages this browser views, on which days and how often. We don’t store your IP address. You can change your choice at any time.",
    accept: "Allow",
    reject: "Decline",
    policy: "Privacy policy",
    active: "Active",
    close: "Close",
    error:
      "Could not save your choice. Check your connection and that the browser allows site storage, then try again.",
  },
  pl: {
    title: "Statystyki odwiedzin",
    pending:
      "Zliczanie zostało zatrzymane. Ponowimy próbę usunięcia danych po odzyskaniu połączenia lub przy kolejnej wizycie.",
    description:
      "Za Twoją zgodą używamy pliku cookie z losowym identyfikatorem. Zapisujemy, które strony wyświetla ta przeglądarka, w jakie dni i ile razy. Nie zapisujemy Twojego adresu IP. Decyzję możesz zmienić w każdej chwili.",
    accept: "Zezwól",
    reject: "Odrzuć",
    policy: "Polityka prywatności",
    active: "Aktywne",
    close: "Zamknij",
    error:
      "Nie udało się zapisać wyboru. Sprawdź połączenie i czy przeglądarka pozwala witrynie zapisywać dane, a potem spróbuj ponownie.",
  },
};

export type ConsentStyle = CSSProperties & Partial<Record<`--ovr-consent-${string}`, string>>;
export type ConsentVariant = "default" | "secondary" | "outline" | "ghost" | "link";
type Control = "accept" | "reject" | "policy" | "close";
type Part =
  | Control
  | "header"
  | "title"
  | "description"
  | "button"
  | "actions"
  | "active"
  | "error";

interface ConsentAppearance {
  language?: "en" | "pl";
  className?: string;
  style?: ConsentStyle;
}

export interface ConsentSettingsProps extends ConsentAppearance {
  render?: ReactElement;
  variant?: ConsentVariant;
  label?: string;
  children?: ReactNode;
}

type SlotProps = HTMLAttributes<HTMLElement> & {
  disabled?: boolean;
  type?: "button";
  href?: string;
  "data-variant"?: ConsentVariant;
};

function slot(
  component: ReactElement | undefined,
  tag: string,
  base: string,
  props: SlotProps,
  children: ReactNode,
) {
  if (!component) {
    return createElement(
      tag,
      { ...props, className: ["ovr-consent-" + base, props.className].filter(Boolean).join(" ") },
      children,
    );
  }
  const own = component.props as SlotProps;
  const { onClick } = props;
  if (own.onClick && onClick) {
    props.onClick = (event) => {
      own.onClick?.(event);
      if (!event.defaultPrevented) onClick(event);
    };
  }
  if (own.disabled) props.disabled = true;
  if (own.className) props.className = [own.className, props.className].filter(Boolean).join(" ");
  if (own.style) props.style = { ...own.style, ...props.style };
  delete props["data-variant"];
  return cloneElement(component, props, children);
}

function CookieIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2a10 10 0 1 0 10 10 5 5 0 0 1-5-5 5 5 0 0 1-5-5Z" />
      <path d="M8 9h.1M14 15h.1M8 16h.1" />
    </svg>
  );
}

export function ConsentSettings({
  render,
  variant = "secondary",
  language = "en",
  label = language === "pl" ? "Ustawienia statystyk" : "Analytics settings",
  className,
  style,
  children,
}: ConsentSettingsProps) {
  const { ready, open, close, reopen } = useAnalyticsConsent();
  const restore = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open && restore.current) {
      if (document.activeElement === document.body) restore.current.focus({ preventScroll: true });
      restore.current = null;
    }
  }, [open]);
  return slot(
    render,
    "button",
    "settings",
    {
      type: "button",
      className,
      style,
      "data-variant": variant,
      "aria-label": label,
      title: label,
      "aria-expanded": open,
      disabled: !ready,
      onClick(event) {
        restore.current = open ? null : event.currentTarget;
        if (open) close();
        else reopen();
      },
    },
    children ?? (render?.props as SlotProps | undefined)?.children ?? <CookieIcon />,
  );
}

export type ConsentComponents = Partial<
  Record<Exclude<Part, "button" | "active"> | "card" | "badge", ReactElement>
>;

export interface ConsentPanelProps extends ConsentAppearance {
  position?: "bottom-right" | "bottom-left" | "top-right" | "top-left" | "bottom-center";
  theme?: "auto" | "light" | "dark" | "inherit";
  copy?: Partial<ConsentCopy>;
  policyUrl?: string;
  titleIcon?: ReactNode;
  closeIcon?: ReactNode;
  components?: ConsentComponents;
  variants?: Partial<Record<Control, ConsentVariant>>;
  classNames?: Partial<Record<Part, string>>;
  styles?: Partial<Record<Part, ConsentStyle>>;
  dismissible?: boolean;
}

export function ConsentPanel({
  position = "bottom-right",
  theme = "auto",
  language = "en",
  copy,
  policyUrl,
  titleIcon = <CookieIcon />,
  closeIcon,
  variants = {},
  components = {},
  className,
  style,
  classNames = {},
  styles = {},
  dismissible = false,
}: ConsentPanelProps) {
  const consent = useAnalyticsConsent();
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const text = { ...consentCopy[language], ...copy };
  const [prompt, setPrompt] = useState(true);
  const visible = consent.ready && ((prompt && consent.decision === null) || consent.open);
  const reopened = visible && consent.open;
  function dismiss() {
    if (reopened) consent.close();
    else if (dismissible) setPrompt(false);
  }
  useEffect(() => {
    if (reopened) {
      setPrompt(false);
      panel.current?.focus({ preventScroll: true });
    } else if (consent.decision) setPrompt(true);
  }, [reopened, consent.decision]);
  if (!visible) return null;
  function part(
    name: Exclude<Part, "button">,
    tag: string,
    children: ReactNode,
    props: SlotProps = {},
  ) {
    const choice = name === "accept" || name === "reject";
    const base = choice ? "button" : name === "description" ? "text" : name;
    const custom = components[name === "active" ? "badge" : name];
    props.className =
      [choice && classNames.button, classNames[name]].filter(Boolean).join(" ") || undefined;
    props.style = choice && styles.button ? { ...styles.button, ...styles[name] } : styles[name];
    return slot(custom, tag, base, props, children);
  }
  const [before, after] = text.description.split("{policy}");
  const policy =
    policyUrl || components.policy
      ? part("policy", "a", text.policy, {
          ...(policyUrl && { href: policyUrl }),
          "data-variant": variants.policy ?? "link",
        })
      : null;
  const badge = reopened && text.active && part("active", "span", text.active);
  function choice(key: "accept" | "reject") {
    const granted = key === "accept";
    const selected = consent.decision === (granted ? "granted" : "denied");
    return part(
      key,
      "button",
      <>
        {text[key]}
        {selected && badge}
      </>,
      {
        type: "button",
        "data-variant": variants[key] ?? "secondary",
        "aria-pressed": selected,
        disabled: consent.saving,
        onClick: () => void (granted ? consent.grant() : consent.deny()),
      },
    );
  }
  const close =
    (reopened || dismissible) &&
    part(
      "close",
      "button",
      closeIcon ?? (
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3 3l10 10M13 3 3 13" />
        </svg>
      ),
      {
        type: "button",
        "data-variant": variants.close ?? "ghost",
        "aria-label": text.close,
        onClick: dismiss,
      },
    );
  const content = (
    <>
      {part(
        "header",
        "div",
        <>
          {part(
            "title",
            "h2",
            <>
              {titleIcon}
              {text.title}
            </>,
            { id: id + "title" },
          )}
          {close}
        </>,
      )}
      {part(
        "description",
        "p",
        <>
          {before}
          {after === undefined ? policy && <> {policy}</> : (policy ?? text.policy)}
          {after}
        </>,
        { id: id + "text" },
      )}
      {consent.pending && part("error", "p", text.pending, { role: "status" })}
      {consent.failed && part("error", "p", text.error, { role: "alert" })}
      {part(
        "actions",
        "div",
        <>
          {choice("reject")}
          {choice("accept")}
        </>,
      )}
    </>
  );
  return (
    <section
      ref={panel}
      className={className ? "ovr-consent " + className : "ovr-consent"}
      data-custom-card={components.card ? "" : undefined}
      style={style}
      data-position={position}
      data-theme={theme}
      lang={language}
      tabIndex={-1}
      aria-labelledby={id + "title"}
      aria-describedby={id + "text"}
      onKeyDown={(event) => {
        if (event.key === "Escape") dismiss();
      }}
    >
      {components.card ? cloneElement(components.card, {}, content) : content}
    </section>
  );
}

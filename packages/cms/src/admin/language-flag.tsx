import { cn } from "cn";

const flags = {
  en: (
    <>
      <path fill="#012169" d="M0 0h60v40H0z" />
      <path stroke="#fff" strokeWidth="8" d="m0 0 60 40M60 0 0 40" />
      <path stroke="#c8102e" strokeWidth="3" d="m0 0 60 40M60 0 0 40" />
      <path stroke="#fff" strokeWidth="13" d="M30 0v40M0 20h60" />
      <path stroke="#c8102e" strokeWidth="8" d="M30 0v40M0 20h60" />
    </>
  ),
  pl: (
    <>
      <path fill="#fff" d="M0 0h60v20H0z" />
      <path fill="#dc143c" d="M0 20h60v20H0z" />
    </>
  ),
};
const defaults: Readonly<Record<string, keyof typeof flags>> = {
  en: "en",
  "en-gb": "en",
  pl: "pl",
  "pl-pl": "pl",
};

export type LanguageFlags = Readonly<Record<string, string>>;

export function LanguageFlag({
  code,
  source,
  live,
}: {
  code: string;
  source: string | undefined;
  live: boolean;
}) {
  const flag = defaults[code.toLowerCase()];
  const className = cn(
    "h-3.5 w-[21px] shrink-0 object-cover ring-1 ring-foreground/20",
    !live && "opacity-35",
  );
  if (source) return <img alt="" src={source} width={21} height={14} className={className} />;
  if (flag)
    return (
      <svg aria-hidden="true" viewBox="0 0 60 40" className={className}>
        {flags[flag]}
      </svg>
    );
  return (
    <span
      aria-hidden="true"
      className={cn("text-xs font-medium", !live && "text-muted-foreground")}
    >
      {code.toUpperCase()}
    </span>
  );
}

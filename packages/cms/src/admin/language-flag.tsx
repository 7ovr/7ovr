import { cn } from "cn";
import { Flag, flagClass, type FlagCode } from "@7ovr/ui/flag";

const defaults: Readonly<Record<string, FlagCode>> = {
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
  const className = cn(flagClass, !live && "opacity-35");
  if (source) return <img alt="" src={source} width={21} height={14} className={className} />;
  if (flag) return <Flag code={flag} className={className} />;
  return (
    <span
      aria-hidden="true"
      className={cn("text-xs font-medium", !live && "text-muted-foreground")}
    >
      {code.toUpperCase()}
    </span>
  );
}

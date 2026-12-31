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

export type FlagCode = keyof typeof flags;

export const flagClass = "size-3.5 w-[21px] shrink-0 object-cover ring-1 ring-foreground/20";

export function Flag({ code, className }: { code: FlagCode; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 60 40" className={cn(flagClass, className)}>
      {flags[code]}
    </svg>
  );
}

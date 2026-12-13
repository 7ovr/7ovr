import { useRef, useState, type AriaAttributes } from "react";
import { ClearFieldButton } from "@/admin/clear-field-button";
import { cn } from "cn";
import { CalendarIcon } from "lucide-react";
import { formatISO, isValid, parseISO } from "date-fns";
import { pl } from "react-day-picker/locale/pl";
import { useAdminLanguage } from "@/admin/i18n";
import { Calendar } from "@/admin/ui/calendar";
import { Button } from "@/admin/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/admin/ui/popover";

interface DateInputProps extends AriaAttributes {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  required?: boolean;
  onChange: (value: string | undefined) => void;
}

export function DateInput({
  id,
  label,
  value,
  disabled = false,
  required,
  onChange,
  ...aria
}: DateInputProps) {
  const { t, uiLanguage } = useAdminLanguage();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const canClear = !required && Boolean(value);
  const parsed = parseISO(value);
  const selected = isValid(parsed) ? parsed : undefined;
  const [browsingYear, setBrowsingYear] = useState<number>();
  const year = browsingYear ?? selected?.getFullYear() ?? new Date().getFullYear();
  function choose(day: Date | undefined) {
    if (day || !required) onChange(day && formatISO(day, { representation: "date" }));
    setOpen(false);
  }
  return (
    <Popover
      open={open && !disabled}
      onOpenChange={(next) => {
        if (next) setBrowsingYear(undefined);
        setOpen(next);
      }}
    >
      <div className="relative">
        <PopoverTrigger
          ref={trigger}
          id={id}
          disabled={disabled}
          aria-labelledby={id + "-label " + id + "-value"}
          {...aria}
          render={
            <Button
              type="button"
              variant="secondary"
              className={cn(
                "w-full justify-start gap-2 border border-input bg-[var(--cms-control)] font-normal",
                canClear && "pr-12 md:pr-9",
              )}
            />
          }
        >
          <CalendarIcon aria-hidden="true" />
          <span id={id + "-value"}>
            {selected
              ? selected.toLocaleDateString(uiLanguage, { dateStyle: "medium" })
              : t("Choose a date")}
          </span>
        </PopoverTrigger>
        {canClear && (
          <ClearFieldButton
            className="right-0"
            field={label}
            disabled={disabled}
            onClick={() => {
              trigger.current?.focus();
              choose(undefined);
            }}
          />
        )}
      </div>
      <PopoverContent align="start" aria-labelledby={id + "-label"} className="w-fit gap-0 p-0">
        <Calendar
          mode="single"
          captionLayout="dropdown"
          {...(uiLanguage === "pl" && { locale: pl })}
          autoFocus
          {...(selected && { defaultMonth: selected })}
          onMonthChange={(month) => setBrowsingYear(month.getFullYear())}
          startMonth={parseISO(String(Math.max(1, year - 100)).padStart(4, "0") + "-01-01")}
          endMonth={parseISO(String(Math.min(9999, year + 100)).padStart(4, "0") + "-12-31")}
          selected={selected}
          onSelect={choose}
        />
      </PopoverContent>
    </Popover>
  );
}

import { useAdminLanguage } from "@/admin/i18n";
import type { ReactNode } from "react";
import { cn } from "cn";
import { Button } from "@7ovr/ui/button";
import type { Fields } from "@/schema";
import { Field, FieldGroup, FieldLabel } from "@7ovr/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@7ovr/ui/select";

export function FieldSections({
  fields,
  titles,
  names,
  selected,
  onSelect,
  scope,
  changes,
  errors,
  footer,
  status,
  empty,
  disabled,
  loading,
  children,
}: {
  fields: Fields;
  titles: Readonly<Record<string, string>> | undefined;
  names: string[];
  selected: string | null;
  onSelect: (value: string) => void;
  scope: "local" | "shared";
  changes: string[];
  errors: Record<string, string>;
  footer?: ReactNode;
  status?: ReactNode;
  empty?: ReactNode;
  disabled?: boolean;
  loading?: boolean;
  children: (name: string) => ReactNode;
}) {
  const { t } = useAdminLanguage();
  const id = "cms-" + scope + "-section";
  const sections = new Map<string, string[]>();
  for (const name of names) {
    const section = fields[name]?.section ?? "General";
    const group = sections.get(section);
    if (group) group.push(name);
    else sections.set(section, [name]);
  }
  const active = selected && sections.has(selected) ? selected : sections.keys().next().value;
  if (!active && !empty && !footer) return null;
  const sectionName = (key: string) => titles?.[key] ?? (key === "General" ? t("General") : key);
  const items = Array.from(sections, ([value, group]) => ({
    value,
    label:
      sectionName(value) +
      (group.some((k) => Object.keys(errors).some((path) => path === k || path.startsWith(k + ".")))
        ? " - " + t("Needs attention")
        : group.some((k) => changes.includes(k))
          ? " - " + t("Unsaved changes")
          : ""),
  }));
  return (
    <div
      data-field-layout={scope}
      className={
        items.length > 1
          ? "grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-[17rem_minmax(0,1fr)] xl:gap-0"
          : "min-w-0"
      }
    >
      {items.length > 1 && (
        <>
          <nav
            aria-label={scope === "shared" ? t("Shared field sections") : t("Content sections")}
            className="hidden flex-col items-stretch border-r xl:flex"
          >
            <h2 className="border-b px-4 py-3 font-semibold">
              {scope === "shared" ? t("Shared field sections") : t("Content sections")}
            </h2>
            <div className="flex flex-col gap-1 p-4">
              {items.map(({ value, label }) => (
                <Button
                  key={value}
                  type="button"
                  disabled={disabled}
                  size="sm"
                  className="w-full justify-start gap-2 border-0 px-2 text-sm"
                  variant={value === active ? "secondary" : "ghost"}
                  aria-current={value === active ? "true" : undefined}
                  aria-label={label}
                  onClick={() => onSelect(value)}
                >
                  {sectionName(value)}
                  {label !== sectionName(value) && (
                    <span
                      aria-hidden="true"
                      className={
                        sections
                          .get(value)
                          ?.some((name) =>
                            Object.keys(errors).some(
                              (path) => path === name || path.startsWith(name + "."),
                            ),
                          )
                          ? "size-2 rotate-45 bg-destructive"
                          : "size-1.5 bg-warning"
                      }
                    />
                  )}
                </Button>
              ))}
            </div>
          </nav>
          <Field className="xl:hidden">
            <FieldLabel htmlFor={id}>
              {scope === "shared" ? t("Shared section") : t("Section")}
            </FieldLabel>
            <Select
              items={items}
              value={active}
              disabled={disabled}
              onValueChange={(value) => {
                if (value !== null) onSelect(value);
              }}
            >
              <SelectTrigger id={id} className="w-full">
                <SelectValue className="min-w-0">
                  {(value: string | null) => (
                    <span className="min-w-0 truncate">
                      {items.find((item) => item.value === value)?.label}
                    </span>
                  )}
                </SelectValue>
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
          </Field>
        </>
      )}
      <div
        data-field-pane={scope}
        className={cn(
          "flex min-w-0 flex-col gap-8",
          scope === "shared" && items.length > 1 && "xl:pt-3 xl:pl-6",
        )}
      >
        <fieldset disabled={disabled} aria-busy={loading || undefined} className="min-w-0">
          <FieldGroup className="mx-auto w-full min-w-0 max-w-[38rem]">
            {(items.length > 1 || status) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {items.length > 1 && (
                  <h2 className="text-lg font-medium">{active && sectionName(active)}</h2>
                )}
                {status}
              </div>
            )}
            {active ? sections.get(active)?.map(children) : empty}
          </FieldGroup>
        </fieldset>
        {footer}
      </div>
    </div>
  );
}

import { seoFields } from "@/admin/seo";
import { useRef, useState } from "react";
import { SearchIcon } from "lucide-react";
import { Dialog, DialogContent, DialogTrigger, DialogHeader, DialogTitle } from "@7ovr/ui/dialog";
import { Button } from "@7ovr/ui/button";
import { EmptyState } from "@7ovr/ui/empty-state";
import { SearchInput } from "@7ovr/ui/search-input";
import { fieldIndex } from "@/admin/field-tools";
import { useAdminLanguage } from "@/admin/i18n";
import type { Fields, ContentObject } from "@/schema";

export function FieldFinder({
  fields,
  content,
  sections,
  disabled,
  onSelect,
}: {
  fields: Fields;
  content: ContentObject;
  sections: Readonly<Record<string, string>> | undefined;
  disabled: boolean;
  onSelect: (key: string) => void;
}) {
  const { t } = useAdminLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = useRef("");
  const seo: readonly string[] = seoFields(fields);
  const label = t("Find field");
  const options = open
    ? Array.from(fieldIndex(fields, content, t), ([name, item]) => ({
        name,
        title: item.title,
        section: seo.includes(name)
          ? "SEO"
          : (sections?.[item.section] ??
            (item.section === "General" ? t("General") : item.section)),
      })).filter((item) =>
        (item.title + " " + item.section).toLowerCase().includes(query.trim().toLowerCase()),
      )
    : [];
  function choose(name: string) {
    selected.current = name;
    setOpen(false);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) selected.current = "";
        setOpen(next);
        setQuery("");
      }}
      onOpenChangeComplete={(next) => {
        if (!next && selected.current) onSelect(selected.current);
      }}
    >
      <DialogTrigger
        render={
          <Button
            disabled={disabled}
            size="icon"
            variant="ghost"
            aria-label={label}
            title={label}
          />
        }
      >
        <SearchIcon />
      </DialogTrigger>
      <DialogContent finalFocus={() => !selected.current}>
        <DialogHeader className="max-md:pb-2">
          <DialogTitle>{label}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (query.trim() && options[0]) choose(options[0].name);
          }}
        >
          <SearchInput value={query} label={label} onChange={setQuery} />
        </form>
        <div className="grid max-h-[50dvh] min-w-0 overflow-y-auto">
          {options.length === 0 && (
            <EmptyState
              compact
              icon={SearchIcon}
              title={t("No matching fields")}
              description={t("Try a different search term.")}
            />
          )}
          {options.map((item) => (
            <Button
              key={item.name}
              variant="ghost"
              className="h-auto min-h-11 min-w-0 justify-start py-2 text-left whitespace-normal wrap-anywhere"
              onClick={() => choose(item.name)}
            >
              <span>
                {item.title}
                <span className="block text-xs text-muted-foreground">{item.section}</span>
              </span>
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

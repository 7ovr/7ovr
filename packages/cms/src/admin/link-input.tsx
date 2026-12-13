import { useRef, useState } from "react";
import {
  CheckIcon,
  ChevronUpIcon,
  FileTextIcon,
  LinkIcon,
  ListTreeIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { linkedEntryId } from "@/url";
import { useAdminLanguage } from "@/admin/i18n";
import { Button } from "@/admin/ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogClose,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/admin/ui/dialog";
import { ClearFieldButton } from "@/admin/clear-field-button";
import { Empty, EmptyTitle } from "@/admin/ui/empty";
import { Separator } from "@/admin/ui/separator";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/admin/ui/input-group";

export interface LinkTarget {
  id: string;
  title: string;
  path: string;
}

export function LinkInput({
  id,
  value,
  targets,
  disabled,
  required,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  value: string;
  targets: readonly LinkTarget[];
  disabled?: boolean;
  required?: boolean;
  invalid: boolean;
  describedBy: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const { t } = useAdminLanguage();
  const [open, setOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const selected = linkedEntryId(value);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <InputGroup>
        <InputGroupAddon>
          <LinkIcon aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          ref={urlInput}
          className="min-w-0"
          id={id}
          disabled={disabled}
          readOnly={Boolean(selected)}
          inputMode="url"
          spellCheck={false}
          aria-required={required}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          aria-errormessage={invalid ? id + "-error" : undefined}
          value={
            selected
              ? (targets.find((target) => target.id === selected)?.path ??
                t("Unavailable in this language"))
              : value
          }
          onChange={(event) => onChange(event.target.value)}
        />
        <InputGroupAddon align="inline-end" className="gap-1">
          {selected && (
            <InputGroupButton
              size="icon-xs"
              disabled={disabled}
              aria-label={t("Clear selection")}
              onClick={() => {
                onChange(undefined);
                urlInput.current?.focus();
              }}
            >
              <XIcon />
            </InputGroupButton>
          )}
          <DialogTrigger
            aria-label={t("Choose page or post")}
            title={t("Choose page or post")}
            render={<InputGroupButton size="icon-xs" disabled={disabled} />}
          >
            <ListTreeIcon aria-hidden="true" />
          </DialogTrigger>
        </InputGroupAddon>
      </InputGroup>
      <DialogContent
        initialFocus={searchInput}
        showCloseButton={false}
        className="max-h-[85dvh] grid-rows-[auto_auto_auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-lg"
      >
        <DialogHeader className="relative gap-1 border-b p-4 pr-12">
          <DialogTitle>{t("Choose page or post")}</DialogTitle>
          <DialogDescription>
            {t("Choose a published destination for this language.")}
          </DialogDescription>
          <DialogClose
            aria-label={t("Close")}
            render={
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="absolute top-2 right-2 text-muted-foreground"
              />
            }
          >
            <ChevronUpIcon aria-hidden="true" />
          </DialogClose>
        </DialogHeader>
        <DestinationSearch
          targets={targets}
          selected={selected}
          searchInput={searchInput}
          onSelect={(target) => {
            onChange("entry:" + target.id);
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

const batchSize = 50;

function observeResultOverflow(viewport: HTMLDivElement | null) {
  if (!viewport?.firstElementChild) return;
  const nativeFade = CSS.supports("animation-timeline", "scroll()");
  const measureEdges = () => {
    viewport.toggleAttribute("data-at-start", viewport.scrollTop <= 0);
    viewport.toggleAttribute(
      "data-at-end",
      viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1,
    );
  };
  const measure = () => {
    viewport.toggleAttribute("data-overflow", viewport.scrollHeight > viewport.clientHeight);
    if (!nativeFade) measureEdges();
  };
  const observer = new ResizeObserver(measure);
  observer.observe(viewport);
  observer.observe(viewport.firstElementChild);
  measure();
  if (!nativeFade) viewport.addEventListener("scroll", measureEdges, { passive: true });
  return () => {
    observer.disconnect();
    viewport.removeEventListener("scroll", measureEdges);
  };
}

function DestinationSearch({
  targets,
  selected,
  searchInput,
  onSelect,
}: {
  targets: readonly LinkTarget[];
  selected: string | undefined;
  searchInput: React.RefObject<HTMLInputElement | null>;
  onSelect: (target: LinkTarget) => void;
}) {
  const { t } = useAdminLanguage();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(batchSize);
  const term = search.trim().toLocaleLowerCase();
  const matches: LinkTarget[] = [];
  let hasMore = false;
  for (const target of targets) {
    if (term && !(target.title + " " + target.path).toLocaleLowerCase().includes(term)) continue;
    if (matches.length === limit) {
      hasMore = true;
      break;
    }
    matches.push(target);
  }
  function updateSearch(value: string) {
    setSearch(value);
    setLimit(batchSize);
  }
  return (
    <>
      <div className="px-4 py-2">
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            ref={searchInput}
            type="search"
            className="min-w-0 pr-8 [&::-webkit-search-cancel-button]:appearance-none"
            aria-label={t("Search pages and posts")}
            placeholder={t("Search pages and posts")}
            value={search}
            onChange={(event) => updateSearch(event.target.value)}
          />
          {search && (
            <ClearFieldButton
              field={t("Search pages and posts")}
              className="right-0"
              onClick={() => {
                updateSearch("");
                searchInput.current?.focus();
              }}
            />
          )}
        </InputGroup>
      </div>
      <Separator />
      <div
        ref={observeResultOverflow}
        className="min-h-0 max-h-[50dvh] overflow-y-auto scroll-fade-14 data-at-start:scroll-fade-t-0 data-at-end:scroll-fade-b-0 data-overflow:scroll-fade-y"
      >
        <div className="grid content-start p-1">
          {matches.map((target) => (
            <Button
              type="button"
              size="sm"
              className="min-w-0 justify-start gap-2 text-left pointer-coarse:min-h-11"
              title={target.title + " / " + target.path}
              aria-pressed={target.id === selected}
              variant={target.id === selected ? "secondary" : "ghost"}
              key={target.id}
              onClick={() => onSelect(target)}
            >
              <FileTextIcon aria-hidden="true" className="text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{target.title}</span>
              <span className="max-w-[48%] truncate font-mono text-xs font-normal text-muted-foreground">
                {target.path}
              </span>
              {target.id === selected && <CheckIcon aria-hidden="true" />}
            </Button>
          ))}
          {!matches.length && (
            <Empty role="status">
              <EmptyTitle>{t("No matching destinations")}</EmptyTitle>
            </Empty>
          )}
          {hasMore && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setLimit(limit + batchSize)}
            >
              {t("Show more")}
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

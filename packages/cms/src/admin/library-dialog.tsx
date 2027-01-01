import { DeleteImageDialog } from "@/admin/delete-image";
import { ImageInfo, ImageUsage, type ImageGuide } from "@/admin/image-info";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectItem,
  SelectContent,
  SelectGroup,
} from "@7ovr/ui/select";
import { responses } from "@/admin/responses";
import { useState, useEffect, useRef, type ReactNode } from "react";
import { api, endpoint, message, post } from "@/admin/client";
import { useAdminLanguage } from "@/admin/i18n";
import { Button } from "@7ovr/ui/button";
import { PaginationNext, PaginationPrevious } from "@7ovr/ui/pagination";
import { SearchInput } from "@7ovr/ui/search-input";
import { EmptyState } from "@7ovr/ui/empty-state";
import { DropdownMenuItem } from "@7ovr/ui/dropdown-menu";
import { TableActions } from "@7ovr/ui/table-actions";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@7ovr/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@7ovr/ui/dialog";
import { StatePanel } from "@7ovr/ui/state-panel";
import { Spinner } from "@7ovr/ui/spinner";
import { ImagesIcon, Trash2Icon, RotateCcwIcon, SearchIcon, NewspaperIcon } from "lucide-react";

type Props = { disabled?: boolean } & (
  | {
      view: "images";
      returnFocus: () => boolean;
      guide?: ImageGuide | undefined;
      size: "sm" | "default";
      choose: (id: string) => void;
      deleted: (id: string) => void;
    }
  | { view: "trash"; locale: string; collection?: string; refresh: () => Promise<unknown> }
);
interface LibraryItem {
  id: string;
  title?: string;
  filename?: string | null;
  url?: string;
  srcSet?: string | undefined;
  width?: number;
  height?: number;
  bytes?: number | undefined;
  duplicate?: boolean | undefined;
}

export function LibraryDialog(props: Props) {
  const { t } = useAdminLanguage();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("all");
  const filters = [
    ["all", "All images"],
    ["landscape", "Landscape"],
    ["portrait", "Portrait"],
    ["square", "Square"],
    ["duplicates", "Duplicates"],
  ].map(([value, label]) => ({ value: value!, label: t(label!) }));
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ items: LibraryItem[]; more: boolean } | null>(null);
  const [error, setError] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const images = props.view === "images";
  const locale = props.view === "trash" ? props.locale : "";
  const collection = props.view === "trash" ? (props.collection ?? "") : "";
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setResult(null);
    setError("");
    const query = new URLSearchParams({ view: props.view, locale, offset: String(page * 24) });
    if (collection) query.set("collection", collection);
    const term = props.view === "images" ? search.trim() : "";
    const filtered = images && (term || filter !== "all");
    api<{ items: LibraryItem[]; more: boolean }>(
      responses[props.view],
      filtered ? endpoint : endpoint + "?" + query,
      {
        ...(filtered
          ? {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                operation: "searchImages",
                query: term,
                filter,
                offset: page * 24,
              }),
            }
          : {}),
        signal: controller.signal,
      },
    )
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(t(message(e)));
      });
    return () => controller.abort();
  }, [open, props.view, locale, collection, attempt, page, search, filter]);

  async function pick(item: LibraryItem) {
    if (props.view === "images") {
      props.choose(item.id);
      setOpen(false);
      return;
    }
    setRestoring(true);
    try {
      await post(responses.done, {
        operation: collection ? "recoverItem" : "recoverPost",
        entryId: item.id,
      });
      await props.refresh();
      setOpen(false);
    } catch (e) {
      setError(t(message(e)));
    } finally {
      setRestoring(false);
    }
  }
  const imageName = (item: LibraryItem) =>
    item.filename || t("Image {{id}}", { id: item.id.slice(0, 8) });
  function gone(id: string) {
    if (props.view !== "images") return;
    if (page && result?.items.length === 1) setPage(page - 1);
    else setAttempt((n) => n + 1);
    props.deleted(id);
  }
  const title = t(images ? "Image library" : "Trash");
  let content: ReactNode;
  if (error)
    content = (
      <StatePanel
        role="alert"
        title={t(images ? "Could not load library" : "Could not open Trash")}
        description={error}
      >
        <Button onClick={() => setAttempt((n) => n + 1)}>{t("Retry")}</Button>
      </StatePanel>
    );
  else if (!result)
    content = (
      <StatePanel
        media={<Spinner />}
        title={t("Loading")}
        description={t(
          images
            ? "Loading available images."
            : collection
              ? "Loading deleted items."
              : "Loading deleted posts.",
        )}
      />
    );
  else if (!images && !result.items.length)
    content = (
      <EmptyState
        compact
        icon={Trash2Icon}
        title={t("Trash is empty")}
        description={t(
          collection ? "Deleted items will appear here." : "Deleted posts will appear here.",
        )}
      />
    );
  else if (!images)
    content = (
      <div className="lg:border">
        <Table className="ovr-document-table" data-collection="trash">
          <TableHeader className="bg-muted text-xs">
            <TableRow>
              <TableHead scope="col" className="px-3">
                {t("Title")}
              </TableHead>
              <TableHead scope="col" className="px-3 text-right">
                {t("Actions")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell mobileLabel={t("Title")} className="px-3 whitespace-normal">
                  <div className="flex items-center gap-2">
                    <NewspaperIcon
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span className="wrap-anywhere">{item.title || t("Untitled post")}</span>
                  </div>
                </TableCell>
                <TableActions name={item.title || t("Untitled post")} disabled={restoring}>
                  <DropdownMenuItem onClick={() => void pick(item)}>
                    <RotateCcwIcon aria-hidden="true" />
                    {t("Restore")}
                  </DropdownMenuItem>
                </TableActions>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  else if (!result.items.length)
    content = (
      <EmptyState
        compact
        icon={search.trim() ? SearchIcon : ImagesIcon}
        title={t(search.trim() || filter !== "all" ? "No matching images" : "No images yet")}
        description={t(
          filter !== "all"
            ? "Try another image filter."
            : search.trim()
              ? "Try another filename."
              : "Uploaded images will appear here.",
        )}
      >
        {(search.trim() || filter !== "all") && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setSearch("");
              setFilter("all");
              setPage(0);
            }}
          >
            {t(filter === "all" ? "Clear search" : "Clear filters")}
          </Button>
        )}
      </EmptyState>
    );
  else
    content = (
      <div className="grid gap-2 max-sm:grid-cols-2 sm:grid-cols-3">
        {result.items.map((item) => (
          <div key={item.id} className="min-w-0 border px-1">
            <Button
              variant="ghost"
              type="button"
              className="h-auto w-full min-w-0 flex-col gap-1 p-1 text-left"
              onClick={() => void pick(item)}
            >
              <img
                src={item.url}
                srcSet={item.srcSet}
                sizes="160px"
                alt=""
                loading="lazy"
                className="h-20 w-full object-contain"
              />
              <span
                className="line-clamp-2 w-full text-xs whitespace-normal wrap-anywhere"
                title={item.filename || undefined}
              >
                {imageName(item)}
              </span>
              <ImageInfo
                guide={props.view === "images" ? props.guide : undefined}
                width={item.width}
                height={item.height}
                bytes={item.bytes}
              />
              {item.duplicate && (
                <span className="text-xs text-warning">{t("Duplicate image")}</span>
              )}
            </Button>
            <div className="flex items-start gap-1">
              <ImageUsage filename={item.filename} id={item.id} />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0 text-destructive"
                aria-label={t("Delete {{title}}", { title: imageName(item) })}
                onClick={() => setDeleting({ id: item.id, name: imageName(item) })}
              >
                <Trash2Icon aria-hidden="true" />
              </Button>
            </div>
          </div>
        ))}
      </div>
    );
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!restoring) {
          setOpen(next);
          if (next) {
            setFilter("all");
            setPage(0);
            setSearch("");
            setResult(null);
            setError("");
          }
        }
      }}
    >
      <DialogTrigger
        render={
          <Button
            type="button"
            size={props.view === "images" ? props.size : "default"}
            variant={images ? "default" : "destructive"}
            className={images ? undefined : "max-md:size-11 max-md:p-0"}
            aria-label={title}
            disabled={props.disabled}
          />
        }
      >
        {props.view === "images" ? (
          <ImagesIcon className={props.size === "default" ? "size-5" : undefined} />
        ) : (
          <Trash2Icon />
        )}
        {images ? title : <span className="max-md:sr-only">{title}</span>}
      </DialogTrigger>
      <DialogContent
        finalFocus={() => props.view === "trash" || props.returnFocus()}
        className="flex h-[min(36rem,calc(100dvh-2rem))] flex-col sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
            {images ? (
              <ImagesIcon className="size-5 text-muted-foreground" aria-hidden="true" />
            ) : (
              <Trash2Icon className="size-5 text-destructive" aria-hidden="true" />
            )}
            {title}
          </DialogTitle>
          <DialogDescription>
            {t(
              images
                ? "Select an image to use in this field."
                : collection
                  ? "Restore an item to drafts in every language. Publish it when ready."
                  : "Restore a post to drafts in every language. Publish it when ready.",
            )}
          </DialogDescription>
        </DialogHeader>
        {images && (
          <div className="flex flex-wrap gap-2">
            <Select
              items={filters}
              value={filter}
              onValueChange={(value) => {
                if (value) {
                  setPage(0);
                  setFilter(value);
                }
              }}
            >
              <SelectTrigger aria-label={t("Filter images")} className="max-sm:w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {filters.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <SearchInput
              className="min-w-0 flex-1 basis-36"
              label={t("Search by filename")}
              value={search}
              onChange={(value) => {
                setPage(0);
                setSearch(value);
              }}
            />
          </div>
        )}
        <div
          key={page}
          ref={list}
          tabIndex={-1}
          aria-busy={!result && !error}
          className="min-h-32 flex-1 outline-none scroll-py-1 overflow-y-auto overscroll-contain [&>[data-slot=empty]]:min-h-full"
        >
          {content}
        </div>
        {(page > 0 || result?.more) && (
          <DialogFooter className="grid max-sm:grid-cols-2 sm:grid-cols-[auto_auto] sm:justify-between">
            <PaginationPrevious
              aria-label={t("Previous")}
              text={t("Previous")}
              disabled={!page || restoring}
              onClick={() => setPage((n) => n - 1)}
            />
            <PaginationNext
              aria-label={t("Next")}
              text={t("Next")}
              disabled={!result?.more || restoring}
              onClick={() => setPage((n) => n + 1)}
            />
          </DialogFooter>
        )}
        {images && (
          <DeleteImageDialog
            image={deleting}
            onClose={() => setDeleting(null)}
            onDeleted={gone}
            focusAfterDelete={list}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

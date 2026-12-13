import { useState, useEffect, type ReactNode } from "react";
import { api, endpoint, message, post } from "@/admin/client";
import { useAdminLanguage } from "@/admin/i18n";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/admin/ui/dialog";
import { StatePanel } from "@/admin/state-panel";
import { Spinner } from "@/admin/ui/spinner";
import { ImagesIcon, Trash2Icon } from "lucide-react";

type Props = { disabled?: boolean } & (
  | { view: "images"; size: "sm" | "default"; choose: (id: string) => void }
  | { view: "trash"; locale: string; refresh: () => Promise<unknown> }
);
interface LibraryItem {
  id: string;
  title?: string;
  filename?: string;
  url?: string;
  width?: number;
  height?: number;
}

export function LibraryDialog(props: Props) {
  const { t } = useAdminLanguage();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ items: LibraryItem[]; more: boolean } | null>(null);
  const [error, setError] = useState("");
  const [restoring, setRestoring] = useState(false);
  const images = props.view === "images";
  const locale = props.view === "trash" ? props.locale : "";
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setResult(null);
    setError("");
    const query = new URLSearchParams({ view: props.view, locale, offset: String(page * 24) });
    if (search.trim()) query.set("search", search.trim());
    api<{ items: LibraryItem[]; more: boolean }>(endpoint + "?" + query, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(t(message(e)));
      });
    return () => controller.abort();
  }, [open, props.view, locale, attempt, page, search]);

  async function pick(item: LibraryItem) {
    if (props.view === "images") {
      props.choose(item.id);
      setOpen(false);
      return;
    }
    setRestoring(true);
    try {
      await post({ operation: "recoverPost", entryId: item.id });
      await props.refresh();
      setOpen(false);
    } catch (e) {
      setError(t(message(e)));
    } finally {
      setRestoring(false);
    }
  }
  const title = t(images ? "Image library" : "Trash");
  let content: ReactNode;
  if (error)
    content = (
      <StatePanel role="alert" title={t("Could not load library")} description={error}>
        <Button onClick={() => setAttempt((n) => n + 1)}>{t("Retry")}</Button>
      </StatePanel>
    );
  else if (!result)
    content = (
      <StatePanel
        media={<Spinner />}
        title={t("Loading")}
        description={t(images ? "Loading available images." : "Loading deleted posts.")}
      />
    );
  else if (!result.items.length)
    content = (
      <StatePanel
        title={t(
          search.trim() ? "No matching images" : images ? "No images yet" : "Trash is empty",
        )}
        description={t(
          search.trim()
            ? "Try another filename."
            : images
              ? "Uploaded images will appear here."
              : "Deleted posts will appear here.",
        )}
      />
    );
  else
    content = (
      <div className={images ? "grid grid-cols-2 gap-2 sm:grid-cols-3" : "divide-y"}>
        {result.items.map((item) =>
          images ? (
            <button
              type="button"
              key={item.id}
              className="flex min-w-0 flex-col gap-1 border p-2 text-left hover:bg-muted focus-visible:outline-ring"
              onClick={() => void pick(item)}
            >
              <img src={item.url} alt="" loading="lazy" className="h-20 w-full object-contain" />
              <span className="w-full truncate text-xs">
                {item.filename || t("Image {{id}}", { id: item.id.slice(0, 8) })}
              </span>
              <span className="text-xs text-muted-foreground">
                {item.width} × {item.height}
              </span>
            </button>
          ) : (
            <div key={item.id} className="flex items-center justify-between gap-3 py-2">
              <span>{item.title}</span>
              <Button disabled={restoring} size="sm" onClick={() => void pick(item)}>
                {t("Restore")}
              </Button>
            </div>
          ),
        )}
      </div>
    );
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!restoring) {
          setOpen(next);
          if (next) {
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
            variant={images ? "default" : "secondary"}
            disabled={props.disabled}
          />
        }
      >
        {props.view === "images" ? (
          <ImagesIcon className={props.size === "default" ? "size-5" : undefined} />
        ) : (
          <Trash2Icon />
        )}
        {title}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t(
              images
                ? "Select an image to use in this field."
                : "Restore a post to drafts in every language. Publish it when ready.",
            )}
          </DialogDescription>
        </DialogHeader>
        {images && (
          <Input
            type="search"
            aria-label={t("Search by filename")}
            placeholder={t("Search by filename")}
            value={search}
            onChange={(event) => {
              setPage(0);
              setSearch(event.target.value);
            }}
          />
        )}
        <div className="max-h-[55dvh] overflow-y-auto">{content}</div>
        {(page > 0 || result?.more) && (
          <DialogFooter className="flex-row justify-between sm:justify-between">
            <Button size="sm" disabled={!page || restoring} onClick={() => setPage((n) => n - 1)}>
              {t("Previous")}
            </Button>
            <Button
              size="sm"
              disabled={!result?.more || restoring}
              onClick={() => setPage((n) => n + 1)}
            >
              {t("Next")}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

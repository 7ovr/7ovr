"use client";
import { cn } from "cn";
import { ConfirmDeleteDialog } from "@7ovr/ui/confirm-delete";
import { TableFilter } from "@7ovr/ui/table-filter";
import { TableToolbar, TableToolbarFilters } from "@7ovr/ui/table-toolbar";
import { WorkspaceContent } from "@7ovr/ui/workspace";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@7ovr/ui/alert-dialog";
import {
  columnId,
  pageSizes,
  translationFilters,
  type TranslationFilter,
  type ListLocation,
} from "@/admin/collection-location";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@7ovr/ui/select";
import {
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  useReactTable,
  functionalUpdate,
  type ColumnDef,
} from "@tanstack/react-table";
import { TablePagination } from "@7ovr/ui/pagination";
import {
  EyeOffIcon,
  PencilLineIcon,
  EyeIcon,
  SearchIcon,
  Trash2Icon,
  FileTextIcon,
  LinkIcon,
  LanguagesIcon,
  CircleDotIcon,
  NewspaperIcon,
  ListIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  CheckIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { Field } from "@/schema";
import type { CollectionValues } from "@/admin/collection-values";
import { computedText } from "@/admin/computed-field";
import { Button } from "@7ovr/ui/button";
import { TableActions } from "@7ovr/ui/table-actions";
import { DropdownMenuItem, DropdownMenuSeparator } from "@7ovr/ui/dropdown-menu";
import { useAdminLanguage } from "@/admin/i18n";
import { label, languageName, type Kind, type PublicationState } from "@/admin/client";
import {
  ListTable,
  TableBody,
  TableCell,
  TableHead,
  ListTableHeader,
  ListTableRow,
} from "@7ovr/ui/table";
import { SortableTableHead, TableSort } from "@7ovr/ui/table-sort";

import { EmptyState, EmptyTableRow } from "@7ovr/ui/empty-state";
import { SearchInput } from "@7ovr/ui/search-input";
import { Badge } from "@7ovr/ui/badge";
import { Alert, AlertDescription } from "@7ovr/ui/alert";
import { LanguageStatus } from "@/admin/language-status";
import type { LanguageFlags } from "@/admin/language-flag";
import { StatusBadge } from "@/admin/status-badge";
import { languageLabel } from "@/admin/language-select";
import type { publicationSummary } from "@/admin/collection-index";
interface DocumentItem {
  id: string;
  title: string;
  fallbackTitle: boolean;
  untitled: boolean;
  path: string;
  model: string;
  publication: string;
  publicationStatus: ReturnType<typeof publicationSummary>["label"];
  shared: PublicationState;
  languages: { code: string; name: string; status: PublicationState }[];
  liveTranslations: { code: string; name: string; revision: number }[];
  values?: Readonly<Record<string, unknown>>;
}
interface CollectionColumn {
  key: string;
  field: Field;
  label: string;
}
export interface CollectionList {
  plural: string;
  singular: string;
  columns: CollectionColumn[];
  values: CollectionValues | null;
  failed: boolean;
  retry: () => void;
  order: string[];
  onReorder: (ids: string[], expected: string[]) => void;
}
function cellText(field: Field, value: unknown, language: string) {
  if (field.type === "select")
    return field.options.find((option) => option.value === value)?.label ?? "";
  if (field.type === "checkbox") return value === true ? (language === "pl" ? "Tak" : "Yes") : "";
  return computedText(value, language);
}
const plain = (text: string, spaces: boolean) =>
  (spaces ? text : text.replace(/\s/g, "")).toLowerCase();
function matches(value: unknown, query: string, language: string) {
  if (typeof value !== "number")
    return plain(String(value ?? ""), true).includes(plain(query, true));
  return [String(value), computedText(value, language)].some((text) =>
    plain(text, false).includes(plain(query, false)),
  );
}
const pageColumns: ColumnDef<DocumentItem>[] = [
  { accessorKey: "title" },
  { accessorKey: "model" },
  { accessorKey: "path" },
  {
    id: "languages",
    accessorFn: (item) =>
      item.languages
        .filter(({ status }) => status !== "Not started")
        .map(({ name, code }) => name + " (" + code + ")")
        .join(", "),
  },
];
const postColumns: ColumnDef<DocumentItem>[] = [...pageColumns, { accessorKey: "publication" }];
const numeric = (field: Field) =>
  field.type === "number" || (field.type === "computed" && field.operation !== "concat");

export function CollectionTable({
  data,
  showModel,
  kind,
  locale,
  locales,
  changeLanguage,
  onOpen,
  onDelete,
  onUnpublish,
  busy,
  children,
  list,
  onChange,
  collection,
  languageFlags,
}: {
  collection?: CollectionList | undefined;
  languageFlags: LanguageFlags | undefined;
  data: DocumentItem[];
  showModel: boolean;
  kind: Kind;
  locale: string;
  locales: readonly string[];
  changeLanguage: (value: string) => void;
  onOpen: (id: string, view?: "preview") => void;
  onDelete: (id: string) => void;
  onUnpublish: (id: string, locale: string, revision: number) => void;
  busy: boolean;
  children: ReactNode;
  list: ListLocation;
  onChange: (next: ListLocation, replace?: boolean) => void;
}) {
  const { t, uiLanguage } = useAdminLanguage();
  const [deleting, setDeleting] = useState<DocumentItem | null>(null);
  const [unpublishing, setUnpublishing] = useState<{ row: DocumentItem; code: string } | null>(
    null,
  );
  const showPublication = kind !== "pages" && !collection?.columns.length;
  const target = unpublishing?.row.liveTranslations.find(({ code }) => code === unpublishing.code);
  const search = list.q;
  const filtered = list.translation !== "all";
  const labels: Record<TranslationFilter, string> = {
    all: t("All"),
    missing: locales.length > 1 ? t("Missing translation") : t("Not started"),
    draft: t("Draft"),
    published: t("Published"),
    changed: t("Unpublished changes"),
  };
  const setSearch = (q: string) => onChange({ ...list, q, page: 1 }, true);
  const sorting = useMemo(
    () => (list.sort ? [{ id: list.sort.replace(/^-/, ""), desc: list.sort.startsWith("-") }] : []),
    [list.sort],
  );
  const pagination = useMemo(
    () => ({ pageIndex: list.page - 1, pageSize: list.pageSize }),
    [list.page, list.pageSize],
  );
  const rows = useMemo(
    () =>
      collection
        ? data.map((item) => ({ ...item, values: collection.values?.get(item.id) ?? {} }))
        : data,
    [data, collection?.values],
  );
  const columns = useMemo<ColumnDef<DocumentItem>[]>(() => {
    if (!collection) return kind === "pages" ? pageColumns : postColumns;
    const [title, ...rest] = collection.columns.length ? pageColumns : postColumns;
    return [
      title!,
      ...collection.columns.map(({ key, field }): ColumnDef<DocumentItem> => ({
        id: columnId(key),
        accessorFn: (item) => {
          const value = item.values?.[key];
          if (!numeric(field)) return cellText(field, value, uiLanguage);
          return typeof value === "number" ? value : undefined;
        },
        sortUndefined: "last",
      })),
      ...rest,
    ];
  }, [collection?.columns.map(({ key }) => key).join("/"), kind, uiLanguage]);
  const headings = new Map(collection?.columns.map((column) => [columnId(column.key), column]));
  const heading = (id: string) => headings.get(id)?.label ?? t(label(id));
  const moved = useRef<{ id: string; offset: number; target: number } | null>(null);
  const removed = useRef<{ id: string; title: string; index: number } | null>(null);
  const confirmed = useRef(false);
  const listing = useRef<HTMLDivElement>(null);
  const incomplete = Boolean(collection && !collection.values);
  const [announcement, setAnnouncement] = useState("");
  const reorderable = Boolean(collection) && !search.trim() && !filtered && !list.sort;
  function move(id: string, offset: number) {
    if (!collection) return;
    const ids = collection.order.slice();
    const from = ids.indexOf(id);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to]!, ids[from]!];
    moved.current = { id, offset, target: to };
    collection.onReorder(ids, collection.order);
  }
  const order = collection?.order.join("/");
  useEffect(
    () => setAnnouncement(""),
    [
      busy,
      uiLanguage,
      locale,
      search,
      list.sort,
      list.translation,
      data.map(({ id }) => id).join("/"),
    ],
  );
  useEffect(() => {
    const last = moved.current;
    if (busy || !last || !collection) return;
    const position = collection.order.indexOf(last.id);
    const done = position === last.target;
    const page = Math.floor(position / list.pageSize) + 1;
    if (done && page !== list.page) {
      onChange({ ...list, page }, true);
      return;
    }
    moved.current = null;
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>(`[data-order-item="${last.id}"]`),
    );
    const same = buttons.find((button) => button.dataset.orderOffset === String(last.offset));
    (same && !same.disabled ? same : buttons.find((button) => !button.disabled))?.focus();
    const title = data.find((item) => item.id === last.id)?.title;
    setAnnouncement(
      done && title
        ? t("{{item}} is now {{position}} of {{total}}.", {
            item: title,
            position: position + 1,
            total: collection.order.length,
          })
        : "",
    );
  }, [busy, order, list.page]);
  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (row) => row.id,
    state: {
      globalFilter: search.trim(),
      sorting,
      pagination,
    },
    autoResetPageIndex: false,
    onSortingChange: (update) => {
      const [next] = functionalUpdate(update, sorting);
      onChange({ ...list, sort: next ? (next.desc ? "-" : "") + next.id : "", page: 1 });
    },
    globalFilterFn: (row, id, query: string) => matches(row.getValue(id), query, uiLanguage),
    getColumnCanGlobalFilter: () => true,
    enableMultiSort: false,
    initialState: {
      columnVisibility: { model: false, path: kind === "pages" },
    },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  const pageCount = Math.max(1, table.getPageCount());
  useEffect(() => {
    const last = removed.current;
    if (busy || !last) return;
    removed.current = null;
    const titles = Array.from(
      listing.current?.querySelectorAll<HTMLButtonElement>("[data-document-title]") ?? [],
    );
    const kept = titles.find((button) => button.dataset.documentTitle === last.id);
    (kept ?? titles[last.index] ?? titles.at(-1) ?? listing.current)?.focus();
    if (!data.some((item) => item.id === last.id)) {
      setAnnouncement(t("Moved to Trash: {{title}}", { title: last.title }));
    }
  }, [busy, data]);
  useEffect(() => {
    if (list.page > pageCount) onChange({ ...list, page: pageCount }, true);
  }, [list, pageCount, onChange]);
  return (
    <WorkspaceContent>
      <span className="sr-only" role="status">
        {announcement}
      </span>
      <TableToolbar
        title={collection?.plural ?? t(label(kind))}
        actions={children}
        search={
          <SearchInput
            className="w-full min-w-0 bg-background lg:max-w-xs lg:flex-1"
            label={t("Search documents")}
            placeholder={t("Search...")}
            value={search}
            onChange={setSearch}
          />
        }
        filters={
          <TableToolbarFilters>
            {locales.length > 1 && (
              <TableFilter
                icon={LanguagesIcon}
                label={uiLanguage === "pl" ? "Język" : "Language"}
                accessibleLabel={t("Language")}
                value={locale}
                items={locales.map((code) => ({
                  value: code,
                  label: languageLabel(code, uiLanguage),
                }))}
                disabled={busy}
                onChange={changeLanguage}
              />
            )}
            <TableFilter<TranslationFilter>
              icon={CircleDotIcon}
              label={t("Status")}
              accessibleLabel={t("Translation status")}
              value={list.translation}
              items={translationFilters.map((value) => ({ value, label: labels[value] }))}
              disabled={busy}
              onChange={(translation) => onChange({ ...list, translation, page: 1 })}
            />
          </TableToolbarFilters>
        }
        sort={
          <TableSort
            columns={[
              { key: "", label: uiLanguage === "pl" ? "Domyślnie" : "Default" },
              ...table
                .getFlatHeaders()
                .map(({ column }) => ({ key: column.id, label: heading(column.id) })),
            ]}
            column={sorting[0]?.id ?? ""}
            descending={sorting[0]?.desc ?? false}
            disabled={busy}
            onChange={(id, desc) => table.setSorting(id ? [{ id, desc }] : [])}
          />
        }
      />
      {collection?.failed && (
        <Alert variant="warning" className="mb-3 items-center *:[svg]:translate-y-0">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {t("Some values could not be loaded.")}
            <Button variant="secondary" size="sm" onClick={collection.retry}>
              {t("Retry")}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <div
        ref={listing}
        tabIndex={-1}
        className="min-w-0 outline-none @min-[47rem]/document-list:border-y"
      >
        <ListTable data-collection={kind}>
          <colgroup>
            <col />
            {kind === "pages" && <col className="w-1/4" />}
            {collection?.columns.map(({ key, field }) => (
              <col
                key={key}
                className={numeric(field) || field.type === "checkbox" ? "w-[10%]" : "w-[13%]"}
              />
            ))}
            <col className={collection ? "w-36" : "w-1/5"} />
            {showPublication && <col className="w-1/4" />}
            {collection && <col className="w-24" />}
            <col className="w-20" />
          </colgroup>
          <ListTableHeader actionsLabel={t("Actions")}>
            {table.getFlatHeaders().map(({ column }) => (
              <SortableTableHead
                key={column.id}
                label={heading(column.id)}
                direction={column.getIsSorted()}
                align={
                  column.id === "publication" ||
                  (headings.has(column.id) && numeric(headings.get(column.id)!.field))
                    ? "right"
                    : "left"
                }
                onClick={(event) => column.getToggleSortingHandler()?.(event)}
              />
            ))}
            {collection && <TableHead scope="col">{t("Order")}</TableHead>}
          </ListTableHeader>
          <TableBody>
            {table.getRowModel().rows.map(({ original: row }) => {
              return (
                <ListTableRow key={row.id} onClick={() => onOpen(row.id)}>
                  <TableCell mobileLabel={t("Title")} className="whitespace-normal">
                    <Button
                      variant="link"
                      data-document-title={row.id}
                      className={cn(
                        "h-auto max-w-full justify-start border-x-0 px-0 text-left font-medium wrap-anywhere whitespace-normal max-md:text-pretty text-foreground hover:no-underline",
                        collection && "@min-[47rem]/document-list:min-w-36",
                      )}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(row.id);
                      }}
                    >
                      {row.title}
                    </Button>{" "}
                    {row.fallbackTitle && (
                      <Badge
                        variant="secondary"
                        className={cn(
                          "max-w-full font-normal whitespace-normal text-muted-foreground @min-[47rem]/document-list:ml-1",
                          !showModel && "@max-[47rem]/document-list:mb-2.5",
                        )}
                      >
                        {t("No title in {{language}}", {
                          language: languageName(locale, uiLanguage),
                        })}
                      </Badge>
                    )}
                    {showModel && !row.untitled && (
                      <div
                        className={cn(
                          "text-xs text-muted-foreground wrap-anywhere @max-[47rem]/document-list:pb-2.5",
                          !row.fallbackTitle && "@max-[47rem]/document-list:-mt-1.5",
                        )}
                      >
                        {row.model}
                      </div>
                    )}
                  </TableCell>
                  {kind === "pages" && (
                    <TableCell mobileLabel={t("Path")} className="whitespace-normal">
                      {row.path ? (
                        <Badge
                          variant="secondary"
                          className="h-auto min-h-5 max-w-full gap-1.5 font-normal whitespace-normal"
                        >
                          <LinkIcon aria-hidden="true" className="text-muted-foreground" />
                          <span className="min-w-0 wrap-anywhere">{row.path}</span>
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                  )}
                  {collection?.columns.map(({ key, field, label: name }) => {
                    const text = cellText(field, row.values?.[key], uiLanguage);
                    return (
                      <TableCell
                        key={key}
                        mobileLabel={name}
                        className={cn(
                          "whitespace-normal wrap-anywhere",
                          numeric(field) && "text-right tabular-nums",
                        )}
                      >
                        {field.type === "checkbox" && text ? (
                          <>
                            <CheckIcon aria-hidden="true" className="inline size-4" />
                            <span className="sr-only">{t("Yes")}</span>
                          </>
                        ) : (
                          <span
                            className={cn(
                              numeric(field)
                                ? "@min-[47rem]/document-list:mr-6"
                                : field.type !== "checkbox" &&
                                    "@min-[47rem]/document-list:inline-block @min-[47rem]/document-list:min-w-28",
                              (!text || field.type === "checkbox") && "text-muted-foreground",
                            )}
                          >
                            {!collection.values
                              ? "…"
                              : field.type === "checkbox"
                                ? "-"
                                : text || "-"}
                          </span>
                        )}
                      </TableCell>
                    );
                  })}
                  <TableCell mobileLabel={t("Languages")}>
                    <LanguageStatus
                      languages={row.languages}
                      shared={row.shared}
                      flags={languageFlags}
                    />
                  </TableCell>
                  {showPublication && (
                    <TableCell mobileLabel={t("Publication")} className="text-right">
                      <StatusBadge
                        status={row.publicationStatus}
                        className="@min-[47rem]/document-list:mr-6 @min-[47rem]/document-list:whitespace-nowrap"
                      >
                        {row.publication}
                      </StatusBadge>
                    </TableCell>
                  )}
                  {collection && (
                    <TableCell
                      mobileLabel={t("Order")}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="flex gap-1">
                        {(
                          [
                            [-1, "Move up", ArrowUpIcon],
                            [1, "Move down", ArrowDownIcon],
                          ] as const
                        ).map(([offset, action, Icon]) => {
                          const target = collection.order.indexOf(row.id) + offset;
                          return (
                            <Button
                              key={action}
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              data-order-item={row.id}
                              data-order-offset={offset}
                              aria-label={t(action) + ": " + row.title}
                              title={
                                reorderable
                                  ? t(action)
                                  : t("Clear search, filters and sorting to reorder.")
                              }
                              disabled={
                                busy ||
                                !reorderable ||
                                target < 0 ||
                                target >= collection.order.length
                              }
                              onClick={() => move(row.id, offset)}
                            >
                              <Icon aria-hidden="true" />
                            </Button>
                          );
                        })}
                      </div>
                    </TableCell>
                  )}
                  <TableActions name={row.title} disabled={busy}>
                    <DropdownMenuItem onClick={() => onOpen(row.id)}>
                      <PencilLineIcon aria-hidden="true" />
                      {collection
                        ? t("Edit {{item}}", { item: collection.singular })
                        : kind === "pages"
                          ? t("Edit page")
                          : t("Edit post")}
                    </DropdownMenuItem>
                    {!collection && (
                      <DropdownMenuItem onClick={() => onOpen(row.id, "preview")}>
                        <EyeIcon aria-hidden="true" />
                        {t("Preview")}
                      </DropdownMenuItem>
                    )}
                    {kind !== "pages" && (
                      <>
                        <DropdownMenuSeparator />
                        {row.liveTranslations.length > 0 && (
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => {
                              const first =
                                row.liveTranslations.find((item) => item.code === locale) ??
                                row.liveTranslations[0];
                              if (first) setUnpublishing({ row, code: first.code });
                            }}
                          >
                            <EyeOffIcon aria-hidden="true" />
                            {t("Unpublish")}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => {
                            confirmed.current = false;
                            setDeleting(row);
                          }}
                        >
                          <Trash2Icon aria-hidden="true" />
                          {t("Delete")}
                        </DropdownMenuItem>
                      </>
                    )}
                  </TableActions>
                </ListTableRow>
              );
            })}
            {!table.getRowModel().rows.length && (
              <EmptyTableRow columns={collection ? collection.columns.length + 5 : 4}>
                <EmptyState
                  icon={
                    search || filtered
                      ? SearchIcon
                      : collection
                        ? ListIcon
                        : kind === "pages"
                          ? FileTextIcon
                          : NewspaperIcon
                  }
                  title={
                    search && incomplete
                      ? t(collection?.failed ? "Search is incomplete" : "Searching…")
                      : search || filtered
                        ? t("No matching documents")
                        : collection
                          ? t("Nothing here yet")
                          : kind === "pages"
                            ? t("No pages yet")
                            : t("No posts yet")
                  }
                  description={
                    search && incomplete
                      ? collection?.failed
                        ? t("Some values could not be loaded, so matching items may be missing.")
                        : undefined
                      : filtered
                        ? t("Try a different status or clear the filters.")
                        : search
                          ? t("Try a different search term.")
                          : kind === "pages"
                            ? t("Pages added through your site setup appear here.")
                            : t("Create the first one to start editing.")
                  }
                >
                  {filtered ? (
                    <Button
                      variant="secondary"
                      onClick={() => onChange({ ...list, translation: "all", page: 1, q: "" })}
                    >
                      {t("Clear filters")}
                    </Button>
                  ) : (
                    search && (
                      <Button variant="secondary" onClick={() => setSearch("")}>
                        {t("Clear search")}
                      </Button>
                    )
                  )}
                </EmptyState>
              </EmptyTableRow>
            )}
          </TableBody>
        </ListTable>
      </div>
      <ConfirmDeleteDialog
        open={deleting !== null}
        busy={busy}
        title={t("Delete “{{title}}”?", { title: deleting?.title ?? "" })}
        description={t(
          collection
            ? "This moves every translation to Trash and takes the item offline. You can restore its drafts and history."
            : "This moves every translation to Trash and takes the post offline. You can restore its drafts and history.",
        )}
        confirmLabel={t("Delete")}
        finalFocus={() => !confirmed.current}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) {
            const index = table.getRowModel().rows.findIndex((row) => row.id === deleting.id);
            confirmed.current = true;
            removed.current = { id: deleting.id, title: deleting.title, index };
            onDelete(deleting.id);
          }
          setDeleting(null);
        }}
      />
      <AlertDialog
        open={Boolean(unpublishing)}
        onOpenChange={(open) => {
          if (!open) setUnpublishing(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Unpublish “{{title}}”?", { title: unpublishing?.row.title ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("Unpublish the {{language}} translation? Its draft and history will be kept.", {
                language: target?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {unpublishing && unpublishing.row.liveTranslations.length > 1 && (
            <Select
              value={unpublishing.code}
              onValueChange={(code) => {
                if (code) setUnpublishing({ ...unpublishing, code });
              }}
            >
              <SelectTrigger aria-label={t("Language")}>
                <SelectValue>{target?.name}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {unpublishing.row.liveTranslations.map((item) => (
                    <SelectItem key={item.code} value={item.code}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy || !target}
              onClick={() => {
                if (unpublishing && target)
                  onUnpublish(unpublishing.row.id, target.code, target.revision);
                setUnpublishing(null);
              }}
            >
              {t("Unpublish")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {table.getRowModel().rows.length > 0 && (
        <TablePagination
          sizes={pageSizes}
          size={list.pageSize}
          page={table.getState().pagination.pageIndex + 1}
          total={pageCount}
          canNext={table.getCanNextPage()}
          onSize={(pageSize) => onChange({ ...list, pageSize, page: 1 })}
          onPrevious={() => onChange({ ...list, page: list.page - 1 })}
          onNext={() => onChange({ ...list, page: list.page + 1 })}
        />
      )}
    </WorkspaceContent>
  );
}

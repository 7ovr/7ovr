"use client";
import { ConfirmDeleteDialog } from "@7ovr/ui/confirm-delete";
import { TableToolbar, TableToolbarFilters } from "@7ovr/ui/table-toolbar";
import { WorkspaceContent } from "@7ovr/ui/workspace";
import { useEffect, useMemo, useState, type ReactNode } from "react";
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
  ListFilterIcon,
  NewspaperIcon,
} from "lucide-react";
import { Button } from "@7ovr/ui/button";
import { TableActions } from "@7ovr/ui/table-actions";
import { DropdownMenuItem, DropdownMenuSeparator } from "@7ovr/ui/dropdown-menu";
import { useAdminLanguage } from "@/admin/i18n";
import { label, languageName, type Kind, type PublicationState } from "@/admin/client";
import { ListTable, TableBody, TableCell, ListTableHeader, ListTableRow } from "@7ovr/ui/table";
import { SortableTableHead, TableSort } from "@7ovr/ui/table-sort";

import { EmptyState, EmptyTableRow } from "@7ovr/ui/empty-state";
import { SearchInput } from "@7ovr/ui/search-input";
import { Badge } from "@7ovr/ui/badge";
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
function TranslationSelect<T extends string>({
  label,
  value,
  items,
  onChange,
  disabled,
  language = false,
}: {
  label: string;
  value: T;
  items: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled: boolean;
  language?: boolean;
}) {
  const Icon = language ? LanguagesIcon : ListFilterIcon;
  return (
    <Select<T>
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null && next !== value) onChange(next);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className="min-w-0 max-w-64 flex-auto max-md:data-[size=default]:h-auto max-md:max-w-none max-sm:gap-1 max-sm:px-2"
      >
        <Icon aria-hidden="true" className="text-muted-foreground max-sm:hidden" />
        <SelectValue className="min-w-0 flex-1 truncate text-left max-sm:whitespace-normal max-sm:wrap-anywhere max-sm:text-[0.8125rem]" />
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
  );
}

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
}: {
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
  const target = unpublishing?.row.liveTranslations.find(({ code }) => code === unpublishing.code);
  const search = list.q;
  const filtered = list.translation !== "all";
  const labels: Record<TranslationFilter, string> = {
    all: t("All statuses"),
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
  const table = useReactTable({
    data,
    columns: kind === "pages" ? pageColumns : postColumns,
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
    globalFilterFn: "includesString",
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
    if (list.page > pageCount) onChange({ ...list, page: pageCount }, true);
  }, [list, pageCount, onChange]);
  return (
    <WorkspaceContent>
      <TableToolbar
        title={t(label(kind))}
        actions={children}
        search={
          <SearchInput
            className="w-full min-w-0 bg-background md:max-w-xs md:flex-1"
            label={t("Search documents")}
            placeholder={t("Search...")}
            value={search}
            onChange={setSearch}
          />
        }
        filters={
          <TableToolbarFilters>
            {locales.length > 1 && (
              <TranslationSelect
                language
                label={t("Language")}
                value={locale}
                items={locales.map((code) => ({
                  value: code,
                  label: languageLabel(code, uiLanguage),
                }))}
                disabled={busy}
                onChange={changeLanguage}
              />
            )}
            <TranslationSelect
              label={t("Translation status")}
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
                .map(({ column }) => ({ key: column.id, label: t(label(column.id)) })),
            ]}
            column={sorting[0]?.id ?? ""}
            descending={sorting[0]?.desc ?? false}
            disabled={busy}
            onChange={(id, desc) => table.setSorting(id ? [{ id, desc }] : [])}
          />
        }
      />
      <div className="min-w-0 @min-[47rem]/document-list:border-y">
        <ListTable data-collection={kind}>
          <colgroup>
            <col />
            {kind === "pages" && <col className="w-1/4" />}
            <col className="w-1/4" />
            {kind === "posts" && <col className="w-1/5" />}
            <col className="w-20" />
          </colgroup>
          <ListTableHeader actionsLabel={t("Actions")}>
            {table.getFlatHeaders().map(({ column }) => (
              <SortableTableHead
                key={column.id}
                label={t(label(column.id))}
                direction={column.getIsSorted()}
                align={column.id === "publication" ? "right" : "left"}
                onClick={(event) => column.getToggleSortingHandler()?.(event)}
              />
            ))}
          </ListTableHeader>
          <TableBody>
            {table.getRowModel().rows.map(({ original: row }) => {
              return (
                <ListTableRow key={row.id} onClick={() => onOpen(row.id)}>
                  <TableCell mobileLabel={t("Title")} className="whitespace-normal">
                    <Button
                      variant="link"
                      className="h-auto max-w-full justify-start px-0 text-left font-medium wrap-anywhere whitespace-normal max-md:text-pretty text-foreground hover:no-underline"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(row.id);
                      }}
                    >
                      {row.title}
                    </Button>
                    {showModel && !row.untitled && (
                      <div className="text-xs text-muted-foreground wrap-anywhere">{row.model}</div>
                    )}
                    {row.fallbackTitle && (
                      <Badge
                        variant="secondary"
                        className="max-w-full font-normal whitespace-normal text-muted-foreground @min-[47rem]/document-list:ml-2"
                      >
                        {t("No title in {{language}}", {
                          language: languageName(locale, uiLanguage),
                        })}
                      </Badge>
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
                  <TableCell mobileLabel={t("Languages")}>
                    <div className="flex min-w-0 flex-wrap gap-1 @max-[47rem]/document-list:justify-end">
                      {row.languages.map(({ code, name, status }) => (
                        <StatusBadge key={code} name={name} status={status} />
                      ))}
                      {(row.shared === "Changed" || row.shared === "Draft") && (
                        <StatusBadge name={t("Shared fields")} status={row.shared} />
                      )}
                    </div>
                  </TableCell>
                  {kind === "posts" && (
                    <TableCell mobileLabel={t("Publication")} className="text-right">
                      <StatusBadge
                        status={row.publicationStatus}
                        className="@min-[47rem]/document-list:mr-6"
                      >
                        {row.publication}
                      </StatusBadge>
                    </TableCell>
                  )}
                  <TableActions name={row.title} disabled={busy}>
                    <DropdownMenuItem onClick={() => onOpen(row.id)}>
                      <PencilLineIcon aria-hidden="true" />
                      {kind === "pages" ? t("Edit page") : t("Edit post")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onOpen(row.id, "preview")}>
                      <EyeIcon aria-hidden="true" />
                      {t("Preview")}
                    </DropdownMenuItem>
                    {kind === "posts" && (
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
                        <DropdownMenuItem variant="destructive" onClick={() => setDeleting(row)}>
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
              <EmptyTableRow columns={4}>
                <EmptyState
                  icon={
                    search || filtered
                      ? SearchIcon
                      : kind === "pages"
                        ? FileTextIcon
                        : NewspaperIcon
                  }
                  title={
                    search || filtered
                      ? t("No matching documents")
                      : kind === "pages"
                        ? t("No pages yet")
                        : t("No posts yet")
                  }
                  description={
                    filtered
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
        title={t("Delete {{title}}?", { title: deleting?.title ?? "" })}
        description={t(
          "This moves every translation to Trash and takes the post offline. You can restore its drafts and history.",
        )}
        confirmLabel={t("Delete")}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) onDelete(deleting.id);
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
              {t("Unpublish {{title}}?", { title: unpublishing?.row.title ?? "" })}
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

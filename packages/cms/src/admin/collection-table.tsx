"use client";
import { cn } from "cn";
import { useEffect, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/admin/ui/alert-dialog";
import { pageSizes, type ListLocation } from "@/admin/collection-location";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/admin/ui/select";
import {
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  useReactTable,
  functionalUpdate,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationPrevious,
  PaginationNext,
} from "@/admin/ui/pagination";
import {
  ChevronUpIcon,
  ChevronDownIcon,
  ChevronsUpDownIcon,
  EyeOffIcon,
  SearchIcon,
  Trash2Icon,
  FileTextIcon,
  NewspaperIcon,
} from "lucide-react";
import { Button } from "@/admin/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/admin/ui/tooltip";
import { useAdminLanguage } from "@/admin/i18n";
import { label, languageName, type Kind } from "@/admin/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";

import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/admin/ui/empty";

import { InputGroup, InputGroupAddon, InputGroupInput } from "@/admin/ui/input-group";

import { Badge } from "@/admin/ui/badge";
import { StatusBadge } from "@/admin/status-badge";
import type { publicationSummary } from "@/admin/collection-index";
interface DocumentItem {
  id: string;
  title: string;
  translated: boolean;
  path: string;
  model: string;
  publication: string;
  publicationStatus: ReturnType<typeof publicationSummary>["label"];
  languages: { code: string; name: string }[];
  liveTranslations: { code: string; name: string; revision: number }[];
}
function languageHue(code: string) {
  const [language] = code.toLowerCase().split("-");
  if (language === "en") return 216;
  if (language === "pl") return 271;
  let hash = 0;
  for (const character of code.toLowerCase()) hash = (hash * 31 + character.charCodeAt(0)) % 360;
  return 215 + ((hash * 47) % 65);
}
const pageColumns: ColumnDef<DocumentItem>[] = [
  { accessorKey: "title" },
  { accessorKey: "model" },
  { accessorKey: "path" },
  {
    id: "languages",
    accessorFn: (item) =>
      item.languages.map(({ name, code }) => name + " (" + code + ")").join(", "),
  },
];
const postColumns: ColumnDef<DocumentItem>[] = [...pageColumns, { accessorKey: "publication" }];
export function CollectionTable({
  data,
  kind,
  locale,
  onOpen,
  onDelete,
  onUnpublish,
  busy,
  children,
  list,
  onChange,
}: {
  data: DocumentItem[];
  kind: Kind;
  locale: string;
  onOpen: (id: string) => void;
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
  const setSearch = (q: string) => onChange({ ...list, q, page: 1 }, true);
  const sorting = list.sort
    ? [{ id: list.sort.replace(/^-/, ""), desc: list.sort.startsWith("-") }]
    : [];
  const table = useReactTable({
    data,
    columns: kind === "pages" ? pageColumns : postColumns,
    getRowId: (row) => row.id,
    state: {
      globalFilter: search.trim(),
      sorting,
      pagination: { pageIndex: list.page - 1, pageSize: list.pageSize },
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
    <div className="mx-auto flex w-full min-w-0 flex-col gap-4 px-4 py-6 md:px-8 md:py-8 max-w-6xl">
      <h1 className="text-document-title">{t(label(kind))}</h1>
      <div className="flex items-center justify-between gap-3">
        <InputGroup className="min-w-0 max-w-xs flex-1 bg-background">
          <InputGroupAddon>
            <SearchIcon aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            className="select-text"
            type="search"
            aria-label={t("Search documents")}
            placeholder={t("Search...")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
        {children}
      </div>
      {table.getRowModel().rows.length ? (
        <div className="min-w-0 border-y">
          <Table
            data-collection={kind}
            className="cms-document-table [&_td]:px-3 [&_td]:py-3 [&_th]:px-3"
          >
            <colgroup>
              <col className="w-1/2" />
              {kind === "pages" && <col className="w-1/4" />}
              <col className="w-1/4" />
              {kind === "posts" && (
                <>
                  <col />
                  <col className="w-px" />
                </>
              )}
            </colgroup>
            <TableHeader className="bg-muted text-[0.8rem] leading-5 [&_th]:font-semibold [&_tr]:border-foreground/25">
              <TableRow>
                {table.getFlatHeaders().map(({ column }) => {
                  const direction = column.getIsSorted();
                  const Icon =
                    direction === "asc"
                      ? ChevronUpIcon
                      : direction === "desc"
                        ? ChevronDownIcon
                        : ChevronsUpDownIcon;
                  return (
                    <TableHead
                      key={column.id}
                      className={column.id === "publication" ? "text-right" : undefined}
                      scope="col"
                      aria-sort={
                        direction === "asc"
                          ? "ascending"
                          : direction === "desc"
                            ? "descending"
                            : undefined
                      }
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className={cn(
                          "flex w-fit px-0 leading-5 font-semibold",
                          column.id === "publication" && "ml-auto md:mr-6",
                        )}
                        onClick={column.getToggleSortingHandler()}
                      >
                        {t(label(column.id))}
                        <Icon aria-hidden="true" />
                      </Button>
                    </TableHead>
                  );
                })}
                {kind === "posts" && (
                  <TableHead scope="col" className="text-right">
                    <span className="flex h-7 items-center justify-end">{t("Actions")}</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map(({ original: row }) => {
                return (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer odd:bg-muted/30 hover:bg-muted/60"
                    onClick={() => onOpen(row.id)}
                  >
                    <TableCell className="whitespace-normal">
                      <Button
                        variant="link"
                        className="h-auto max-w-full justify-start px-0 text-left font-medium whitespace-normal text-foreground hover:no-underline"
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpen(row.id);
                        }}
                      >
                        {row.title}
                      </Button>
                      {!row.translated && (
                        <Badge
                          variant="secondary"
                          className="ml-2 font-normal text-muted-foreground"
                        >
                          {t("No title in {{language}}", {
                            language: languageName(locale, uiLanguage),
                          })}
                        </Badge>
                      )}
                    </TableCell>
                    {kind === "pages" && (
                      <TableCell className="font-mono text-sm text-muted-foreground whitespace-normal wrap-anywhere">
                        {row.path
                          ? row.path.split("/").map((part, index) => (
                              <span key={index}>
                                {index > 0 && (
                                  <>
                                    /<wbr />
                                  </>
                                )}
                                {part}
                              </span>
                            ))
                          : "-"}
                      </TableCell>
                    )}
                    <TableCell>
                      {row.languages.length ? (
                        <div className="flex flex-wrap gap-1">
                          {row.languages.map(({ code, name }) => (
                            <Badge key={code} variant="secondary" className="gap-1.5">
                              <span
                                aria-hidden="true"
                                className="size-1.5 shrink-0"
                                style={{
                                  backgroundColor: `hsl(${languageHue(code)} 92% 52%)`,
                                  borderRadius: "50%",
                                }}
                              />
                              {name}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    {kind === "posts" && (
                      <TableCell className="text-right">
                        <StatusBadge status={row.publicationStatus} className="md:mr-6">
                          {row.publication}
                        </StatusBadge>
                      </TableCell>
                    )}
                    {kind === "posts" && (
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          {row.liveTranslations.length > 0 && (
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <Button size="icon-sm" variant="destructive" disabled={busy} />
                                }
                                aria-label={t("Unpublish {{title}}", { title: row.title })}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  const first =
                                    row.liveTranslations.find((item) => item.code === locale) ??
                                    row.liveTranslations[0];
                                  if (first) setUnpublishing({ row, code: first.code });
                                }}
                              >
                                <EyeOffIcon aria-hidden="true" />
                              </TooltipTrigger>
                              <TooltipContent>{t("Unpublish")}</TooltipContent>
                            </Tooltip>
                          )}
                          <Button
                            size="icon-sm"
                            variant="destructive"
                            disabled={busy}
                            aria-label={t("Delete {{title}}", { title: row.title })}
                            title={t("Delete {{title}}", { title: row.title })}
                            onClick={(event) => {
                              event.stopPropagation();
                              setDeleting(row);
                            }}
                          >
                            <Trash2Icon aria-hidden="true" />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              {search ? <SearchIcon /> : kind === "pages" ? <FileTextIcon /> : <NewspaperIcon />}
            </EmptyMedia>
            <EmptyTitle>
              {search
                ? t("No matching documents")
                : kind === "pages"
                  ? t("No pages yet")
                  : t("No posts yet")}
            </EmptyTitle>
            <EmptyDescription>
              {search
                ? t("Try a different search term.")
                : kind === "pages"
                  ? t("Pages added through your site setup appear here.")
                  : t("Create the first one to start editing.")}
            </EmptyDescription>
          </EmptyHeader>
          {search && (
            <EmptyContent>
              <Button onClick={() => setSearch("")}>{t("Clear search")}</Button>
            </EmptyContent>
          )}
        </Empty>
      )}
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Delete {{title}}?", { title: deleting?.title ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "This moves every translation to Trash and takes the post offline. You can restore its drafts and history.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleting) onDelete(deleting.id);
                setDeleting(null);
              }}
            >
              {t("Delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
      {data.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm leading-5 font-medium text-muted-foreground tabular-nums">
          <label className="flex items-center gap-2">
            {t("Rows per page")}
            <Select
              value={list.pageSize}
              onValueChange={(size) => {
                if (size !== null) onChange({ ...list, pageSize: size, page: 1 });
              }}
            >
              <SelectTrigger aria-label={t("Rows per page")} className="w-16 py-0 text-foreground">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {pageSizes.map((size) => (
                    <SelectItem key={size} value={size}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </label>
          <Pagination aria-label={t("Pagination")} className="mx-0 w-auto">
            <PaginationContent className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <PaginationItem>
                <PaginationPrevious
                  aria-label={t("Previous")}
                  text={t("Previous")}
                  disabled={!table.getCanPreviousPage()}
                  onClick={() => onChange({ ...list, page: list.page - 1 })}
                />
              </PaginationItem>
              <PaginationItem aria-live="polite" className="px-1 text-center whitespace-nowrap">
                {t("Page {{page}} of {{total}}", {
                  page: table.getState().pagination.pageIndex + 1,
                  total: pageCount,
                })}
              </PaginationItem>
              <PaginationItem>
                <PaginationNext
                  aria-label={t("Next")}
                  text={t("Next")}
                  disabled={!table.getCanNextPage()}
                  onClick={() => onChange({ ...list, page: list.page + 1 })}
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </div>
      )}
    </div>
  );
}

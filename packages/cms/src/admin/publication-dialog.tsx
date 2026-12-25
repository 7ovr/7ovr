import { useEffect, useState } from "react";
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
import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { Button } from "@7ovr/ui/button";
import { Spinner } from "@7ovr/ui/spinner";
import {
  api,
  draftReadTimeout,
  endpoint,
  languageName,
  message,
  RequestError,
} from "@/admin/client";
import { useAdminLanguage } from "@/admin/i18n";
import {
  checkedPath,
  hasSharedLinks,
  publicationChanges,
  publicationFields,
  unavailableLinks,
} from "@/admin/publication";
import { responses } from "@/admin/responses";
import type { Draft } from "@/postgres/index";
import type { Fields, SiteConfig } from "@/schema";
import { publicUrl } from "@/admin/seo";

export type PublicationCheck = { sharedRevision: number | null; locales: string[] };
type Review = ReturnType<typeof responses.publication.parse>;

interface Props {
  query: string;
  site: SiteConfig;
  current: ReturnType<typeof publicationFields>;
  draft: Draft;
  fields: Fields;
  title: string;
  locale: string | null;
  pendingShared: boolean;
  disabled: boolean;
  onClose: () => void;
  onConfirm: (check: PublicationCheck) => void;
  onExpired: (error: RequestError) => void;
  onEdit: (name: string) => void;
}

export function PublicationDialog({
  query,
  site,
  current,
  draft,
  fields,
  title,
  locale,
  pendingShared,
  disabled,
  onClose,
  onConfirm,
  onExpired,
  onEdit,
}: Props) {
  const { t, uiLanguage } = useAdminLanguage();
  const lifetime = useSessionSignal();
  const [review, setReview] = useState<Review | null>(null);
  const [failure, setFailure] = useState("");
  const [attempt, retry] = useState(0);
  const shared = locale === null;
  const url =
    endpoint +
    "?view=publication&" +
    query +
    (current.links.size || (!shared && hasSharedLinks(fields)) ? "&links=1" : "");
  useEffect(() => {
    const controller = new AbortController();
    const signals = [controller.signal, AbortSignal.timeout(draftReadTimeout)];
    if (lifetime) signals.push(lifetime);
    api(responses.publication, url, { signal: AbortSignal.any(signals) })
      .then((data) => {
        if (!controller.signal.aborted && !lifetime?.aborted) setReview(data);
      })
      .catch((error) => {
        if (controller.signal.aborted || lifetime?.aborted) return;
        if (error instanceof RequestError && error.status === 401) onExpired(error);
        else setFailure(message(error));
      });
    return () => controller.abort();
  }, [url, attempt, lifetime]);

  const live = (shared ? review?.shared : review?.translation) ?? null;
  const changes = review ? publicationChanges(fields, draft, live, current.labels) : [];
  const previousPath =
    locale && live?.path ? publicUrl(site, locale, checkedPath(live.path), "") : null;
  const nextPath =
    locale && draft.path ? publicUrl(site, locale, checkedPath(draft.path), "") : null;
  const pathChanged = nextPath !== previousPath;
  const affected = shared ? (review?.locales ?? []) : [locale];
  const languages = (codes: string[]) =>
    codes.map((code) => languageName(code, uiLanguage)).join(", ");
  const sharedIssues =
    !shared && review
      ? publicationFields(
          fields,
          review.shared ?? { content: {}, path: null, revision: 0 },
          true,
          t,
          true,
        )
      : null;
  const warnings = review
    ? unavailableLinks(
        new Map([...current.links, ...(sharedIssues?.links ?? [])]),
        affected,
        review.targets,
      )
    : [];
  const needsShared = Boolean(sharedIssues?.errors.size);
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent className="min-w-0 data-[size=default]:sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="min-w-0 max-w-full wrap-anywhere">
            {t("Are you sure you want to publish “{{title}}”?", { title })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {shared
              ? t("Only shared fields will be published.")
              : t("The {{language}} draft will go live on your site.", {
                  language: languageName(locale, uiLanguage),
                })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failure ? (
          <div className="grid gap-2">
            <p role="alert" className="text-sm text-destructive">
              {t(failure)}
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                setFailure("");
                retry((n) => n + 1);
              }}
            >
              {t("Retry")}
            </Button>
          </div>
        ) : !review ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner />
            {t("Checking publication…")}
          </p>
        ) : (
          <div className="grid min-w-0 gap-3 text-sm wrap-anywhere">
            {shared && (
              <p>
                {affected.length
                  ? t("Live translations affected: {{languages}}", {
                      languages: languages(affected),
                    })
                  : t("No translations are live yet. Future translations will use these values.")}
              </p>
            )}
            {!shared && pendingShared && (
              <p className="text-muted-foreground">
                {t("Unpublished shared edits will stay in the draft.")}
              </p>
            )}
            <div className="grid min-w-0 gap-2 border-y py-3">
              <h3 className="font-medium">
                {live ? t("Changes since publication") : t("Not currently live")}
              </h3>
              {!!changes.length && (
                <ul className="flex flex-wrap gap-1.5">
                  {changes.map(({ name, title }) => (
                    <li key={name} className="max-w-full bg-muted px-2 py-1 text-xs">
                      {title}
                    </li>
                  ))}
                </ul>
              )}
              {pathChanged && (
                <p className="text-muted-foreground">
                  {t("Path")}:{" "}
                  {previousPath && (
                    <>
                      <del>{previousPath}</del>
                      {" → "}
                    </>
                  )}
                  <span className="text-foreground">{nextPath}</span>
                </p>
              )}
              {!changes.length && !pathChanged && (
                <p className="text-muted-foreground">{t("No field changes.")}</p>
              )}
            </div>
            {needsShared && sharedIssues && (
              <p role="alert" className="text-destructive">
                {t("Publish the required shared fields first.")}{" "}
                {Array.from(sharedIssues.errors.keys(), (name) =>
                  sharedIssues.labels.get(name),
                ).join(", ")}
              </p>
            )}
            {warnings.length > 0 && (
              <div className="grid gap-1">
                <p className="font-medium text-warning">
                  {t("These internal links are unavailable in the listed languages.")}
                </p>
                {warnings.map(({ name, missing }) => (
                  <Button
                    key={name}
                    variant="link"
                    className="h-auto justify-start px-0 text-left whitespace-normal underline"
                    onClick={() => onEdit(name)}
                  >
                    {current.labels.get(name) ??
                      t("Shared fields") + " / " + sharedIssues?.labels.get(name)}{" "}
                    · {languages(missing)}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={disabled || !review || needsShared}
            onClick={() => {
              if (review && !needsShared)
                onConfirm({
                  sharedRevision: review.shared?.revision ?? null,
                  locales: review.locales,
                });
            }}
          >
            {t("Publish")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

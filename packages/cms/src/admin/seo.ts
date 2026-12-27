import { characterCount, type Fields, type SiteConfig } from "@/schema";

export const seoFieldNames = ["seoTitle", "seoDescription", "seoImage"] as const;
export type SeoFieldName = (typeof seoFieldNames)[number];
export type SeoTextFieldName = Exclude<SeoFieldName, "seoImage">;
export interface LengthGuide {
  readonly min: number;
  readonly max: number;
}
export type LengthVerdict = "empty" | "short" | "good" | "long";
export const lengthGuides: Readonly<Record<SeoTextFieldName, LengthGuide>> = {
  seoTitle: { min: 30, max: 60 },
  seoDescription: { min: 100, max: 160 },
};

export function seoFields(fields: Fields): SeoFieldName[] {
  return seoFieldNames.filter((name) => {
    const field = fields[name];
    if (name === "seoImage") return field?.type === "image" && field.localized === true;
    return field?.type === "text" && field.localized === true && !field.required;
  });
}

export function seoGuide(fields: Fields, name: SeoTextFieldName) {
  const field = fields[name];
  const max = field?.type === "text" && (field.recommendedLength ?? field.maxLength);
  return max ? { min: 1, max } : lengthGuides[name];
}
export function lengthVerdict(text: string, guide: LengthGuide): LengthVerdict {
  const length = text.trim() ? characterCount(text) : 0;
  if (!length) return "empty";
  if (length < guide.min) return "short";
  return length > guide.max ? "long" : "good";
}

export function truncateSnippet(text: string, max: number) {
  const clean = text.trim().replace(/\s+/g, " ");
  const points = Array.from(clean);
  if (points.length <= max) return clean;
  const cut = points.slice(0, max - 1);
  const boundary = cut.lastIndexOf(" ");
  return (
    (boundary > max / 2 ? cut.slice(0, boundary) : cut).join("").replace(/[\s,.;:]+$/, "") + "…"
  );
}

export function publicUrl(
  site: Pick<SiteConfig, "defaultLocale" | "prefixDefaultLocale">,
  locale: string,
  path: string | null,
  origin: string,
) {
  const relative = !path ? "/" : path.startsWith("/") ? path : "/" + path;
  const prefixed = site.prefixDefaultLocale || locale !== site.defaultLocale;
  const pathname = prefixed ? "/" + locale + (relative === "/" ? "" : relative) : relative;
  return origin.replace(/\/+$/, "") + pathname;
}

export function snippetBreadcrumb(url: string) {
  const { origin, pathname } = new URL(url);
  return [origin, ...pathname.split("/").filter(Boolean)].join(" › ");
}

export interface SnippetInput {
  site: Pick<SiteConfig, "defaultLocale" | "prefixDefaultLocale">;
  origin: string;
  locale: string;
  path: string | null;
  title: string;
  seoTitle: string;
  seoDescription: string;
}

export function searchSnippet(input: SnippetInput) {
  const url = publicUrl(input.site, input.locale, input.path, input.origin);
  const titleSource = input.seoTitle.trim() ? "seo" : input.title.trim() ? "page" : "none";
  const title =
    titleSource === "seo" ? input.seoTitle : titleSource === "page" ? input.title : "Untitled page";
  return {
    url,
    breadcrumb: snippetBreadcrumb(url),
    title: truncateSnippet(title, lengthGuides.seoTitle.max),
    titleSource,
    description: truncateSnippet(input.seoDescription, lengthGuides.seoDescription.max),
  } as const;
}

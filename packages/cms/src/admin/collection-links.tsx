"use client";
import { FileTextIcon, ListIcon, NewspaperIcon } from "lucide-react";
import { WorkspaceNavigation } from "@7ovr/ui/workspace";
import { workspacePath, type WorkspaceBase } from "@7ovr/ui/workspace-path";
import { label, translated } from "@/admin/client";
import { collectionsPath } from "@/admin/collection-location";
import { useAdminLanguage, type AdminLanguage } from "@/admin/i18n";

export const kinds = ["pages", "posts"] as const;
const kindIcons = { pages: FileTextIcon, posts: NewspaperIcon };
const kindNames = { pages: "Strony", posts: "Wpisy" };

export function sectionIcon(section: string) {
  return section === "pages" || section === "posts" ? kindIcons[section] : ListIcon;
}

export type CollectionLink = (typeof kinds)[number] | { name: string; label?: string };

export function CollectionLinks({
  basePath = "/admin",
  collections = kinds,
  fieldTranslations,
}: {
  basePath?: WorkspaceBase;
  collections?: readonly CollectionLink[];
  fieldTranslations?: Partial<Record<AdminLanguage, Readonly<Record<string, string>>>>;
} = {}) {
  const { uiLanguage } = useAdminLanguage();
  const pl = uiLanguage === "pl";
  const translations = fieldTranslations?.[uiLanguage];
  return (
    <WorkspaceNavigation
      label={pl ? "Kolekcje" : "Collections"}
      groups={collections.map((item) => {
        if (typeof item === "string")
          return {
            key: item,
            label: pl ? kindNames[item] : label(item),
            icon: sectionIcon(item),
            href: workspacePath(basePath, item),
          };
        return {
          key: item.name,
          label: translated(item.label ?? label(item.name), translations),
          icon: sectionIcon("collections"),
          href: collectionsPath(basePath) + "?" + new URLSearchParams({ collection: item.name }),
        };
      })}
    />
  );
}

import { defineConfig } from "@7ovr/cms";

export const site = defineConfig({
  locales: ["pl", "en"],
  defaultLocale: "pl",
  reservedPaths: ["/blog", "/contact", "/cms-preview", "/privacy"],
  posts: {
    note: {
      title: { type: "text", localized: true, required: true },
      details: {
        type: "group",
        localized: true,
        section: "Byline",
        fields: {
          author: { type: "text", label: "Author name", help: "Use the full name." },
          category: {
            type: "select",
            label: "Category",
            options: [
              { label: "Update", value: "update" },
              { label: "Report", value: "report" },
            ],
          },
          reference: { type: "text", label: "ID" },
        },
      },
      credit: { type: "text", localized: false, label: "Credit" },
    },
    article: {
      title: { type: "text", localized: true, required: true },
      cover: {
        type: "image",
        recommendedWidth: 1400,
        aspectRatio: 16 / 9,
        localized: true,
        section: "Story",
      },
      related: { type: "link", localized: true, label: "Related page" },
      credit: { type: "text", localized: false },
      body: { type: "text", localized: true, section: "Story" },
      notes: { type: "text", format: "markdown", localized: true, section: "Story" },
      sources: {
        type: "array",
        localized: true,
        section: "Story",
        maxRows: 2,
        rowLabel: "name",
        fields: { name: { type: "text" } },
      },
      seoTitle: { type: "text", localized: true },
      seoDescription: { type: "text", localized: true },
      seoImage: { type: "image", localized: true },
    },
  },
  collections: {
    services: {
      label: { singular: "Service", plural: "Services" },
      fields: { title: { type: "text", localized: true, required: true } },
    },
  },
  pages: {
    home: {
      title: { type: "text", required: true, localized: true },
      seoTitle: { type: "text", localized: true },
      seoDescription: { type: "text", localized: true },
    },
  },
});

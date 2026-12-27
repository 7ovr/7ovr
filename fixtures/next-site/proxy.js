import { createCms } from "@7ovr/cms/next";
import { site } from "./site.mjs";

const cms = createCms(site);

export function proxy(request) {
  return cms.proxy(request, { deferToPage: true });
}

export const config = {
  matcher: [
    "/((?!api/|privacy(?:/|$)|contact(?:/|$)|admin(?:/|$)|_next/|sitemap\\.xml$|robots\\.txt$).*)",
  ],
};

import { cacheLife } from "next/cache";
import { editor as cms } from "../editor";

export default async function sitemap() {
  "use cache";
  cacheLife("max");
  return cms.sitemap();
}

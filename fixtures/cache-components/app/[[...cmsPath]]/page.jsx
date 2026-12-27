import { cacheLife } from "next/cache";
import { editor as cms } from "../../editor";

export const instant = false;
export const generateStaticParams = cms.optionalCatchAllParams;

async function home(params) {
  "use cache";
  cacheLife("max");
  return cms.read(params, "pages", "home");
}

export async function generateMetadata({ params }) {
  const { content, alternates } = await home(await params);
  return { title: content.title, alternates };
}

export default async function Page({ params }) {
  const { content } = await home(await params);
  return <h1>{content.title}</h1>;
}

import { PageView } from "@7ovr/analytics/react";
import { analytics, editor as cms } from "../../editor";
import { Document } from "../../document";

export const dynamic = "force-static";
export const generateStaticParams = cms.staticParams;

export async function generateMetadata({ params }) {
  const { content, alternates } = await cms.resolve(params);
  const [image] = content.seoImage ? await cms.media([content.seoImage.id]) : [];
  return {
    title: content.seoTitle?.trim() || content.title,
    description: content.seoDescription?.trim() || undefined,
    openGraph: image
      ? { images: [{ url: new URL(image.url, alternates.canonical), alt: content.seoImage.alt }] }
      : undefined,
    alternates,
  };
}

export default async function Page({ params }) {
  const page = await cms.resolve(params);
  return (
    <>
      <Document page={page} />
      <PageView page={analytics.page(page.pathname)} />
    </>
  );
}

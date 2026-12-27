import { Suspense } from "react";
import { notFound } from "next/navigation";
import { editor as cms } from "../../editor";

export const metadata = { robots: { index: false, follow: false } };

export default function Preview({ searchParams }) {
  return (
    <Suspense fallback={null}>
      <Draft searchParams={searchParams} />
    </Suspense>
  );
}

async function Draft({ searchParams }) {
  const { entryId, locale } = await searchParams;
  if (typeof entryId !== "string" || typeof locale !== "string") notFound();
  const draft = await cms.preview({ entryId, locale });
  return <h1>{draft.content.title}</h1>;
}

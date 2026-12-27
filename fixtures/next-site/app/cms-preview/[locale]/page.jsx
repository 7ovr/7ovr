import { editor as cms } from "../../../editor";
import { Document } from "../../../document";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };
export default async function Preview({ params, searchParams }) {
  const { entryId } = await searchParams;
  const { locale } = await params;
  return <Document editing page={await cms.preview({ locale, entryId })} />;
}

import { notFound } from "next/navigation";
import RitualsPage from "@/app/gd/rituals/RitualsPage";
import { localizedPageMetadata } from "@/i18n/publicMetadata";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/gd/rituals">) {
  return localizedPageMetadata("/gd/rituals", (await params).locale);
}

/** The same authenticated catalog; no static params or cached private rows. */
export default async function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/gd/rituals">) {
  if ((await params).locale !== "he") notFound();
  return RitualsPage({ searchParams, locale: "he" });
}

import { notFound } from "next/navigation";
import { localizedOfficerMetadata } from "@/i18n/publicMetadata";
import { officeFor, officerParams } from "@/seo/officers";

export const dynamicParams = false;
export function generateStaticParams() {
  return officerParams().map(({ slug }) => ({ locale: "he", slug }));
}
type Props = PageProps<"/[locale]/gd/officers/[slug]">;
export async function generateMetadata({ params }: Props) {
  const { locale, slug } = await params;
  const o = officeFor(slug);
  if (locale !== "he" || !o) notFound();
  return localizedOfficerMetadata(o);
}
export default async function Page({ params }: Props) {
  const { locale, slug } = await params;
  if (locale !== "he" || !officeFor(slug)) notFound();
  return null;
}

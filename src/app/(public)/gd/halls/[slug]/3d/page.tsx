import { notFound } from "next/navigation";
import { hallMetadata } from "@/seo/halls";

// Internal rewrite target for ?3d=1. Both variants render the same page
// and keep the query-free canonical. Never read searchParams at runtime.
export { default, generateStaticParams } from "../page";
export const dynamicParams = false;

export async function generateMetadata({
  params,
}: PageProps<"/gd/halls/[slug]/3d">) {
  const metadata = hallMetadata((await params).slug, true);
  if (!metadata) notFound();
  return metadata;
}

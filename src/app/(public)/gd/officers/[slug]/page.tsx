import { notFound } from "next/navigation";
import { officerPath } from "@/app/gd/officers/stills";
import { Breadcrumbs, entityTrail } from "@/seo/Breadcrumbs";
import { officeFor, officerMetadata, officerParams } from "@/seo/officers";

export const dynamicParams = false;
export function generateStaticParams() {
  return officerParams();
}
type Props = PageProps<"/gd/officers/[slug]">;
export async function generateMetadata({ params }: Props) {
  const o = officeFor((await params).slug);
  if (!o) notFound();
  return officerMetadata(o);
}
export default async function Page({ params }: Props) {
  const o = officeFor((await params).slug);
  if (!o) notFound();
  return (
    <Breadcrumbs
      trail={entityTrail("/gd/officers", o.name, officerPath(o.role))}
    />
  );
}

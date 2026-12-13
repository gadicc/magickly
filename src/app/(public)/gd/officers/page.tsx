import Officers from "@/app/gd/officers/Officers";
import { PageBreadcrumbs } from "@/seo/Breadcrumbs";
import { pageMetadata } from "@/seo/metadata";
export const metadata = pageMetadata("/gd/officers");
export default function Page() {
  return (
    <>
      <PageBreadcrumbs path="/gd/officers" />
      <Officers />
    </>
  );
}

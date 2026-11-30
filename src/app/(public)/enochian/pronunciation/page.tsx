import { PageBreadcrumbs } from "@/seo/Breadcrumbs";
import { pageMetadata } from "@/seo/metadata";
import OverviewText from "../../../enochian/pronunciation/text/OverviewText";

export const metadata = pageMetadata("/enochian/pronunciation");

/** Plan 110's rules pages: the text, its rules each under its id. */
const Page = () => (
  <>
    <PageBreadcrumbs path="/enochian/pronunciation" />
    <OverviewText />
  </>
);

export default Page;

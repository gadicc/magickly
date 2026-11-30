import { PageBreadcrumbs } from "@/seo/Breadcrumbs";
import { pageMetadata } from "@/seo/metadata";
import DeeText from "../../../../enochian/pronunciation/text/DeeText";

export const metadata = pageMetadata("/enochian/pronunciation/dee");

/** Plan 110's rules pages: the text, its rules each under its id. */
const Page = () => (
  <>
    <PageBreadcrumbs path="/enochian/pronunciation/dee" />
    <DeeText />
  </>
);

export default Page;

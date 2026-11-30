import { PageBreadcrumbs } from "@/seo/Breadcrumbs";
import { pageMetadata } from "@/seo/metadata";
import GoldenDawnText from "../../../../enochian/pronunciation/text/GoldenDawnText";

export const metadata = pageMetadata("/enochian/pronunciation/golden-dawn");

/** Plan 111's rules pages: the text, its rules each under its id. */
const Page = () => (
  <>
    <PageBreadcrumbs path="/enochian/pronunciation/golden-dawn" />
    <GoldenDawnText />
  </>
);

export default Page;

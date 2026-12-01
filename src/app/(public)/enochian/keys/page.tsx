import { PageBreadcrumbs } from "@/seo/Breadcrumbs";
import { pageMetadata } from "@/seo/metadata";
import KeyList from "../../../enochian/keys/KeyList";
import KeysText from "../../../enochian/keys/KeysText";
import OldKeyLinks from "../../../enochian/keys/OldKeyLinks";

export const metadata = pageMetadata("/enochian/keys");

/**
 * The nineteen Keys as a list, each Key on its own page (plan 115), and
 * what they are below. A link into the old one-page Keys goes on to its
 * Key's page.
 */
export default function KeysPage() {
  return (
    <>
      <PageBreadcrumbs path="/enochian/keys" />
      <OldKeyLinks />
      <KeyList />
      <KeysText />
    </>
  );
}

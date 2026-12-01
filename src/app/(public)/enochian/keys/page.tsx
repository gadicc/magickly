import { PageBreadcrumbs } from "@/seo/Breadcrumbs";
import { pageMetadata } from "@/seo/metadata";
import KeysText from "../../../enochian/keys/KeysText";
import { keyHeadwords, keyReasons } from "../../../enochian/keys/keyEntries";
import { pageAethyrs, pageKeys } from "../../../enochian/keys/keyPage";
import Keys from "../../../enochian/keys/keys";

export const metadata = pageMetadata("/enochian/keys");

export default function KeysPage() {
  // The Keys and the headwords their words are filed under, resolved here
  // so that the browser is sent what it shows: not the dictionary, whose
  // entries a word's popup fetches when asked (plan 114, D3), nor every
  // reading's pages ([keyPage.ts](./keyPage.ts)).
  return (
    <>
      <PageBreadcrumbs path="/enochian/keys" />
      <Keys
        keys={pageKeys()}
        aethyrs={pageAethyrs()}
        headwords={keyHeadwords()}
        reasons={keyReasons()}
      />
      <KeysText />
    </>
  );
}

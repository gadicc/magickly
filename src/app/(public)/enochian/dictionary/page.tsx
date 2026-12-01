import { PageBreadcrumbs } from "@/seo/Breadcrumbs";
import { pageMetadata } from "@/seo/metadata";
import DictionaryText from "../../../enochian/dictionary/DictionaryText";
import Dictionary from "../../../enochian/dictionary/dictionary";
import { buildKeyUses, countUses } from "../../../enochian/dictionary/keyUses";
import { spelledAs } from "../../../enochian/dictionary/spellings";

/**
 * The query is in the address (`?q=`, plan 074), so it is not private
 * here: it reaches the server whenever the page is loaded with one, and
 * when a signed-out reader follows the sign-in link, whose `callbackURL`
 * carries it so sign-in returns to the search (`MyAppBar.tsx`; the link
 * doesn't prefetch, and the bar prefetches only the bare route, so typing
 * sends nothing). This policy does less: requests the page makes, such
 * as the translator's preview loading the Keys table, send only the
 * origin as their referrer, not the query (plan 081, decision 19). The
 * translator's own page keeps its text in the fragment instead.
 */
export const metadata = pageMetadata("/enochian/dictionary", {
  referrer: "strict-origin",
});

/**
 * How often the Keys say each word, worked out here so the browser gets a
 * few kilobytes of counts for search's tie-break rather than the Keys
 * (plan 074, decision 9).
 */
const uses = countUses(buildKeyUses());

/** The other spellings search finds a headword by (plan 114, D2). */
const spellings = spelledAs();

export default function DictionaryPage() {
  return (
    <>
      <PageBreadcrumbs path="/enochian/dictionary" />
      {/* As a child, not a prop: site search reads children's text and
          skips attributes' (plan 070). */}
      <Dictionary uses={uses} spelledAs={spellings}>
        <DictionaryText />
      </Dictionary>
    </>
  );
}

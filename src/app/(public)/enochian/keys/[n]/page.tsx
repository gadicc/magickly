import keys, { keyByNumber } from "magick-data/enochian/keys";
import { notFound } from "next/navigation";
import { Breadcrumbs, entityTrail } from "@/seo/Breadcrumbs";
import { KEYS_PATH, keyName, keyPage } from "@/seo/enochianKeys";
import { seoMetadata } from "@/seo/metadata";
import { KeyAbout, KeyHead, KeyNav } from "../../../../enochian/keys/KeyParts";
import { keyView } from "../../../../enochian/keys/keyEntries";
import KeyView from "../../../../enochian/keys/keys";

/** Only the nineteen Keys: any other number is a 404 without rendering. */
export const dynamicParams = false;

export function generateStaticParams() {
  return keys.map((key) => ({ n: String(key.key) }));
}

/** The Key a route's `n` names, exactly as its canonical URL spells it. */
const keyOf = (n: string) => {
  const key = keyByNumber(Number(n));
  return key && String(key.key) === n ? key : undefined;
};

export async function generateMetadata({
  params,
}: PageProps<"/enochian/keys/[n]">) {
  const key = keyOf((await params).n);
  const page = key && keyPage(key.key);
  if (!page) notFound();
  return seoMetadata(page.path, page);
}

export default async function KeyPage({
  params,
}: PageProps<"/enochian/keys/[n]">) {
  const key = keyOf((await params).n);
  if (!key) notFound();
  // The Key and the headwords its words are filed under, resolved here so
  // that the browser is sent this Key alone (plan 115, invariant 5): not
  // the dictionary, whose entries a word's popup fetches when asked
  // (plan 114, D3), nor every reading's pages.
  return (
    <>
      <Breadcrumbs
        trail={entityTrail(
          KEYS_PATH,
          keyName(key.key),
          `${KEYS_PATH}/${key.key}`,
        )}
      />
      <KeyView
        {...keyView(key)}
        head={<KeyHead keyNumber={key.key} />}
        nav={<KeyNav keyNumber={key.key} />}
      >
        <KeyAbout keyNumber={key.key} />
      </KeyView>
    </>
  );
}

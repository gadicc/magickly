"use client";

import * as React from "react";
import EnglishText from "@/i18n/EnglishText";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import Cite from "@/sources/Cite";
import Link from "@/ui/Link";
import { keysLink, placeName } from "./entryHref";
import type { Spelling } from "./spellings";

/** Where the page fetches the spellings (`spellings.json/route.ts`). */
export const SPELLINGS_URL = "/enochian/dictionary/spellings.json";

let loading: Promise<Record<string, Spelling[]>> | undefined;

/** The spellings, fetched once per page load, as `loadUses` is. */
export function loadSpellings() {
  loading ??= fetch(SPELLINGS_URL, { referrerPolicy: "origin" })
    .then((response) => {
      if (!response.ok) throw new Error(`${SPELLINGS_URL}: ${response.status}`);
      return response.json() as Promise<Record<string, Spelling[]>>;
    })
    .catch((error) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

/** Forgets the spellings, so the next load fetches again (for tests). */
export function forgetSpellings() {
  loading = undefined;
}

/** Whose each form is, as the list names it. */
const FROM = {
  casaubon1659: /*i18n*/ "Casaubon's print",
  equinox1912no8:
    /*i18n*/ "Crowley's form, where Casaubon's print lost the word",
  dictated: /*i18n*/ "As dictated, backwards",
  leitch: /*i18n*/ "Leitch's spelling",
} as const;

/** A form's witness, cited by its page. */
function Witness({ one }: { one: Spelling }) {
  const { t } = useUiLanguage();
  const page = one.page ?? 0;
  if (one.from === "leitch")
    return (
      <Cite work="leitch2010" page={page} className="entry-source">
        {t(/*i18n*/ "Leitch, vol. II, p. {page}, about", { page })}
      </Cite>
    );
  if (!one.leaf) return null;
  return one.from === "equinox1912no8" ? (
    <Cite work={one.from} leaf={one.leaf} className="entry-source">
      {t(/*i18n*/ "The Equinox I(8), p. {page}", { page })}
    </Cite>
  ) : (
    <Cite work="casaubon1659" leaf={one.leaf} className="entry-source">
      {t(/*i18n*/ "Casaubon 1659, p. {page}", { page })}
    </Cite>
  );
}

/**
 * "Other spellings" (plan 114, D2): the headword's other forms, each with
 * its witness and page, its places in the Keys, and what our reading of it
 * rests on. Nothing shows until the spellings arrive, or if they fail or
 * the headword has none.
 */
export default function OtherSpellings({ word }: { word: string }) {
  const { t } = useUiLanguage();
  const [spellings, setSpellings] = React.useState<Spelling[]>([]);
  React.useEffect(() => {
    let live = true;
    setSpellings([]);
    loadSpellings()
      .then((map) => {
        if (live) setSpellings(map[word] ?? []);
      })
      .catch(() => {
        // The entry is complete without them.
      });
    return () => {
      live = false;
    };
  }, [word]);
  if (!spellings.length) return null;
  return (
    <>
      <h3>{t(/*i18n*/ "Other spellings")}</h3>
      <ul className="entry-uses entry-spellings">
        {spellings.map((one) => (
          <li key={`${one.from} ${one.form}`}>
            <EnglishText>
              <b>{one.form}</b>
            </EnglishText>{" "}
            {t(FROM[one.from])}
            {one.joined && (
              <> · {t(/*i18n*/ "written as one with the word beside it")}</>
            )}{" "}
            <Witness one={one} />
            <div>
              {one.places.map((place, i) => (
                <React.Fragment
                  key={`${place.key}-${place.aethyr}-${place.row}`}
                >
                  {i > 0 && ", "}
                  {/* No prefetch, as "In the Keys": no referrer of ?q=. */}
                  <Link href={keysLink(place)} prefetch={false}>
                    {placeName(t, place)}
                  </Link>
                </React.Fragment>
              ))}
            </div>
            {one.reason && (
              <div className="entry-note">
                {one.from === "dictated"
                  ? t(/*i18n*/ "The row's note:")
                  : t(/*i18n*/ "Our reading:")}{" "}
                <EnglishText>{one.reason}</EnglishText>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

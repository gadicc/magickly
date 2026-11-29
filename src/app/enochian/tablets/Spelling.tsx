import type { TabletName } from "magick-data/enochian/tabletNames";
import React from "react";
import EnochianFont from "@/fonts/enochian";
import UiRichText from "@/i18n/UiRichText";
import { displayName } from "./nameWords";

/**
 * The Enochian font's style for one spelling: right to left within it,
 * and isolated, so that separators between spellings follow the
 * interface's direction rather than the letters'.
 */
export const SPELLING_STYLE: React.CSSProperties = {
  ...EnochianFont.style,
  unicodeBidi: "isolate-override",
};

/**
 * A name normalised for the list ("Bataivah") in the font, which has no
 * case: drawn all in capitals, as the site sets Enochian words, rather
 * than a large first letter before small ones. Only drawn so: the text,
 * which a screen reader reads, keeps the list's case.
 */
export const NAME_STYLE: React.CSSProperties = {
  ...SPELLING_STYLE,
  textTransform: "uppercase",
};

/**
 * A spelling's style in the script the tablet is drawn in: the Enochian
 * font's with the page's font switch on (a `name`'s in capitals),
 * otherwise none, for a span around a value in a rich message.
 */
export const spellingStyle = (enochian: boolean, name = false) =>
  enochian ? (name ? NAME_STYLE : SPELLING_STYLE) : undefined;

/**
 * A spelling in the script the tablet is drawn in: the Enochian font's
 * letters with the page's font switch on, otherwise Latin. Only the
 * spelling: the words around it stay in the interface's language. A
 * `name` is one normalised for the list, drawn in capitals in the font;
 * other spellings keep the case the tablet gives their letters.
 */
export function Spelling({
  text,
  enochian,
  name = false,
}: {
  text: string;
  enochian: boolean;
  name?: boolean;
}) {
  return enochian ? (
    <span style={spellingStyle(enochian, name)}>{text}</span>
  ) : (
    text
  );
}

/** Spellings, each in the tablet's script, between Latin separators. */
export function Spellings({
  texts,
  between,
  enochian,
  names = false,
}: {
  texts: readonly string[];
  between: string;
  enochian: boolean;
  /** Names normalised for the list, as `Spelling`'s `name`. */
  names?: boolean;
}) {
  return texts.map((text, at) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a name may be spelled the same twice (Dee's Fire King)
    <React.Fragment key={`${at}-${text}`}>
      {at > 0 && between}
      <Spelling text={text} enochian={enochian} name={names} />
    </React.Fragment>
  ));
}

/** A name, or the King's two in Dee's and Raphael's versions. */
export function ShownName({
  name,
  enochian,
}: {
  name: TabletName;
  enochian: boolean;
}) {
  const [first, second] = (name.spellings ?? [name.spelling]).map(displayName);
  if (!second) return <Spelling text={first ?? ""} enochian={enochian} name />;
  const style = spellingStyle(enochian, true);
  return (
    <UiRichText
      message={/*i18n*/ "<0>{first}</0> or <1>{second}</1>"}
      components={{ 0: <span style={style} />, 1: <span style={style} /> }}
      values={{ first, second }}
    />
  );
}

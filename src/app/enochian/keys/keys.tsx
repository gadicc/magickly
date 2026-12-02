"use client";
import {
  Box,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Typography,
} from "@mui/material";
import React from "react";
import { DARK_SELECTOR } from "@/colorScheme";
import EnglishText from "@/i18n/EnglishText";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import Link from "@/ui/Link";
import { visuallyHidden } from "@/ui/visuallyHidden";
import EntryPopup, {
  preloadEntryPopup,
  useSay,
} from "../dictionary/EntryPopup";
import type { Absent } from "../dictionary/EntryPopupView";
import {
  type KeyPlace,
  keysLink,
  placeName,
  readKeysHash,
} from "../dictionary/entryHref";
import type { StyleId } from "../pronunciation/rules";
import { EnochianFont } from "../useEnochianFont";
import {
  DIFF_CATEGORIES,
  type DiffCategory,
  type PageDifferences,
  type RowDifference,
} from "./differences";
import KeyControls, {
  CONTROLS_SX,
  type EnochianLang,
  setKeyPrefs,
  useKeyPrefs,
  type Version,
} from "./KeyControls";
import KeyLegend, { CATEGORY, DIFF_SX, legendId } from "./KeyLegend";
import type { KeyClipFailure } from "./KeySpeaker";
import {
  headwordsOf,
  lookupOf,
  type PageAethyr,
  type PageElsewhere,
  type PageGdWord,
  type PageHeadwords,
  type PageKey,
  type PageWord,
} from "./keyPage";

export type { EnochianLang, Version };

/** What the Golden Dawn's version has in place of a word it does not print. */
const MARKER_TEXT = {
  joined: "joined to the word before",
  overlap: "run into the word before",
  absent: "not in this version",
} as const;

/** A word as shown: Dee's, with the Golden Dawn's form when that is shown. */
export interface ShownWord extends PageWord {
  row: number;
  gd?: PageGdWord;
}

/** A Key's words in a version, and on Key 19 for an Aethyr. */
export function shownWords(key: PageKey, version: Version, aethyr: number) {
  const changed = key.aethyrs?.[aethyr];
  const gd = version === "gd" ? key.gd : undefined;
  return key.words.map((word, index): ShownWord => {
    // An Aethyr's word replaces the first's whole, never merges into it.
    const shown: ShownWord = {
      ...(changed?.dee[index] ?? word),
      row: index + 1,
    };
    if (gd) shown.gd = changed?.gd?.[index] ?? gd[index];
    return shown;
  });
}

/** What a word shows in the Enochian: nothing where this version has none. */
const enochian = (word: ShownWord) => (word.gd ? word.gd.word : word.word);

/** Dee's version shows Crowley's form for this word. */
const isCrowley = (word: ShownWord) =>
  !word.gd && word.from === "equinox1912no8";

/**
 * How the words look, set once on the container rather than on each of
 * the thousand or so buttons: a word is a button that looks like text,
 * yellow while its popup is open or when a link points to it, dotted when
 * its reading is uncertain, and in italic where the form is Crowley's,
 * standing in for a word Casaubon's print lost.
 */
const WORDS_SX = {
  // Ragged on a phone, where the words, being buttons, cannot hyphenate
  // and justified lines open wide gaps (plan 115, D6); justified above.
  "& .key-text": {
    textAlign: "start",
    "@media (min-width: 600px)": { textAlign: "justify" },
  },
  "& .key-word": {
    background: "none",
    border: 0,
    padding: 0,
    font: "inherit",
    color: "inherit",
    cursor: "pointer",
    textAlign: "inherit",
  },
  "& .key-word:focus-visible": { outline: "2px solid", outlineOffset: "1px" },
  // The respellings (plan 115, D4): under each word, ragged, in the
  // site's font whatever the letters; in Both a column of their own.
  "& .key-text.key-interlinear": {
    display: "flex",
    flexWrap: "wrap",
    columnGap: "0.9em",
    rowGap: 1,
    textAlign: "start",
  },
  "& .key-said-word": { display: "inline-flex", flexDirection: "column" },
  // In the Enochian letters a word is drawn right to left: the font's
  // override isn't inherited by the word's button, so each sets its own.
  "& .key-letters .key-word": {
    direction: "rtl",
    unicodeBidi: "bidi-override",
  },
  // The table's Enochian column: the letters at 20 px, which the font
  // draws about as tall as the Latin beside them, at the column's end,
  // set apart from the column after it.
  // (Through `.key-table`, to outweigh the page's padding for every cell.)
  "& .key-table td.key-enochian": { paddingInlineEnd: "0.75em" },
  // A little smaller on a phone, where four columns share 320 px.
  "& td.key-letters": {
    fontSize: 18,
    textAlign: "end",
    "@media (min-width: 600px)": { fontSize: 20 },
  },
  "& .key-said, & .key-said-column": {
    fontFamily: "Roboto, sans-serif",
    fontStyle: "normal",
    color: "text.secondary",
  },
  "& .key-said": { fontSize: 12, lineHeight: 1.3, minBlockSize: "1.3em" },
  // On a phone the column breaks after a syllable's hyphen, so four
  // columns fit at 320 px (decision 2); whole from 600 px.
  "& .key-said-column": {
    fontSize: 14,
    "@media (min-width: 600px)": { whiteSpace: "nowrap" },
  },
  // The speaker after it: 24 px with a mouse, 44 by touch; the same size
  // whether it waits, loads or plays, so the table never moves. It keeps
  // to the respelling's last syllable (`.key-said-end`), so on a phone it
  // never takes a line of its own.
  "& .key-said-end": { whiteSpace: "nowrap" },
  "& .key-speaker": {
    padding: "2px",
    marginInlineStart: 0.5,
    verticalAlign: "middle",
    "@media (pointer: coarse)": { minInlineSize: 44, minBlockSize: 44 },
  },
  "& th": {
    fontSize: 12,
    fontWeight: 500,
    color: "text.secondary",
    textAlign: "start",
  },
  // Over the Enochian letters, the header sits at the column's end too.
  "& th.key-letters": { textAlign: "end" },
  "& .key-word[aria-expanded=true], & .key-current, & .key-selected": {
    background: "yellow",
    // The page's light text needs a darker yellow behind it.
    [DARK_SELECTOR]: { background: "rgba(250, 204, 21, 0.35)" },
  },
  "& .key-word[data-uncertain]": { textDecoration: "underline dotted" },
  "& .key-word[data-crowley]": { fontStyle: "italic" },
  "& .key-muted": {
    color: "#666",
    fontStyle: "italic",
    [DARK_SELECTOR]: { color: "text.secondary" },
  },
} as const;

/** A word to click or tab to, which opens its entry in a popup. */
function WordButton({
  word,
  open,
  marked,
  busy,
  onOpen,
  children,
  muted,
  crowley,
  differences,
}: {
  word: ShownWord;
  /** Its popup is open, or opening. */
  open: boolean;
  /** A link into the page points to it. */
  marked: boolean;
  busy: boolean;
  onOpen: (button: HTMLElement) => void;
  children: React.ReactNode;
  muted?: boolean;
  /** The text shown is Crowley's form, in Dee's version. */
  crowley?: boolean;
  /** Where the witnesses differ, while the differences are shown (D5). */
  differences?: readonly DiffCategory[];
}) {
  // The note itself is in the popup, which the button opens.
  const titles = [
    crowley ? "Crowley's form: not in Casaubon's print" : "",
    word.uncertain ? "Uncertain reading" : "",
  ].filter(Boolean);
  const className = ["key-word", muted && "key-muted", marked && "key-current"]
    .filter(Boolean)
    .join(" ");
  return (
    <button
      type="button"
      className={className}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-current={marked ? "location" : undefined}
      aria-busy={(open && busy) || undefined}
      data-uncertain={word.uncertain ? "" : undefined}
      data-crowley={crowley ? "" : undefined}
      // The first category is its line; each names its legend item.
      data-diff={differences?.[0]}
      data-differences={differences?.join(" ")}
      aria-describedby={differences?.map(legendId).join(" ")}
      title={titles.length ? titles.join(". ") : undefined}
      onPointerDown={(event) => {
        if (event.button === 0) preloadEntryPopup();
      }}
      onFocus={preloadEntryPopup}
      onClick={(event) => onOpen(event.currentTarget)}
    >
      {children}
    </button>
  );
}

/**
 * A respelling in the table, with its speaker, if any, bound to its last
 * syllable: the column may break after a hyphen, never before the speaker.
 */
function Respelling({
  text,
  speaker,
}: {
  text: string;
  speaker?: React.ReactNode;
}) {
  if (!speaker) return text;
  const cut = text.lastIndexOf("-") + 1;
  return (
    <>
      {text.slice(0, cut)}
      <span className="key-said-end">
        {text.slice(cut)}
        {speaker}
      </span>
    </>
  );
}

/** A reason from the table as a sentence: capitalised, with its stop. */
const sentence = (text: string) =>
  `${text[0].toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? "" : "."}`;

/**
 * A place's link: its hash alone on the Key shown, so that the page marks
 * the word as the dictionary's link does, else the other Key's page.
 */
export const placeHash = (place: KeyPlace, shown: number) => {
  const href = keysLink(place);
  return place.key === shown ? href.slice(href.indexOf("#")) : href;
};

/**
 * The popup's header (plan 114, D3): the word's place, Dee's English, the
 * Golden Dawn's form where it differs, and the row's note; and the Keys'
 * word where we read it as another headword or two, said to be ours.
 */
export function KeyContext({
  place,
  word,
  gd,
  headwords,
  difference,
}: {
  place: KeyPlace;
  word: ShownWord;
  /** The Key is shown in the Golden Dawn's version. */
  gd: boolean;
  headwords: readonly string[];
  /** Where the witnesses disagree about the word (D5), shown or not. */
  difference?: RowDifference;
}) {
  const { t } = useUiLanguage();
  const lookup = lookupOf(word);
  const note = word.gd?.note ?? word.note;
  const gdForm = word.gd?.word;
  const [first, second] = headwords;
  return (
    <Box
      sx={{
        px: { xs: 2, md: 5 },
        pt: { xs: 1.5, md: 3 },
        pb: { xs: 1.5, md: 2 },
        borderBlockEnd: "1px solid",
        borderColor: "divider",
        bgcolor: "action.hover",
        "& .key-context-place": {
          fontSize: 12,
          fontWeight: 500,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          color: "text.secondary",
        },
        "& .key-context-quiet": { color: "text.secondary", fontSize: 13 },
        "& p": { m: 0, mt: 0.5 },
      }}
    >
      <div className="key-context-place">
        {placeName(t, place)}
        {gd && ` · ${t(/*i18n*/ "The Golden Dawn's version")}`}
      </div>
      {lookup && second && (
        <p>
          {t(
            /*i18n*/ "{word}, read as two words: {first} and {second} (our reading).",
            { word: lookup, first, second },
          )}
        </p>
      )}
      {lookup && first && !second && first !== lookup && (
        <p>
          {t(/*i18n*/ "{word}, read as {headword} (our reading).", {
            word: lookup,
            headword: first,
          })}
        </p>
      )}
      <p>
        <EnglishText>“{word.english}”</EnglishText>{" "}
        <span className="key-context-quiet">{t(/*i18n*/ "Dee's English")}</span>
      </p>
      {gdForm && gdForm !== lookup && (
        <p>{t(/*i18n*/ "The Golden Dawn reads {form}.", { form: gdForm })}</p>
      )}
      {/* Each way the witnesses differ, a plain line each (D5); Crowley's
          form also where it stands in for an Aethyr's name. */}
      {DIFF_CATEGORIES.filter(
        (category) =>
          difference?.of.includes(category) ||
          (category === "uncertain" && word.uncertain) ||
          (category === "crowley" && word.from === "equinox1912no8"),
      ).map((category) => (
        <p key={category}>
          {t(CATEGORY[category].popup, { printed: difference?.printed ?? "" })}
        </p>
      ))}
      {note && (
        <p className="key-context-quiet">
          <EnglishText>{note}</EnglishText>
        </p>
      )}
    </Box>
  );
}

export interface Selected {
  key: number;
  row: number;
}

export function KeyText({
  words,
  keyNumber,
  lang,
  enochianFont,
  open,
  marked,
  busy = false,
  said,
  hear,
  differences,
  onOpen,
}: {
  words: ShownWord[];
  keyNumber: number;
  lang: EnochianLang;
  enochianFont: boolean;
  /**
   * Each word's respelling, by row from 1 less one, when the reader asked
   * for them: set under the word in the Enochian (P1), in a column of its
   * own in Both (P2). Empty for a word with no reading.
   */
  said?: readonly string[];
  /** A speaker after a word's respelling in Both, or none (`KeySpeaker`). */
  hear?: (word: ShownWord, shown: string) => React.ReactNode;
  /** The rows the witnesses disagree about, while shown (D5). */
  differences?: PageDifferences;
  /** The word whose popup is open. */
  open: Selected | null;
  /** The word a link points to. */
  marked: Selected | null;
  busy?: boolean;
  onOpen: (row: number, button: HTMLElement) => void;
}) {
  const is = (word: ShownWord, which: Selected | null) =>
    which?.key === keyNumber && which.row === word.row;
  const button = (word: ShownWord) => ({
    word,
    open: is(word, open),
    marked: is(word, marked),
    busy,
    differences: differences?.[word.row]?.of,
    onOpen: (from: HTMLElement) => onOpen(word.row, from),
  });
  const font = enochianFont ? EnochianFont.style : undefined;
  // The cell takes only the face: its own direction stays the page's, so
  // the column lines up at its end; each word is drawn right to left.
  const cellFont = font && { fontFamily: font.fontFamily };

  const { t } = useUiLanguage();
  if (lang === "both")
    return (
      // A table too wide for a narrow phone scrolls in its own box.
      <div className="key-table">
        <table>
          {said && (
            <thead>
              <tr>
                <th>
                  <span style={visuallyHidden}>{t(/*i18n*/ "Word")}</span>
                </th>
                <th className={font ? "key-letters" : undefined}>
                  {t(/*i18n*/ "Enochian")}
                </th>
                <th>{t(/*i18n*/ "Said")}</th>
                <th>{t(/*i18n*/ "English")}</th>
              </tr>
            </thead>
          )}
          <tbody>
            {words.map((word) => {
              const shown = enochian(word);
              const marker = word.gd?.marker;
              return (
                <tr
                  key={word.row}
                  className={
                    is(word, open) || is(word, marked)
                      ? "key-selected"
                      : undefined
                  }
                >
                  <td>
                    {keyNumber}.{word.row}
                  </td>
                  <td
                    className={
                      shown && font
                        ? "key-enochian key-letters"
                        : "key-enochian"
                    }
                    style={shown && font ? cellFont : undefined}
                  >
                    {shown ||
                    word.unspoken ||
                    (marker && marker !== "split") ? (
                      <WordButton
                        {...button(word)}
                        muted={!shown}
                        crowley={Boolean(shown && isCrowley(word))}
                      >
                        {shown ??
                          (word.unspoken
                            ? "(not spoken)"
                            : `(${MARKER_TEXT[marker as keyof typeof MARKER_TEXT]})`)}
                      </WordButton>
                    ) : (
                      // Nothing to look up: no button with nothing in it.
                      <span className="key-muted">(no Enochian yet)</span>
                    )}
                  </td>
                  {said && (
                    <td className="key-said-column">
                      {shown ? (
                        <Respelling
                          text={said[word.row - 1]}
                          speaker={hear?.(word, shown)}
                        />
                      ) : (
                        ""
                      )}
                    </td>
                  )}
                  <td>{word.english}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );

  const text = (word: ShownWord) =>
    lang === "english" ? word.english : enochian(word);
  const under = lang === "enochian" ? said : undefined;
  return (
    <div
      className={[
        "key-text",
        under && "key-interlinear",
        lang === "enochian" && font && "key-letters",
      ]
        .filter(Boolean)
        .join(" ")}
      style={lang === "enochian" ? font : undefined}
    >
      {words.map((word) => {
        const shown = text(word);
        // A word the version leaves out, or joins to another, is not said.
        if (!shown) return null;
        if (under)
          return (
            <span key={word.row} className="key-said-word">
              <WordButton {...button(word)} crowley={isCrowley(word)}>
                {shown}
              </WordButton>
              <span className="key-said">{under[word.row - 1]}</span>
            </span>
          );
        return (
          <React.Fragment key={word.row}>
            <WordButton
              {...button(word)}
              crowley={lang === "enochian" && isCrowley(word)}
            >
              {shown}
            </WordButton>{" "}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/** The Aethyr picker, for Key 19. */
function AethyrPicker({
  aethyrs,
  aethyr,
  setAethyr,
}: {
  aethyrs: readonly PageAethyr[];
  aethyr: number;
  setAethyr: (n: number) => void;
}) {
  return (
    <Box sx={{ mb: 2 }}>
      <FormControl size="small">
        <InputLabel id="aethyr-select-label">Aethyr</InputLabel>
        <Select
          labelId="aethyr-select-label"
          id="aethyr-select"
          value={aethyr}
          label="Aethyr"
          onChange={(e) => setAethyr(Number(e.target.value))}
        >
          {aethyrs.map((each) => (
            <MenuItem key={each.n} value={each.n}>
              {each.n} {each.name}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <Typography variant="body2" sx={{ mt: 1 }}>
        One Call for all thirty Aethyrs, with the Aethyr's name in it. Dee
        counted them as thirty Calls, 19 to 48, and so the 48 Claves Angelicae.
      </Typography>
    </Box>
  );
}

/** Where a link into a Key's page points (plan 115, D2). */
export interface Anchor {
  /** On Key 19: the Aethyr to show. */
  aethyr?: number;
  /** The word to mark, by row from 1. */
  row?: number;
}

/**
 * Reads a Key page's hash: `#word-12`, or on Key 19 `#aethyr-3` and
 * `#aethyr-3-word-4` for the third Aethyr's Call. The dictionary's
 * entries link here (`keysLink`).
 */
export function readAnchor(hash: string): Anchor | null {
  const read = readKeysHash(hash);
  // `#key-N…` is the old page's, which the index sends on.
  return read && !read.key ? read : null;
}

/** A word's popup, open: the word and the button it hangs from. */
interface Opened extends Selected {
  from: HTMLElement;
}

/**
 * The popup for the word open, if any (plan 114, D3): its headwords' entries
 * under the Keys' header, or with none what the Keys say of it.
 */
function WordPopup({
  headwords: map,
  reasons,
  elsewhere,
  difference,
  opened,
  word,
  aethyr,
  gd,
  onClose,
  onBusy,
}: {
  headwords: PageHeadwords;
  reasons: Readonly<Record<string, string>>;
  elsewhere: PageElsewhere;
  difference?: RowDifference;
  opened: Opened | null;
  word: ShownWord | undefined;
  aethyr: number;
  gd: boolean;
  onClose: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useUiLanguage();
  const say = useSay(gd ? "gd-regardie" : "dee-modern");
  const lookup = word && lookupOf(word);
  const headwords = lookup ? headwordsOf(map, lookup) : [];
  const place: KeyPlace | undefined = opened
    ? { key: opened.key, row: opened.row, ...(opened.key === 19 && { aethyr }) }
    : undefined;
  // A word with no headword: its other places, Key 19 once, and Crowley's
  // form where it stands in for a word Casaubon's print lost.
  const absent = React.useMemo((): Absent | undefined => {
    if (!word || !opened || headwords.length) return undefined;
    if (!lookup) return {};
    const places = (elsewhere[lookup] ?? []).filter(
      (one) => !(one.key === opened.key && one.row === opened.row),
    );
    return {
      why: (
        <p className="entry-note">
          {t(/*i18n*/ "Not in the dictionary.")}{" "}
          {Object.hasOwn(reasons, lookup) && (
            <EnglishText>{sentence(reasons[lookup])}</EnglishText>
          )}
        </p>
      ),
      attested:
        word.from === "equinox1912no8" && word.word && word.cite
          ? [{ work: word.from, form: word.word, ...word.cite, notes: [] }]
          : [],
      places: places.length > 0 && (
        <>
          <h3>{t(/*i18n*/ "Elsewhere in the Keys")}</h3>
          <ul className="entry-uses">
            {places.map((one) => (
              <li key={`${one.key}-${one.row}`}>
                {one.key === opened.key ? (
                  // A plain link to a hash on this page, which the popup
                  // closes for and the page follows (plan 114).
                  <a href={placeHash(one, opened.key)}>{placeName(t, one)}</a>
                ) : (
                  // Another Key's page by client navigation, so the
                  // visit's choices carry there (D3).
                  <Link href={placeHash(one, opened.key)} prefetch={false}>
                    {placeName(t, one)}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </>
      ),
    };
  }, [elsewhere, reasons, word, opened, lookup, headwords.length, t]);
  return (
    <EntryPopup
      word={opened && word ? (lookup ?? "(not spoken)") : undefined}
      headwords={headwords}
      anchor={opened?.from}
      context={
        word &&
        place && (
          <KeyContext
            place={place}
            word={word}
            gd={gd}
            headwords={headwords}
            difference={difference}
          />
        )
      }
      absent={absent}
      say={say.style}
      onSay={say.pick}
      onClose={onClose}
      onBusy={onBusy}
    />
  );
}

/**
 * The page's grid (plan 115, D6 and decision 1; AGENTS.md's layout rules):
 * each part rendered once and placed by CSS. A reading column of 32rem;
 * from 1,200 px the controls move to a sticky rail at the inline start
 * and the legend to one at the inline end.
 */
const PAGE_SX = {
  display: "grid",
  paddingInline: 2,
  gridTemplateColumns: "minmax(0, 32rem)",
  justifyContent: "center",
  columnGap: 4,
  gridTemplateAreas: `"head" "controls" "legend" "text" "nav" "notes"`,
  "& > .key-head": { gridArea: "head", paddingBlock: "16px 8px" },
  "& > .key-controls": { gridArea: "controls" },
  "& > .key-legend": { gridArea: "legend" },
  "& > .key-body": { gridArea: "text", minInlineSize: 0, paddingBlock: 2 },
  "& > .key-nav": { gridArea: "nav" },
  "& > .key-notes": { gridArea: "notes" },
  "@media (min-width: 1200px)": {
    gridTemplateColumns: "15rem minmax(0, 32rem) 15rem",
    gridTemplateAreas: `"controls head legend" "controls text legend" "controls nav legend" "controls notes legend"`,
    gridTemplateRows: "auto auto auto 1fr",
    "& > .key-controls, & > .key-legend": {
      alignSelf: "start",
      position: "sticky",
      insetBlockStart: 80,
    },
  },
  "& h1": { fontSize: 32, fontWeight: 400, m: 0, mt: 0.5, mb: 1 },
  "& .key-head p": { m: 0 },
  "& .key-back": { fontSize: 14 },
  "& .key-pager": {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: 2,
    paddingBlock: 2,
  },
  "& .key-pager a, & .key-back a": {
    display: "inline-flex",
    alignItems: "center",
    minBlockSize: 24,
    "@media (pointer: coarse)": { minBlockSize: 44 },
  },
  "& .key-next": { marginInlineStart: "auto" },
  "& .key-body table": { borderCollapse: "collapse" },
  "& .key-table": { overflowX: "auto" },
  "& .key-body td": {
    // On one baseline, as the cells mix the Enochian font and Roboto.
    verticalAlign: "baseline",
    paddingInlineEnd: 1,
    py: 0.25,
    "@media (min-width: 600px)": { paddingInlineEnd: 1.5 },
  },
} as const;

/**
 * `KeySpeaker.tsx`, loaded the first time a style is chosen: `pronounce`
 * (the popup's chunk has it too) and the speakers.
 */
type Said = typeof import("./KeySpeaker");
let saidLoaded: Said | undefined;

function useSaid(style: StyleId | undefined): Said | undefined {
  const [said, setSaid] = React.useState(() => saidLoaded);
  React.useEffect(() => {
    if (!style || said) return;
    let live = true;
    import("./KeySpeaker")
      .then((module) => {
        saidLoaded = module;
        if (live) setSaid(module);
      })
      // Offline, the text stays without them; the next choice tries again.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [style, said]);
  return said;
}

/**
 * Each word's respelling in `style` (plan 115, D4), by row less one, or
 * nothing while the reader has not asked. The text reads the Keys' own
 * spelling (`lookupOf`: Dee's capitals, or Crowley's form where Dee's is
 * lost) in either version, so it can differ from the popup's entry; a
 * word with no reading gets an empty string. Nothing is loaded or
 * computed until a style is chosen.
 */
export function useRespellings(
  words: readonly ShownWord[],
  style: StyleId | undefined,
): string[] | undefined {
  const pronounce = useSaid(style)?.pronounce;
  return React.useMemo(
    () =>
      style && pronounce
        ? words.map((word) => {
            const lookup = lookupOf(word);
            return (lookup && pronounce(lookup, style)?.respelling) || "";
          })
        : undefined,
    [words, style, pronounce],
  );
}

/**
 * One Key's page (plan 115): its heading, the controls, the text and the
 * popup for each word, then the server's previous and next links and
 * notes. A link's hash (`readAnchor`) marks a word and scrolls to it.
 */
export default function KeyView({
  pageKey,
  aethyrs,
  headwords,
  reasons = {},
  elsewhere = {},
  differences = {},
  head,
  nav,
  children,
}: {
  pageKey: PageKey;
  /** Key 19's Aethyrs, for the picker; none on another Key. */
  aethyrs: readonly PageAethyr[];
  /** Each word that is not its own headword, to its headwords. */
  headwords: PageHeadwords;
  /** Why each word with no headword has none. */
  reasons?: Readonly<Record<string, string>>;
  /** Where each word with no headword is said in the Keys. */
  elsewhere?: PageElsewhere;
  /** The rows whose witnesses disagree about the word (D5). */
  differences?: PageDifferences;
  /**
   * The server's heading and previous and next, placed by the grid. Props
   * rather than children are fine for search here: a Key's page is not
   * read for prose; the catalogue builds it from the data (D1).
   */
  head?: React.ReactNode;
  nav?: React.ReactNode;
  /** About this Key, below the text. */
  children?: React.ReactNode;
}) {
  const keyNumber = pageKey.key;
  const {
    lang,
    version,
    letters: enochianFont,
    said,
    differences: showDifferences,
  } = useKeyPrefs();
  // The marks show with the Enochian, as the switch does.
  const marking = showDifferences && lang !== "english";
  const [aethyr, setAethyr] = React.useState(1);
  const [opened, setOpened] = React.useState<Opened | null>(null);
  const [marked, setMarked] = React.useState<Selected | null>(null);
  const [busy, setBusy] = React.useState(false);
  const close = React.useCallback(() => setOpened(null), []);

  // A link such as the dictionary's marks its word, and on Key 19 shows its
  // Aethyr, after hydration and whenever the hash changes.
  React.useEffect(() => {
    let frame = 0;
    const follow = () => {
      const anchor = readAnchor(window.location.hash);
      // A hash gone, or not a word's, marks nothing.
      if (!anchor) return setMarked(null);
      if (anchor.aethyr && aethyrs.some((one) => one.n === anchor.aethyr))
        setAethyr(anchor.aethyr);
      if (!anchor.row) return setMarked(null);
      // A link's row is Dee's, as the dictionary counts it.
      setKeyPrefs({ version: "dee" });
      setMarked({ key: keyNumber, row: anchor.row });
      // Once the word is marked, bring it into view.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        document
          .querySelector(".key-current")
          ?.scrollIntoView({ block: "center" }),
      );
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
      cancelAnimationFrame(frame);
    };
  }, [keyNumber, aethyrs]);

  // A Key without the Golden Dawn's reading shows Dee's, and says so.
  const shownVersion: Version = version === "gd" && pageKey.gd ? "gd" : "dee";
  const words = React.useMemo(
    () => shownWords(pageKey, shownVersion, aethyr),
    [pageKey, shownVersion, aethyr],
  );
  const openedWord = opened ? words[opened.row - 1] : undefined;
  // The style is the popup's too; its default follows the version, as the
  // popup's does.
  const say = useSay(shownVersion === "gd" ? "gd-regardie" : "dee-modern");
  const style = said && lang !== "english" ? say.style : undefined;
  const respellings = useRespellings(words, style);
  // In Both, a speaker after each respelling that reads the word's own
  // headword in the style; one line for the page says what they play.
  const loaded = useSaid(style);
  const Speaker = loaded?.default;
  const [failure, setFailure] = React.useState<KeyClipFailure>();
  // A refusal belongs to the speakers that showed it: a new style or view
  // clears it.
  const [failureFor, setFailureFor] = React.useState(`${style} ${lang}`);
  if (failureFor !== `${style} ${lang}`) {
    setFailureFor(`${style} ${lang}`);
    setFailure(undefined);
  }
  const hear =
    lang === "both" && style && Speaker && respellings
      ? (word: ShownWord, shown: string) => {
          const lookup = lookupOf(word);
          return lookup &&
            !Object.hasOwn(headwords, lookup) &&
            respellings[word.row - 1] ? (
            // A new style or word is a new speaker: the old one's clip stops.
            <Speaker
              key={`${style} ${lookup}`}
              word={lookup}
              label={shown}
              style={style}
              onFailed={setFailure}
            />
          ) : null;
        }
      : undefined;
  const Note = hear && loaded?.SpeakerNote;

  return (
    <Box
      sx={[WORDS_SX, CONTROLS_SX, DIFF_SX, PAGE_SX]}
      className={marking ? "key-differences" : undefined}
    >
      <div className="key-head">{head}</div>
      <KeyControls hasGd={Boolean(pageKey.gd)} say={say.style} onSay={say.pick}>
        {Note && <Note failure={failure} />}
      </KeyControls>
      {marking && (
        <KeyLegend differences={differences} rows={pageKey.words.length} />
      )}
      <div className="key-body">
        {pageKey.aethyrs && (
          <AethyrPicker
            aethyrs={aethyrs}
            aethyr={aethyr}
            setAethyr={setAethyr}
          />
        )}
        <KeyText
          words={words}
          keyNumber={keyNumber}
          lang={lang}
          enochianFont={enochianFont}
          open={opened}
          marked={marked}
          busy={busy}
          said={respellings}
          hear={hear}
          differences={marking ? differences : undefined}
          onOpen={(row, from) => setOpened({ key: keyNumber, row, from })}
        />
      </div>
      <div className="key-nav">{nav}</div>
      <div className="key-notes">{children}</div>
      <WordPopup
        headwords={headwords}
        reasons={reasons}
        elsewhere={elsewhere}
        difference={opened ? differences[opened.row] : undefined}
        opened={opened}
        word={openedWord}
        aethyr={aethyr}
        gd={shownVersion === "gd"}
        onClose={close}
        onBusy={setBusy}
      />
    </Box>
  );
}

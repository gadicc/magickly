"use client";
import { ExpandMore } from "@mui/icons-material";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Container,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  Typography,
} from "@mui/material";
import React from "react";
import { DARK_SELECTOR } from "@/colorScheme";
import EnglishText from "@/i18n/EnglishText";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import EntryPopup, {
  preloadEntryPopup,
  useSay,
} from "../dictionary/EntryPopup";
import type { Absent } from "../dictionary/EntryPopupView";
import { type KeyPlace, keysLink } from "../dictionary/entryHref";
import useEnochianFont, { EnochianFont } from "../useEnochianFont";
import {
  headwordsOf,
  lookupOf,
  type PageAethyr,
  type PageGdWord,
  type PageHeadwords,
  type PageKey,
  type PageWord,
} from "./keyPage";

export type EnochianLang = "enochian" | "english" | "both";
export type Version = "dee" | "gd";

const VERSION_TITLES: Record<Version, string> = {
  dee: "Dee's",
  gd: "The Golden Dawn's",
};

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
  "& .key-text": { textAlign: "justify" },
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

/** The pale band behind the controls and the Keys. */
const BAND_SX = {
  background: "#fafafa",
  [DARK_SELECTOR]: { background: "none" },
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

/** "Key 4, word 12", or on Key 19 the Aethyr's Call too. */
function usePlaceName() {
  const { t } = useUiLanguage();
  return ({ key, row, aethyr }: KeyPlace) =>
    aethyr === undefined
      ? t(/*i18n*/ "Key {key}, word {row}", { key, row })
      : t(/*i18n*/ "Key 19, the Call of Aethyr {aethyr}, word {row}", {
          aethyr,
          row,
        });
}

/** A reason from the table as a sentence: capitalised, with its stop. */
const sentence = (text: string) =>
  `${text[0].toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? "" : "."}`;

/** A place's link within the page, so it marks the word as the dictionary's does. */
const placeHash = (place: KeyPlace) => {
  const href = keysLink(place);
  return href.slice(href.indexOf("#"));
};

/**
 * The popup's header (plan 114, D3): the word's place, Dee's English, the
 * Golden Dawn's form where it differs, and the row's note; and the Keys'
 * word where the dictionary files it otherwise.
 */
export function KeyContext({
  place,
  word,
  gd,
  headwords,
}: {
  place: KeyPlace;
  word: ShownWord;
  /** The Key is shown in the Golden Dawn's version. */
  gd: boolean;
  headwords: readonly string[];
}) {
  const { t } = useUiLanguage();
  const placeName = usePlaceName();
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
        borderBlockEnd: 1,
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
        {placeName(place)}
        {gd && ` · ${t(/*i18n*/ "The Golden Dawn's version")}`}
      </div>
      {lookup && second && (
        <p>
          {t(
            /*i18n*/ "{word} is in the dictionary as two words, {first} and {second}.",
            { word: lookup, first, second },
          )}
        </p>
      )}
      {lookup && first && !second && first !== lookup && (
        <p>
          {t(/*i18n*/ "{word} is in the dictionary as {headword}.", {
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
      {word.uncertain && <p>{t(/*i18n*/ "Uncertain reading.")}</p>}
      {word.from === "equinox1912no8" && (
        <p>
          {t(
            /*i18n*/ "Crowley's form, from The Equinox: not in Casaubon's print.",
          )}
        </p>
      )}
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
  onOpen,
}: {
  words: ShownWord[];
  keyNumber: number;
  lang: EnochianLang;
  enochianFont: boolean;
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
    onOpen: (from: HTMLElement) => onOpen(word.row, from),
  });
  const font = enochianFont ? EnochianFont.style : undefined;

  if (lang === "both")
    return (
      <table>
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
                <td style={shown ? font : undefined}>
                  {shown || word.unspoken || (marker && marker !== "split") ? (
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
                <td>{word.english}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );

  const text = (word: ShownWord) =>
    lang === "english" ? word.english : enochian(word);
  return (
    <div className="key-text" style={lang === "enochian" ? font : undefined}>
      {words.map((word) => {
        const shown = text(word);
        // A word the version leaves out, or joins to another, is not said.
        if (!shown) return null;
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

/** How long a linked Key takes to open before its word is scrolled to. */
const WORD_SCROLL_DELAY = 400;

/** Where a link into the page points (plan 074, decision 9). */
export interface Anchor {
  key: number;
  /** On Key 19: the Aethyr to show. */
  aethyr?: number;
  /** The word to select, by row from 1. */
  row?: number;
}

/**
 * Reads a link's hash: `#key-7`, `#key-7-word-12`, or `#aethyr-3-word-4`
 * for Key 19 as the third Aethyr's call. The dictionary's entries link here.
 */
export function readAnchor(hash: string): Anchor | null {
  const found = /^#(key|aethyr)-(\d+)(?:-word-(\d+))?$/.exec(hash);
  if (!found) return null;
  const n = Number(found[2]);
  const row = found[3] ? Number(found[3]) : undefined;
  const anchor: Anchor =
    found[1] === "aethyr" ? { key: 19, aethyr: n } : { key: n };
  if (row) anchor.row = row;
  return anchor;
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
  keys,
  headwords: map,
  reasons,
  opened,
  word,
  aethyr,
  gd,
  onClose,
  onBusy,
}: {
  keys: readonly PageKey[];
  headwords: PageHeadwords;
  reasons: Readonly<Record<string, string>>;
  opened: Opened | null;
  word: ShownWord | undefined;
  aethyr: number;
  gd: boolean;
  onClose: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useUiLanguage();
  const placeName = usePlaceName();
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
    const places = keys.flatMap((key) =>
      shownWords(key, "dee", 1)
        .filter(
          (one) =>
            lookupOf(one) === lookup &&
            !(key.key === opened.key && one.row === opened.row),
        )
        .map((one) => ({ key: key.key, row: one.row })),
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
                <a href={placeHash(one)}>{placeName(one)}</a>
              </li>
            ))}
          </ul>
        </>
      ),
    };
  }, [keys, reasons, word, opened, lookup, headwords.length, t, placeName]);
  return (
    <EntryPopup
      word={opened && word ? (lookup ?? "(not spoken)") : undefined}
      headwords={headwords}
      anchor={opened?.from}
      context={
        word &&
        place && (
          <KeyContext place={place} word={word} gd={gd} headwords={headwords} />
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

export default function Keys({
  keys,
  aethyrs,
  headwords,
  reasons = {},
}: {
  keys: readonly PageKey[];
  aethyrs: readonly PageAethyr[];
  /** Each word that is not its own headword, to its headwords. */
  headwords: PageHeadwords;
  /** Why each word with no headword has none. */
  reasons?: Readonly<Record<string, string>>;
}) {
  const [lang, setLang] = React.useState<EnochianLang>("english");
  const [version, setVersion] = React.useState<Version>("dee");
  const [aethyr, setAethyr] = React.useState(1);
  const { enochianFont, EnochianFontToggle } = useEnochianFont();
  const [opened, setOpened] = React.useState<Opened | null>(null);
  const [marked, setMarked] = React.useState<Selected | null>(null);
  const [busy, setBusy] = React.useState(false);
  const close = React.useCallback(() => setOpened(null), []);
  const [expanded, setExpanded] = React.useState<ReadonlySet<number>>(
    () => new Set(),
  );
  const hasGd = keys.some((key) => key.gd);

  // A link such as the dictionary's opens its Key, its Aethyr and its word,
  // after hydration and whenever the hash changes.
  React.useEffect(() => {
    // Pending scrolls, cleared if the page goes before they run.
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const follow = () => {
      const anchor = readAnchor(window.location.hash);
      if (!anchor || !keys.some((key) => key.key === anchor.key)) return;
      setExpanded((was) => new Set(was).add(anchor.key));
      if (anchor.aethyr && aethyrs.some((one) => one.n === anchor.aethyr))
        setAethyr(anchor.aethyr);
      if (anchor.row) {
        // A link's row is Dee's, as the dictionary counts it.
        setVersion("dee");
        setMarked({ key: anchor.key, row: anchor.row });
      }
      const header = () => document.getElementById(`key-${anchor.key}-header`);
      frame = requestAnimationFrame(() =>
        header()?.scrollIntoView({ block: "start" }),
      );
      // Once the Key has opened, bring its word into view.
      clearTimeout(timer);
      if (anchor.row)
        timer = setTimeout(
          () =>
            header()
              ?.closest(".MuiAccordion-root")
              ?.querySelector(".key-current")
              ?.scrollIntoView({ block: "center" }),
          WORD_SCROLL_DELAY,
        );
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [keys, aethyrs]);

  /** The version a Key is shown in: Dee's where it has no other. */
  const versionOf = (key: PageKey): Version =>
    version === "gd" && key.gd ? "gd" : "dee";
  const openedKey = opened && keys.find((key) => key.key === opened.key);
  const openedWord =
    openedKey &&
    shownWords(openedKey, versionOf(openedKey), aethyr)[(opened?.row ?? 0) - 1];

  return (
    <>
      <Container sx={{ ...BAND_SX, pt: 1.5 }}>
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            gap: 1,
            alignItems: "center",
          }}
        >
          <FormControl>
            <RadioGroup
              aria-label="Show the Keys in"
              name="keys-language"
              value={lang}
              onChange={(e) => setLang(e.target.value as EnochianLang)}
              row
            >
              <FormControlLabel
                value="english"
                control={<Radio />}
                label="English"
              />
              <FormControlLabel
                value="enochian"
                control={<Radio />}
                label="Enochian"
              />
              <FormControlLabel value="both" control={<Radio />} label="Both" />
            </RadioGroup>
          </FormControl>
          {hasGd && (
            <FormControl size="small">
              <InputLabel id="keys-version-label">Version</InputLabel>
              <Select
                labelId="keys-version-label"
                id="keys-version"
                value={version}
                label="Version"
                onChange={(e) => setVersion(e.target.value as Version)}
              >
                <MenuItem value="dee">Dee's (default)</MenuItem>
                <MenuItem value="gd">The Golden Dawn's</MenuItem>
              </Select>
            </FormControl>
          )}
          {["enochian", "both"].includes(lang) && <EnochianFontToggle />}
        </Box>
      </Container>

      <Container sx={{ ...BAND_SX, ...WORDS_SX }}>
        {keys.map((key) => {
          // A Key without the Golden Dawn's reading shows Dee's, and says so.
          const keyVersion = versionOf(key);
          return (
            <Accordion
              key={key.key}
              expanded={expanded.has(key.key)}
              onChange={(_event, open) =>
                setExpanded((was) => {
                  const next = new Set(was);
                  if (open) next.add(key.key);
                  else next.delete(key.key);
                  return next;
                })
              }
              // Each Key is a section of the page under its h1.
              slotProps={{ heading: { component: "h2" } }}
            >
              <AccordionSummary
                expandIcon={<ExpandMore />}
                aria-controls={`key-${key.key}-content`}
                id={`key-${key.key}-header`}
              >
                <Typography component="span">{key.title}</Typography>
              </AccordionSummary>
              <AccordionDetails>
                {key.aethyrs && (
                  <AethyrPicker
                    aethyrs={aethyrs}
                    aethyr={aethyr}
                    setAethyr={setAethyr}
                  />
                )}
                {keyVersion !== version && (
                  <Typography variant="body2" sx={{ mb: 1 }}>
                    No Golden Dawn reading of this Key yet: Dee's is shown.
                  </Typography>
                )}
                <KeyText
                  words={shownWords(key, keyVersion, aethyr)}
                  keyNumber={key.key}
                  lang={lang}
                  enochianFont={enochianFont}
                  open={opened}
                  marked={marked}
                  busy={busy}
                  onOpen={(row, from) => setOpened({ key: key.key, row, from })}
                />
                <Typography
                  variant="caption"
                  component="p"
                  sx={{ mt: 2, color: "text.secondary" }}
                >
                  {VERSION_TITLES[keyVersion]} version. {key.checked}
                </Typography>
              </AccordionDetails>
            </Accordion>
          );
        })}
      </Container>
      <WordPopup
        keys={keys}
        headwords={headwords}
        reasons={reasons}
        opened={opened}
        word={openedWord ?? undefined}
        aethyr={aethyr}
        gd={Boolean(openedKey && versionOf(openedKey) === "gd")}
        onClose={close}
        onBusy={setBusy}
      />
    </>
  );
}

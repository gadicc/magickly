"use client";

import { Box, Button, Chip } from "@mui/material";
import type { EnochianEntry } from "magick-data/enochian/dictionary";
import * as React from "react";
import EnglishText from "@/i18n/EnglishText";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import Cite from "@/sources/Cite";
import Link from "@/ui/Link";
import { ruleHref, soundRespelled } from "../pronunciation/links";
import { pronounce, type Reading, type Step } from "../pronunciation/pronounce";
import { RULES, STYLES, type StyleId } from "../pronunciation/rules";
import { VOICES } from "../pronunciation/voice/voices";
import type { Attestation } from "./attested";
import { LABELS } from "./labels";
import SourceName from "./SourceName";
import Speaker from "./Speaker";

/** Where the page fetches the witnesses' readings (`attested.json/route.ts`). */
export const ATTESTED_URL = "/enochian/dictionary/attested.json";

let loading: Promise<Record<string, Attestation[]>> | undefined;

/** The witnesses' readings, fetched once per page load, as `loadUses` is. */
export function loadAttested() {
  loading ??= fetch(ATTESTED_URL, { referrerPolicy: "origin" })
    .then((response) => {
      if (!response.ok) throw new Error(`${ATTESTED_URL}: ${response.status}`);
      return response.json() as Promise<Record<string, Attestation[]>>;
    })
    .catch((error) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

/** Forgets the readings, so the next load fetches again (for tests). */
export function forgetAttested() {
  loading = undefined;
}

/** Each style's chip and the line that says what its reading is (decisions 10, 16). */
const STYLE_WORDS: Readonly<Record<StyleId, { chip: string; label: string }>> =
  {
    "gd-regardie": {
      chip: /*i18n*/ "GD · Regardie",
      label:
        /*i18n*/ "Derived by the Golden Dawn rules, as Regardie reads them",
    },
    "gd-crowley": {
      chip: /*i18n*/ "GD · Crowley",
      label: /*i18n*/ "Derived by the Golden Dawn rules, as Crowley reads them",
    },
    "dee-modern": {
      chip: /*i18n*/ "Dee · Modern",
      label: /*i18n*/ "Derived by Dee's rules, in modern English",
    },
    "dee-1580s": {
      chip: /*i18n*/ "Dee · 1580s",
      label: /*i18n*/ "Derived by Dee's rules, in the English of the 1580s",
    },
  };

const SX = {
  "& .say-styles": { display: "flex", flexWrap: "wrap", gap: 1, mt: 0.5 },
  "& .say-line": {
    mt: 1.5,
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 1,
  },
  "& .say-reading": { display: "flex", flexWrap: "wrap", gap: 1.5 },
  "& .say-respelling": { fontSize: { xs: 22, md: 24 }, alignSelf: "baseline" },
  "& .say-ipa": { color: "text.secondary", alignSelf: "baseline" },
  "& .say-voice": {
    flexBasis: "100%",
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 1,
    color: "text.secondary",
    fontSize: 14,
  },
  "& .say-label": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 2,
    color: "text.secondary",
    fontSize: 13,
  },
  // Targets of their own: 24px with a mouse, 44px on a touch screen.
  "& .MuiChip-root, & .say-how, & .say-trace a": { minBlockSize: 24 },
  "& .say-trace a": { display: "inline-flex", alignItems: "center" },
  "& .say-speaker": { minBlockSize: 24, minInlineSize: 24 },
  "@media (pointer: coarse)": {
    "& .MuiChip-root, & .say-how, & .say-trace a": { minBlockSize: 44 },
    "& .say-speaker": { minBlockSize: 44, minInlineSize: 44 },
  },
  // At 320 px the derivation scrolls in its own box, not the page.
  "& .say-trace": { overflowX: "auto", mt: 1, maxInlineSize: "100%" },
  "& table": { borderCollapse: "collapse", fontSize: 14, minInlineSize: 280 },
  "& td, & th": {
    textAlign: "start",
    verticalAlign: "top",
    paddingBlock: 0.75,
    paddingInlineEnd: 1.5,
    borderBlockEnd: 1,
    borderColor: "divider",
  },
  "& th": { fontWeight: 500, color: "text.secondary", fontSize: 12 },
  "& .say-attested": { listStyle: "none", margin: 0, padding: 0 },
  "& .say-attested li": { margin: "4px 0" },
} as const;

/** "ah (EMPM)" for each of a word's pronunciations in the dictionary. */
export function Said({ entry }: { entry: EnochianEntry }) {
  return entry.pronounciations.map((one, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the entry's own order
    <React.Fragment key={i}>
      {i ? "; " : ""}
      {one.pronounciation}
      {one.source && (
        <>
          {LABELS.saidSourceOpen}
          <SourceName name={one.source} />
          {LABELS.saidSourceClose}
        </>
      )}
    </React.Fragment>
  ));
}

/**
 * The witnesses' readings of a word, once they arrive; none if they fail,
 * and none fetched for a word known to have none (`witnessed` false).
 */
function useAttested(word: string, witnessed: boolean) {
  const [attested, setAttested] = React.useState<Attestation[]>([]);
  React.useEffect(() => {
    let live = true;
    setAttested([]);
    if (!witnessed) return;
    loadAttested()
      .then((map) => {
        if (live) setAttested(map[word] ?? []);
      })
      .catch(() => {
        // The entry is complete without them.
      });
    return () => {
      live = false;
    };
  }, [word, witnessed]);
  return attested;
}

/** A step's letters and sound, the table's first two cells. */
function StepCells({ step, reading }: { step: Step; reading: Reading }) {
  const { t } = useUiLanguage();
  if (step.kind === "syllables")
    return (
      <td colSpan={2}>
        {t(/*i18n*/ "Syllables: {syllables}", {
          syllables: step.syllables.join(" · "),
        })}
      </td>
    );
  if (step.kind === "stress") {
    const syllable = reading.syllables?.[step.syllable]?.letters ?? "";
    return (
      <td colSpan={2}>{t(/*i18n*/ "Stress on {syllable}", { syllable })}</td>
    );
  }
  return (
    <>
      <td>
        {step.kind === "added" ? t(/*i18n*/ "added vowel") : step.letters}
      </td>
      <td>{soundRespelled(step.sound) || t(/*i18n*/ "silent")}</td>
    </>
  );
}

/** The derivation (I1: the engine's own trace), each step with its rule. */
function Trace({ id, reading }: { id: string; reading: Reading }) {
  const { t } = useUiLanguage();
  return (
    <div className="say-trace" id={id}>
      <table aria-label={t(/*i18n*/ "How the reading is derived")}>
        <thead>
          <tr>
            <th scope="col">{t(/*i18n*/ "Letters")}</th>
            <th scope="col">{t(/*i18n*/ "Sound")}</th>
            <th scope="col">{t(/*i18n*/ "Rule")}</th>
          </tr>
        </thead>
        <tbody>
          {reading.trace.map((step, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the trace's own order
            <tr key={i}>
              <StepCells step={step} reading={reading} />
              <td>
                {/* No prefetch: it would send the search in the referrer. */}
                <Link href={ruleHref(step.rule)} prefetch={false}>
                  <EnglishText>{RULES[step.rule].name}</EnglishText>
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One witness's reading, cited by its page, with the notes shown after it. */
function Witness({ one, notes }: { one: Attestation; notes: string[] }) {
  const { t } = useUiLanguage();
  const dee = one.work === "casaubon1659";
  return (
    <li>
      {dee ? t(/*i18n*/ "Dee:") : t(/*i18n*/ "Crowley:")}{" "}
      <EnglishText>{dee ? `“${one.form}”` : <i>{one.form}</i>}</EnglishText>{" "}
      <Cite work={one.work} leaf={one.leaf} className="entry-source">
        {dee
          ? t(/*i18n*/ "Casaubon 1659, p. {page}", { page: one.page })
          : t(/*i18n*/ "The Equinox I(8), p. {page}", { page: one.page })}
      </Cite>
      {notes.map((note) => (
        <div key={note} className="entry-note">
          <EnglishText>{note}</EnglishText>
        </div>
      ))}
    </li>
  );
}

/**
 * An entry's pronunciation (plan 111, D2): the style's chips, the reading
 * as a respelling with its IPA and a speaker (plan 113, D5), what it is,
 * the derivation on "How?", then the readings the witnesses print. A word
 * the rules refuse ("A-") shows only the witnesses. A word of the Keys
 * with no entry (plan 114, D3) is read from its spelling, and says so.
 */
export default function Pronunciation({
  word,
  entry,
  say,
  onSay,
  witnessed = true,
  speaker = true,
  chips = true,
  also = [],
}: {
  word: string;
  /** The word's entry; none for a word of the Keys the dictionary lacks. */
  entry?: EnochianEntry;
  say: StyleId;
  onSay: (style: StyleId) => void;
  /**
   * Whether the Keys' witnesses read the word, where the page knows
   * (`entries.json`, plan 112): false skips fetching `attested.json`.
   */
  witnessed?: boolean;
  /** Whether to offer the reading aloud: only a headword's is rendered. */
  speaker?: boolean;
  /** Whether to show the style's chips: once where two entries share them. */
  chips?: boolean;
  /** Readings the page knows that `attested.json` lacks (Crowley's, for a lost word). */
  also?: readonly Attestation[];
}) {
  const { t } = useUiLanguage();
  const [how, setHow] = React.useState(false);
  const [voice, setVoice] = React.useState(VOICES[0]);
  const traceId = React.useId();
  const attested = useAttested(word, witnessed);
  const reading = React.useMemo(() => pronounce(word, say), [word, say]);
  const said = Boolean(entry?.pronounciations.length);
  const sorted = [...attested, ...also].sort((a, b) =>
    a.work.localeCompare(b.work),
  );
  const last = new Map(
    sorted.flatMap((one, i) => one.notes.map((n) => [n, i] as const)),
  );
  return (
    <Box sx={SX}>
      {reading && (
        <>
          <h3>{t(/*i18n*/ "Pronunciation")}</h3>
          {chips && (
            <div
              className="say-styles"
              role="group"
              aria-label={t(/*i18n*/ "Pronunciation style")}
            >
              {STYLES.map((style) => (
                <Chip
                  key={style}
                  label={t(STYLE_WORDS[style].chip)}
                  color={style === say ? "primary" : "default"}
                  variant={style === say ? "filled" : "outlined"}
                  aria-pressed={style === say}
                  onClick={() => onSay(style)}
                />
              ))}
            </div>
          )}
          <div className="say-line">
            <EnglishText>
              <span className="say-reading">
                <span className="say-respelling">{reading.respelling}</span>
                <span className="say-ipa">{`/${reading.ipa}/`}</span>
              </span>
            </EnglishText>
            {speaker && (
              <Speaker
                key={`${word} ${say} ${voice.id}`}
                word={word}
                reading={reading}
                voice={voice}
                onVoice={setVoice}
              />
            )}
          </div>
          <div className="say-label">
            {t(STYLE_WORDS[say].label)}
            <Button
              className="say-how"
              size="small"
              aria-expanded={how}
              aria-controls={how ? traceId : undefined}
              onClick={() => setHow(!how)}
            >
              {t(/*i18n*/ "How?")}
            </Button>
          </div>
          {!entry && (
            <div className="entry-note">
              {t(
                /*i18n*/ "Read from its spelling in the Keys: the dictionary has no entry for it.",
              )}
            </div>
          )}
          {how && <Trace id={traceId} reading={reading} />}
        </>
      )}
      {(attested.length > 0 || said) && (
        <>
          <h3>{t(/*i18n*/ "Attested")}</h3>
          <ul className="say-attested">
            {/* Dee's notes first, then Crowley's forms, each in the Keys' order;
                a row's note once, after the last reading it explains. */}
            {sorted.map((one, i) => (
              <Witness
                key={`${one.work} ${one.form}`}
                one={one}
                notes={one.notes.filter((note) => last.get(note) === i)}
              />
            ))}
            {said && entry && (
              <li>
                {LABELS.said} <Said entry={entry} />
              </li>
            )}
          </ul>
        </>
      )}
    </Box>
  );
}

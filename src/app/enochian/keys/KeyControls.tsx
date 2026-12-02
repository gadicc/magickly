"use client";
import {
  Box,
  Chip,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  Switch,
} from "@mui/material";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { STYLE_WORDS } from "../dictionary/styleWords";
import type { StyleId } from "../pronunciation/rules";
import { EnochianFontToggleBase } from "../useEnochianFont";

export type EnochianLang = "enochian" | "english" | "both";

/** The styles, in the dictionary's chips' order. */
const STYLES = Object.keys(STYLE_WORDS) as StyleId[];
export type Version = "dee" | "gd";

/**
 * How the reader asked to see the Keys (plan 115, D3): the view, the
 * version and the letters. They are the visit's, held here rather than in
 * the URL or on the device (as plan 111 chose), so that they carry from
 * Key to Key as the reader moves on by the page's links.
 */
export interface KeyPrefs {
  lang: EnochianLang;
  version: Version;
  /** The Enochian in the Enochian script. */
  letters: boolean;
  /**
   * The respellings shown with the words: the page's own flag, apart from
   * the style (`useSay`, which the popup and the tablets share), so that
   * Off never reaches them (D3).
   */
  said: boolean;
  /** The words the witnesses disagree about marked, with a legend (D5). */
  differences: boolean;
}

const DEFAULTS: KeyPrefs = {
  lang: "english",
  version: "dee",
  letters: false,
  said: false,
  differences: false,
};

let prefs = DEFAULTS;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Changes some of the visit's preferences, for every Key's page. */
export function setKeyPrefs(change: Partial<KeyPrefs>) {
  prefs = { ...prefs, ...change };
  for (const listener of listeners) listener();
}

/** The visit's preferences; the defaults on the server and before hydration. */
export function useKeyPrefs(): KeyPrefs {
  return React.useSyncExternalStore(
    subscribe,
    () => prefs,
    () => DEFAULTS,
  );
}

/** Forgets the visit's preferences, as a fresh page would (for tests). */
export function forgetKeyPrefs() {
  prefs = DEFAULTS;
}

/**
 * The controls over a Key's text (plan 115, D3 and decision 1): the view,
 * and with the Enochian the version as pills where the Key has the Golden
 * Dawn's, the pronunciation, the differences and the letters, each
 * labelled. A bar above the text on a phone, a column in
 * the rail from 1,200 px (the page's grid places them).
 */
export default function KeyControls({
  hasGd,
  say,
  onSay,
  children,
}: {
  hasGd: boolean;
  /** The pronunciation style (`useSay`), shown while respellings are on. */
  say: StyleId;
  onSay: (style: StyleId) => void;
  /** Under the pronunciation, a line about it: the speakers' (`SpeakerNote`). */
  children?: React.ReactNode;
}) {
  const { t } = useUiLanguage();
  const { lang, version, letters, said, differences } = useKeyPrefs();
  const views: [EnochianLang, string][] = [
    ["english", t(/*i18n*/ "English")],
    ["enochian", t(/*i18n*/ "Enochian")],
    ["both", t(/*i18n*/ "Both")],
  ];
  const versions: [Version, string][] = [
    ["dee", t(/*i18n*/ "Dee")],
    ["gd", t(/*i18n*/ "Golden Dawn")],
  ];
  return (
    <section className="key-controls" aria-label={t(/*i18n*/ "Reading")}>
      <div className="key-control">
        <span className="key-label" id="key-view">
          {t(/*i18n*/ "Show")}
        </span>
        <RadioGroup
          aria-labelledby="key-view"
          name="keys-language"
          value={lang}
          onChange={(event) =>
            setKeyPrefs({ lang: event.target.value as EnochianLang })
          }
          row
        >
          {views.map(([value, label]) => (
            <FormControlLabel
              key={value}
              value={value}
              control={<Radio />}
              label={label}
            />
          ))}
        </RadioGroup>
      </div>
      {/* The rest change only the Enochian, so they show with it. */}
      {lang !== "english" && (
        <>
          {hasGd && (
            <div
              className="key-control"
              role="group"
              aria-labelledby="key-version"
            >
              <span className="key-label" id="key-version">
                {t(/*i18n*/ "Version")}
              </span>
              <Box className="key-pills">
                {versions.map(([value, label]) => (
                  <Chip
                    key={value}
                    label={label}
                    color={value === version ? "primary" : "default"}
                    variant={value === version ? "filled" : "outlined"}
                    aria-pressed={value === version}
                    onClick={() => setKeyPrefs({ version: value })}
                  />
                ))}
              </Box>
            </div>
          )}
          <FormControl size="small" className="key-say">
            <InputLabel id="key-say-label">
              {t(/*i18n*/ "Pronunciation")}
            </InputLabel>
            <Select
              labelId="key-say-label"
              id="key-say"
              value={said ? say : "off"}
              label={t(/*i18n*/ "Pronunciation")}
              onChange={(event) => {
                const value = event.target.value as StyleId | "off";
                // Off hides the respellings and leaves the style alone.
                setKeyPrefs({ said: value !== "off" });
                if (value !== "off") onSay(value);
              }}
            >
              <MenuItem value="off">{t(/*i18n*/ "Off")}</MenuItem>
              {STYLES.map((style) => (
                <MenuItem key={style} value={style}>
                  {t(STYLE_WORDS[style].chip)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          {children}
          <FormControlLabel
            className="key-switch"
            control={
              <Switch
                checked={differences}
                onChange={(event) =>
                  setKeyPrefs({ differences: event.target.checked })
                }
              />
            }
            label={t(/*i18n*/ "Show differences")}
          />
          <div
            className="key-control"
            role="group"
            aria-labelledby="key-letters"
          >
            <span className="key-label" id="key-letters">
              {t(/*i18n*/ "Letters")}
            </span>
            <EnochianFontToggleBase
              enochianFont={letters}
              setEnochianFont={() => setKeyPrefs({ letters: !letters })}
            />
          </div>
        </>
      )}
    </section>
  );
}

/**
 * The controls' looks: labels above small caps, every control a target of
 * its own, 24 px with a mouse and 44 by touch (AGENTS.md, layout rule 1),
 * and from 1,200 px a column for the rail.
 */
export const CONTROLS_SX = {
  "& .key-controls": {
    display: "flex",
    flexWrap: "wrap",
    columnGap: 3,
    rowGap: 1,
    alignItems: "center",
    paddingBlock: 1,
    borderBlock: "1px solid",
    borderColor: "divider",
  },
  "& .key-control": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 1,
  },
  "& .key-label": {
    fontSize: 12,
    fontWeight: 500,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: "text.secondary",
  },
  "& .key-pills": { display: "flex", gap: 0.75 },
  "& .key-say": { minInlineSize: 170 },
  // A line of its own under the pronunciation, in the bar or the rail.
  "& .key-say-note": {
    flexBasis: "100%",
    m: 0,
    fontSize: 12,
    color: "text.secondary",
    "@media (min-width: 1200px)": { flexBasis: "auto" },
  },
  "& .key-controls .MuiToggleButtonGroup-root": { m: 0 },
  "& .key-controls .MuiFormControlLabel-root": { marginInlineEnd: 1.5 },
  "& .key-controls .MuiChip-root, & .key-controls .MuiToggleButton-root": {
    minBlockSize: 24,
  },
  // By touch, 44 px each way: the letters' buttons and the selects too,
  // the Aethyr picker's included.
  "@media (pointer: coarse)": {
    "& .key-controls .MuiChip-root, & .key-controls .MuiToggleButton-root, & .key-controls .MuiFormControlLabel-root, & .MuiInputBase-root":
      { minBlockSize: 44 },
    "& .key-controls .MuiToggleButton-root": { minInlineSize: 44 },
  },
  "@media (min-width: 1200px)": {
    "& .key-controls": {
      flexDirection: "column",
      alignItems: "stretch",
      flexWrap: "nowrap",
      rowGap: 2,
      borderBlock: 0,
      borderInlineEnd: "1px solid",
      borderColor: "divider",
      paddingInlineEnd: 2,
    },
    "& .key-control": { flexDirection: "column", alignItems: "start" },
    "& .key-controls .MuiRadioGroup-root": { flexDirection: "column" },
  },
} as const;

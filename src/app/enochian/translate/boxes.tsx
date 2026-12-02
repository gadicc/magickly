"use client";

import CloseIcon from "@mui/icons-material/Close";
import ContentCopy from "@mui/icons-material/ContentCopy";
import KeyboardIcon from "@mui/icons-material/Keyboard";
import SwapHoriz from "@mui/icons-material/SwapHoriz";
import { IconButton } from "@mui/material";
import * as React from "react";
import EnochianFont from "@/fonts/enochian";
import { visuallyHidden } from "@/ui/visuallyHidden";
import type { StyleId } from "../pronunciation/rules";
import { LABELS } from "./labels";
import type { Language } from "./lookup";
import type { LinePart, Spoken } from "./spoken";
import TranslationSpeaker, { SPEAKER_STYLES } from "./TranslationSpeaker";

/**
 * The translator's top, as Google Translate lays its own out: a row with
 * the two languages and a swap between them, then the input box and the
 * output box, side by side where there is room and stacked where there
 * isn't. The page (`translator.tsx`) holds the state; these only show it.
 */

/** The speaker's style, held by the page for both speakers (plan 116). */
export interface Speaking {
  style: StyleId;
  onStyle: (style: StyleId) => void;
}

/** Shown Enochian: its Latin letters, and its respelling in the style. */
export interface ShownEnochian {
  /** The Latin line, copied as it is: a gap as its English in quotes. */
  latin: string;
  /**
   * The Latin line in pieces (`latinParts`), so a gap is heard as having
   * no form; none for Enochian into English, which has no gap.
   */
  parts?: readonly LinePart[];
  /** The script line: a gap as "…", as English can't be drawn in it. */
  script: string;
  respelling: string;
  /** What the speaker says; none when it has no word of A–Z. */
  spoken?: Spoken;
}

export const BOX_STYLES = {
  // The boxes lay themselves out by the room the main column gives them,
  // which the side pane narrows on a desktop.
  "& .tr-top": { containerType: "inline-size" },
  "& .tr-langs": {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)",
    alignItems: "center",
    // MUI's `border: 1` shorthand has no logical forms: spelt out.
    borderBlockEnd: "1px solid",
    borderColor: "divider",
  },
  "& .tr-lang": {
    justifySelf: "start",
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: "4px",
    minWidth: 0,
    minBlockSize: 48,
    paddingBlock: "13px 0",
    paddingInline: "12px",
    fontSize: 15,
    fontWeight: 500,
    color: "primary.main",
    borderBlockEnd: "2px solid",
    borderColor: "primary.main",
    marginBlockEnd: "-1px",
  },
  "& .tr-detected": {
    fontSize: 12,
    fontWeight: 400,
    color: "text.secondary",
  },
  "& .tr-swap": { justifySelf: "center", marginInline: "4px" },
  "& .tr-panes": {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    border: 1,
    borderBlockStart: 0,
    borderColor: "divider",
    borderEndStartRadius: 8,
    borderEndEndRadius: 8,
    overflow: "hidden",
    "@container (min-width: 640px)": {
      gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
    },
  },
  "& .tr-in, & .tr-out": {
    position: "relative",
    minWidth: 0,
    minBlockSize: 160,
    paddingBlock: "14px 8px",
    paddingInline: "16px",
    display: "flex",
    flexDirection: "column",
  },
  "& .tr-in:focus-within": {
    outline: "2px solid",
    outlineColor: "primary.main",
    outlineOffset: "-2px",
  },
  "& .tr-out": {
    bgcolor: "action.hover",
    borderBlockStart: "1px solid",
    borderColor: "divider",
  },
  // Side by side where the column has room (after `.tr-out`, to win). Each
  // container query sits in its element's own rules, as `tileImages.ts`'s
  // do: MUI's `sx` doesn't take one at the top level.
  "& .tr-panes > .tr-out": {
    "@container (min-width: 640px)": {
      borderBlockStart: 0,
      borderInlineStart: "1px solid",
      borderColor: "divider",
    },
  },
  "& .tr-text": {
    flex: 1,
    width: "100%",
    minBlockSize: "4.2em",
    padding: 0,
    // Clear of the clear button.
    paddingInlineEnd: "40px",
    border: 0,
    font: "inherit",
    fontSize: 20,
    lineHeight: 1.4,
    color: "text.primary",
    background: "none",
    outline: "none",
    resize: "none",
    // Grows with the text where the browser can; elsewhere the reader may
    // pull it taller.
    fieldSizing: "content",
    "@supports not (field-sizing: content)": { resize: "vertical" },
  },
  // With the script and the respelling under it, the box needs no room
  // of its own beyond its text.
  "& .tr-in:has(.tr-box-script) .tr-text": { minBlockSize: "1.4em" },
  "& .tr-clear": {
    position: "absolute",
    insetBlockStart: "6px",
    insetInlineEnd: "6px",
  },
  "& .tr-box-script": {
    fontSize: 26,
    lineHeight: 1.5,
    overflowWrap: "anywhere",
  },
  "& .tr-in .tr-box-script": {
    fontSize: 22,
    marginBlockStart: "4px",
    textTransform: "uppercase",
  },
  "& .tr-latin": {
    margin: "4px 0 0",
    fontSize: 18,
    lineHeight: 1.4,
    letterSpacing: "0.02em",
    overflowWrap: "anywhere",
  },
  "& .tr-respelling": {
    margin: "4px 0 0",
    fontSize: 15,
    lineHeight: 1.4,
    color: "text.secondary",
    overflowWrap: "anywhere",
  },
  "& .tr-out-text": {
    margin: 0,
    fontSize: 20,
    lineHeight: 1.4,
    overflowWrap: "anywhere",
  },
  "& .tr-out-note": {
    margin: "6px 0 0",
    fontSize: 14,
    color: "text.secondary",
  },
  "& .tr-out .tr-status": { margin: 0 },
  "& .tr-empty": { margin: 0, fontSize: 16, color: "text.secondary" },
  "& .tr-tools": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "4px",
    marginBlockStart: "auto",
    paddingBlockStart: "10px",
    minBlockSize: 44,
    // The speaker's line goes under its row, after the other tools.
    "& .tts-line": { order: 2 },
  },
  "& .tr-grow": { flex: 1 },
  "& .tr-icon": {
    minBlockSize: 40,
    minInlineSize: 40,
    "@media (pointer: coarse)": { minBlockSize: 44, minInlineSize: 44 },
  },
  "& .tr-count, & .tr-copied": { fontSize: 12, color: "text.secondary" },
  // Past the cap: only the first words are read.
  "& .tr-count.tr-over": { color: "error.main", fontWeight: 500 },
  ...SPEAKER_STYLES,
} as const;

/** The two languages, the source first, and the swap between them. */
export function LanguageRow({
  source,
  detected,
  onSwap,
}: {
  source: Language;
  /** The source is the guess, not the reader's choice. */
  detected: boolean;
  onSwap: () => void;
}) {
  const target: Language = source === "english" ? "enochian" : "english";
  return (
    <div className="tr-langs">
      <span className="tr-lang">
        {LABELS.language(source)}
        {detected && (
          <span className="tr-detected">{` ${LABELS.detected}`}</span>
        )}
      </span>
      <IconButton
        className="tr-swap tr-icon"
        aria-label={LABELS.swap}
        onClick={onSwap}
      >
        <SwapHoriz />
      </IconButton>
      <span className="tr-lang">{LABELS.language(target)}</span>
    </div>
  );
}

/** Copies a text, and says that it did (or couldn't). */
function CopyButton({ text }: { text: string }) {
  const [state, setState] = React.useState<"idle" | "copied" | "failed">(
    "idle",
  );
  return (
    <>
      <IconButton
        className="tr-icon"
        aria-label={LABELS.copy}
        disabled={!text}
        onClick={async () => {
          // Emptied first, so a second copy is said again.
          setState("idle");
          try {
            // Absent in an insecure context.
            if (!navigator.clipboard) throw new Error("no clipboard");
            await navigator.clipboard.writeText(text);
            setState("copied");
          } catch {
            setState("failed");
          }
        }}
      >
        <ContentCopy />
      </IconButton>
      <span className="tr-copied" role="status">
        {state === "copied"
          ? LABELS.copied
          : state === "failed"
            ? LABELS.copyFailed
            : ""}
      </span>
    </>
  );
}

/** A respelling, said to be one. */
function Respelling({ text }: { text: string }) {
  return (
    <p className="tr-respelling">
      <span style={visuallyHidden}>{LABELS.respelled}</span>
      {text}
    </p>
  );
}

/**
 * The input box: the one textarea, its clear button, and the words
 * against the cap; with Enochian as the source, the text in the script
 * and respelled under it, its speaker, and the keyboard button that
 * opens the keypad.
 */
export function InputBox({
  text,
  onText,
  source,
  detected,
  enochian,
  speaking,
  words,
  max,
  box,
  keypad,
  onKeypad,
  coarse,
  onAsk,
  onClear,
}: {
  text: string;
  onText: (text: string) => void;
  source: Language;
  detected: boolean;
  /** The reader's Enochian, when the source is Enochian. */
  enochian?: ShownEnochian;
  speaking: Speaking;
  /** The text's words, as the cap counts them. */
  words: number;
  max: number;
  box: React.RefObject<HTMLTextAreaElement | null>;
  keypad: boolean;
  onKeypad: (open: boolean) => void;
  /** A touch screen: the keypad replaces its keyboard while it is open. */
  coarse: boolean;
  /** The reader is about to type: start loading the Keys. */
  onAsk: () => void;
  onClear: () => void;
}) {
  // The keypad's button focuses the box once the keypad is open, so a
  // touch screen's `inputMode` is already "none" when it takes focus. A
  // box already focused is blurred and focused again: iOS reads
  // `inputMode` only as focus arrives, so its keyboard would stay up.
  const focusBox = React.useRef(false);
  const refocusing = React.useRef(false);
  React.useLayoutEffect(() => {
    if (!focusBox.current) return;
    focusBox.current = false;
    const element = box.current;
    if (!element) return;
    if (document.activeElement === element) {
      refocusing.current = true;
      element.blur();
      refocusing.current = false;
    }
    element.focus();
  });
  const countId = React.useId();
  return (
    <div className="tr-in">
      <textarea
        className="tr-text"
        ref={box}
        aria-label={LABELS.latinBox}
        aria-describedby={countId}
        placeholder={
          detected && !text
            ? LABELS.placeholder.either
            : LABELS.placeholder[source]
        }
        autoComplete="off"
        spellCheck={false}
        rows={3}
        inputMode={coarse && keypad ? "none" : undefined}
        value={text}
        onChange={(event) => onText(event.target.value)}
        onFocus={onAsk}
        onKeyDown={(event) => {
          if (event.key === "Escape") onKeypad(false);
        }}
        onBlur={() => {
          if (!refocusing.current) onKeypad(false);
        }}
      />
      {text && (
        <IconButton
          className="tr-clear tr-icon"
          aria-label={LABELS.clear}
          // Keeps the box's focus, so an open keypad stays open; and with
          // it open, the phone's keyboard stays down.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onClear();
            if (!keypad) box.current?.focus();
          }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      )}
      {enochian && (
        <>
          <div className="tr-box-script" style={EnochianFont.style} aria-hidden>
            {text.trim()}
          </div>
          {enochian.respelling && <Respelling text={enochian.respelling} />}
        </>
      )}
      <div className="tr-tools">
        {enochian?.spoken && (
          <TranslationSpeaker
            spoken={enochian.spoken}
            language="enochian"
            {...speaking}
          />
        )}
        <span className="tr-grow" />
        {(source === "enochian" || !text || keypad) && (
          <IconButton
            className="tr-icon"
            aria-label={LABELS.keypadButton}
            aria-pressed={keypad}
            // Keeps the box's focus and caret, as the keypad's keys do.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              focusBox.current = !keypad;
              onKeypad(!keypad);
            }}
          >
            <KeyboardIcon />
          </IconButton>
        )}
        <span
          className={words > max ? "tr-count tr-over" : "tr-count"}
          id={countId}
        >
          {LABELS.count(words, max)}
        </span>
      </div>
    </div>
  );
}

/**
 * The Latin line, each gap followed by a hidden "(no form)", so a screen
 * reader doesn't read the reader's English as Enochian (as the
 * dictionary's preview marks its gaps).
 */
function LatinLine({ parts }: { parts: readonly LinePart[] }) {
  return parts.map((part, at) => (
    // The line's pieces never move, so their place is their key.
    // biome-ignore lint/suspicious/noArrayIndexKey: see above
    <React.Fragment key={at}>
      {part.mark}
      {part.word}
      {part.gap && <span style={visuallyHidden}>{` ${LABELS.gapHeard}`}</span>}
    </React.Fragment>
  ));
}

/**
 * The output box: English into Enochian three ways (the script, the Latin
 * letters, the respelling) with its speaker, or Enochian into English's
 * line with its note; each with a copy button. `children` stand in for a
 * result: the hint, or what loading says.
 */
export function OutputBox({
  enochian,
  noForms,
  english,
  speaking,
  children,
}: {
  /** English into Enochian, shown. */
  enochian?: ShownEnochian;
  /** English into Enochian with every word left out by rule. */
  noForms?: boolean;
  /** Enochian into English's line. */
  english?: string;
  speaking: Speaking;
  children?: React.ReactNode;
}) {
  return (
    <section className="tr-out" aria-label={LABELS.outputBox}>
      {enochian ? (
        <>
          <div className="tr-box-script" style={EnochianFont.style} aria-hidden>
            {enochian.script}
          </div>
          <p className="tr-latin">
            {enochian.parts ? (
              <LatinLine parts={enochian.parts} />
            ) : (
              enochian.latin
            )}
          </p>
          {enochian.respelling && <Respelling text={enochian.respelling} />}
          <div className="tr-tools">
            {enochian.spoken && (
              <TranslationSpeaker
                spoken={enochian.spoken}
                language="english"
                {...speaking}
              />
            )}
            <span className="tr-grow" />
            <CopyButton key={enochian.latin} text={enochian.latin} />
          </div>
        </>
      ) : noForms ? (
        <p className="tr-empty">{LABELS.noForms}</p>
      ) : english ? (
        <>
          <p className="tr-out-text">{english}</p>
          <p className="tr-out-note">{LABELS.wordByWordNote}</p>
          <div className="tr-tools">
            <span className="tr-grow" />
            <CopyButton key={english} text={english} />
          </div>
        </>
      ) : (
        children
      )}
    </section>
  );
}

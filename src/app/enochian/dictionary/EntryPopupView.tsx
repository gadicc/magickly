"use client";
/**
 * The entry popup's view (plan 112, decision 4), fetched on demand by
 * `EntryPopup`: the dictionary's entry, less "In the Keys" and the related
 * words, in a popover hanging from the page's button from MUI's `md`
 * (900 px), else in the dictionary's sheet. Either is a modal dialog
 * named by the entry's heading, which takes the focus when it opens.
 *
 * A page may put its own header above (`context`, the Keys' place of the
 * word) and ask for two headwords, shown one after the other with the
 * style's chips and the footer once, or none: then the word is the
 * heading, read from its spelling with no speaker, with what the page says
 * of it (`absent`; plan 114, D3).
 */
import MenuBookIcon from "@mui/icons-material/MenuBook";
import {
  Box,
  Button,
  Divider,
  Popover,
  type PopoverActions,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import NextLink from "next/link";
import React from "react";
import EnochianFont from "@/fonts/enochian";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { StyleId } from "../pronunciation/rules";
import type { Attestation } from "./attested";
import Entry, { ENTRY_STYLES, EntryFooter } from "./Entry";
import EntrySheet from "./EntrySheet";
import { NotFetched, type ServedEntries } from "./entries";
import { entryHref } from "./entryHref";
import Pronunciation from "./Pronunciation";

/** What a page says of a word that has no entry, around its pronunciation. */
export interface Absent {
  /** After the heading: why it has none. */
  why?: React.ReactNode;
  /** Readings the page knows that `attested.json` lacks. */
  attested?: readonly Attestation[];
  /** After the pronunciation: where else it is said. */
  places?: React.ReactNode;
}

export interface EntryPopupViewProps {
  /** The word asked for: the one headword, or the form to read with none. */
  word: string;
  /** The headwords to show, zero to two. */
  headwords: readonly string[];
  /** The page's header above the entries. */
  context?: React.ReactNode;
  /** With no headword: what the page says of the word. */
  absent?: Absent;
  entries: ServedEntries;
  anchor: HTMLElement;
  /** A popover, else the sheet. */
  wide: boolean;
  open: boolean;
  say: StyleId;
  onSay: (style: StyleId) => void;
  onClose: () => void;
  /** A press in the popup, for `EntryPopup` to follow a link on this page. */
  onLink?: (event: React.MouseEvent) => void;
  /** Called once the entry is on the page, before its heading is focused. */
  onShown: () => void;
}

/** A word that can be read aloud: letters only, not "(not spoken)". */
const LETTERS = /^[A-Z]+$/;

/** Says the entry is shown and focuses its heading, as it mounts. */
function Shown({
  headingId,
  onShown,
}: {
  headingId: string;
  onShown: () => void;
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it mounts
  React.useLayoutEffect(() => {
    onShown();
    document.getElementById(headingId)?.focus({ preventScroll: true });
  }, []);
  return null;
}

export default function EntryPopupView({
  word,
  headwords,
  context,
  absent,
  entries,
  anchor,
  wide,
  open,
  say,
  onSay,
  onClose,
  onLink,
  onShown,
}: EntryPopupViewProps) {
  const { t } = useUiLanguage();
  const headingId = `${React.useId()}-entry`;
  // Not in this build's entries: the dictionary's page may know it.
  for (const headword of headwords)
    if (!entries[headword])
      throw new NotFetched(`No entry for ${headword} in entries.json`);
  // The dictionary replaces the popup's history entry, so Back from it
  // returns to the page as it was. No prefetch: the dictionary's page is
  // large, and most readers close the popup.
  const openLink = (headword: string, label?: string) => (
    <Button
      key={headword}
      size="small"
      startIcon={label && <MenuBookIcon />}
      component={NextLink}
      href={entryHref(headword, say)}
      replace
      prefetch={false}
      aria-label={
        label
          ? undefined
          : t(/*i18n*/ "Open {word} in the dictionary", { word: headword })
      }
    >
      {label ?? headword}
    </Button>
  );
  // Two headwords: one line, "Open in the dictionary:" and each word.
  const actions =
    headwords.length === 1 ? (
      openLink(headwords[0], t(/*i18n*/ "Open in the dictionary"))
    ) : (
      <span className="entry-open">
        <MenuBookIcon fontSize="small" aria-hidden />
        {t(/*i18n*/ "Open in the dictionary:")}
        {headwords.map((headword) => openLink(headword))}
      </span>
    );
  // The footer stays in view while the entry scrolls in its popover or
  // sheet, on the paper's own ground.
  const content = (
    <Box
      onClickCapture={onLink}
      sx={{
        "& .entry-actions": {
          position: "sticky",
          bottom: 0,
          bgcolor: "background.paper",
          backgroundImage: "var(--Paper-overlay)",
          py: 1,
        },
        "& .entry-open": {
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: 0.5,
          color: "primary.main",
          fontSize: 13,
          fontWeight: 500,
          textTransform: "uppercase",
        },
        "& .entry-open .MuiButton-root": { minInlineSize: 0 },
        "@media (pointer: coarse)": {
          "& .entry-actions .MuiButton-root": { minBlockSize: 44 },
        },
      }}
    >
      {context}
      {headwords.map((headword, index) => (
        <React.Fragment key={headword}>
          {index > 0 && <Divider />}
          <Entry
            word={headword}
            entry={entries[headword]}
            onClose={onClose}
            headingId={index ? `${headingId}-${index}` : headingId}
            say={{ style: say, choose: onSay }}
            witnessed={entries[headword].witnessed === true}
            footer={index === headwords.length - 1}
            chips={index === 0}
            actions={actions}
          />
        </React.Fragment>
      ))}
      {!headwords.length && (
        <Box sx={ENTRY_STYLES}>
          <div className="entry-head">
            <h2 id={headingId} tabIndex={-1}>
              {word}
            </h2>
            {LETTERS.test(word) && (
              <span className="entry-script" style={EnochianFont.style}>
                {word}
              </span>
            )}
          </div>
          {absent?.why}
          {LETTERS.test(word) && (
            <Pronunciation
              word={word}
              say={say}
              onSay={onSay}
              speaker={false}
              also={absent?.attested}
            />
          )}
          {absent?.places}
          <EntryFooter actions={null} onClose={onClose} />
        </Box>
      )}
      <Shown headingId={headingId} onShown={onShown} />
    </Box>
  );
  if (!wide)
    return (
      <EntrySheet
        open={open}
        onClose={onClose}
        headingId={headingId}
        shown={`${word} ${headwords.join(" ")}`}
      >
        {content}
      </EntrySheet>
    );
  return (
    <EntryPopover
      anchor={anchor}
      open={open}
      onClose={onClose}
      headingId={headingId}
    >
      {content}
    </EntryPopover>
  );
}

/**
 * Below the button where the popover fits, else above where it fits
 * there; else below, the window's height at most, and MUI moves it up
 * into the window, over the button (under the popover's backdrop).
 */
function fitsBelow(anchor: HTMLElement, height: number) {
  const box = anchor.getBoundingClientRect();
  return (
    height <= window.innerHeight - box.bottom - 16 || height > box.top - 16
  );
}

/**
 * The popover: at most 28rem wide, its end lined up with the button's
 * end, placed as it first lays out (before it is painted) and again as
 * its content grows ("How?") or the window changes, scrolling inside when
 * taller than the window.
 */
function EntryPopover({
  anchor,
  open,
  onClose,
  headingId,
  children,
}: {
  anchor: HTMLElement;
  open: boolean;
  onClose: () => void;
  headingId: string;
  children: React.ReactNode;
}) {
  // MUI's horizontal origin is physical: the end is the right in English
  // and the left in Hebrew.
  const end = useTheme().direction === "rtl" ? "left" : "right";
  const [below, setBelow] = React.useState(true);
  const action = React.useRef<PopoverActions>(null);
  const [box, setBox] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (!box) return;
    const place = () => {
      setBelow(fitsBelow(anchor, box.offsetHeight));
      action.current?.updatePosition();
    };
    place();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(box);
    window.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [anchor, box]);
  return (
    <Popover
      open={open}
      anchorEl={anchor}
      onClose={onClose}
      action={action}
      anchorOrigin={{ vertical: below ? "bottom" : "top", horizontal: end }}
      transformOrigin={{ vertical: below ? "top" : "bottom", horizontal: end }}
      // The page's button takes the focus back (`EntryPopup`), as
      // Safari does not focus a button it clicks.
      disableRestoreFocus
      slotProps={{
        paper: {
          role: "dialog",
          "aria-modal": true,
          "aria-labelledby": headingId,
          sx: { width: "min(28rem, calc(100vw - 32px))" },
        },
      }}
    >
      <Box ref={setBox}>{children}</Box>
    </Popover>
  );
}

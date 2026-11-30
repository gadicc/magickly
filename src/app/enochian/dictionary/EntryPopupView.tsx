"use client";
/**
 * The entry popup's view (plan 112, decision 4), fetched on demand by
 * `EntryPopup`: the dictionary's entry, less "In the Keys" and the related
 * words, in a popover hanging from the page's button from MUI's `md`
 * (900 px), else in the dictionary's sheet. Either is a modal dialog
 * named by the entry's heading, which takes the focus when it opens.
 */
import MenuBookIcon from "@mui/icons-material/MenuBook";
import { Box, Button, Popover, type PopoverActions } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import NextLink from "next/link";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { StyleId } from "../pronunciation/rules";
import Entry from "./Entry";
import EntrySheet from "./EntrySheet";
import { NotFetched, type ServedEntries } from "./entries";
import { entryHref } from "./entryHref";

export interface EntryPopupViewProps {
  word: string;
  entries: ServedEntries;
  anchor: HTMLElement;
  /** A popover, else the sheet. */
  wide: boolean;
  open: boolean;
  say: StyleId;
  onSay: (style: StyleId) => void;
  onClose: () => void;
  /** Called once the entry is on the page, before its heading is focused. */
  onShown: () => void;
}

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
  entries,
  anchor,
  wide,
  open,
  say,
  onSay,
  onClose,
  onShown,
}: EntryPopupViewProps) {
  const { t } = useUiLanguage();
  const headingId = `${React.useId()}-entry`;
  const entry = entries[word];
  // Not in this build's entries: the dictionary's page may know it.
  if (!entry) throw new NotFetched(`No entry for ${word} in entries.json`);
  // The footer stays in view while the entry scrolls in its popover or
  // sheet, on the paper's own ground.
  const content = (
    <Box
      sx={{
        "& .entry-actions": {
          position: "sticky",
          bottom: 0,
          bgcolor: "background.paper",
          backgroundImage: "var(--Paper-overlay)",
          py: 1,
        },
      }}
    >
      <Entry
        key={word}
        word={word}
        entry={entry}
        onClose={onClose}
        headingId={headingId}
        say={{ style: say, choose: onSay }}
        witnessed={entry.witnessed === true}
        actions={
          // The dictionary replaces the popup's history entry, so Back
          // from it returns to the page as it was. No prefetch: the
          // dictionary's page is large, and most readers close the popup.
          <Button
            size="small"
            startIcon={<MenuBookIcon />}
            component={NextLink}
            href={entryHref(word, say)}
            replace
            prefetch={false}
          >
            {t(/*i18n*/ "Open in the dictionary")}
          </Button>
        }
      />
      <Shown headingId={headingId} onShown={onShown} />
    </Box>
  );
  if (!wide)
    return (
      <EntrySheet
        open={open}
        onClose={onClose}
        headingId={headingId}
        shown={word}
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

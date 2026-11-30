"use client";
/**
 * The entry popup's view (plan 112, decision 4), fetched on demand by
 * `EntryPopup`: the dictionary's entry, less "In the Keys" and the related
 * words, in a popover hanging from the page's button from MUI's `md`
 * (900 px), else in the dictionary's sheet. Either is a modal dialog
 * named by the entry's heading, which takes the focus when it opens.
 */
import { Box, Popover, type PopoverActions } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import React from "react";
import type { StyleId } from "../pronunciation/rules";
import Entry from "./Entry";
import EntrySheet from "./EntrySheet";
import type { ServedEntries } from "./entries";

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
  /** Called once the entry is on the page and focused. */
  onShown: () => void;
}

/** Focuses the heading and says the entry is shown, as it mounts. */
function Shown({
  headingId,
  onShown,
}: {
  headingId: string;
  onShown: () => void;
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it mounts
  React.useLayoutEffect(() => {
    document.getElementById(headingId)?.focus({ preventScroll: true });
    onShown();
  }, []);
  return null;
}

/**
 * Below the button where the popover fits, else on the side with more
 * room; its height capped by that room, so that it never covers the
 * button and scrolls inside instead.
 */
function place(anchor: HTMLElement, height = 0) {
  const box = anchor.getBoundingClientRect();
  const under = window.innerHeight - box.bottom - 16;
  const over = box.top - 16;
  const below = height <= under || under >= over;
  return { below, room: Math.max(below ? under : over, 0) };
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
  const headingId = `${React.useId()}-entry`;
  const entry = entries[word];
  if (!entry) throw new Error(`No dictionary entry for ${word}`);
  const content = (
    <>
      <Entry
        key={word}
        word={word}
        entry={entry}
        onClose={onClose}
        headingId={headingId}
        say={{ style: say, choose: onSay }}
        witnessed={entry.witnessed === true}
        openInDictionary
      />
      <Shown headingId={headingId} onShown={onShown} />
    </>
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
 * The popover: at most 28rem wide, its end lined up with the button's
 * end, below it or above where there is no room, scrolling inside when
 * taller than that side of the window, and placed again as its content
 * grows ("How?").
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
  const [{ below, room }, setPlace] = React.useState(() => place(anchor));
  const action = React.useRef<PopoverActions>(null);
  const [box, setBox] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => {
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const next = place(anchor, box.offsetHeight);
      setPlace((was) =>
        was.below === next.below && was.room === next.room ? was : next,
      );
      action.current?.updatePosition();
    });
    observer.observe(box);
    return () => observer.disconnect();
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
          sx: { width: "min(28rem, calc(100vw - 32px))", maxHeight: room },
        },
      }}
    >
      <Box ref={setBox}>{children}</Box>
    </Popover>
  );
}

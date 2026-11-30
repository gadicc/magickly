# The keys, shown on a keyboard — 30 November 2026

Status: **signed off** by Gadi, 30 November 2026, through his choices
below. Builds on plans 101 and 105–109 (the keys, the buttons, panning,
held keys, the strategy keys). Building on `gate/110-keys-dialog`.

## Why

Gadi asked whether the keys were documented anywhere. Only screen
readers heard them (the view's hidden description); a sighted reader
with a keyboard saw only the mouse's or the touch screen's hint. He
chose a "?" that opens the keys in a dialog, then asked for a drawing
of the keys on a keyboard, and from the mock-ups (30 November 2026)
chose **1c**: a slice of a real keyboard, the keys in their places and
the others faint, each group's name in its colour over the faint keys
beside it with a thin bracket (Turn over Q and E, Tilt beside R and F,
Move under W A S D, Zoom above − and +, Start above 0, Leave full
screen beside Esc, Move above the arrows, Tilt above Page Up and Page
Down), and a small word inside the caps that need a direction (left,
right on Q and E; up, down on R, F and the Page keys; in, out on + and
−). The mock-up is `keyboard-110.html` in the session's scratch folder
(not in the repository); its option "1c" is the drawing.

## The design

1. **The way in.** The mouse's hints (inline and in the full window)
   end with "Keys: press ?", the "?" a small button that opens the
   dialog too. On a touch screen (`pointer: coarse` with no fine
   pointer) the mention is left out, as there is no keyboard. The
   view's hidden description gains "Press ? to see the keys."
2. **The key.** "?" (read by the character, `key === "?"`, whatever key
   makes it on the layout, Hebrew's included) opens the dialog while
   the view has focus, as the other keys work; it is not held or
   repeated. **It toggles** (Gadi's question): with the dialog open,
   "?" closes it, as Esc and the Close button do.
3. **The dialog.** A modal dialog titled "Keys": the drawing, then a
   table of the same (key caps and plain words: move across the tablet;
   turn the view left, right; tilt the view up, down; zoom in, out;
   back to the start; leave full screen), then "Press a key for one
   step, or hold it to keep going. The letters are where they sit on an
   English keyboard.", then Close. Focus moves into it and returns to
   the view (or the "?" button) when it closes. Esc closes the dialog
   only, not the full window behind it. In the full window it opens
   inside the window's paper (anything portalled to the body would sit
   under the full screen, plan 101). It uses the dialog code the full
   window already loads lazily (`fullWindowDialog.ts`); the drawing and
   the table load with it, only when asked for.
4. **The drawing**, as 1c, in its own component outside `three/`, drawn
   in SVG from the theme's colours (move, turn, tilt, zoom and the rest
   as in the mock-up, light and dark), the group labels a little larger
   than in the mock-up, scaling with the dialog's width (600 px at
   most). It is decorative to screen readers (`aria-hidden`); the table
   is the text. The keyboard stays left to right in Hebrew (keys are
   physical); its labels and caps' words are translated.
5. **Copy and search.** All the dialog's words and the hint's are whole
   messages with Hebrew. The dialog is client-only and loaded on
   demand, so search does not index it; the pyramids page's own text
   may name the "?" in a sentence if Gadi wants it found.

## Invariants

1. The keys and their meanings are unchanged (plan 109).
2. "?" opens and closes the dialog; Esc and Close close it; focus
   returns where it came from; the full window stays open behind it.
3. Nothing is added to either page's first load, and the lazy 3D code
   stays under its ceiling.

## Tests

- The view: "?" opens the dialog (also with Shift, and from a Hebrew
  layout's "?"), "?" again closes it, Esc closes it and not the full
  window, Close closes it, focus returns; the "?" button opens it; the
  hint's mention on a fine pointer and not on a coarse one; the hidden
  description.
- The dialog: the table's rows; the drawing has every key of plan 109
  in its group's colour with its caption, and is `aria-hidden`; light
  and dark; Hebrew labels; in the full window it renders inside the
  window.
- **In the browser:** the probes (held keys, pan, zoom, touch, page)
  unchanged; a new probe opening and closing the dialog by "?", Esc,
  Close and the button, inline and in full screen, with screenshots at
  1,440 and 768 px, light and dark, and the first-load and lazy sizes.

## Not in this plan

Showing each reader's own letters on the caps
(`navigator.keyboard.getLayoutMap()`, Chromium only): offered as an
option, not chosen.

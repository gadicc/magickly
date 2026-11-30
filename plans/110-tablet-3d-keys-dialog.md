# The keys, shown on a keyboard — 30 November 2026

Status: **built and landed** on `main`, 30 November 2026, after the
full gate, a review and its fixes (see "As built"); signed off by Gadi
the same day through his choices below, and his answers to its open
questions recorded at the end. Builds on plans 101 and 105–109 (the
keys, the buttons, panning, held keys, the strategy keys).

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

## As built (30 November 2026)

As designed, with these details the design left open or the code
showed.

- **The files.** `tablets/KeysDrawing.tsx` (the keyboard, 1c),
  `tablets/KeysDialog.tsx` (the dialog: title, drawing, table, note,
  Close) and `tablets/keysDialog.module.css` (the drawing's colours and
  the table) load together as one chunk on demand;
  `tablets/KeysWindow.tsx` (`useKeys`, the dialog's state and where the
  focus goes back to, and the lazy loader, retrying after a failure as
  the full window does) is in the 3D view's chunk; `fullWindowDialog.ts`
  gains `importKeys` beside `importDialog`, so the chunk shares MUI's
  `Dialog` with the window. `View3DControls.tsx` gains `ViewHint` (the
  hint and its "?" button, used inline, in the window and by the
  stand-in) and `isKeysKey`. `FullWindow.tsx` exports `NotLoaded` for
  the loader. `orbit.ts` only exports `PLACES` and `ZOOMS`, for the
  drawing's test. All outside `three/` but `Tablet3D.tsx` (422 to 448
  counted lines, the plan 107 count now 2,624 of 2,650) and that
  export.
- **The direction words follow `PLACES`.** Q is the "left" step (the
  viewer turns left) and E the "right": "left", "right". R and Page Up
  are the "down" step, which raises the camera so the view looks more
  steeply down: "up", as the plan's "tilt the view up" has it; F and
  Page Down "down". `KeysDialog.test.tsx` reads `PLACES` and `ZOOMS` and
  fails if any key of plan 109 is missing from the drawing, in another
  group, or has another word.
- **The drawing** is the mock-up's geometry (keys 34, gap 4, the same
  places, brackets and halo), group labels at 14 rather than 12.5, each
  used key marked `data-key` (its `code`, or the character for +, − and
  0) and `data-group`. The colours are the theme's: move
  `primary.dark` (dark `primary.main`), turn `secondary.dark` (dark
  `secondary.main`), tilt `warning.dark` (dark `warning.light`), zoom
  `success.main` (dark `success.light`), Start and Esc
  `text.secondary`; the faint keys `action.hover`, `divider` and
  `text.disabled`. Tilt in light is MUI's orange `#e65100`, not the
  mock-up's amber `#c77700`. The dialog's paper has no dark overlay, so
  the halo (`background.paper`) matches it. The SVG is `aria-hidden`,
  `direction="ltr"` in Hebrew, and its text is the theme's body font
  (Noto Sans Hebrew in Hebrew), not Frank Ruhl Libre: the caps' words
  are 8.5 units, too small for a serif.
- **The dialog** is MUI's `sm`, 600 px wide, so the drawing is 552 px at
  1,440 and 768; on a phone it scales down with the dialog (about 260 px
  at 375), where the words in the caps are too small to read and the
  table carries the text. It opens with no transition, as the window
  does. The table's caps are `<kbd>`s, left to right in Hebrew too, and
  a row with two groups reads "<0/> or <1/>" as one message. Its keys'
  column is as narrow as it can be: at the dialog's full 600 px each
  row's caps are on one line, and narrower they wrap at "or", each group
  on one line (after the review). Close is 44 px tall on a touch
  screen.
- **"?"** is read by `key`, with Shift or without, on any layout; not
  with Ctrl or ⌘ (AltGr is let through), nor while composing. On the
  view a press opens the dialog and a repeat is swallowed; in the
  dialog a press closes it and a repeat does nothing, so a held "?"
  opens it once. Pressed while the dialog's code is still coming, a
  second "?" does nothing.
- **Focus.** MUI's own return of the focus is off; `useKeys` keeps the
  element the dialog came from (the focused view, or the "?" button
  clicked, which Safari does not focus) and focuses it again when the
  dialog closes, if it is still on the page. If the full window is open
  and that element is not in it (the window opened while the dialog's
  code came, the dialog then opening inside it), the window's view
  takes the focus instead.
- **In the full window** the dialog is put in the window's paper
  (`container`). Esc closes the dialog alone: MUI stops it reaching the
  window. **The browser's full screen** takes Esc itself (as Chromium
  does with the keyboard not locked), or may give it to the page too.
  So when the browser leaves its full screen while the dialog is open,
  or within a second of Esc closing it, only the dialog closes: the
  window stays, filling the browser's window rather than the screen,
  with the focus on its view; the next Esc closes it. The dialog passes
  MUI's reason on, and only "escapeKeyDown" starts that second: closed
  by "?", Close, the backdrop or a failed load, the browser's leaving
  closes the window as before. A reader who closes the dialog by Esc
  and within a second presses Esc again to leave the full screen keeps
  the window. In the probe (headless Chromium, CDP keys) the
  browser's full screen was on and Esc reached the page without
  leaving it: the dialog closed and the window and its full screen
  stayed. How each real browser hands its Esc over is not checked.
  Back while the dialog is open closes both, and the focus goes to Full
  screen once the dialog's focus trap has gone (a microtask later).
- **The hint's mention** is in the one hint line, always rendered;
  CSS hides it under `(pointer: coarse)` and shows it again under
  `(pointer: coarse) and (any-pointer: fine)`, so a tablet with a
  trackpad or mouse keeps it, after its touch hint. The button is 24 px
  with a mouse and 44 px under `pointer: coarse`, named and titled
  "Show the keys (?)", so its name holds the "?" it shows (WCAG 2.5.3,
  after the review; `aria-haspopup="dialog"`). **The stand-in** draws the
  mention too, its button disabled, so the line does not change when
  the view comes. The button fetches the dialog's code on press or
  focus, as Full screen does; "?" on the view fetches it on the press.
- **Copy.** New messages, with their Hebrew: "Keys: press <0>?</0>"
  ("מקשים: הקישו <0>?</0>"), "Show the keys (?)" ("הצגת המקשים (?)"), "Press ?
  to see the keys." ("הקישו ? כדי לראות את המקשים."), the title "Keys"
  ("מקשים", with a translator's note that these are keyboard keys, not
  the Enochian Keys), the six rows ("תנועה על פני הלוח", "סיבוב המבט
  שמאלה, ימינה", "הטיית המבט למעלה, למטה", "קירוב, הרחקה", "חזרה
  להתחלה", "יציאה מהמסך המלא"), the note ("לחיצה על מקש מזיזה צעד אחד,
  והחזקתו ממשיכה הלאה. האותיות מסמנות את מקומן במקלדת אנגלית."), the
  labels Move, Tilt, Start, Leave full screen ("תנועה", "הטיה",
  "התחלה", "יציאה מהמסך המלא"; Turn and Zoom were there already) and the
  caps' words ("שמאלה", "ימינה", "למעלה", "למטה", "קירוב", "הרחקה").
  The description's new sentence is a message of its own after the
  existing one, which is unchanged. The translation context's snapshot
  was acknowledged (it was already stale from plans 108 and 109; the
  Enochian scope's description still holds).

**Measured** on production builds (`next build --webpack`, the
coordinator's scripts, `.env.ci` only), main's tip (`c0fb672e`) against
this branch, first-load JS as each page's script tags gzipped at level
9 (`t109/measure.mjs`):

| | main | plan 110 |
| --- | --- | --- |
| Pyramids page's first-load JS | 306.0 KB | 306.5 KB (+0.5) |
| Its document, raw / gzipped | 320.4 / 57.2 KB | 321.6 / 57.5 KB |
| The tool's first-load JS | 417.5 KB | 418.0 KB (+0.5) |
| The Fire tablet's page / `/about` | 282.5 / 272.8 KB | 282.7 / 273.1 KB |
| Lazy 3D JS (`checkThreeBuild`) | 189.4 KB | 189.8 KB (+0.4) |
| The dialog's chunk, on demand | — | 4.0 KB, one file |

Main's pyramids page is 306.0 KB rather than plan 108's 304.9: plan
109's commits came between. **Invariant 3 holds for the code but not
to the byte:** no module of the dialog is on any first load or in the
3D view's lazy JS (the dialog's one chunk was fetched only when it was
opened, and `checkThreeBuild` passes), but the English catalog, which
every page loads, carries the 22 new messages, about 0.2 KB gzipped
(worked out by removing them from the compiled catalog), which is
`/about`'s +0.3; the 3D pages' further +0.2 to 0.3 is the hint's button
(`ViewHint`, `UiRichText` there). The lazy JS's +0.4 is `KeysWindow`
and the view's own lines. The probe's "JS after the first load" (46
files on main, 48 and 51 on two runs of this branch) moves with Next's
prefetching from run to run and is not compared.

**Checked in Chromium** (headless, SwiftShader, the build on
127.0.0.1:3513): the new probe (`t110/dialog.mjs` in the session's
scratch folder) 21 of 21: the hint ends "Keys: press ?" with a 24 by 24
button; "?" on the view opens the dialog, focus inside, its chunk
fetched then (4.0 KB); a held "?"'s repeats leave it open; "?" again,
Esc and Close each close it with the focus back on the view; the
hint's button opens it and Esc gives the focus back to the button; in
the full window (the browser's full screen on) "?" opens it inside the
window's paper, Esc closes it alone with the window, its full screen
and the focus on its view kept, "?" opens and closes it there, the
window's own "?" button and Close likewise; the drawing 552 px, six
rows, no sideways scroll, at 1,440 and 768 in light and dark (the halo
`#fff` and `#161d29`, move `#1565c0` and `#8ab4f8`); at 375 px with
touch the mention left out. Screenshots: `t110/shots/dialog-1440-light`,
`-1440-dark`, `-768-light`, `-768-dark` and `-1440-light-full`. The
earlier probes, unchanged: plan 109's held keys 36 of 36, pan 17 of 17,
pan with waits 17 of 17, plan 105's `zoom-moved` 14 of 14, plan 103's
touch at 375 px light 20 of 20, plan 104's page 24 of 24. Plan 107's
own held-key probe (`t107/held.mjs`) passes 22 and fails 8, all on the
arrows' old meanings (turning and tilting) that plan 109 changed; it
fails the same 8 on main's build, and `t109/held.mjs` is its successor.
**Not checked:** Hebrew in the browser (this page has no Hebrew
edition; the tests render the dialog and the view in Hebrew), Safari,
Firefox, a real phone or tablet, a real full screen's Esc in each
browser, and screen readers.

**Tests.** `KeysDialog.test.tsx` (new): the title and the six rows'
caps and words, the note and Close; every key of `PLACES` and the zoom
keys, 0 and Esc on the drawing in their group's colour with their word,
nothing else coloured, the eight group labels, `aria-hidden` and left
to right; the theme's colours for light and dark (read from the CSS);
Hebrew. `Tablet3D.test.tsx`: "?" by US English's and German's keys (a
Hebrew keyboard's "?" is Shift with / too), a repeat alone opening
nothing, held repeats not closing it, "?" again closing it with the
focus back, Ctrl and ⌘ left to the browser; Esc and Close; the hint's
button, its name, its text and the focus back on it; inside the full
window, Esc closing the dialog alone and the window's own button; the
browser's full screen left with the dialog open, and after an Esc the
dialog took, keeping the window, and left a second and a half later
closing it; Back closing both, the focus on Full screen; the mention
inline and in the window and the CSS that hides it; the description
and the button in Hebrew. `Tablet3D.window.test.tsx`: the dialog's
code fetched on the button's press, not as the pointer passes over it,
and fetched again after a failure.

### After the review (30 November 2026)

A fresh review found these; each is fixed, or left for Gadi below.

- **The table overflowed on a phone.** Its keys' cell did not wrap, and
  "W A S D or ↑ ← ↓ →" is 269 px against 208 px of content at 320 px:
  the dialog's content scrolled sideways (scroll width 317 against 256
  at 320 px, 317 against 311 at 375, measured by putting the old rule
  back on this build). Now the column wraps between groups below the
  dialog's full width: 256 against 256 at 320 and 311 against 311 at
  375, and the 1,440 and 768 px dialogs keep each row on one line
  (their height unchanged at 597 px).
- **The Esc grace** was taken after any close; now only after Esc
  (above). Tested: "?" and Close then the browser's leaving close the
  window.
- **Close** is 44 px tall on a touch screen (44 measured at 320 and
  375); 37 with a mouse.
- **The button's name** is "Show the keys (?)" (above).
- **The focus** after the window opened while the code came (above).
- **Tests added:** the table's caps read back through `PLACES` and
  `ZOOMS` row by row in the order its words give, and every key of
  `PLACES` in it; every letter `PLACES` reads, the zoom keys, 0, Esc
  and the arrows named in the view's description; W held then "?",
  the view stopping and W, + and 0 typed in the dialog moving nothing;
  a second "?" while the code comes fetching nothing more, and the
  focus going to the window's view; `isKeysKey` with AltGr (Ctrl and
  Alt with AltGraph's state), Ctrl, Ctrl with Alt, ⌘ and composing; the
  CSS for Close and the column. The new tests were checked to fail with
  the old focus and grace rules put back.
- A duplicated comment in `Tablet3D.tsx` went.

**Measured again** on the rebuilt branch: first-load JS unchanged
(pyramids 306.5 KB, the tool 418.0, Fire 282.7, `/about` 273.1), the
lazy JS 189.9 KB (`checkThreeBuild`), the dialog's chunk 4.1 KB. 2,624
counted lines. **Checked again in Chromium** (127.0.0.1:3516): the
dialog probe 23 of 23, now also opening the dialog at 320 and 375 px
with touch (screenshots `t110/shots/dialog-320-light` and
`dialog-375-light`); plan 109's held keys 36 of 36, pan 17 of 17, pan
with waits 17 of 17, `zoom-moved` 14 of 14, touch 20 of 20, page 24 of
24. The full gate (`pnpm gate`) passed on the fix's commit `b48e8f83`
(9.3 minutes, with a pass record).

**Open question for Gadi.** Whether the full window should stay when
the browser's Esc leaves the full screen under the dialog (the plan's
invariant, as built) or close as it does without the dialog; the
Keyboard Lock API could keep Esc in the page in Chromium only.

**Gadi's answers, 30 November 2026,** to the other questions:

1. R and F and the Page keys keep "tilt the view up, down" (not the
   reviewer's "raise, lower the view").
2. The body font for the drawing's Hebrew labels and words is fine.
3. The tilt's orange: whatever colour works, so `warning.dark` stays.
4. No mention of "?" in the page's text beyond the hint under the view.

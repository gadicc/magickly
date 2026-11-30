# The keys of a board seen from above — 30 November 2026

Status: **built** on `gate/109-108`, 30 November 2026, before plan 108;
signed off by Gadi the same day (he chose this layout from the options).
Builds on plans 101, 105, 106 and 107 (the keys, the buttons, panning and
held keys).

## Why

Gadi, 30 November 2026, after plan 107's fix put the left arrow on an
anticlockwise turn of the tablet: "left & right rotate the board as
expected, but if i'm using the for 'navigation' (i.e. turning myself /
the camera, vs the board), it's reversed". Both readings are right in
their own frame: turning the board, the left arrow turns it
anticlockwise; turning oneself while moving with W, A, S and D, the
left arrow turns the view left, so what lies ahead swings right and the
tablet seems to turn clockwise. The keys mixed the two: W, A, S, D
moved the viewer, the arrows turned the board.

For a board or map under an orbiting camera, the common layout is a
strategy or city-building game's: W, A, S, D and the arrows move across
it, Q and E turn the view, R and F (or Page Up and Page Down) tilt it,
and zoom has its own keys. Map apps show the map turning on their
on-screen buttons while their keys move the viewer. Gadi chose this
layout (the other offered: Doom's, the up and down arrows walking and
the left and right turning).

## The design

1. **Move** (the viewer, along the ground the way it faces): W and the
   up arrow forward, S and the down arrow back, A and the left arrow
   left, D and the right arrow right, as plan 106's moves (a tenth of
   the view's width a step, held to glide). Shift with an arrow moves as
   the arrow alone does.
2. **Turn** (the viewer): Q turns left, E turns right, about the point
   looked at. Turning left the view swings so that what lies ahead moves
   right: the tablet seems to turn clockwise seen from above, the
   "left" step of plans 101–107. 15° a step, 60° a second held.
3. **Tilt**: R raises the view toward looking straight down, F lowers it
   toward the horizon; Page Up and Page Down the same. 15° a step, 45° a
   second held.
4. **Zoom**: + and − as now; 0 resets; Esc leaves the full window.
5. **By position.** The letters are read by `code` (KeyW, KeyA, KeyS,
   KeyD, KeyQ, KeyE, KeyR, KeyF), so they sit in the same place on any
   layout (on AZERTY the keys marked Z, Q, S, D, A, E, R, F). Ctrl, ⌘
   and Alt with them stay the browser's (Ctrl+R, Ctrl+F and the rest).
6. **The buttons** keep showing the tablet turning (↺ on the left turns
   it anticlockwise, ↻ on the right clockwise), as map apps' rotate
   buttons show the map. So Q, turning the viewer left, turns the tablet
   as ↻ does.
7. **The keys' description** says it in those words: "W, A, S and D or
   the arrows move across the tablet, Q and E turn, R and F tilt, and +
   and − zoom. Press a key for one step, or hold it to keep going. 0
   resets the view, and in full screen Esc leaves it." (Hebrew to match.)

## Invariants

1. Every motion has keys; a tap is one step, a hold glides (plan 107).
2. Each key keeps its meaning while held (plan 107's tracking by code).
3. The buttons, the drag, two fingers and one finger are as now.

## Tests

The key tests of plans 101, 105, 106 and 107 moved to the new keys:
each key's step and direction (Q's step equals the "left" step, R's
raises the view), the arrows moving as W, A, S and D do, Page Up and
Down, `code` on AZERTY, modifiers left alone, held keys gliding with the
new keys; the browser probes updated likewise.

## Not in this plan

Mouse-look, a first-person turn about the viewer's own position (the
view turns about the point looked at, so the tablet stays in sight).

## As built (30 November 2026)

As designed. This supersedes plan 107's "After landing" note, which had
put the left arrow on the tablet's anticlockwise turn: the arrows now
move the viewer, and the turns are Q and E.

- **One table by place.** `orbit.ts`'s `PLACES` maps each key's `code`
  to its motion: KeyW, KeyA, KeyS and KeyD and the four arrows to the
  moves, KeyQ to the "left" step (azimuth +π/12, the tablet clockwise
  seen from above) and KeyE to the "right", KeyR and PageUp to the
  "down" step (raising the view) and KeyF and PageDown to the "up".
  `ZOOMS` reads +, =, - and − by the character typed, wherever the
  layout puts it. A key with no `code` is looked up by its `key`, as
  plan 107's holds already were, so an arrow from a synthetic event
  still moves. Plan 106's `SHIFTED_ARROWS` and plan 101's arrow turns
  are gone, and Shift changes nothing: Shift with an arrow is the arrow.
  Ctrl, ⌘ and Alt with any of them are still the browser's (Ctrl+R,
  Ctrl+F), and a key composing text is not ours.
- **Held keys** are unchanged in mechanism: a hold is kept by `code`
  with its meaning fixed at keydown, a tap is its step, and a hold glides
  at plan 107's rates.
- **The description** reads as design 7 ("W, A, S and D or the arrows
  move across the tablet, Q and E turn, R and F tilt, and + and − zoom.
  …"); Hebrew "המקשים שבמקום W, A, S ו־D באנגלית, או החיצים, נעים על פני
  הלוח, אלה שבמקום Q ו־E מסובבים אותו, אלה שבמקום R ו־F מטים אותו, ו־+
  ו־− מקרבים ומרחיקים. …", the rest as plan 107's. The buttons and the
  hints are unchanged; the turn buttons' comment now names Q and E.
- **Size:** `orbit.ts` 789 to 776 lines; 2,593 counted lines (from
  2,606, ceiling 2,650).

**Tests.** `orbit.test.ts`: Q, E, R, F, Page Up and Page Down each
stepping its way (Q the "left" step, R raising), Shift with E the same,
AZERTY's and a Hebrew layout's characters on Q's key, the zoom keys and
0, and Ctrl, ⌘ and Alt with R, F, Q, Page Down, + and 0 left alone; the
arrows, plain, with Shift and with no `code`, moving as W, A, S and D
do; E turning about a moved point; the tilt to the floor by F; and plan
107's held-key tests with Q, F and R in place of the arrows (taps
exact, glides at their rates, Q while moving, the highest tilt's R).
`Tablet3D.test.tsx`: the description, the keys through the view, and
each turn button matching Q or E.

**Checked in Chromium** (headless, SwiftShader, a production build on
127.0.0.1:3495, the coordinator's CDP probes updated for these keys in
the session's `t109` folder): plan 107's held-key probe 36 of 36 (a tap
of each of W, A, S, D, the four arrows, E, Q, F, R, Page Down, Page Up,
+ and − exactly its step, eased over six frames; W held 1.00 s 0.417
of the view's width, E held 1.03 s 55.1°; R held at the highest tilt
ticking 72 times with no frame drawn; the full window closed with W
held; reduced motion); plan 106's pan probe 17 of 17, with the plain ↑
moving as W and R and F tilting a step and back (the probe now waits
400 ms after each key, as plan 107's run did, for the eased step to
land); plan 105's `zoom-moved` 14 of 14; plan 103's touch probe at 375
px light 20 of 20; plan 104's page probe 24 of 24. **Not checked:**
Gadi's feel, a real AZERTY or Hebrew keyboard, Firefox, Safari, Windows
and a Mac.

### After the review (30 November 2026)

A fresh review found no critical or high defect; these are fixed.

- **The number pad** with Num Lock off sends ↑ with the `code` Numpad8
  (and Page Up from Numpad9, Page Down from Numpad3), which the table by
  `code` missed, so the page scrolled. Where a key's `code` is not in
  `PLACES`, the arrows and Page Up and Page Down are now also read by
  `key`; the hold is still kept by `code`, so the key's own release lets
  it go. With Num Lock on it types digits, which are not ours. Tested:
  Numpad8 and Numpad2 move, Numpad9 and Numpad3 tilt, Numpad8 held
  glides and stops at its release, Numpad8 typing "8" is left alone.
- **The description names places, not letters,** since the keys are read
  by position: "The keys where W, A, S and D sit on an English keyboard,
  or the arrows, move across the tablet; those where Q and E sit turn the
  view, and R and F tilt it; + and − zoom. Press a key for one step, or
  hold it to keep going. 0 resets the view, and in full screen Esc leaves
  it." Hebrew: "המקשים שבמקום W, A, S ו־D במקלדת אנגלית, או החיצים, נעים
  על פני הלוח; אלה שבמקום Q ו־E מסובבים את המבט, ואלה שבמקום R ו־F מטים
  את המבט; ו־+ ו־− מקרבים ומרחיקים. …": Q and E turn the view, not the
  tablet, so "the view" rather than "it".
- **Known, not changed:** a screen reader in browse mode takes the
  letter keys for its own navigation before they reach the view, which
  is a `role="group"`; the arrows and the buttons still work there.
  Making the view `role="application"` would pass them through, and is a
  separate decision.
- `orbit.ts`'s header and a test's comment no longer mention Shift with
  the arrows. 2,597 counted lines (the number pad's table).

## Tried (30 November 2026)

Gadi tried the build in the browser pane: "Feels right".

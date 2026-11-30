# The keys of a board seen from above — 30 November 2026

Status: **signed off** by Gadi, 30 November 2026 (he chose this layout
from the options). Builds on plans 101, 105, 106 and 107 (the keys, the
buttons, panning and held keys). Built before plan 108 on
`gate/109-108`.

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

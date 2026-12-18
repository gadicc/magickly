# The 3D UX contract

What every 3D view on the site does, so that the next one feels the
same. The numbers live in code (`src/three/glide.ts`'s `HOLD` and
`STEP`, `orbit.ts`'s `PLACES` and `ZOOMS`); the reasons in plans 101
to 110.

## Mouse (plans 101, 103, 105, 106)

- Drag turns (and tilts) the camera about the scene; no inertia.
- Right-drag, Shift-drag or Ctrl-drag moves across the ground, the
  grabbed point staying under the cursor. The mouse's menu on the view
  is suppressed; after a right-drag the next menu is swallowed.
- Ctrl or ⌘ with the wheel, or a trackpad's pinch, zooms toward the
  point under the cursor. Inline, the plain wheel scrolls the page and
  a cover says "Use Ctrl and the wheel to zoom." (on a Mac "Use ⌘ and
  the wheel to zoom.", two messages); in the full window the plain
  wheel zooms. One wheel event changes magnification by at most about
  10.5% (a factor of exp(0.1) or its reciprocal). Small pixel deltas
  stay proportional. Keys and buttons keep their larger tap step.
- A click (no drag past 4 px) picks what is under it, through the
  page's highlights.

## Touch (plan 103)

- Inline, one finger scrolls the page and taps to pick; two fingers
  turn by the motion they share and pinch to zoom, as an embedded map.
  A one-finger scroll over the view shows the cover "Use two fingers to
  turn the tablet." for 1.5 s.
- In the full window one finger turns too; nothing is picked there.
- A page the reader has zoomed keeps two fingers for the page.

## Keys (plans 109, 110)

- By where the key sits (`code`): W A S D or the arrows move across the
  ground; Q and E turn the view (Q left, E right); R and Page Up raise
  the view (tilt up), F and Page Down lower it. Number-pad navigation
  keys are read by `key` where their `code` is not in `PLACES`.
- By the character typed (`key`): + or = zoom in, - or − zoom out, 0
  resets, "?" opens the keys dialog.
- Shift changes nothing; Ctrl, ⌘ and Alt with a key are the browser's;
  a key composing text is not ours.
- Tap = one step on release (a tenth of the view's width, 15°, ×1.25), eased over
  0.1 s unless the reader asks for reduced motion. Hold = glide from rest
  without a step after 0.15 s on keys or 0.3 s on buttons (half the view's width, 60° turn, 45° tilt, ×2 zoom a second),
  easing in and out. Holds are let go on the view's blur, the window's
  blur, a hidden page, a modifier going down, a menu, and the full
  window opening or closing (plan 107).

## Buttons (plans 105, 107)

Under the inline view (above the tablet in the full window): Reset,
Full screen (Close in the window), then zoom out, zoom in, turn
anticlockwise (↺), turn clockwise (↻). The turn pair stays in that
order in Hebrew. A tap steps, a hold glides as a key does, and the
click after a glide is swallowed. 24 px targets with a mouse, 44 px
under `pointer: coarse`. Keep all six controls on one line down to
320 px. Below 23rem of row width, Reset uses a recenter icon and
Full screen uses opposing diagonal arrows (Close uses an X). Keep the
translated names and titles, including on the disabled stand-in.

## Hints (plans 103, 106, 110)

One line under the view saying how to turn and zoom for the pointer
the reader has (and, with a mouse, how to move: Shift-drag or
right-drag; the touch hints don't mention moving), ending with "Keys: press ?" (a small button)
except where the only pointer is coarse. The mention is hidden by CSS;
the hint's own wording is still chosen in JavaScript
(`useViewHint`, `useMediaQuery("(pointer: coarse)")`), an exception to
AGENTS.md's "one page, arranged by CSS" that a new view should not copy
without asking.

## The keys dialog (plan 110)

"?" on the view, or the hint's button ("Show the keys (?)"), opens a
modal titled "Keys": the keyboard drawing (decorative, `aria-hidden`,
left to right in Hebrew), a table of key caps and plain words (the
text), the note on press and hold, Close. "?" again, Esc and Close
close it; focus returns to where it came from. The drawing and the
table are tested against `PLACES` and `ZOOMS`: change a key there and
both tests fail until the dialog says the same.

## The full window (plans 101, 104, 106, 110)

- Full screen opens MUI's full-screen `Dialog` (lazily loaded) and asks
  for the browser's full screen on its paper within the click; where
  that is refused (an iPhone) the dialog fills the window.
- It has its own history entry: Back, Close, Esc and the browser leaving
  its full screen all close it, going back once.
- The canvas moves into the window and back: one WebGL context.
- Anything modal over it must be portalled inside the window's paper
  (`container`): the body sits under the browser's full screen.
- Esc in a dialog over it closes that dialog alone; if the browser takes
  the Esc to leave its full screen, the window stays (plan 110, Gadi's
  choice: closing a help dialog must not lose the view).
- Focus goes into the window's view on open and back to Full screen on
  close.

## Screen readers

The view is a focusable `role="group"` with
`aria-roledescription="3D view"`, a name, and `aria-describedby` a
hidden text listing the keys ("…Press ? to see the keys."). The canvas
is `aria-hidden`. Full screen's wait for its code is said by a visually
hidden polite `role="status"` ("Opening the full screen…"); "Loading the
3D view…" in the box is a plain paragraph.

## Drawing and resetting

Frames are drawn only when something changes (`invalidate`) or moves
(`animate` ticks while a key, a button or an eased step goes on). Reset
and 0 land exactly on the home view. Turning keeps a zoomed-in point
in place.

## Language and layout

Every word is a whole Lingui message with its Hebrew
(`src/locales/he/messages.po`); key caps and the keyboard stay left to
right. Phone first: no sideways scroll from 320 px, the box's ratio
fits the scene (`view3dBox.ts`, `--tablet-ratio`), its height leaves
the button row on screen; on the pyramids page the view sticks beside
a 32rem text column from 1,200 px. Light and dark from the theme.

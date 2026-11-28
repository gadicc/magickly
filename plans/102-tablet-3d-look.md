# The 3D tablet's look — 28 November 2026

Status: **built** 28 November 2026 on `gate/102-tablet-look`, signed off
by Gadi the same day; what the build changed from the design is under
"As built" below. It builds on plan 101 (the
tablet in 3D, built and landed 27 November 2026) and changes only how the
tablet is lit, shaped and surfaced, not what it shows or how it is used.

## Why

Gadi, on 101 as built: it "fulfilled all our initial requirements" but
"still looks a bit too flat", and he asked for "a bit more visual wow"
from light, shading, shadows and perhaps texture.

## The spike (27–28 November 2026)

Branch `spike/101-look` (worktree `magickli-spike-look`, commits
`3d5258e2` and `775f2409`, never landed) made every setting a URL
parameter and rendered looks side by side at 375 and 1,440 px, in light
and dark, with 3× crops, on production builds under `.env.ci`'s
placeholders in headless Chromium (SwiftShader). What it found:

- **Light does most of the work.** 101 lights the tablet from 60° above,
  so every side gets nearly the same light. A key light at 34–38° from
  the front-left corner, with a faint fill from the back-right and less
  environment light, gives each pyramid a lit and a shaded side while
  the front sides, where most marks are read, stay lit.
- **Cast shadows do nothing here.** The sides slope at 37° (at a quarter
  square's height), so a light above about 33° casts nothing beyond
  each pyramid's own shaded side: with the key at 38° the shadow map
  changed no pixel. At 30° it touched about 1% of the picture, cost 30%
  more frame time and made the shaded sides too dark. 101's "no cast
  shadows" stands.
- **Tone mapping stays Neutral.** ACES and AgX both washed the paint out
  (red to salmon, yellow to mustard or cream).
- **Taller pyramids** (a quarter of the square, from a sixth) add relief;
  marks on the slopes stay readable.
- **A soft contact shadow** under the tablet seats it on the page in
  light; in dark it nearly vanishes, which is acceptable.
- **A plinth** turns the zero-thickness sheet into an object; it reads
  from low angles and costs nothing measurable.
- **The lower camera** (45°, from 55°) left an empty band above the
  tablet on a phone; the fit must re-centre.
- **White sides merge into the white top** (every pyramid of the Tablet
  of Union; Fire's numbered squares): lit alike, the edge disappears.
- **Grain** at D's first settings read as speckle; reworked (larger,
  softer, mostly in the shine, off the marks) it reads as a surface.

## What Gadi chose (28 November 2026)

From the second pass's sheets ("look E"):

| Setting | 101 as built | Chosen |
| --- | --- | --- |
| Key light | 60° up, azimuth −150, 2.4 | 34° up, azimuth −60 (front-left), 3.0 |
| Fill light | none | 30° up, azimuth 120 (back-right), 0.5 |
| Environment | 0.6 | 0.4 |
| Exposure | 1 | 1.05 |
| Home view | 55° | 45° |
| Pyramid height | 1/6 of a square | 1/4 |
| Contact shadow | none | opacity 0.35, spread 0.6 |
| Plinth | none | 0.3 of a square deep, top edges chamfered 0.06 |
| Grain | none | **G3**: 10 cycles a square, roughness ±0.45, normal 0.004, albedo ±0.035, round (no stretch); the peaks drawn are about 10% more (below) |
| Crease | none | **K2**: darkens a side by up to 8% over the 22% of its height nearest the top (8% of the displayed, sRGB-encoded value, about 17% of linear light) |
| Cast shadows | none | none |
| Tone mapping | Neutral | Neutral |

On the grain Gadi chose the strong soft one over the brushed: "I seem to
prefer the blotches to just downward strokes. It reminds me of some
coloured cardboard I use for printing certificates." On the crease, the
soft shaded crease over a drawn outline round the top ("I agree with
(2)"), at K2.

Unchanged from 101: the valleys at 0.35, no edge lines, the mark
outlines and rule C, the satin finish, one renderer, drawing only on
change.

## The design

Everything lives in the counted 3D code; nothing in the page or the flat
drawing changes.

1. **The look's constants** in one module (`src/three/look.ts` or the
   tablet's own, implementer's choice), as plain values with the table
   above as their comments' source. No URL parameters: the spike's
   `look=`, `g=`, `k=` and overrides do not ship.
2. **Lights** (`viewer.ts`): the key moves; a second directional light,
   the fill, fixed to the tablet group like the key, so turning the view
   never changes which faces are lit (101's rule).
3. **Height** (`pyramidGeometry.ts`): `PYRAMID_HEIGHT` to 1/4. Seen from
   straight above nothing moves (invariant 2), and the marks keep their
   width-to-height ratio on the longer slopes, which the geometry test
   already checks. The valley's darkening runs along the new height.
4. **Grain** (the material's `onBeforeCompile` patch): value noise in
   two octaves at 10 and 21.3 cycles a square (the spike's coarse octave
   and one 2.13 times finer; "3.7" here before the build was a slip), in the object's space so it
   does not swim as the view turns; carried in roughness, a little in
   albedo and the normal; masked off the mark sheet's ink and outline
   channels so marks stay crisp; faded by `fwidth` where a cycle nears a
   pixel, so the far rows never alias or shimmer. The flat top takes it
   too (it is card, like the sides).
5. **Crease** (the same patch): on each side, a darkening that rises
   with the square of the position up the side over its top 22%, to 8%
   at the edge, applied after tone mapping (Neutral clips white, so
   before it the crease vanished on white sides). As built it follows
   `colorspace_fragment` too, so the 8% is of the displayed, sRGB-encoded
   value, about 17% of linear light. It uses the attribute
   that already carries the valley's position up the side. Not on the
   flat top, the valleys or the plinth.
6. **Plinth** (`tabletObject.ts`): a slab under the squares, its top at
   the squares' base, 0.3 of a square deep, its top edges chamfered,
   flat-shaded, no bottom (the orbit never looks from below), in a
   ground colour of the theme (warm grey in light, slate in dark, from
   the existing theme colours where one fits). Picking ignores it: a
   click on the plinth chooses no square.
7. **Contact shadow**: a plane just under the plinth with a soft
   rectangular gradient computed once into a small texture (a
   `DataTexture`, as built: no canvas, so the test environment builds it
   too),
   depth-writing off. As built it is drawn with the transparent objects,
   after the plinth, which hides the part under it by depth.
8. **The fit** (`orbit.ts`): the spike's closed-form solve for the
   camera distance and a look-at point off the origin together, so the
   tablet's projected bounds are centred in the box on both axes. The
   bounds include the plinth and the taller pyramids. As built, the
   closed form gives the distance only; each axis's look-at offset is
   then found by halving, again for each view as it turns (see "As
   built"). *Reset* returns to it. The view is limited by width on a
   phone, so a band stays, split evenly above and below.

## Invariants

Plan 101's five stand unchanged. One more:

6. **Marks stay crisp.** Neither the grain nor the crease touches a
   mark's ink or outline pixels; the far rows do not shimmer while
   turning.

## Size ceiling

| Budget | 101's ceiling | New ceiling | Why |
| --- | --- | --- | --- |
| Lazy JS, gzip | ≤ 200 KB | ≤ 200 KB, unchanged | 172.4 KB now; the look adds a few hundred bytes |
| Production lines (counted as in 101) | ≤ 1,500 | ≤ 1,750 | 1,494 now; the spike's look E is about 130 lines with tuning code that will not ship. Gadi offered to relax the budget (27 November 2026); 250 leaves room for this pass and a margin, not for a further feature |

Measured as built (28 November 2026), after the review's fixes:
**1,704 lines** (non-blank, non-comment, by a script that counts main at
5963bd9b as 1,491, so +213), of which the new `look.ts` is 27,
`tabletObject.ts` grew from 209 to 356 and `orbit.ts` to 258; the lazy
JS is **174.1 KB gzip** in four chunks (`checkThreeBuild.mts` after
`pnpm build` under `.env.ci`'s placeholders), from 172.4 KB.

Measured by hand before landing, on a production build at 4× CPU
throttle (SwiftShader, as in 101): the spike measured E at about 20 ms a
frame on a 375 px phone against 17 for 101 as built, and about 60 ms at
1,440 px against 50. A frame is drawn only on input, so this is the cost
of a turn, not of idling. Gadi's checks on a GPU and his phone (101's
open items) now cover this look too.

As built, by the spike's method (the median of four runs of 25 renders
of the home view, each waited for by a one-pixel readback, at 4× CPU
throttle, Fire, light), the build and the spike measured one after the
other on the same machine: **20.3 ms** a frame at 375 px (canvas 686 ×
557; the spike 19.2) and **56.8 ms** at 1,440 px (canvas 1,267 × 1,029;
the spike 59.9). The two are the same within the runs' spread.

## Stages

One stage, on `gate/102-tablet-look`, by an Opus subagent:

1. constants, lights, height, plinth, contact shadow, the fit;
2. grain and crease in the shader patch;
3. tests (below), the ceiling counted, frames rendered at 375 and 1,440,
   light and dark, default and close, Fire and Union, compared with the
   spike's chosen sheets.

Then a fresh Opus review of the diff against this plan, a final Fable
review, the full gate, and landing.

## Tests

- **Geometry:** the height is 1/4; invariant 2 still holds; the side
  attribute the crease reads runs 0 at the foot to 1 at the top edge on
  every side.
- **Plinth:** its bounds (top at the squares' base, the given depth and
  chamfer), outward normals, and that `pickSquare` returns nothing on
  it.
- **The fit:** for the home view and a few others, every bound point
  projects inside the frustum, and the projected box is centred within
  a pixel on its free axis; *Reset* restores it.
- **Lights:** the key and fill are children of the tablet group, at the
  chosen directions.
- **The shader patch:** `tabletObject.test.ts` already checks that each
  anchor the patch uses appears exactly once in three's shader; it is
  extended to the new anchors (roughness, normal, and the one after
  tone mapping). The grain and crease uniforms are set from the
  constants. How they look is judged
  from the frames, not unit tested.

## As built (28 November 2026)

The look is the spike's look E with G3 and K2, ported without its URL
parameters, look switching, shadow-map code or capture hooks. Rendered
from production builds at 375 and 1,440 px, light and dark, Fire and
Union, default and close (the Union's crease view at azimuth 0.35,
elevation 0.55, zoom 0.6; Fire's at 20°, 30°, zoom 0.55), each frame
of the first build matched the spike's pixel for pixel (no pixel off by
more than 8 in any channel, mean difference 0.00) once the camera looked
at the point the spike's fit chose; the review's fixes below then moved
that point and masked the crease. What differs:

- **The fit centres the free axis.** The spike's closed form gives the
  least distance on each axis and, with it, a look-at offset that
  centres that axis only at its own distance. On the axis that does not
  limit the view (the height on a phone) the camera stands farther
  back, and there the same offset leaves equal slack in the scene's
  units but not on the screen, since the tablet's near and far edges lie
  at different depths: on a 343 px phone box the Fire tablet sat about
  11 px above centre (17 px at aspect 0.6). The build keeps the closed
  form for the distance and finds each axis's offset by halving (50
  steps over the bounds' 8 corners) until the farthest angles out on
  either side are equal; on the limiting axis that is the closed form's
  offset again. The band on a phone is now split evenly, as the plan
  asked, so the build's default and close frames sit a little lower
  than the spike's.
- **The point turned about lies on the ground** (the first review, 28
  November). Found as above, the offset along the screen's up put it
  below the tablet (y −0.87 for Fire at aspect 1.78), and zoomed in to
  0.25 at the lowest tilt, 12°, the camera fell to 0.08 above y = 0,
  under the tops at 0.25. The point is now slid along the line of
  sight onto y = 0 and the distance shortened by as much, which leaves
  the picture as it is.
- **Every view is centred, turned or tilted** (the final review, 28
  November). A point fixed at the home view's centre lies 0.75 to 1.73
  squares in front of the tablet's middle, so turning about it swung
  the tablet out of the frame: a quarter turn of Fire inline put 15% of
  it past the right edge, and a half turn in a 16:9 full window 38% past
  the bottom, with no pan to bring it back. The centring is now solved
  again for the view's own direction each time the camera moves (8
  corners by 50 halvings on two axes, about 55 µs a move unthrottled),
  and slid onto the ground as above. The point moves smoothly as
  the view turns (at most 0.005 squares a milliradian for Fire), so a
  drag shows no jump, and a half turn gives the home picture exactly.
  Rotating the home point about the tablet's vertical, the fallback,
  was not needed.
- **The distance is fitted for each elevation**, seen from home's side
  (the final review): fitted once, for the 45° home, which foreshortens
  the depth, the view straight down cropped Fire top and bottom (1.07 of
  the frame's half height inline, 1.38 at 16:9; main's 55° home reached
  1.04). Now turning at one elevation keeps the tablet's size, and
  tilting toward straight down backs the camera off just as far as the
  depth it uncovers needs; `zoom` is a share of that distance, and the
  floor and its zoom limit follow it. Home, *Reset* and a resize give
  the same picture as before, and a move still costs about 52 µs. The
  distance is fitted at home's azimuth only: home, its half turn and
  straight down reach 1.000 of the frame's half-size, a quarter turn at
  most 1.074 (Fire in a portrait box, 0.46, as on main) and the Union at
  2.1 1.20 (main 1.29). Turned towards a diagonal, the tablet's diagonal
  lies along a screen axis and crops more, as on main: the worst reach
  over every 5° of azimuth at six elevations (12° to 89.5°) is 1.470 for
  Fire at 0.46 (main 1.383), 1.361 for Fire at 1.231 and at 1.78 (main
  1.481), and 1.581 for the Union at 1.231 (main 1.443). A test pins
  them under 1.6.
- **Zooming in stops at the floor** (the final review): the floor below
  held the camera while `zoom` went on falling, so presses past it did
  nothing and the first presses back did nothing either. The wheel, the
  keys and both pinches now start from the zoom shown (the stored one
  or, where the floor holds the camera back, the floor's), so that
  after zooming in past the floor or tilting down to it the first move
  out moves the camera at once, and a wheel event that moves nothing
  changes nothing (the re-review, 28 November); they stop `zoom` where
  the floor binds; a tilt or
  `set` leaves it as it is.
- **The camera stays above the tops**, at twice their height at least:
  a small tablet in a wide box (the Union at aspect 2.2) zoomed to 0.25
  at 12° otherwise stood only 0.06 above its tops. Seen low, a close view
  stands back as far as that needs (`orbit.ts`'s `floor`, from the
  bounds' highest point); higher up the zoom is the reader's.
- **The near and far planes follow the distance**, set with each view:
  near at a twentieth of it, since a fixed twentieth of the fitted
  distance clipped nearby tops when zoomed in, and far at the distance
  plus twice the fitted one, since the scene lies within the fitted
  distance of the point looked at. Bounds of no size, which the app
  never gives, leave the camera as it is rather than filling it with
  NaN. A test turns the view right round at zoom 0.25
  and 12°, for a 12 by 13 tablet and the Union at five aspects, and
  checks the height and that nothing lies nearer than the near plane.
- **The orbit exposes its `target`**, the point looked at, re-centred
  for each view, so that the tests can check that it stays on the
  ground.
- **The crease is kept off the marks** too (the review): the spike's
  crease was not masked, and marks reach 89% of a side's height and
  their outlines further, so they took up to about 2% of it, against
  invariant 6. The mask is the grain's.
- **The contact shadow is not drawn first**: three draws transparent
  objects after opaque ones whatever their order, so the spike's
  `renderOrder` of −1 did nothing and is gone; the plinth hides the
  shadow under it by depth, and the shadow writes none. The shadow
  spreads 0.6 beyond the plinth, outside the bounds the camera is fitted
  to, so the box's edge crops it at the near corners (about 8% of its
  dark on Fire inline, 15% in a portrait full window). The spike did the
  same in the frames Gadi chose from; the bounds are left as they are.
- **The grain's peaks** are about 10% over the table's values: the two
  octaves (0.75 and 0.35 of noise between −0.5 and 0.5) reach ±0.55,
  doubled, so ±1.1 times the setting: roughness about ±0.50 and albedo
  about ±0.039 at the most, rarely reached by value noise. The code is
  the spike's, which is what Gadi chose from, so it is left as it is.
- **Tested besides:** the exposure (1.05), the environment (0.4) and
  the home view (45°), in `Tablet3D.test.tsx`.
- **The contact shadow's gradient is a `DataTexture`**, not a canvas.
- **The grain's second octave is at 21.3 cycles a square**, the spike's
  value; the design said 3.7 by mistake.
- **The exposure** is set on the renderer by `Tablet3D` from `look.ts`,
  so that the viewer stays free of the tablet's look; the lights stay in
  the tablet's object, fixed to it, as in 101.

Tests: the geometry's height and side attribute; the plinth's bounds,
chamfer, outward normals and that picking ignores it; the shadow's
plane, transparency, depth writing and gradient; both lights' parents,
directions and strengths; every anchor the patch uses (now also
`roughnessmap_fragment`, `normal_fragment_maps` and
`colorspace_fragment`) once in three's shader, the crease after
`tonemapping_fragment`, the grain masked off ink and outline, and its
uniforms from the constants; the fit at five home elevations and four
aspects, every corner in the frustum, centred within a pixel of a
2,000 px box on both axes, and *Reset* returning to it; every quarter
turn and the view from above, for Fire and the Union at aspects 0.46,
1.231 and 1.78, centred within 10⁻⁶ and within 1.08 of the frame, a
half turn equal to home; tilting from 12° to 89.5° a milliradian at a
time, at zoom 1 and 0.25, with no jump in the camera's place or
distance; the closest, lowest view above the tops and clipping nothing;
zooming in stopping at the floor with no dead zone, and zooming out by
key, pinch or wheel moving the camera at once after a tilt down to it;
every 5° of azimuth at six elevations within 1.6 of the frame; and
bounds of no size leaving no NaN. Two picking tests whose rays
were placed for a sixth's height were re-aimed for a quarter's.

Follow-ups, Gadi's to decide:

- **The box's ratio.** `tablet3DRatio`, set for 101's 55° home, leaves
  a band above and below the tablet at 45°. About 1.72 for a Watchtower
  and 2.11 for the Union would close it: the box shapes at which the
  fit, on the tablet's bounds with their margin and plinth, needs the
  same distance across as up (found by halving the aspect).
- **Fitting the worst azimuth at each elevation.** The fit is for
  home's side, so a diagonal view crops up to 1.47 (Fire, portrait) or
  1.58 (the Union) of the frame's half-size, as main did up to 1.48.
  Fitting each elevation's worst azimuth would keep every view whole,
  but would also shrink the home picture.

## Risks

- **Grain shimmer on a GPU.** SwiftShader renders deterministically; a
  phone's GPU and its derivative precision may differ. The `fwidth` fade
  is the guard; Gadi's phone check covers it.
- **The crease after tone mapping** depends on where three's fragment
  chunks put the tone-mapping step; the anchor test catches a moved
  chunk on a three upgrade.
- **The pivot moving off the origin.** It now moves with the view,
  on the ground, so the tablet stays centred as it turns; how that
  feels under a finger is for Gadi's phone check. Orbit's tests keep
  the drag and keyboard maths and the framing from every side.

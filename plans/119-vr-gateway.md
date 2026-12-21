# 119 · A front door for virtual reality

18 December 2026 · Implemented at `/vr` and `/he/vr`. The owner chose the
spatial carousel (3B with the 3E.2 Neophyte curtain) over the
[early directory sketches](119-vr-gateway-mockups.html).

Someone who has just put on a headset should be able to type
**magick.ly/vr**, pick a hall and know what to press. Someone following
the same link on a phone should be able to explore the hall there.

## Public destinations

The [gateway](https://magick.ly/vr) links to the [temple gallery](https://magick.ly/vr/temples)
with 14 public halls in six grades and [Enochian tablets](https://magick.ly/vr/enochian)
with all five fields. The [scrying guide](https://magick.ly/vr/enochian#scrying)
covers Air, Water and Fire. The editor can launch the viewer privately.
The hub keeps the two destinations and a headset note. The gallery and
individual halls share Earlier virtual temples. The tablet entrance
has the guide.

| Grade | Public hall pages, in the order of the [published presets](../src/render/contracts/gdHall.ts) |
| --- | --- |
| Neophyte 0=0 | [The hall](https://magick.ly/gd/halls/neophyte) |
| Zelator 1=10 | [Part 1](https://magick.ly/gd/halls/zelator-1), [part 2](https://magick.ly/gd/halls/zelator-2) |
| Theoricus 2=9 | [32nd path](https://magick.ly/gd/halls/theoricus-1), [in Yesod](https://magick.ly/gd/halls/theoricus-2) |
| Practicus 3=8 | [31st path](https://magick.ly/gd/halls/practicus-1), [30th path](https://magick.ly/gd/halls/practicus-2), [in Hod](https://magick.ly/gd/halls/practicus-3) |
| Philosophus 4=7 | [29th path](https://magick.ly/gd/halls/philosophus-1), [28th path](https://magick.ly/gd/halls/philosophus-2), [27th path](https://magick.ly/gd/halls/philosophus-3), [in Netzach](https://magick.ly/gd/halls/philosophus-4) |
| Portal | [Part 1](https://magick.ly/gd/halls/portal-1), [part 2](https://magick.ly/gd/halls/portal-2) |

- **Public halls.** [HallPreview](../src/app/gd/halls/HallPreview.tsx)
  starts with the diagram. **Explore in 3D** pushes `?3d=1` without a
  reload. Back restores the diagram. A [direct visit](https://magick.ly/gd/halls/neophyte?3d=1)
  can close in place. Both share the canonical hall page. On a headset
  **Enter VR** starts in the chosen hall. Elsewhere the outlined button
  leads to the headset instructions. The public catalogue is fetched from
  [a static route](../src/app/vr/halls.json/route.ts) only on requesting
  **Halls** from a direct visit. No editor data goes into this request.
  **Walk inside** is the separate on-screen choice. Both modes use the
  same room, with study and ceremonial lighting and three illustrative
  sizes. The [preset tests](../src/app/gd/halls/_three/presets.test.ts)
  check a clear start and access to the altars at each size.
- **[Hall Editor](https://magick.ly/gd/halls/editor).** The current valid
  layout uses the same preview. [scenePlan](../src/app/gd/halls/scenePlan.ts)
  needs 1–64 objects and either no door or one west door. Even then,
  [room](../src/app/gd/halls/_three/room.ts) needs a supported layout and
  free start for walking and VR. An incomplete overview can still be
  useful. Link only to the public tool. Never list drafts, shared hall
  fragments, members' halls or rituals.
- **In the headset.** [useGateway](../src/app/vr/useGateway.ts)
  requests a floor-relative session (`local-floor` required). Aim at
  clear floor and press the trigger to move to the ring. Flick the right stick
  to turn 30°. Ending the session restores the screen view. Entry,
  refusal and cleanup have [mock coverage](../src/app/vr/Launcher.test.tsx).
  [Plan 118](118-neophyte-hall-in-3d.md) still calls for a Quest 3
  walkthrough. These are study models with illustrative dimensions.

### What belongs elsewhere

| Related material | How to present it |
| --- | --- |
| [Eleven officer studies](https://magick.ly/gd/officers) and their individual pages, [Enochian pyramids](https://magick.ly/enochian/tablets/pyramids) and [tablet tool](https://magick.ly/enochian/tablets?pyramids=1&3d=1) | Optional links under **More to explore on screen**. These viewers have no headset entry. The tool requires pyramids for `3d=1`. |
| [Earlier virtual temples](https://magick.ly/gd/halls/neophyte#earlier-virtual-temples) | Point to the existing credits for Keep Silence and Omlette777. These are external projects. Keep their demos and sources there. |
| [Ritual playback and astral visualisations](118-neophyte-hall-in-3d.md#acceptance-and-next-passes) | Future work. Add a destination when it becomes usable. Describe an added mode on its existing destination. |

## The visit

[Launcher](../src/app/vr/Launcher.tsx) checks WebXR support. A deliberate
press requests one floor-relative session and loads the viewer. A headset
that can blend the scene over its camera feed can show the portals in the
room. We require alpha blending so the hall can fill the view on entry.
The virtual background has its own star field and floor. The same picker
works on screen, with native buttons for touch and keyboard. Floor plans
and the editor remain ordinary links even if the viewer cannot start.

Browse by part with a side portal, a stick flick, a swipe or the left
and right keys. Grade buttons and Page Up or Page Down go to the first
part of the adjacent grade. The order wraps, so Portal 2 and Zelator 1
flank Neophyte. Squeeze to centre the portals. Select the centre or
press Enter to visit. The veil closes over a scene change. Reduced motion
uses a fade and skips carousel travel. Press left Menu on Quest or squeeze
either grip in a hall (Menu or M on screen) for Halls, Resume, lighting, size and Exit. Esc closes the
menu, returns to the carousel or closes the viewer, one step at a time.

The concept was a composition study. [Plans](../src/app/vr/plans.ts)
come from the published presets, as do the altar objects, pillars and
stations. Only the **camera** is aligned with the altar in the Neophyte
window. The curtains avoid an extra pair of pillars.

On 20 December the owner chose Amber Light (study D). Preserve the
outline of each later hall while obscuring fine detail. Each doorway
loads one opaque 320 × 400 WebP from `/hall-art/amber/` when it comes
into view. Neophyte alone remains live. No other room is built or its
panels requested while browsing. The thirteen images total 129 KiB,
outside the service worker precache. A failed load leaves a dark pane.

After editing a hall or its panels, rebuild the data and use
`node --import tsx scripts/neophyte-stills/capture.mjs`. Check the
[framing](../scripts/neophyte-stills/amber.mjs) for obstructions and
add a camera for each new hall. The stills test checks inputs and files.
The original gateway measured 172.3 KiB gzipped and 1,272 lines.

The [poster](../public/pics/vr-gateway.webp) is a 1600 × 1000 WebP of
the actual initial canvas. Recapture it after changes to that view.

## Quest follow-up, 19 December 2026

The owner tried the original visit on Quest 3. These changes still need a
second hardware pass.

- In a hall the left stick moves relative to the horizontal direction of
  sight. The radial dead zone is 18%, then speed rises linearly to 1.5 m/s.
  Diagonals have the same limit. Right stick left and right turn 30° about
  the tracked head. The floor trigger still teleports. The gallery accepts
  either stick. Both headset entry points use the bindings in
  [visit.ts](../src/app/gd/halls/_three/visit.ts). Keep the hands stable
  if one controller drops out, so strafing never turns into a snap turn.
- In the gateway the left Menu button is index 7 in the
  [Touch Plus](https://github.com/immersive-web/webxr-input-profiles/blob/f4992299601614adbfefd398dc8e281556bb7444/packages/registry/profiles/meta/meta-quest-touch-plus.json)
  and [Touch v3](https://github.com/immersive-web/webxr-input-profiles/blob/f4992299601614adbfefd398dc8e281556bb7444/packages/registry/profiles/oculus/oculus-touch-v3.json)
  profiles. [WebXR can reserve buttons](https://www.w3.org/TR/webxr-gamepads-module-1/#ua-platform-reserved-buttons).
  Squeeze remains available. Only show a low Menu plaque if no recognised
  grip controller is present. The menu itself stays anchored once opened.
- The first version put two controls behind a cog. See the update below.
  They switch all supported tablets between flat and raised, and Enochian
  and Latin. This visit includes changes of hall and size. A new visit
  starts flat in Enochian. This applies to the gateway, direct hall and
  editor previews. It leaves the stored hall and its exports alone.
- [Regenerate the panels](../scripts/hall-panels/build.mts) with
  `node --import tsx scripts/hall-panels/build.mts`. The dedicated viewer
  supplies a single square of triangles at build time. The tablet drawing
  supplies the lettering and outward-facing marks. Each raised board adds
  one mesh. Only the requested variants load. Recheck the projected grid
  when changing TabletSvg's page transforms.
- With owner approval the hall ceiling moves from 171 to 173 KiB gzipped
  and from 2,300 to 2,688 counted lines. The hall now owns the brass
  buttons previously counted under the gateway. The measured gateway is
  172.6 KiB and 1,306 lines, within its existing 175 KiB limit. The
  dedicated tablet and officer limits stay unchanged.

### Theoricus artwork

The [1910 Isis-Urania board, reverse, museum no. 3906](https://museumofwitchcraftandmagic.co.uk/object/alpha-omega-tracing-board-diagram-5/)
places the Flaming Sword at the front of the altar for the second point.
Its kerubim and lettering go beyond the proposed plain lightning path.
[No. 3910](https://museumofwitchcraftandmagic.co.uk/object/alpha-omega-tracing-board-diagram-8/)
pairs the serpent and sword on a separate board. For our layout the front would face the
visitor approaching from the west. The inscription does not establish a
fastening method or a universal custom.

For the 2D study compare Regardie's [explanation, vol. I, p. 122](https://archive.org/details/IsraelRegardie-thegoldenDawn-vol1-1937/page/n113),
[plate, p. 123](https://archive.org/details/IsraelRegardie-thegoldenDawn-vol1-1937/page/n114),
[Theoricus lecture, vol. II](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n78)
and [Frater Zigmund's account](https://fraterzigmund.com/2024/01/17/the-serpent-on-the-tree-of-life/).

On 19 December, Codex compared the visible crossings in both drawings.
Both turn around Heh inside Vav. Read the serpent in front at Dalet
in 1937 and behind it in Zigmund. The connection above Tiferet is
inferred. The [original curves](../packages/magick-components/src/kabbalah/treeOverlays.tsx)
and [raster tests](../packages/magick-components/src/kabbalah/treeOverlays.test.tsx)
record the reading. On the main Tree the serpent and sword start off,
switch independently and travel with shared links and exports. The
serpent needs the Hermetic paths with Da’at hidden. Expand “Read the
turns from tail to head” for the sources and the two readings.

Theoricus, second point, fixes the 1937 serpent in ink with no switches.
The board sits farther east than the old title card to clear the altar.
The same drawing supplies the diagram, exports and 3D panel. The plain
lightning remains separate on the west side. The panel lookup adds
14 bytes over 173 KiB gzipped, so the approved hall limit adds 32 bytes.
The other limits stand.

## Quest follow-up, 20 December 2026

- The entered hall starts in ceremonial light on screen and in the
  headset. Keep an explicit lighting choice on transfer and between
  halls. The small live doorway shows a still moment in ceremonial light.

- **Choose a tablet** at [/vr/temples](https://magick.ly/vr/temples) opens Earth, Air,
  Water, Fire or Union on screen or in the headset. In a hall, select
  the small Sign of the Enterer at upper right. The two switches under
  the tablet stay visible. Entering goes straight to the walk in the
  chosen script, without an intermediate study screen.
  [Tablet space](../src/app/vr/_three/tabletSpace.ts) uses the same
  relief and lettering. Its 5.2 m bases and 1.6 m paths are our design.
  The threefold speed applies only here (4.5 m/s at full left stick).
  Walking follows the four slopes to the flat central third at 1.3 m.
  Tap or teleport onto the nearest visible face. Return to the same
  position in the hall. Flight remains a separate experiment.
- The Neophyte portal lens occupies the Hiereus's station. Omit him
  and his sword from the preview only so leaning cannot put the lens
  inside the mesh. The entered hall keeps every officer.
- The owner confirmed both grips work on Quest 3 but left Menu did
  nothing. Open **Controls** for the bindings or **Control debug** to
  sample a grip and then left Menu. The owner's Quest 3 reported
  `left · 12` on 20 December. The registry indicates 7. The viewer
  accepts either on left Touch Plus and Touch v3, latching them as
  one button. A fresh hardware pass should confirm the menu opens.
  The last four presses, profile, mapping, button count and visibility
  interruption are local. **Exit to report** shows the text beside a
  link to GitHub. The reader chooses what to copy and submit. A reserved
  button may never reach the page.
- In [the Theoricus source](../src/doc/2=9.pug), the altar at (8, 8)
  owns `item(kind="lightning", mount="front", y=1.54)`. The diagram
  and exports draw it at (8, 9.54). In 3D the same child uses the
  altar's dimensions for the centre of its west face and adds no floor
  obstacle. This rule only applies to an altar's lightning. The
  [1910 board](https://museumofwitchcraftandmagic.co.uk/object/alpha-omega-tracing-board-diagram-5/)
  supports the front mount. West, the size and the simplified ivory
  artwork are our interpretation. See the [preset](../packages/magick-components/src/gd/hall/presets/theoricus.ts).
- Ceremonial light animates flames, incense and banner cloth. Up to
  three local lights modulate soft contact shadows. These are approximate
  to avoid six shadow passes per point light. Study light and reduced
  motion keep things still. Test frame rate, readability of the enlarged
  squares, controller labels and returning to the same place on Quest 3.
  This pass has browser and simulation coverage only.
- Owner-approved production measurements are 177,637 gzipped bytes
  and 2,783 lines for the hall and 180,607 bytes and 1,960 lines for
  the gateway. The ceilings round up to 173.5 and 176.5 KiB respectively.
  The shared tablet and officer limits are unchanged.

### Pillar lamps

Codex checked the grade rituals in the archive's OCR of Regardie II
(1938), comparing the relevant passages with the earlier *Equinox*
I.2 (1909) and the Z commentary on 20 December 2026. The OCR is
unreliable for diagram lettering. The [1909 article](https://www.100thmonkeypress.com/biblio/acrowley/downloads/equinox%201_%202/solomon_2/solomon_2.pdf#page=28)
also supplied a second reading of the labels in diagrams 11, 15 and 23.

- **Neophyte.** [II, p. 34](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n26) describes veiled light.
  [III, p. 86](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n78)
  describes scarlet tetrahedral capitals and lights on the pillars.
  The same passage gives the two points, east on white and west on
  black. The first mesh was centred but overhung the rim by 30 mm and
  penetrated it by 12.5 mm. We now set the base on the upper ring,
  with each vertex 10 mm inside the edge. These are model dimensions.
  Neither source specifies the lamp fitting. The 2D plan already draws the
  light inside the triangle (`glow=true`). We interpret this as a
  glowing shade with no exposed flame. The first animation mistakenly
  put a bare flame above it.
- **Zelator, both parts.** [II, p. 57](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n51) and the 1909
  [first arrangement](https://archive.org/details/crowley-equinox_202110/The%20Equinox%20Vol.%201%2C%20No.%202/page/n263) and [second arrangement and text](https://archive.org/details/crowley-equinox_202110/The%20Equinox%20Vol.%201%2C%20No.%202/page/n265)
  support uncovered lights. Keep the scarlet capital as a support.
- **Theoricus.** The [Yesod diagram, no. 23](https://archive.org/details/crowley-equinox_202110/The%20Equinox%20Vol.%201%2C%20No.%202/page/n270) marks the
  lights unshaded. [II, p. 85](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n79) mentions burning lamps.
  We extend that treatment to the [32nd path](https://archive.org/details/crowley-equinox_202110/The%20Equinox%20Vol.%201%2C%20No.%202/page/n268).
- **Practicus and Philosophus.** We found no instruction to put the
  shades back. Retaining open lights is a modelling choice for all
  seven plans. See the [Practicus arrangement](https://archive.org/details/crowley-equinox_202110/The%20Equinox%20Vol.%201%2C%20No.%202/page/n275) and
  [Philosophus arrangement](https://archive.org/details/crowley-equinox_202110/The%20Equinox%20Vol.%201%2C%20No.%202/page/n283). Distinguish altar lights
  [II, p. 117](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n111) and officers' lamps [p. 137](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n131).
- **Portal, both parts.** At the opening [II, p. 157](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n150)
  distinguishes the lights behind the veil from the officers' shaded
  candles. [P. 163](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n156) veils the elemental lamps. The
  [uncovering on p. 173](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n166) also concerns the elements.
  Our pillars stand behind the veil. Their uncovered lamps are an
  inference. Changes of lighting during the ceremony belong to playback.

### First scrying study · 20 December 2026

Open **Choose a tablet → Fire tablet → Scry x** on screen or in WebXR.
Use the grip menu in the Fire landscape, whether reached through the
gallery or the Sign of the Enterer in a hall. Select **Rise through
the apex** on the gold chevrons or in the menu. **Return inside** reverses
the crossing. **Return to tablet** (also Esc on screen) restores the position in Fire.
The saved hall position survives both crossings. No headset motion is
required. Reduced motion freezes the light, motes and waves. A future
overhead view could let a visitor control their height.

The [scene](../src/app/vr/_three/vision.ts) depicts one account, selected
for the white ray and sunrise. The sea alludes to the later underwater
passage. The mountains, gilding, proportions, platform and sequence of
views are our design. It stops before depicting figures or encounters.
The [data check](../src/app/vr/_three/gateway.test.ts) reads the Golden
Dawn Fire grid at row 5, column 12 (counting from one). Facing the top
of the tablet, the colours clockwise are Water, Water, Earth and Fire.
The marks follow the site's pyramid renderer. No rules or source
images ship with the scene.

[Regardie IV, p. 311](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol4-1940/page/n303) relates the faces to the sphinx and
presiding figure. [P. 312](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol4-1940/page/n304) particularly concerns the sixteen
servient squares of each lesser angle. It describes both enclosure within
the pyramid and a surrounding elemental environment. [P. 313](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol4-1940/page/n305)
continues the encounter. Compare the reports on [pp. 318–319](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol4-1940/page/n310)
with [Flying Roll XXXIII](https://goldendawnancientmysteryschool.com/flying-roll-xxxiii-visions-squares-upon-enochian-tablets/),
especially x in Water of Fire. These accounts overlap and describe
personal experiences. They do not prescribe one landscape for every
square. Treat this first study as pending human review. Leave Union and
other classes out until their treatment is established.

## Keep the gateway complete

In the same change as any new, renamed or retired headset experience,
update this inventory, [the launcher](../src/app/vr/Launcher.tsx), the
spatial picker and their tests. For a new hall update
[GD_HALLS](../src/render/contracts/gdHall.ts) in publication order.
Check all three sizes for a free start and include the grade's translated
label. For a new family use its public catalogue. Add a category chooser
when there is a second family to choose from. Record a stable URL, entry
action, requirements, screen alternative and actual hardware checks.
Keep private layouts and screen-only studies out of the catalogue.

The home tile, drawer, footer, halls index and search lead to `/vr`.
Keep the Hebrew edition and metadata in sync. Localized SEO stays off.
The gateway grew from 180,607 to 183,420 bytes gzipped with the Quest
menu and first study. Its separate limit is 179.25 KiB, counting all
shared chunks like the officer study. The other limits stand. Inspect
`scripts/three-probes/count-lines.mjs` for the separate gateway count.

## Hall sharing cards · 20 December 2026

The owner saw the floor plan when sharing a Neophyte 3D link in
WhatsApp. The server advertised both a 3D card and the diagram. Both
returned 200 when checked with a WhatsApp user agent. We cannot infer
the client's cache state from the screenshot.

Advertise just one image. Every plain hall uses its floor plan. The
original exception for Neophyte reused its 3D still even on the plain
link. Removing that exception fixes the paired previews independently
of any cache. A
[query rewrite](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites)
for `?3d=1` selects a second static rendering of that page with its own
`og:url`, title and 1200 × 630 card. Keep one canonical, one sitemap
entry and the diagram's structured data. Direct requests to the
internal `/3d` route redirect to the public query link. The editor and
the files it exports are separate.

The [capture script](../scripts/neophyte-stills/capture.mjs) renders
the 14 ceremonial stills in `assets/hall-cards` alongside the amber
previews. Only the sharing cards use the clear images. After changing
the scene or cameras, run `pnpm data:build` and
`node --import tsx scripts/neophyte-stills/capture.mjs`.

## Air of Water and movement through the apex · 20 December 2026

The Water tablet opens first at the direct tablet entrance. Distinguish
three kinds of material in a study.

1. **Reported experience.** The A account in
   [Flying Roll XXXIII](https://goldendawnancientmysteryschool.com/flying-roll-xxxiii-visions-squares-upon-enochian-tablets/)
   describes a fall of water and rising rainbow spray. As with x above,
   this is a personal account. See the method and comparison texts above.
2. **Derived details.** The project's Golden Dawn grid places this A at
   row 5, column 4. The [test](../src/app/vr/_three/gateway.test.ts)
   checks the four faces against the site's pyramid renderer. The room
   interprets the sides as walls, reversing the view from outside.
3. **Our design.** The cirque, colours of the sky, gilded floor and
   movement between views are artistic decisions. Keep further squares
   unmarked until their treatment and sources are recorded.

Each field loads one [face dictionary](../scripts/hall-panels/fields.ts)
and one mark sheet for the selected script. The shared shader omits the
close study's paper grain and bump here. The paths and unpainted relief
remain usable while the sheet and dictionary load. A distant visitor can
aim at the glint to teleport onto the summit. Within 2.4 m horizontally,
select the inner 0.72 m of the ring to descend. The menu also offers
direct access. Selecting the floor chevrons changes sides of the apex.
Standing on the letter does nothing. Return to tablet floats back to the
saved position and heading. The 2.6 s transition moves the scene around
the tracked head. Reduced motion uses a short fade.

The banner narrows its swing beside the pole. Ribs on the three edges
make the shade's orientation visible from the front. They are a drawing
aid. [Plan 118](118-neophyte-hall-in-3d.md) records which pillar scenes
were checked and what still needs verification.

Measured with the production Webpack build, the gateway is 188,204 bytes
gzipped and the hall 177,756 bytes. Round up to the next quarter KiB
for the approved limits of 184 and 173.75 KiB respectively. The hall
now counts 2,793 lines. Dedicated tablet and officer limits are unchanged.

## Water of Air · 21 December 2026

- **Reported.** Compare [Flying Roll XXXIII, final C account](https://goldendawnancientmysteryschool.com/flying-roll-xxxiii-visions-squares-upon-enochian-tablets/)
  and [Regardie, The Golden Dawn, The Enochian System, p. 667, §3](https://s3.us-west-1.wasabisys.com/luminist/EB/R/Regardie%20-%20The%20Complete%20Golden%20Dawn.pdf#page=684).
  Both identify CPao and associate the square with wind and storm clouds,
  followed by the sun seen through clouds. These are witnesses to the
  same report. They do not independently establish an experience.
- **Derived.** Codex checked the Golden Dawn Air grid. Row 4 in its
  watery lesser angle reads P a c o C across columns 8–12. Skip the
  cross in column 10 and read from the last letter around to the
  beginning for C P a o. The target is row 4, column 12. The
  [test](../src/app/vr/_three/gateway.test.ts) checks Water, the 1222
  figure, Qoph and Pisces clockwise from the top against the renderer.
- **Our interpretation.** A platform emerges among drifting clouds. We
  leave the figures and encounters to the text. There is no lightning
  flash or automatic camera turn. The sky uses one animated shell over
  the background, with a small noise texture computed once on entry.

A short plain fade masks the instant of swapping scenes on ascent and
descent. Keep the temple curtains for hall changes. Reduced motion keeps
the fade alone. The wall marks now use the tablet renderer's outlined
art at 480 pixels per cell. Each chamber loads just its strip of four
and its chosen letter. The existing 380 motes use a star-shaped point
shader with independent phases.

Enable sound starts a local Web Audio graph in the current study only.
Filtered noise produces wind in C, falls in A and surf in x. The
chamber damps the sound. Hiding the page or losing XR focus silences
it, and leaving the study closes the audio context. No recording or
external audio files are used.

The 21 December Webpack build measured 190,240 bytes gzipped for the
gateway. Its approved ceiling rounds up to 186 KiB. The hall, tablet
and officer limits remain unchanged.

## Earth of Earth · 21 December 2026

- **Source boundary.** Codex compared the seven accounts in the
  [Flying Roll XXXIII transcription](https://goldendawnancientmysteryschool.com/flying-roll-xxxiii-visions-squares-upon-enochian-tablets/)
  with [the second transcription, Roll XXXIII](https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Flying_Rolls.html).
  Neither gives a vision on the Earth tablet. The earthy lesser angle
  of Air belongs to the Air tablet. For the method see Regardie IV,
  [p. 295](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol4-1940/page/n287)
  and [p. 312](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol4-1940/page/n304).
- **Derived.** The Golden Dawn Earth grid ends in `a x t i r V a s t r i m`.
  Take the first lowercase a, row 13, column 1. The
  [test](../src/app/vr/_three/gateway.test.ts) compares the four Earth
  faces to the dedicated tablet renderer. Clockwise from the top they
  carry Earth, [Caput Draconis (2111)](../packages/magick-data/src/geomancy/tetragrams.json5),
  Tav and Saturn. Use `earth-a` for the generated masks so the files
  stay distinct from Water's uppercase A on case-insensitive systems.
- **Original interpretation.** Codex drew the basalt terraces, crystal
  clusters and ringed sky for this square. Saturn takes its cue from
  the fourth face. The [cavern](../src/app/vr/_three/earth.ts) batches
  the stone and crystals into one opaque draw. The crystal light varies
  in the vertex shader. The sky uses the existing sphere. The optional
  sound mixes a low rumble with synthesized drops and decaying echoes.

A desktop WebGL capture looking out from the platform counted 10 draws,
18,934 triangles and 380 points. Check frame timing and speaker levels
on Quest 3. The production Webpack build measured 191,736 bytes gzipped
for the gateway, up 1,496 bytes. The owner approved the measured gateway
increase alone. Round up to 187.25 KiB and retain all other limits.

## Verification

- [Launcher tests](../src/app/vr/Launcher.test.tsx) cover the directory,
  permissions, cancellation, retry, disposal and failure to load.
  [Gateway tests](../src/app/vr/_three/gateway.test.ts) cover order,
  matching plans, seated tracking, snap turns, reset and input cleanup.
- Run [the browser probe](../scripts/three-probes/gateway.mjs) via
  `node scripts/three-probes/run.mjs --only gateway`. It visits two halls
  in one canvas and checks panel loading and focus. Check both editions
  at 320, 375, 768 and 1,440 px in both themes.
- Still to do on hardware: repeat plan 118's Quest 3 walkthrough. Check
  both eyes while leaning, the veil, readability, recentering seated and
  standing, controller aim close to walls, locomotion and frame rate.
  Try passthrough, return from two halls, system exit, and a fresh visit.
  Check a custom layout separately through the editor. Also try a real
  phone, a screen reader and other browsers.

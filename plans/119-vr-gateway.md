# 119 · A front door for virtual reality

18 December 2026 · Proposed. The inventory describes local `main` at
`3f8a8ce9`. The gateway and links to it have yet to be built.

Someone who has just put on a headset should be able to type
**magick.ly/vr**, pick a hall and know what to press. Someone following
the same link on a phone should be able to explore the hall there.

## What can I visit today?

One WebXR viewer serves **14 public halls in six grades** and the
**Hall Editor**. The [hall index](https://magick.ly/gd/halls) lists
floor plans. Only the Neophyte [lead](../src/seo/hallLeads.ts) and
[metadata](../src/seo/halls.ts) call out VR. For the other halls a reader
has to try **Explore in 3D** to discover **Enter VR**.

| Grade | Public hall pages, in the order of the [published presets](../src/render/contracts/gdHall.ts) |
| --- | --- |
| Neophyte 0=0 | [The hall](https://magick.ly/gd/halls/neophyte) |
| Zelator 1=10 | [Part 1](https://magick.ly/gd/halls/zelator-1), [part 2](https://magick.ly/gd/halls/zelator-2) |
| Theoricus 2=9 | [32nd path](https://magick.ly/gd/halls/theoricus-1), [in Yesod](https://magick.ly/gd/halls/theoricus-2) |
| Practicus 3=8 | [31st path](https://magick.ly/gd/halls/practicus-1), [30th path](https://magick.ly/gd/halls/practicus-2), [in Hod](https://magick.ly/gd/halls/practicus-3) |
| Philosophus 4=7 | [29th path](https://magick.ly/gd/halls/philosophus-1), [28th path](https://magick.ly/gd/halls/philosophus-2), [27th path](https://magick.ly/gd/halls/philosophus-3), [in Netzach](https://magick.ly/gd/halls/philosophus-4) |
| Portal | [Part 1](https://magick.ly/gd/halls/portal-1), [part 2](https://magick.ly/gd/halls/portal-2) |

- **Public halls.** [HallPreview](../src/app/gd/halls/HallPreview.tsx)
  starts with the diagram. **Explore in 3D** loads the WebGL 2 overview.
  [Hall3D](../src/app/gd/halls/_three/Hall3D.tsx) offers **Enter VR**
  when the browser reports `immersive-vr` support and the room is walkable.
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
- **In the headset.** [visit.ts](../src/app/gd/halls/_three/visit.ts)
  requests a floor-relative session (`local-floor` required). Aim at
  clear floor and press the trigger to move to the ring. Flick the stick
  to turn 30°. Ending the session restores the screen view. Entry,
  refusal and cleanup have [mock coverage](../src/app/gd/halls/_three/visit.test.ts).
  [Plan 118](118-neophyte-hall-in-3d.md) still calls for a Quest 3
  walkthrough. These are study models with illustrative dimensions.

### What belongs elsewhere

| Related material | How to present it |
| --- | --- |
| [Eleven officer studies](https://magick.ly/gd/officers) and their individual pages, [Enochian pyramids](https://magick.ly/enochian/tablets/pyramids) and [tablet tool](https://magick.ly/enochian/tablets?pyramids=1&3d=1) | Optional links under **More to explore on screen**. These viewers have no headset entry. The tool requires pyramids for `3d=1`. |
| [Earlier virtual temples](https://magick.ly/gd/halls/neophyte#earlier-virtual-temples) | Point to the existing credits for Keep Silence and Omlette777. These are external projects. Keep their demos and sources there. |
| [Tablets in their quarters](101-tablet-in-3d.md#for-webxr-later-fixed-now-not-built), [ritual playback and astral visualisations](118-neophyte-hall-in-3d.md#acceptance-and-next-passes) | Future work. Add a destination when it becomes usable. Describe an added mode on its existing destination. |

## The first screen

[Compare two phone layouts at 375 px](119-vr-gateway-mockups.html).
Open the HTML in a browser from this checkout. It shows the
beginning of the list through Theoricus in the system theme. Both
examples use the site's [east-facing still](../src/app/gd/officers/stills.ts).
The links point to existing hall URLs.

**Recommend A, first visit.** The view between the pillars gives a
newcomer a sense of where they will stand. **Open Neophyte Hall** is
the first link. B gives a returning visitor quicker access to the other
grades at the cost of a much smaller view. Choose the treatment with
the owner before implementation.

1. Lead with **Virtual reality** and say that the halls also work on
   screen. Beside the first link give the two steps in the actual words
   of the controls. Keep those steps visible. Put the trigger, turn,
   exit and troubleshooting instructions in **Using a headset**.
2. List the other thirteen halls by grade, with parts and places.
   Use one generous link per destination. Include the grade in the
   accessible name so that a list of links makes sense on its own.
   Follow with **Design your own hall** and explain the clear-start
   condition before linking to the editor.
3. On a wide screen put the still and first action beside the guide,
   then let whole grade groups flow into columns. Keep one reading
   order, 32rem prose, logical CSS, 16 px phone gutters, visible keyboard
   focus and at least 44 px targets on touch. No moving preview.
4. The gateway always works as a directory. Opening a hall should land
   at its **Explore in 3D** control. Add a stable `#explore` target to
   the public hall figure with room for the app bar and a focusable
   arrival point. The mockups use plain URLs until that target exists.
   Leave the diagram and station descriptions available. Keep the editor
   URL bare because it uses fragments for layouts.
5. Only a deliberate **Enter VR** press in the loaded viewer requests
   a session. No capability probe or permission request on the gateway.
   Explain the HTTPS headset browser requirement before the visit.
   If the button is absent, offer **Walk inside** where available.
   On denial, keep the existing retry and screen controls. If the
   preview fails, keep the floor plan and text. Avoid claims about
   particular headsets until tested.

## How people find it

- Add **Virtual reality** to [Home tiles](../src/app/HomeTiles.tsx),
  the drawer via [pathnames](../src/app/pathnames.ts) and the footer's
  [site links](../src/app/SiteFooter.tsx). Link from the halls index
  and beside the public preview with a short **VR guide and all halls**
  link. Keep the existing floor-plan index and hall canonicals.
- Build a static page at `src/app/(public)/vr/page.tsx`. Register
  `/vr` in [PUBLIC_PAGES](../src/seo/pages.ts) and
  [route placement](../src/i18n/routePlacement.ts). Check the sitemap,
  breadcrumbs and social card. Make the guide searchable as literal
  JSX children. Check **VR**, **virtual reality**, **WebXR** and
  **temple walkthrough** in [site search](../src/search/catalogue.ts).
  Refresh affected embeddings under the repository's publishing rules.
- Use one presentation for English and Hebrew, including the guide,
  metadata and image alternatives. Follow [the edition rules](../src/i18n/README.md)
  and the Lingui context workflow. Register `/he/vr` only when translated.
  Label English-only destinations in Hebrew and use their existing
  English URLs. Keep localized SEO off.

## Keep the directory complete

Build the directory on the server from [hallGroups, hallCardLabel and
hallPath](../src/seo/halls.ts). Split out Neophyte by slug once. Derive
the total. Keep the editor separate. Like [HallIndex](../src/app/gd/halls/HallIndex.tsx),
disable prefetch on hall links so scrolling does not fetch a full set
of hall images. Reuse the still with reserved dimensions. Leave three.js,
scene plans, panels and XR code out of the gateway client.

**In the same change as any new, renamed or retired VR experience,**
update the inventory here until the page ships, then update the page's
source data, guidance and tests. For another family of scenes, use its
public catalogue as the halls do. Record a stable URL, entry action,
requirements, on-screen alternative and what was tested on hardware.
Keep private work out. A screen-only viewer does not qualify.

### Checks for implementation

- Compare the rendered VR destinations against `GD_HALLS` by URL, each
  once, plus one editor link. Check unique accessible names and that
  each fragment exists. Account explicitly for any future non-walkable
  preset. Exercise the same comparison for each added family.
- Extend the [hall probe](../scripts/three-probes/hall.mjs) to go from
  the gateway to a hall, open the preview, return and choose another.
  Verify no 3D downloads before activation. Cover absent and rejected
  XR support, permission denial, retry, exit and WebGL failure.
- Check 320, 375, 768 and 1,440 px, both themes and directions,
  keyboard, screen reader, touch and reduced motion. Check search,
  translated links, the build's lazy chunk and precache checks and
  both gates. On Quest 3 repeat plan 118's checks from the gateway,
  including a second hall and a custom layout. Record hardware results
  separately from browser and mocked tests.

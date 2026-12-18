# 119 · A front door for virtual reality

18 December 2026 · Implemented at `/vr` and `/he/vr`. The owner chose the
spatial carousel (3B with the 3E.2 Neophyte curtain) over the
[early directory sketches](119-vr-gateway-mockups.html).

Someone who has just put on a headset should be able to type
**magick.ly/vr**, pick a hall and know what to press. Someone following
the same link on a phone should be able to explore the hall there.

## Inventory before the gateway (local main at 3f8a8ce9)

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
uses a fade and skips carousel travel. Squeeze or choose Menu in a hall
(M on screen) for Halls, Resume, lighting, size and Exit. Esc closes the
menu, returns to the carousel or closes the viewer, one step at a time.

The concept was a composition study. [Plans](../src/app/vr/plans.ts)
come from the published presets, as do the altar objects, pillars and
stations. Only the **camera** is aligned with the altar in the Neophyte
window. The curtains avoid an extra pair of pillars. Other portals show
painted shadows and a suggestion of light. Their layouts are public
data, but no furnishing or panel request for them happens while browsing.
The [poster](../public/pics/vr-gateway.webp) is a 1600 × 1000 WebP of
the actual initial canvas. Recapture it after changes to that view.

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
The gateway has its own provisional 175 KiB gzipped limit, counting all
shared chunks like the officer study. The other limits stand. Inspect
`scripts/three-probes/count-lines.mjs` for the separate gateway count.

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

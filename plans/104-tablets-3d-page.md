# The Enochian pyramids' own page — 29 November 2026

Status: **built** on `gate/104-pyramids-page`, 29 November 2026, its
stills captured once the machine's inotify instances were freed (see "As
built" at the end); **signed off** by Gadi the same day ("Signed off,
build both", after plan 105). His choices are near the end. A fresh
review the same day reshaped the draft; its changes are marked
"(review)". Builds on plans 100 (the tablets' own pages and images), 101
(the tablet in 3D), 102 (its look), 103 (two-finger touch) and **105**
(closer zoom, the box's ratio, the buttons, the wide-window fit), and is
built after 105 lands. The number was free on every branch when drafted.

## Why

Gadi, 28–29 November 2026: the 3D model of the Enochian tablets as the
Golden Dawn's truncated pyramids is, as far as we know, the only one on
the web, but it exists only as a state of the tool
(`/enochian/tablets?tablet=fire&pyramids=1&3d=1`). Search engines index
the hub, whose server HTML is the flat Earth tablet, and most do not run
WebGL, so they never see it; a shared link previews the hub's card. He
wants a page that can rank for "enochian pyramids", "golden dawn
truncated pyramids" and "interactive 3D model of the enochian tablets",
and that is worth linking to.

The site's search state (memory note, 9 November): very little traffic,
thin hubs, the angel pages the one cluster that ranks. A page with a
unique tool and real explanatory text, linked from the hub and the five
tablets' pages, is the kind of page that has done best here.

## Mock-ups

Static mock-ups at real sizes, light and dark, with live captures of the
production 3D view (Fire, the home view, at today's 1.23 ratio) standing
in for the view; prose drafted from the site's own text. In the
session's scratch folder (`…/scratchpad/page104/`), not the repository:

- `sheet-A-1440.png`: option A at 1,440 px, light and dark.
- `sheet-B-1440.png`: option B at 1,440 px, light and dark (chosen).
- `sheet-phones.png`: 375 px light and dark, 320 px, and 768 px.
- `sheet-opening-view.png`: the home view against a turned one.

The mock-ups predate the review: in B as built only the view and its
button row stick, and the picker and key move to the top of the column
(point 13).

## The design

1. **Its own route: `/enochian/tablets/pyramids`.** Inside the tablets'
   section, beside the five tablets' pages, so the breadcrumbs read
   Enochian › Enochian Tablets › Enochian Pyramids in 3D and the title
   menu lists it with them. (`/enochian/pyramids` leaves the section;
   `/enochian/tablets/3d` names the medium, not the thing searched for.)
2. **Title, description and h1.**
   - Title: "Enochian Pyramids: Golden Dawn Tablets in 3D" (56 of 60
     characters with " | Magick.ly").
   - Description: "An interactive 3D model of the Enochian tablets as
     the Golden Dawn's truncated pyramids, with what each side's element,
     sign, planet and letter means." (150, within 110–160).
   - The app bar's label, which is the page's h1 and its breadcrumb:
     "Enochian Pyramids in 3D" (review: "Enochian" in the h1). At 320 px
     the bar ellipsises it, as it does other long labels.
3. **A lighter page, not the tool.** It reuses `Tablet3DLoader`,
   `PyramidKey` and `<Cite>`, and not `tablets.tsx` (1,404 lines: the
   tool's state, tabs and export). The server builds the five tablets'
   `tabletView(id, "gd")` and passes them as props, so the client holds
   no tablet data module (review). A small client component,
   `PyramidsView`, holds the picker, the poster and the chosen square's
   line. The words for a chosen square (`squareInWords`,
   `regionInWords`) are imported on the first tap, not on load (review).
   Everything deeper stays in the tool's Squares tab, which the page
   links to.
4. **It opens in 3D, the still first.**
   - The box is mounted and sized at once; the **poster** (point 7) lies
     over it, absolutely placed, `object-fit: contain`, a real `<img>` in
     the server HTML with descriptive alt text.
   - The 3D import starts after the page's `load` event, on idle
     (`requestIdleCallback` with a two-second timeout), so the poster is
     the largest paint and three.js (lazy, never in the first load or
     the precache) does not compete with it (review).
   - `Tablet3D` gains an `onDrawn` prop, fired when `viewer.frames` has
     grown after the tablet was added to the scene; today's `setDrawn`
     fires after `invalidate()`, before that frame is drawn (review).
     `data-drawn` on the view's wrapper is set by the same event, for
     the capture (point 7).
   - On `onDrawn` the poster is **removed**, not hidden. This is not the
     duplicate render layout rule 4 forbids: the poster is a placeholder
     for a view not yet drawn, the server HTML holds only the poster,
     and after the first frame only the view exists. The canvas is
     `aria-hidden` and the view's wrapper carries the label, so a screen
     reader meets one picture before and one after.
   - With `Save-Data` the poster stays and a *Turn it in 3D* button
     loads the view. Without WebGL, or if loading fails, the poster
     stays with the line the tool already shows, and a link to the flat
     pyramids drawing on the tablet's page.
   - Opening this page counts as asking for 3D, which amends plan 101's
     invariant 3 for this route only.
5. **Fire, with a picker of all five.** A segmented picker (Earth, Air,
   Water, Fire, Union), 44 px on touch. Choosing writes `?tablet=` with
   `replaceState`; Fire, the default, writes no parameter, so the URL
   stays bare (review). The query is read on the client only, so the
   page is one prerendered file (Daily limits: no fresh server render
   for any query); every variant's canonical is the bare path. The
   version is always the Golden Dawn's (`gd`): Dee's and Raphael's
   tables carry no elements. On a link to another tablet, the poster
   switches to that tablet's still before the first frame (point 7);
   the server HTML has Fire's.
6. **The view as on the tool, and a named square.** Reset, Full screen
   and plan 105's zoom and turn buttons, the instructions, two fingers
   inline (plan 103), the keyboard, and the description for screen
   readers, all as `Tablet3D` has them. In addition, a click or tap on a
   square (`highlights.onSelect` with `anySquare`) names it in one line
   under the view (its row, square and region) with a link to that
   square in the tool's Squares tab. Since picking needs a pointer, an
   **always-visible link** under the view says how to do it without one:
   "Choose a square by its row and number in the tablets tool's Squares
   tab", to the tool's row and square picker (review; plan 101's
   invariant 4).
7. **The stills: committed, captured, fingerprinted.**
   - **What.** One WebP per tablet in the light theme, at the box's
     ratio after plan 105 (about 1.6 for a Watchtower, 1.96 for the
     Union) and 2× density of a 634 px wide box; Fire's also in the dark
     theme. No separate Open Graph JPEG: the card's art reads the WebP
     (`cardArt.ts` goes through sharp) (review). Optionally a 686 px
     wide copy of each for phones, through `srcset`, if it fits the
     ceiling.
   - **Sizes.** Measured on today's captures (1.23 ratio, 1,268 px
     wide, quality 80): a Watchtower 155–164 KB, the Union 73 KB. The
     ratio and framing change with plan 105, so each still's bytes and
     pixels are measured again when captured and recorded in
     `stills.json`. **Ceiling 1.0 MB** for all stills, about 0.9 MB
     expected without the phone copies; the phone copies come in only
     if they fit.
   - **How they are made.** Headless WebGL in Node would add a native
     dependency and a second rendering path, so it is not used. A
     `tablet-stills` shot in `scripts/docs-screenshots/capture.mts`
     drives the real page in headless Chromium through the shots'
     `browser.mts`, which gains a way to pass extra flags: here
     `--use-angle=swiftshader --enable-unsafe-swiftshader`. From a
     worktree it runs as `/usr/local/bin/magickli-docs-capture
     <worktree> tablet-stills`, with that wrapper's discipline: a
     registered worktree, no `.env*` of its own, only local development
     settings, a server on 127.0.0.1 on a free port. The shot opens
     `/enochian/tablets/pyramids?tablet=<id>` with the box at its
     capture size, chooses Dark through the site's own theme setting
     (not by emulating the media query), waits for `data-drawn`, clips
     the canvas with the box's background behind it, and encodes with
     sharp at pinned settings (`webp({ quality: 80, effort: 6 })`,
     recorded in `stills.json`). Being outside `scripts/tablet3d/`, it
     adds nothing to the counted 3D lines (review).
   - **Kept up to date: a fingerprint of what decides the picture**
     (review), as `marksSheet.test.ts` regenerates and compares rather
     than hashing source files. For each still, `stills.json` holds the
     SHA-256 of a JSON of:
     - `HOME_VIEW` and the home camera that the fit gives at the capture
       size (position, target, fov, near, far), computed in Node from
       `orbit.ts`'s pure fit, so a change in the fit counts and an edit
       that changes nothing does not;
     - `look.ts`'s constants, `VALLEYS`, `GROUND`, the renderer's
       settings (tone mapping, exposure, colour space, density cap) as
       values, and the shader patch's GLSL, exported as constants;
     - `tablet3DRatio` for the tablet;
     - the box's background colours and corner radius, moved from
       `tablets.module.css` into a TS constant that the CSS reads as
       custom properties (the renderer is transparent, so the box's
       colour is in the picture);
     - the capture settings (box size, density, theme, the WebP
       options) and `PyramidsView`'s start (no highlights, letters
       unmirrored as the page draws them);
     - a hash of `MARKS_SHEET` and its Enochian layer;
     - a hash of `tabletView(id, "gd")` with `tabletPyramids` of it, and
       of `pyramidGeometry`'s typed arrays for that model;
     - three's `REVISION`.

     A test recomputes each fingerprint and fails with "run the
     tablet-stills shot" when one differs. Fingerprints are per tablet,
     so a change to one tablet's data recaptures only that tablet.
     Chromium's own version is recorded but not fingerprinted: a browser
     update may move a few pixels without failing anything.
   - **Where they live and are served.** In
     `src/app/enochian/tablets/stills/` with `stills.json`, not under
     `three/`, whose modules `THREE_MODULES` (`scripts/threeChunks.ts`)
     would mark as 3D, and not under `public/`, which the service worker
     precaches whole (review). The server reads the list and passes each
     still's path and pixels to `PyramidsView` as props. Each tablet's
     still is served under **its own tablet's page**, by plan 100's file
     route (`src/app/enochian/tablets/[tablet]/[file]/route.ts`), which
     gains a committed-file kind beside its drawn ones:
     `/enochian/tablets/fire/enochian-fire-tablet-pyramids-3d.webp`, and
     the dark one likewise, unlisted.
   - **Before any still exists** the page and the route still build: no
     poster, the box shows "Loading the 3D view…" as the tool's does, and
     the route lists no still (review).
8. **One still per page in the index** (review).
   - This page's server HTML, JSON-LD and sitemap carry only Fire's
     light still. The poster is `<picture>` with Fire's dark still as a
     `prefers-color-scheme: dark` source (the site's default theme is
     System), `width`, `height` and `fetchpriority="high"`.
   - Each tablet's page gets its own still in its *As pyramids* figure,
     lazy, with "Turn it in 3D" to this page (`?tablet=<id>`; Fire's
     link is the bare path), its `ImageObject` in that page's JSON-LD and
     its entry under that page in the sitemap. Fire's still is thus on
     two pages, which is fine for an image.
   - The dark still is in no structured data or sitemap.
9. **Open Graph.** The page's card (`/og/...`) takes Fire's still as its
   art (`kind: "file"`, `fit: "cover"`), through an entry before
   `/enochian/tablets` in `cards.ts`'s sections. No second `og:image`.
10. **The text,** in the 32rem column, our own words from the sources'
    facts, the site's text and magick-data's pyramid rules, every page
    reference through `<Cite work leaf>`: a lede; *A square as a
    pyramid* (vol. 4, pp.291, 293, 295); *What the sides carry*, region by
    region (pp.282–302); *Gods and sphinxes* (pp.310–321, with what is
    our reading); *What is ours*; *Look closer*; *Sources* (Regardie
    vol. 4 and *The Equinox* I(7), Plates IV–VIII). Drafted in the
    mock-up, about 650 words. Literal JSX children of a server component
    (`PyramidsText.tsx`), so site search reads them; no prose in a prop.
11. **No duplicate text with the hub.** The hub's *The squares as
    pyramids* section (`TabletsText.tsx`) moves here, rewritten. The hub
    keeps two sentences and a link under the same heading, keeping
    `id="tablets-pyramids"` so old links land (review). `TabletPage.tsx`
    (line 186, the caption's link to `#tablets-pyramids`) and its test
    point here instead. The tool's URL states stay views of the hub,
    whose canonical is `/enochian/tablets`. **Before the move,** look in
    Search Console for queries that reach the hub on its pyramid text;
    this session could not (review).
12. **Structured data, only what is used.**
    - Breadcrumbs, as every page. Google has shown them on desktop
      results only since January 2025 (review).
    - `ImageObject` for Fire's still, with the licence, credit and
      notice every drawn image has (CC BY 4.0, `GD_HALL_LICENCE`) and
      `isBasedOn` the Regardie pages, as `tabletJsonLd` does; Google
      Images reads the licence fields.
    - Not `3DModel`: Google uses no 3D markup on ordinary pages, and it
      would want a glTF file we do not publish. Not `WebApplication`: its
      rich result needs ratings or offers.
    - **No video slot** (review): Google gives video features only to
      pages whose main content is the video, so the video plan decides
      where the video lives.
13. **Layout B** (Gadi's choice), from 1,200 px. Below that the page is
    one column: lede, view, button row, the square links, picker, key,
    then the text and sources.
    - The view and its button row (and the square line and link under
      it) stick on the inline start, about 800 px wide at 1,440. The
      view's height is capped at `100svh` less the app bar and the row,
      so in a short window the box is wider than its ratio and the
      poster and fit sit within it (`object-fit: contain`; the fit
      re-centres). Nothing else sticks (review).
    - The column (32rem) starts with the lede, the picker and the colour
      key, then the text and sources.
    - Logical properties throughout, so in the Hebrew interface the view
      moves to the right.
14. **Registries.** `PUBLIC_PAGES`, the sitemap, `ROUTE_PLACEMENT`
    (`public`), `pathnames.ts` (`tablets.pyramids`, then `pnpm
    i18n:context` and its snapshot), `cards.ts`. No search adapter: the
    text is literal JSX.
15. **Languages.** An English edition only, as the hub and the tablets'
    pages are; not in the available-edition registry, and
    `LOCALIZED_SEO_ENABLED` stays false. Its interface strings (picker,
    alt text, the square's line and link, buttons) are marked for Lingui
    and translated into Hebrew.

## Invariants

1. **One drawing.** The page draws with the tool's `Tablet3D`, its
   counted 3D code and its mark sheet; nothing forks for this page. The
   stills are captures of that view.
2. **The page is static.** One prerendered file; the query is read on
   the client; no request to it costs a model call, an embedding or a
   fresh server render.
3. **The picture is in the HTML.** The server HTML holds Fire's still as
   an `<img>` with alt text, and the whole text.
4. **Never stale.** A still whose fingerprint has changed fails a test.
5. **Never the only way** (plan 101's invariant 4, review). Everything
   the view shows is in the text, the flat drawings and the tool; a
   square can be chosen without a pointer through the always-visible
   link; the page scrolls past the view, and the keyboard can leave it.
6. **Plan 101's other invariants stand,** except invariant 3 on this
   route, where opening the page asks for 3D; no other page loads
   three.js before the reader asks, and the precache holds none of it.

## Size ceiling

| Budget | Now | Ceiling |
| --- | --- | --- |
| Counted 3D lines (plan 101's count: `src/three/`, `tablets/three/`, `scripts/tablet3d/`) | 1,982 of 2,000 (plan 103); plan 105 proposes 2,150 | this plan adds ≤ 15 (`onDrawn`, `data-drawn`, the exported constants); if 105 lands too close to its ceiling, Gadi's call |
| Committed stills | none | ≤ 1.0 MB, re-measured per still when captured |
| `PyramidsView` | none | ≤ 200 lines |
| Lazy 3D JS | 187.7 KB gzip (plan 105) | ≤ 200 KB, unchanged |

First-load JS is measured by hand on a production build, against the
hub and against a plain text page, and recorded here; the aim is a few
KB over a text page (the loader, picker and poster) and far under the
hub.

## What changes where

| Where | What |
| --- | --- |
| `src/app/(public)/enochian/tablets/pyramids/page.tsx` | metadata, breadcrumbs, JSON-LD, the five views and the stills' list as props, `PyramidsView`, `PyramidsText` |
| `src/app/enochian/tablets/PyramidsView.tsx` | client: picker and `?tablet=`, poster, idle import, square line and link, fallbacks |
| `src/app/enochian/tablets/PyramidsText.tsx` | server: the text |
| `src/app/enochian/tablets/stills/` | the WebPs and `stills.json` |
| `src/app/enochian/tablets/[tablet]/[file]/route.ts`, `src/seo/tablets.ts` | the committed stills as files of each tablet; each tablet page's `ImageObject` and sitemap entry |
| `src/app/enochian/tablets/three/Tablet3D.tsx`, `tabletObject.ts`, `tablets.module.css` | `onDrawn` and `data-drawn`; the shader's GLSL and the box's colours as exported constants |
| `scripts/docs-screenshots/capture.mts`, `browser.mts` | the `tablet-stills` shot; extra Chromium flags |
| `src/seo/pages.ts`, `cards.ts`, `src/app/sitemap.ts`, `routePlacement.ts`, `pathnames.ts` | the registries |
| `TabletsText.tsx`, `TabletPage.tsx` and its test, `TabletFigures.tsx`, the tool's line under the view, `/enochian`'s hub | the moved section, the 3D still on each tablet's page, links in |
| `src/locales/*/messages.po`, `search-vectors/`, manifest | catalogs; embeddings for the re-keyed records, under the ledger's rules |

## Tests

- `pages.test.ts`, `routes.test.ts` and the sitemap test cover the
  page; the sitemap lists Fire's light still under it and each tablet's
  still under its own page, and no dark still.
- Stills: each fingerprint matches; every file in `stills.json` exists
  with its bytes and pixels; the total is under the ceiling; the route
  serves each with its type, and the page and route build with an empty
  list.
- The page's server HTML has Fire's poster `<img>` with its alt text,
  the headings, citations and the square link, and no `<canvas>`.
- JSON-LD: this page has one `ImageObject`, Fire's; each tablet's page
  gains its own.
- `PyramidsView`: the picker writes `?tablet=` and Fire writes none; an
  unknown `tablet` falls back to Fire; the import waits for load and
  idle; the poster goes on `onDrawn` and not before; `unavailable` and
  Save-Data keep it; a chosen square's link equals the tool's query.
- `Tablet3D`: `onDrawn` fires once, after a frame drawn with the tablet
  in the scene.
- `checkThreeBuild` holds three.js out of every page's first load,
  this one included; nothing under `stills/` lands in a 3D chunk.
- The hub keeps `#tablets-pyramids` on its summary and links here; each
  tablet's page shows its still and links here (Fire's to the bare path).
- In the browser: 375, 768, 1,280 × 720, 1,366 × 768 and 1,440 × 900,
  light and dark, and the Hebrew interface at 1,440 (the view on the
  right); no sideways scroll at 320.

## Stages

After plan 105 has landed, since the stills take its ratio and framing
(review). One branch, `gate/104-pyramids-page`, by an Opus subagent:

1. `onDrawn`, the exported constants, the fingerprint module and its
   test, with the list empty so that it passes before any still exists;
2. the page, `PyramidsView`, the text, the registries, the hub's move
   and the links in;
3. the tablets' pages' 3D figures and the route's committed files;
4. **last**, the stills: capture all six, look at each, record bytes and
   pixels, measure first-load JS by hand;
5. translations and embeddings.

Then a fresh Opus review, a Fable review, the full gate and landing.

## Risks

- **Phones paying for 3D they did not ask for.** Here they did ask, by
  opening the page, and the import waits for idle; Save-Data keeps the
  still. If field data shows slow phones, the button for everyone below
  768 px is the fallback.
- **The capture needs the local stack.** The docs wrapper seeds the
  database first, which this shot does not need; it costs a few minutes.
- **Chromium updates** can move a few pixels without failing anything;
  cosmetic, and recaptured with the next change that does fail.
- **Theme flash.** With the theme forced against the system's, the
  poster can be the other theme's until the first frame.
- **A deep link to another tablet** shows Fire's poster until the client
  reads `?tablet=`.
- **Ranking is not promised.** The terms are small and the site's
  authority low; the page gives search engines something real to index
  and readers something to link to.

## What Gadi chose (29 November 2026)

From the mock-ups, every recommendation:

1. **Layout B** at 1,200 px and up: the view sticks beside the 32rem
   column while the text scrolls.
2. **The route `/enochian/tablets/pyramids`.**
3. **Fire by default**, with the picker.
4. **The home view** to open.
5. **Stills for all five tablets.**
6. **The hub's pyramid section moves here**, a summary and a link left
   on the hub.
7. **A tap names the square**, with a link into the tool's Squares tab.

Decided the same day for the 3D view itself, in
[plan 105](105-tablet-3d-closer-and-controls.md), which comes first:
zooming closer (a per-tablet limit at which one pyramid fills most of
the view) together with zooming toward the pointer or the pinch; the
view's box at a ratio of about 1.6, closing most of the bands above and
below the tablet at home with a little margin; zoom (+, −) and turn
(left, right) buttons beside Reset and Full screen; and the full
window's crop in wide, short windows.

## As built (29 November 2026)

As designed, with these departures and details the design left open or
the code showed.

- **The stills.** The first capture (29 November 2026) was blocked:
  the worktree's `next dev` died with "Too many open files (os error
  24)", the machine out of inotify instances (1,082 held against a
  limit of 1,024, 894 by one ChatGPT desktop utility process). After
  Gadi restarted that app (121 held), `magickli-docs-capture <worktree>
  tablet-stills` captured all six on Chrome 156 under SwiftShader:

  | Still | Pixels | Bytes |
  | --- | --- | --- |
  | Earth | 1,268 × 759 | 153,560 |
  | Air | 1,268 × 759 | 154,742 |
  | Water | 1,268 × 759 | 153,832 |
  | Fire | 1,268 × 759 | 152,514 |
  | The Union | 1,268 × 616 | 66,616 |
  | Fire, dark | 1,268 × 759 | 147,414 |
  | **Total** | | **828,678** (ceiling 1.0 MB) |

  Each was looked at: the home view, the margin even on all four sides
  (plan 105), dark's plinth in the dark ground. With them in place,
  three tests written for the empty list counted one page and six
  images short (the sitemap's, and the tablets' JSON-LD, which now ends
  with each tablet's still); they now count the stills.
- **`onDrawn` comes from the viewer.** `createViewer` gains a `drawn`
  callback after each frame; `Tablet3D` sets its `drawn` state on the
  first frame drawn while a tablet is in the scene (it joins the scene
  synchronously before its `invalidate()`), and calls `onDrawn` once
  from an effect on that state. "Loading the 3D view…" now also goes at
  that frame rather than at the `invalidate()`. Polling `viewer.frames`
  would have cost more counted lines.
- **`data-drawn` is on `PyramidsView`'s stage,** set by its `onDrawn`,
  not on `Tablet3D`'s box: the capture waits for it there, and the 3D
  code stays within its ceiling.
- **The box's colours and radius** are `view3dBox.ts`'s `VIEW3D_BOX`,
  set as custom properties (`--view3d-light`, `--view3d-dark`,
  `--view3d-radius`) on every `.view3d` box: the inline view and the
  full window (`Tablet3D`'s `viewProps`), the loader's box, and the
  pyramids page's stand-in and poster. `tablet3DRatio` moved there from
  `Tablet3DLoader.tsx`; `HOME_VIEW` and `GROUND` moved to `look.ts`, so
  that the fingerprint reads them without React. The renderer's tone
  mapping and colour space are `viewer.ts`'s `TONE_MAPPING` and
  `OUTPUT_COLOR_SPACE`; the shader's seven GLSL strings are exported.
- **The fingerprint** (`stills/fingerprint.ts`) also hashes the
  tablet's object as three serialises it (`toJSON`: geometry, both
  materials, the lights, the plinth and the contact shadow), its random
  UUIDs numbered in order, so a material or light changed in
  `tabletObject.ts`'s body counts too; the mark sheet's SVG and its
  Enochian layer; the sheet's cell size at the capture's density; and
  the home camera's position, target, fov, near and far from the real
  `orbit()` on an element that reports only the box's size (with an
  empty `window` in Node). Numbers are rounded to a billionth before
  hashing, and `look.ts`'s exports sorted by name (Vitest gives a
  module's exports in no fixed order), so tsx in the capture and Vitest
  (in its `node` environment: jsdom's canvas changes three's output)
  agree; a test held the two to the same hashes. After the review it
  also reads the camera's lens (`look.ts`'s `CAMERA`, which `Tablet3D`
  uses), the sheet texture's sampling (`SHEET_TEXTURE`: no colour space,
  trilinear, anisotropy up to 8), the marks' mip bias (`MARK_BIAS`), the
  renderer's context options (`RENDERER_OPTIONS`) and the page's
  background behind the box's rounded corners (`PAGE_BACKGROUND` in
  `colorScheme.ts`, which `theme.ts` now reads). Not fingerprinted: the
  environment map (three's `RoomEnvironment`, covered only by three's
  `REVISION`).
- **The capture's box** is 634 px in a window 682 px wide (one column,
  the container's 24 px gutters), 900 px tall, at a density of 2; the
  shot fails if the box is not exactly 634 px wide or the page is not in
  the still's theme. Dark is chosen in the drawer's Light / System /
  Dark switch after `Browser.keepChosenScheme()` lets a stored
  `mui-mode` stand (the help shots still force light), and the page is
  then opened afresh so its first frame is dark. The capture settings
  (box, density, WebP options) live in `stills.json`, which the
  fingerprint reads.
- **`--view3d-below`.** In layout B the view's height cap also leaves
  room (7.5rem) for the hint and the two lines under it, so the sticky
  stage fits the screen; elsewhere it is 0.
- **No separate parts file was planned:** `PyramidsView.tsx` is 193
  lines; the poster, the picker and the failure line are in
  `PyramidsParts.tsx` (136), the server's props in
  `pyramidsPageData.ts`, and the square's words in `squareLine.ts`,
  imported on the first tap.
- **Failure lines are new messages** ("This browser cannot show the 3D
  view. The tablet drawn flat as pyramids is on its own page.", and
  "could not be loaded"), since the tool's say the tablet "is drawn
  flat", which is not so here; the link goes to the tablet's page's
  pyramids section.
- **The text is longer than the mock-up's** (about 1,050 words in the
  search index, from 650): the hub's whole section moved here, so the
  disputed Calvary bar (vol. 4's diagram, p.290; the Ten Squares badge,
  vol. 1, p.157; the worked square, p.302), the Equinox's upright
  symbols (Plate IV) and which readings are ours came with it. The
  mock-up's prose was corrected against magick-data's rules: the
  planets' colours are p.294 (not p.291), and each region's sides are
  cited to the pages its rule lists. (This note first said the sphinx
  has no tail; the review found that wrong, below.) The tablets' pages' caption link "How the pyramids are read"
  now opens this page.
- **The tablets' pages' still** is a figure of its own after the flat
  pyramids' figure, in the same section, with "Turn it in 3D" in its
  caption; its `ImageObject` is the graph's last node; the tablet's
  sitemap entry lists it after the four files.
- **Links in:** the hub's summary and its Related list, each tablet's
  page, a line under the tool's 3D view, and `/enochian`'s text.
- **Search:** 13 records re-keyed, published for $0.0255 (2,697 tokens;
  the estimate recomputed with the script's own formula, as its printed
  line was cut from the log); 3,230 of 3,230 records have rows.

### After the review (30 November 2026)

A fresh review of the build found these; each is fixed on the branch.

- **The picker's URL** is written with `replaceState(null, …)`, as the
  dictionary's and the hub's URL state are, so Next's own history state
  is not kept and its router takes the new URL (before, a refresh or a
  sign-in could put the old one back). A test holds it.
- **No layout shift on phones.** The 3D view's row and hint moved out of
  `Tablet3D` into `View3DControls.tsx` (outside `three/`); the box that
  stands in for the view before its code comes (`View3DStandIn`, also
  the loader's loading box, so the tool gains it too) draws the same row
  with its buttons disabled and the same hint, and says "Loading the 3D
  view…" where there is no poster. Where the view cannot come it is the
  box alone, with the failure line. Measured on a production build with
  a layout-shift observer from load to after the first frame: CLS 0 at
  320, 375 and 768 px on touch, 375 px under Save-Data, and 1,440 px.
- **The Children of Horus** reading is labelled ours, as magick-data's
  `children` reading has it: vol. 4 works one such square, the N of nhdD,
  giving Ahephi (p.318), whose three elements its list of the Children
  gives (p.361); that every other square with an element doubled takes
  the Child of its three elements is our reading.
- **The sphinx has a tail.** Checked by script against the archive.org
  scan's OCR (the item's page index and search text; no book text
  printed): the hOCR page index runs by leaf, and the printed page
  numbers it carries confirm leaf = page − 8 here. On p.311 (leaf n303)
  the word "tail" occurs once, among "lower", "angle", "limb", "fore"
  and "wing", where the sphinx's parts are given; "sphinx" itself is on
  pp.318–322, and "hind" with "tail" on pp.314 and 318. So magick-data's
  `sphinx` reading (the bottom side the hind limbs and tail, the Eagle
  and the Man wings, p.311) stands, and the earlier note here was wrong.
  The page now says so, citing p.311 alone, and `TabletPyramids.ts`'s
  doc comment, which said only "the hind limbs" (pp.310–311), now gives
  the reading's parts and page.
- **The full window's dialog** is `FullWindow.tsx`, a lazy MUI `Dialog`
  outside `three/` with its own `Suspense` and a boundary that closes
  the window if its code fails; it loads on the first Full screen. The
  browser's full screen is now asked for when the window's box mounts,
  and only after a press of Full screen (Forward reopening the window
  asks for none, as before): the first time, as soon as the dialog
  arrives, within the click's activation. `useColorScheme` is not the
  issue: `ThemeSwitch` puts it on every first load.
- **The lazy JS** went from 198.6 KB (the coordinator's build of the
  first version) to **191.7 KB** gzip. Moving more off this page's
  first load moves it into the lazy count instead: the 3D view needs
  the pyramids' rules (`tabletPyramids`) and the flat tablet's module
  (`PYRAMID_COLOURS` and the highlight colours come from
  `magick-components/enochian/Tablet`), and the check counts every file
  of the lazy chunk groups that is not already loaded. Without the
  tool's URL state (which brings the rules) on the first load it was
  204.9 KB, and also without the key's flat tablet 213.6 KB, both over
  the 200 KB ceiling, for the same total. So the page keeps
  `tabletQuery` for its links and `PyramidKey`'s import of the flat
  tablet; only the key's element words moved to `nameWords.ts`, which
  took the pyramids' word tables (gods, figures, letters) off it.
  Follow-up: a light `magick-components` entry for the tablets'
  colours and proportions, which `Tablet3D`'s modules and the key could
  import instead of `enochian/Tablet`, would shrink both.
- **`PYRAMIDS_START`** is in `pyramidsStart.ts`, so the first load no
  longer takes the stills' list.
- **The text:** the two departures the hub recorded are back (the
  Equinox's plates draw the top about a quarter of the square, ours a
  third; one symbol a side where the sources list several), with the
  sentence on the height reworded; Regardie's symbols being read from
  outside is "we take them". Each heading is its own `section` named by
  it, set in the page's column.
- **The capture.** `tablet-stills` is opt-in: a run of every shot skips
  it, and run alone it skips the `(publish)` step, which needs a
  sign-in. The fixed wait after the first frame is a check: the poster
  gone, then two animation frames. The stills were captured again with
  the new fingerprints; every file came out byte for byte the same.
- **Touch targets:** the Save-Data button and the two links under the
  view are 44 px on a touch screen, 24 px with a mouse.
- **Smaller fixes:** the query is read again when the route's search
  changes (a `useSearchParams` reader in a `Suspense` of its own, so the
  rest of the page stays prerendered); a failed load of the square's
  words is caught; the `onDrawn` test now holds that nothing is said
  before a frame is drawn.

**Measured** on a production build (`next build --webpack`, the
coordinator's scripts), first-load JS gzipped, from each page's script
tags: this page 324.1 KB, the tablets' hub 416.6 KB, the Fire tablet's
page 283.1 KB, `/about` 273.4 KB. The page probe: 24 of 24 (320 to
1,440 px, light and dark, the poster in the server HTML and gone after
the first frame, layout B sticking with its controls on screen at
1,280 × 720, 1,366 × 768 and 1,440 × 900, the picker, a click naming
the square with its link, an unknown tablet falling back to Fire).
Not checked here: the Hebrew interface, Safari, Gadi's phone.

**This page's first load is 51 KB over a text page's** (324.1 KB
against `/about`'s 273.4 KB), where the plan aimed at a few KB. The
difference is the picker and the key, the loader, and above all what
the 3D view shares with them and would otherwise count against its own
200 KB: the pyramids' rules (through the tool's `tabletQuery`) and the
flat tablet's module (through `PyramidKey`'s `PYRAMID_COLOURS`). Moved
off the first load they land in the lazy JS instead (204.9 and 213.6
KB, over its ceiling), for the same total; the 3D view needs them
either way. The way to shrink both is the follow-up in plans/000: a
light `magick-components` entry for the tablets' colours and
proportions. Gadi's call whether that is worth a package entry.

### Second review (30 November 2026)

A re-review of the fixes found two bugs in the lazy full window and a
few lows; each is fixed.

- **A second press while the window's code comes** pushed a second
  history entry, so Close then needed two presses. `open()` now returns
  at once while the full entry is there, and Full screen says it is busy
  (`aria-busy`, dimmed, a progress cursor) until the window's box has
  mounted. The dialog's code is fetched as the pointer or the focus
  reaches the button (`preloadFullWindow`), so the wait is usually over
  before the press. Back while it loads clears the request for the
  browser's full screen, so a later Forward asks for none.
- **A failed load stuck.** `React.lazy` keeps its rejection, so every
  later press pushed a dead entry and drew nothing. Each attempt after a
  failure now takes a fresh `lazy` (a fresh `import()`, which webpack
  fetches anew) and a fresh boundary, once the failure's close has
  landed. Once the dialog has come, every later open draws it at once,
  so the full screen is again asked for in the click itself.
  The one dynamic import is `fullWindowDialog.ts`, so that a test can
  hold or fail the chunk.
- **Tests** (`Tablet3D.window.test.tsx`, each with the view and its
  window loaded afresh): two presses while the chunk is held add one
  entry and say busy, the full screen is asked for once the box mounts;
  Back during the load leaves the window closed; a failure closes it and
  the next press fetches the code again and opens it;
  `FullWindow.test.tsx` holds the retry at the window's own level.
- **Save-Data:** before the reader asks, the stand-in draws the box and
  the disabled row without "Loading the 3D view…", since nothing loads.

**Re-measured** on a production build: lazy JS **191.9 KB** gzip; first
load unchanged (this page 324.1 KB, the hub 416.6 KB, the Fire tablet's
page 283.1 KB, `/about` 273.4 KB); CLS 0 at 320, 375 (also under
Save-Data), 768 and 1,440 px. Probes on that build: this page's 24/24
(its click check failed once on the first run, the line not yet there,
and passed on the second; a separate click script found the line every
time); plan 105's full-window and buttons probe on the tool page 14/14
(its "Turn left" button renamed "Turn clockwise" in the probe, as plan
105's As built renamed it); plan 103's touch probe at 375 px light
20/20. On the tool page, two presses of Full screen before its code had
come added one history entry, and one Close closed the window.

Sizes: 2,172 counted 3D lines of 2,200 (from 2,188: `Tablet3D.tsx` 402,
`look.ts` 35, `viewer.ts` 157, `tabletObject.ts` 377); `PyramidsView.tsx`
180 lines of 200; stills 828,678 bytes of 1.0 MB; lazy JS 191.9 KB of
200 KB.

### After plan 107 (30 November 2026)

The follow-up above is built: `magick-components/enochian/tabletStyle`
holds the colours and proportions, and `PyramidKey`, `PyramidDrawing`
and the 3D view's modules import it, so this page's first load no
longer takes the flat tablet. Measured on a production build as above:
**this page 319.0 KB** (from 324.1; 45.6 KB over `/about`'s 273.4),
the hub 417.1 KB, the Fire tablet's page 283.2 KB; **the lazy JS 194.1
KB** (from 192.5, by plan 107's held motion). The rest of the gap is
plan 107's design 12: the pyramids' sides built on the server.

### After plan 108 (30 November 2026)

Built: the page sends its five tablets' sides with the HTML, and
neither its first load nor the 3D view takes the pyramids' rules or the
side symbols. Measured as above: **this page 304.9 KB** (from 318.4 on
the same day's build, 32.1 KB over `/about`'s 272.8), its document 2.3
KB more gzipped, **the lazy JS 189.8 KB** (from 194.1). A first tap of a
square now loads the rules with its words (18.8 KB, unless the tool's
route has been prefetched).

# The pyramids' sides worked out ahead — 30 November 2026

Status: **built** on `gate/109-108`, 30 November 2026, after plan 109;
signed off by Gadi the same day ("Build it", after the revised numbers),
revised after a fresh review. Builds on plans 101 (the 3D model), 104
(the pyramids page) and 107 (the light `tabletStyle` entry).

## Why

Gadi asked, 30 November 2026, how working the pyramids out on the
server would help, and to draft it. Today the browser works out every
pyramid's four sides from the Golden Dawn's rules each time the 3D view
loads: `three/model.ts` calls magick-data's `tabletPyramids(view)` (the
rules and their tables: signs, planets, decans, Hebrew letters,
geomantic figures, Sephiroth) and `magick-components/enochian/pyramidMarks`'
`sideSymbol` and `inksOf` (which symbol and colours a side shows). That
code, about 16 KB gzip for the rules (bundled alone; magick-data is free
of side effects) and more for the side symbols, sits in the lazy 3D
code, 194 KB of its 200 KB ceiling. And the pyramids page's first load
carries most of the rules module too, because the Squares links' code
(`urlState.ts`) imports one value from it, `CALVARY_BARS`.

What the model needs from all that is small: for each pyramid its row,
column and four sides, each side an element (or none), a mark (the key
of its cell on the mark sheet) and two inks.

## What the review found (30 November 2026)

A fresh review measured the modules with esbuild as a stand-in for
webpack, imitating Next's single runtime (a module keeps every export
any page uses) and the named 3D group's two parents (the tool and the
pyramids page: a module on both first loads is left out of the group).
The first draft overstated the lazy saving fivefold:

| | now | with this plan |
| --- | --- | --- |
| Pyramids page's first load (own modules, gzip) | 52.2 KB | 39.2 KB (**−13.0**) |
| Lazy 3D code (own) | 54.0 KB | 50.2 KB (**−3.8**) |
| The first tap's words (`squareLine`) | 5.4 KB | 18.2 KB (**+12.8**) |
| The tool's first load | 107.7 KB | about the same (+0.3) |

The rules are not in the lazy 3D code today: both parents' first loads
carry them (the tool through its flat drawing, the page through
`urlState.ts`'s `CALVARY_BARS`), so the group leaves them out. They
leave the page's first load only once step 4 below takes them off it;
if the 3D model still worked them out for the tool, they would then land
in the shared lazy group (about 207 KB, over the ceiling). So the tool
must pass sides too. Fetching the other tablets' sides as files would
cost more than it saves (four requests, about 7 KB, against about 2 KB
for all five in the page, compact), with caching, service worker, skew
and pending-fetch problems besides.

So the gain is about 13 KB off the pyramids page's first load (319 →
about 306 KB) and about 4 KB off the lazy 3D code (194 → about 190 KB);
a reader who taps a square then loads about 13 KB more at that moment.

## The design

1. **Two modules.** `pyramidSides.ts` works a tablet's sides out (the
   rules, `sideSymbol`, and `markKey` moved there from `three/model.ts`)
   and is imported only by the server page, the tool and the sheet
   script; a rules-free `pyramidSidesData.ts` holds the types and the
   decoding, imported by `model.ts` and the page's client code.
2. **Compact sides.** Every square of the five tablets has a pyramid,
   so pyramids follow the grid's order; each side is an element digit
   and an index into a table of the tablet's mark keys; the inks come
   from one table by element (they depend on nothing else), not per
   side. All five tablets come to about 2.1 KB gzip (6 KB raw), Fire
   alone 0.85 KB. The data names its tablet and version, and
   `tabletModel` refuses sides that do not match its view.
3. **The pyramids page** puts all five tablets' sides in the page at
   build (it is prerendered: worked out once, never per visit, served
   from the CDN with the page); nothing is fetched on a pick.
4. **The tool** works the sides out in the browser from code its first
   load already has, memoised by tablet and version, and passes them to
   the 3D view (which redraws when they change).
5. **The Squares links' value**: an app-side table of which versions
   have pyramids, pinned by a test to magick-data's `CALVARY_BARS`, so
   `urlState.ts` no longer imports the rules module (no package
   release).
6. **The stills** keep their fingerprints: `fingerprint.ts` still
   hashes the view and the rules' output, and builds the model through
   the same `pyramidSides` path, so the object and geometry hashes cover
   it and nothing is recaptured.

## Invariants

1. The 3D view draws exactly as now, on both pages and for every
   version (the model bit for bit the same).
2. The lazy 3D code imports neither magick-data's pyramid rules nor
   `pyramidMarks`' side-symbol code.
3. The pyramids page's first load imports neither.
4. Sides never pair with another tablet's view.

## Checks

- Static guards: from the pyramids page's client modules, static
  imports only (the tap's words load the rules on purpose); from
  `Tablet3D`, static imports, with `PYRAMID_SYMBOL_TURNS` let through by
  name (webpack takes it from its own small module).
- On the build itself: `checkThreeBuild` fails when the rules or
  `pyramidMarks` are in the 3D group or the pyramids page's entry
  chunks.
- Sizes: the page's first-load JS and the document's transfer size
  (the sides ride in the page), a budget test on the sides' payload,
  the lazy JS, and the first tap's chunk.

## Tests

- `pyramidSides.test.ts`: for every tablet and version with pyramids
  (the Golden Dawn's, Regardie's, the Equinox's) the compact sides
  decode to what the rules give; a mismatched view is refused.
- `model.test.ts`: the model from sides equals today's, kept as a
  reference, for every tablet, version and mirroring.
- The tool memoises (a re-render does not rebuild the mesh); the page
  draws each picked tablet from its own sides.
- **In the browser:** the probes (zoom, pan, held keys, touch, page) on
  a production build; the stills unchanged.

## What Gadi chose (30 November 2026)

**Build it**, knowing the numbers above: about 13 KB off the pyramids
page's first load and 4 KB off the 3D code, about 13 KB more on a first
tap of a square.

## Not in this plan

Precomputing the tool's other versions' sides as files, or the 3D
model's geometry itself (the mesh is built in the browser from the
model; shipping it would cost more bytes than it saves).

## As built (30 November 2026)

As designed, with these details the design left open or the code showed.

- **The two modules** sit beside the pages, outside `three/`:
  `tablets/pyramidSides.ts` (`markKey`, moved from `three/model.ts`, and
  `pyramidSides(view)`), imported by `pyramidsPageData.ts`, the tool
  (`tablets.tsx`), `scripts/tablet3d/sheet.mts`, the stills'
  fingerprint and tests; and `tablets/pyramidSidesData.ts` (the types,
  `SIDE_ELEMENTS`, `SIDE_DIGITS` and `readSides`), imported by
  `three/model.ts`, and by `PyramidsView` and `Tablet3D` for its type
  only. Neither page's client code imports the rules or the side
  symbols any more; the tap's words still load them, on purpose.
- **The encoding.** Each side is two characters of `SIDE_DIGITS`: its
  element's place in `SIDE_ELEMENTS` (`none`, then the five) and its
  mark's place in the tablet's table of marks. The digits are 86
  characters that JSON does not escape and that mean nothing to HTML or
  to React's payload (no `"`, `\`, `<`, `>`, `&` or `$`); a Watchtower has
  66 marks, the Union 5. Each tablet's table is sorted, so that the
  page's five tables, much the same marks, compress as one: 2,796 bytes
  gzipped in the order met, 2,235 sorted. The inks are one table by
  element in each tablet's data (`[ink, outline]` for the six), read
  from `PYRAMID_SYMBOL_INKS`: `inksOf` is that table looked up by the
  side's element and nothing else, and the test compares every side's
  inks with `inksOf` for every tablet and version.
- **Sizes:** all five tablets' sides are 9,281 bytes as JSON, 2,235
  gzipped (Fire alone 894), against the plan's 6 KB and 2.1 KB, which
  were measured with one table of marks for all five; a table for each
  tablet costs 3 KB raw and about 0.1 KB gzipped. The page also sends
  the five views (1,296 bytes gzipped).
- **Refusals.** `readSides` throws on sides of another tablet or version
  ("Sides of water (gd) for fire (gd)"), on sides that do not fit the
  grid (8 characters a square, or none for Dee's and Raphael's), and on
  a digit past its table; `pyramidSides` throws if the rules' pyramids
  are not one a square in the grid's order. In `Tablet3D` a refusal is a
  failure to build the tablet, so the page draws flat, as for any other.
- **The tool** memoises with `useMemo` on the view (one object for each
  tablet and version, as `tabletVersion` caches them) and whether its
  version has pyramids; a re-render keeps the sides, so `Tablet3D`'s
  effect, which now depends on them, builds nothing again. Going back to
  a tablet works its sides out afresh (one memo), as the view is built
  again then anyway.
- **The pyramids page** works all five out in `page.tsx`
  (`pyramidsSides(views)` in `pyramidsPageData.ts`) when it is
  prerendered, and `PyramidsView` hands each picked tablet its own.
- **`urlState.ts`** reads `hasPyramids` from its own `WITH_PYRAMIDS`
  table, typed by every `TabletVersionId`, and a test holds it to
  `CALVARY_BARS` (no package release).
- **The stills.** `fingerprint.ts` builds the model through
  `pyramidSides` and still hashes the view and `tabletPyramids`' output;
  `stills.test.ts` passes unchanged (5 of 5), so no fingerprint moved and
  nothing was captured again.
- **The build check: a departure in how.** The design said to read the
  pyramids page's entry chunks from the build's lists, but Next writes
  every client module of the app into each page's client reference
  manifest (197 modules in the pyramids page's, the tool's and
  `/about`'s alike), so those lists are no page's first load: the first
  build of this plan failed on the tool's chunks there. `ThreeChunks` now
  also writes `rules`, each client chunk holding magick-data's
  `TabletPyramids.ts` or magick-components' `pyramidMarks.tsx` (found by
  their modules, concatenated or not) with which; `checkThreeBuild`
  fails when one is in the 3D view's lazy JS, or among the scripts of
  the prerendered pyramids page's HTML
  (`server/app/enochian/tablets/pyramids.html`), and when that HTML is
  missing, except on Vercel. On this build the rules are in three
  chunks: the tool's page chunk and one other (`pyramidMarks.tsx`), and
  a shared one (`TabletPyramids.ts`), none of them lazy 3D JS or on the
  pyramids page.
- **Size:** 2,587 counted lines (from 2,593): `model.ts` 112 to 100,
  `Tablet3D.tsx` 416 to 421, `sheet.mts` 250 to 251. The two new modules
  (71 and 111 lines) are outside the count.

**Tests.** `pyramidSides.test.ts` (new): every tablet's sides in the
Golden Dawn's, Regardie's and the Equinox's versions read back as the
rules give them (element, mark and `inksOf`'s inks, 7,728 sides);
Dee's and Raphael's empty; another tablet's or version's refused;
truncated sides, an element digit past `spirit` and a mark past the
table refused; the payload under 10,000 bytes and 2,400 gzipped, its
sides escaping nothing in JSON, and `markKey` (moved here).
`model.test.ts`: the model from sides `toStrictEqual` to the model plan
101 built from the rules (kept in the test as `rulesModel`) for every
tablet, every version (those without pyramids empty) and both
mirrorings, 3,864 pyramids; another tablet's or version's sides
refused. `Tablet3D.test.tsx`: the same sides on a re-render keep the
tablet, new ones draw it again, Earth's sides with Fire's view are
refused and drawn flat. `threeDSwitch.test.tsx`: the tool hands the view
its tablet's sides, the same object after a re-render, new ones for
another version or tablet. `pyramidsPage.test.tsx`: each tablet picked
is drawn from its own sides. `urlState.test.ts`: `hasPyramids` against
`CALVARY_BARS`. `lightImports.test.ts`: from the pyramids page's client
modules (each `"use client"` module its route reaches, walked by static
imports) and from `Tablet3D` (static imports, `PYRAMID_SYMBOL_TURNS`
let through by name), no value import of `tabletPyramids` or
`pyramidMarks`; each fails with an import put back (tried by hand with
`CALVARY_BARS` in `urlState.ts` and `inksOf` in `model.ts`).
`threeChunks.test.ts` and `checkThreeBuild.test.ts`: the `rules` list,
and the check failing on them in the lazy JS, on the page's first load,
or without the page's HTML.

**Measured** on production builds (`next build --webpack`, the
coordinator's scripts), first-load JS as each page's script tags gzipped
at level 9, against a build of plan 109's commit:

| | before (plan 109) | after |
| --- | --- | --- |
| Pyramids page's first-load JS | 318.4 KB | **304.9 KB** (−13.5) |
| Its document, raw | 310.2 KB | 320.0 KB (+9.8) |
| Its document, gzipped | 54.8 KB | 57.1 KB (+2.3) |
| Lazy 3D JS (`checkThreeBuild`) | 194.1 KB | **189.8 KB** (−4.3) |
| The first tap's chunks | 5.4 KB | 18.8 KB (+13.4) |
| The tool's first-load JS | 416.3 KB | 416.9 KB (+0.6) |
| The Fire tablet's page / `/about` | 282.5 / 272.8 KB | 282.4 / 272.8 KB |

The first tap's chunks are its dynamic import's three (the words 2.1
KB, the rules 9.5 KB and a shared 7.3 KB). In the browser the tap
fetched only the words' 2.0 KB: Next had prefetched the tool's route,
linked on the page, and with it the other two.

**Checked in Chromium** (headless, SwiftShader, that build on
127.0.0.1:3495, the coordinator's probes as updated for plan 109): the
held-key probe 36 of 36, the pan probe 17 of 17 (and its copy with
longer waits 17 of 17), `zoom-moved` 14 of 14, the touch probe at 375 px
light 20 of 20, the page probe 24 of 24; the tool's 3D view drawn, with
no failure line, for the Union and Earth in the Equinox's version, Water
in Regardie's and Air in the Golden Dawn's, and the pyramids page's five
tablets each drawn when picked. **Not checked:** Safari, Firefox, a
real phone, and how a slow connection feels the first tap's extra
chunks where the tool's route was not prefetched.

### After the review (30 November 2026)

A fresh review found no critical or high defect; these are fixed.

- **M1, a blind matcher passed.** The plugin finds the rules by exact
  paths; a file renamed or split, or a package built to other files,
  would have left its `rules` list empty and the check silent. The
  tool's page always carries both, so `checkThreeBuild` now fails when
  `three-chunks.json` names no chunk holding `TabletPyramids.ts` or
  `pyramidMarks.tsx` (`RULES_NAMES` in `threeChunks.ts`), each by name.
- **M2, an unread page passed.** If Next wrote its scripts another way,
  the HTML's scripts would read as none and the check pass. They count
  only if they include one of the root files (`rootMainFiles`) or the
  page's own `pyramids/page-*.js`; otherwise the check fails, "cannot
  read the pyramids page's scripts from its HTML". On the current
  `.next` (read only, not rebuilt) the check passes, both names found.
- **L5.** The static guard also catches an import for its effects alone
  (`import "…/tabletPyramids";`), and says that imports inside a package
  are the build check's to find.
- **L6.** `readSides` refuses empty sides for a version with pyramids
  and a grid with squares (Dee's, Raphael's and an empty grid still read
  as none), and an ink table without one ink for each element. To read
  which versions have pyramids without the rules, `WITH_PYRAMIDS` and
  `hasPyramids` moved into `pyramidSidesData.ts`; `urlState.ts`
  re-exports `hasPyramids`, still pinned to `CALVARY_BARS` by its test.
- A stray blank line in `checkThreeBuild.test.ts`. Not rebuilt or checked
  in a browser after these (Gadi is trying the build); held by tests.

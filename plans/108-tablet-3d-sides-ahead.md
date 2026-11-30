# The pyramids' sides worked out ahead — 30 November 2026

Status: **signed off** by Gadi, 30 November 2026 ("Build it", after the
revised numbers), revised after a fresh review; building on
`gate/109-108` after plan 109. Builds on plans 101 (the 3D model), 104
(the pyramids page) and 107 (the light `tabletStyle` entry). Nothing is
built yet.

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

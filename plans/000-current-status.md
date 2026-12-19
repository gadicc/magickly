# Modernization status

Updated 2 November 2026. This page supersedes older pending-acceptance notes;
the [closeout checkpoint](025-pause-checkpoint.md) records preservation and
continuation boundaries.

Production is live on `41c6e3717fc8fde947268ea3f422de794995ae20`, deployment
`dpl_E3tWBJUHYdHzcqLRoQkbzpUmEwrx`, in London (`lhr1`) on Node 24, promoted on
1 November 2026 by
[Production release run 41293750989](https://github.com/gadicc/magickly/actions/runs/41293750989),
which passed its quality job (including `pnpm check:turbopack`), migrations,
staged checks and promotion. Every change this page records as built, up
to and including ritual deletion ([plan 065](065-ritual-deletion.md)), is in
it.

The SQL migration's final release, on 15 September 2026, was
`4d9d10d37b5a3877d0f9230c5e75ff5a969c7e37`, deployment
`dpl_HHLsAXCa7vopfkqwiyVuqETkaaL2`.
[CI/release run 34994058815](https://github.com/gadicc/magick.ly/actions/runs/34994058815)
succeeded, including migrations, artifact checks, staged acceptance and promotion.
The final read-only receipt verified the exact deployment, Production target,
stable `magick.ly` alias and ten legacy images on both the public alias and fresh
deployment requests, preserving bytes, MIME and size. All twenty responses were
cache misses. The eight reviewed legacy environment changes were verified.

| Area | Completed evidence |
| --- | --- |
| Data and files | Fenced SQL import, unchanged completed replay, ten file relocations and exact retained-public-link checks |
| Product acceptance | Existing-account Google sign-in/navigation; publication of all five imported rituals with zero stops; private online reading and offline reload with text/images; new private upload confirmed |
| Runtime cleanup | Final Production deployment works without its retired settings; two shared credential records retain Development only and six obsolete records were deleted |
| Old credentials | Vercel release-token removal independently verified, preserving its replacement and unrelated identities; operator confirmed deletion of R2 token `magickly` and Atlas database user `magickli@admin` |

The product journeys above passed on the accepted `8ad3a978` deployment; the
final `4d9d10d` release adds the verified cleanup and retains that evidence within
its recorded scope. Mongo/R2 deletions are operator confirmations, not independent
provider inventories.

Final release receipt SHA-256:
`bfce8ec354712b9beac6d7a168b039f69b60540349af2a9bc470b61b32cf8aab`.
Vercel retirement receipt SHA-256:
`07d23afc8fb2bbcbd2469786ad7873d9ebb610bdc0e31d5171496be8f11c435d`.

Post-retirement verification passed on 15 September at 16:39–16:41 UTC:
20 live public/deployment responses preserved byte/hash/MIME parity, the exact
Production identity remained unchanged, and the uncached canonical Files API
returned the expected 400/404 responses. Cached image responses were explicitly
not treated as fresh storage proof. Ten direct GETs using the replacement R2
credential then verified all 7,790,234 migrated bytes and MIME types.

- Live parity receipt: `76ea55ef3be8ea2a2cc612036a6c55085b6f6fe692da15aff9eae3ae35cb4a46`.
- Direct R2 receipt: `9bf747d58d80284cecda401e66c47bca82a71133135aaa98427fa5ade6bf175a`.
- The three temporary credential handoff files were removed after verification;
  provider settings and backups were preserved. Cleanup receipt:
  `cc54da299fab7458b1b54b10d23ea117f2a2e6586d917db5e911e2c378936c8c`.

The reusable Loom `modernize-app` skill was committed locally on 15 September as
`b3460006a8482270c4cb9427b6a6bd4af7c2d51e`. The full Deno suite passed
(64 tests, 634 steps), as did formatting/lint, skill validation and the npm build.
All six emitted skill resources match source and their references resolve.
It has since been published: Magickly moved to Loom 2.0.0 on 17 October and
is on 2.2.1 since 31 October, whose skills include `modernize-app`.

Normal SQL writes are open. The persistent legacy-upload write denial remains;
public reads remain available. The old database, old bucket/object bodies and
backups are retained. Do not rerun imports or make an old store authoritative
over acknowledged SQL writes.

Earlier release history remains distinct: run `34973396659`, attempt 2, promoted
successfully but failed its final checker; separate recovery evidence verified
the promotion (receipt prefix `d675bc3501d3`). Run `34992906681` failed a large SVG
test and never deployed. The final fix uses exact native byte comparisons and
excludes saved deployment test copies; validator behavior and deadlines remain
unchanged. Neither earlier failed run is relabeled successful.

Follow-ups are separate from the completed migration work:

- The release token expired on 14 December. [Plan 019](019-production-release.md)
  records the first successful production release using Vercel CLI OIDC.
  The manual promotion path awaits its next reviewed variant.
- Keep the separate `vector-dev` experiment paused until its unconfirmed
  credential is reviewed before any future unpause.
- Retain JRT source editing and format compatibility. WYSIWYG/editor evaluation,
  further JRT development and realtime collaboration are deferred product work.
  Pinecone remains the chat vector authority; pgvector is a future option.
- The 15 September push banner reported 60 dependency alerts (2 critical, 27 high,
  26 moderate, 5 low). The [dependency upgrade ledger](026-dependency-upgrades.md)
  records the 16 September reconciliation: the reachable alerts were resolved by
  upgrades and removals, four audit findings remain unreachable through the
  verified current paths, and the deferred majors list their revisit conditions.
  Dependabot re-evaluates its list after the push; this is not a complete audit.
- 22 October 2026: sharp 0.35.5 (GHSA-wq5f-xc86-pv6w, librsvg) and
  source-map-js 1.2.2 in both lockfiles (GHSA-68fv-2mgg-jv7q); the image
  validation identity rotated with nothing to regenerate. Recorded in the
  [advisory clearance](035-advisory-clearance.md), with the open vite
  advisories and an upload-hardening idea as follow-ups.
- 31 October 2026: the open Dependabot alerts (undici, fast-uri, vite in
  both lockfiles, @vitest/mocker) cleared and the tree refreshed within the
  release-age policy; the sharp, source-map-js and next alerts were already
  stale. Recorded in the
  [October dependency refresh](066-october-dependency-refresh.md), with the
  remaining exact-pin zod, glob and minimatch advisories, the deferred Biome
  2.6 and identity-bound packages, and their follow-ups.
- 24 November 2026, input audit: every daily limit on paid work is now a
  policy in `src/limits` ([README](../src/limits/README.md)): per-client
  buckets for chat (20), search (100) and fresh personal renders (60), with
  the site pools, and a 15 s `maxDuration` on the render API. Follow-ups:
  drop the unused `site_search_usage` table (its schema, generated types and
  legacy-import entry) in the push after the one that ships this, since a
  release migrates before it promotes and the live deployment still writes
  the table until then. The audit's open items: L2, bound a ritual's
  `minGrade` to 0–6 (`src/doc/access.ts`); L3, throttle the temple forum's
  saves, cap their bodies and encode usernames (`src/temples/forum.ts`); L4,
  starting an upload reveals whether a file with that SHA-256 exists
  anywhere on the site (409 DUPLICATE, `src/files/sqlRitualUploads.ts`); L5,
  finishing an upload may decode up to 64 Mpx
  (`src/files/validateRitualImage.ts`); L9, every search builds excerpts for
  all ~3,300 records (`src/search/embeddings/rank.ts`). A sigil's response
  size, once 6 MB for 32 words on the Moon, is about 200 KB since its
  repeated square is drawn once ([plan 099](099-outlined-image-size.md)).
  The firewall's render rate limits, log-only until then, now return 429
  (README, "Outside the app"). If crawlers ever reach `render-images`' 600 a
  minute an address, exempt verified bots from it: we want search engines to
  index every image (Google holds almost none of ours yet; the SEO work
  began in earnest in November 2026).
- 14 November 2026: `magick-data` 0.2.0, with the Moon's
  `intelligenceOfIntelligences`, the tablet notes' Yods and "Bull", and
  the two changed Sources rows signed again; on `gate/data-020`,
  published by CI when main is pushed
  ([plan 080](080-open-source-packages.md#magick-data-020-14-november-2026)).
- 14 November 2026: `magick-data` 0.2.1, a patch from the provenance
  check: Cancer and Sagittarius had Leo's and Capricorn's permutations of
  the Name, now their own after 777, and the kameas' test and notes name
  Agrippa's two misprints the squares correct; the zodiac row signed
  again. On `gate/data-021`, published by CI when main is pushed
  ([plan 080](080-open-source-packages.md#magick-data-021-14-november-2026)).
- 14 November 2026: stage G, `magick-components` publishable: no longer
  private (still 0.0.0), `publish.yml` deciding, building and publishing
  each package on its own, the guards shared, the smoke test keeping the
  verified tarball, a Provenance table awaiting the owner's sign-off, the
  halls credited as drawn by magick-components (MIT) with their PNG pins
  moved, and the hub's card ready for npm; on `gate/stage-g`, not
  merged. The owner's steps to the first publish are G′
  ([plan 080](080-open-source-packages.md#stage-g-14-november-2026)).
  After the final review: `publish.yml` never publishes the components
  depending on a magick-data npm lacks (it waits for one the same run
  publishes), the decision refuses 0.0.0, the credit wording matches the
  files', and G′ bumps on a branch that reaches `main` only after the
  hand publish
  ([review](080-open-source-packages.md#stage-g-review-14-november-2026)).
  After the provenance check: rebased onto `gate/data-021` (magick-data
  0.2.1), the Hegemon's lamen a black cross on white, the shewbread's
  archangels named in Hebrew, five Provenance rows given their sources,
  and G′ merging only `gate/data-021` before the hand publish; the rose
  and candlestick rows wait for their versions
  ([plan 080](080-open-source-packages.md#the-provenance-check-14-november-2026)).
  Then the versions: the rose in the Equinox's order by default and
  Regardie's of 1939 (Kaph and Tau exchanged), with no sigil pin moved;
  the candlestick as *The Equinox* I(2)'s Diagram 17 (1909) by default
  and the modern arrangement byte for byte as `modern`, Zelator 2's pins
  moving in the candlestick alone; menus and notes on both pages, an
  optional `version` in the image API, and both Provenance rows settled
  ([plan 080](080-open-source-packages.md#the-roses-and-the-candlesticks-versions-14-november-2026)).
- 14 November 2026: `magick-components@0.1.0-rc.0` published by hand
  from `fa6ca3d6` (integrity as CI built it), and `main` fast-forwarded
  to it; the bump to 0.1.0, with `--expect-exists` for the components, is
  on `gate/components-010` for CI to publish once the trusted publisher
  is configured
  ([plan 080](080-open-source-packages.md#the-release-candidate-and-010-14-november-2026)).
- 14 November 2026: `magick-components@0.1.0` published by CI from
  `20d03cd1` through the trusted publisher, with provenance, its
  integrity the build job's; `latest` is 0.1.0
  ([plan 080](080-open-source-packages.md#010-on-npm-14-november-2026)).
- 15 November 2026: composable JSX halls (plan 084). Stage 1, strict
  per-tag hall node types, typed presets (Neophyte's altar
  `at="center"`) and the validator reading `undefined` as absent, is
  magick-components 0.2.0, published by CI with provenance, its integrity
  the build job's. Stage 2, `gd/hall/tags` (`import * as Hall`,
  `<GdHall><Hall.Floor>…</Hall.Floor></GdHall>`), `hallFromTags`,
  `defineHallTag` and `defineHallItem`, is 0.3.0, published by CI on
  16 November the same way, and 0.3.1, the final review's leftovers
  (a `null` hall, a client reference as root, `hall` with root
  attributes), published the same way that day; the halls' Provenance
  row, which names `gd/hall/tags`, was signed again on 17 November
  ([plan 084](084-composable-jsx-halls.md)).
- 19 November 2026: the copyright of Regardie's *The Golden Dawn*
  established from the Copyright Office's records: vol. 1 (1937) renewed,
  in US copyright to the end of 2032; vols. 2–4 (1938–40) never renewed,
  public domain in the US; all four in copyright to the end of 2055 where
  copyright runs for life plus 70 years. The site treats every volume as in
  copyright (facts and links only); AGENTS.md carries the rule
  ([plan 091](091-regardie-golden-dawn-copyright.md)). The rose sigil's
  Provenance row is signed again.
- 19 November 2026: the 72 angels' Rose Cross sigils on their pages
  (plan 088, stage S4), merged the same day: a PNG and an
  SVG per angel, prerendered at build under its page as the temple halls'
  files are, shown after the table with links to download them and to
  the generator; an `ImageObject` for each in the page's JSON-LD and both
  in the sitemap; the image route's copies marked noindex; the sigil a
  second share image, the two Lauviahs numbered, and the generator
  linking the angels' pages, with the embeddings refreshed; the halls'
  and sigils' copyright notice now names Gadi Cohen, not Magick.ly
  ([plan 088](088-rose-sigil-oracle.md#s4-the-angels-pages-19-november-2026)).
- 19 to 20 November 2026: the tablets page's layout and the tablets'
  names (plan 090), stages 1 to 4 merged, each gated. On a desktop the
  tablet sits beside its panel and stays in place, sized to the screen,
  with `?tablet=&version=` in the URL. magick-data's new
  `enochian/tabletNames` reads each version's names off the paths
  (holy names, King, Seniors, the Calvary crosses, the names above and
  below the bar, and in the Golden Dawn's versions the Kerubic and
  servient archangels with their Union letter), tested against the
  sources' printed lists. The page's Names tab lists them; hovering one
  rings its squares, choosing one dims the rest of the tablet and gives
  its detail (rotations, the other versions' readings, cited spellings,
  dictionary link), a square chooses its names, and the regions can be
  tinted; on a phone the grid stays in place while the list scrolls.
  The Tablet of Union is a fifth tablet on the page and the image route
  (refused with Dee's and Raphael's versions). The four Watchtower
  images' identity moved with the Union (their bytes did not), so a
  catalog re-identifies them once. Released as magick-data 0.3.0 and
  magick-components 0.5.0 (`Tablet`'s highlights), bumped on 20
  November and published by CI when `main` is pushed; the two Provenance
  rows they touch (`enochian/tabletNotes.json5`, `enochian/Tablet`) are
  signed 2026-11-20 at Gadi's word
  ([plan 090](090-tablet-layout-and-names.md)). TODO, from plan 090's
  follow-ups: a "grid only" view for laptops and wide but short screens,
  where the tablet leaves space beside it; open a name's dictionary
  entry in a sheet on the tablets page instead of leaving it; link back
  from a dictionary entry to its place on a tablet
  (`?tablet=earth&name=…`, with the chosen name in the URL); hash each
  tablet image's own readings only (a per-id input in the render
  registry, plan 032), so one tablet's data stops re-identifying the
  others; a Hebrew edition of the tablets page (its new strings are
  translated, the older copy waits for plan 086's T9b).
- 18 November 2026: rose sigils drawn by rule (plan 088, stage S2), on
  `gate/rose-sigil-oracle`, not merged: the package plans and places a
  sigil by the Golden Dawn's rules; the oracle passes all 72 names and
  every figure of its corpus but 190 listed known failures (mostly
  A‑B‑A‑B‑A words with far-apart letters), each flagged by the engine; the page, the image route
  (under its own profile, `magickli-rose-sigil-image-v1`) and the debug view draw with it, each
  word its own sigil. The COBYLA optimiser is retired: its source is kept
  as `roseSigilOptimizer.ts.old`, `gd/roseSigilOptimizer` and `nlopt-js`
  are gone from the package and the app (a breaking change, released as
  0.4.0: bumped on 19 November, published by CI when `main` is pushed),
  and the engine is exported for the kamea
  ([plan 088](088-rose-sigil-oracle.md)).
- 13 November 2026: Dependabot alerts #362 (zod), #364 (glob) and #366
  (minimatch) fixed by a `@vercel/functions` bump and parent-scoped
  overrides of Serwist's exact zod and glob pins (glob 14 checked against
  Serwist's calls); #363 (deepmerge, no fix) is declared by
  `@svgr/plugin-svgo` but never imported, for Gadi to dismiss. Recorded in
  [plan 066](066-october-dependency-refresh.md#13-november-2026-dependabot-alerts),
  with when to drop the overrides.

- TODO: rose sigils after plan 088's S2: Gadi's review of S3's
  side-by-side sheet against Vaughan (built, local only); S5, the kamea profile;
  and the A‑B‑A‑B‑A class the engine cannot place
  ([plan 088](088-rose-sigil-oracle.md#stages)). S4 is merged (below).
- TODO (Gadi, 21 November 2026): the angels' rose sigils on the
  `/kabbalah/yhvh/72angels` summary page too, collapsed by default,
  deciding when the images load (on expanding, or lazily).
- TODO (Gadi, 21 November 2026): how the sources present a sigil. Is a
  name lettered round a ring the norm, or one author's convention?
  Vaughan (2020) sets only the name's letters round a band, with no
  rose; Lenain's 1823 plates (plan 031's follow-ups) and the Lévi seals
  PDF in `~/Documents/Magick/` are not yet checked for it. And which
  conventions met in plans 088 and 093 are worth offering as options: a
  ringed name; Agrippa's style (circles at both ends, U returns, capped
  crooks, closed outlines: decision 4's alternative in plan 093);
  Agrippa's reductions (ר on 2, ל on 3, י and א as one turn) beside the
  Golden Dawn's; Vaughan's two beads for a doubled letter on a straight
  pass.
- Kameas and their sigils ([plan 093](093-kameas-and-their-sigils.md)):
  every stage built on `gate/kameas`: the planetary names and their
  characters in magick-data, the kamea sigil engine, the seven seals,
  `KameaSigil`, the generator at `/astrology/kamea/sigils`, the hub
  `/astrology/kamea`, seven kamea pages and 16 name pages, released as
  magick-data 0.4.0 and magick-components 0.6.0. TODO: a long name's
  card art in two rows; the Enochian hint-table test's timeout under
  load ([plan 093](093-kameas-and-their-sigils.md#stages)).
- The tablets' pyramids ([plan 095](095-tablet-pyramids.md)), 23–24
  November 2026: stages 0 to 5 on `main`. magick-data computes every
  square's four sides from the Golden Dawn's rules, tested against the
  Equinox's plates and vol. 4 (released in magick-data 0.5.0); the
  tablets page's Squares tab shows one square's pyramid with its
  attributions, god and sphinx; *Draw as pyramids* draws the whole
  tablet so, with a colour key, released as magick-components 0.8.0
  (`Tablet`'s `pyramids`), published by CI when `main` is pushed; the
  image route draws them under a slug and profile of their own
  (`enochian-tablet-pyramids`), linked from the page and the component
  explorer, the flat tablets' images unmoved. On 24 November:
  *Symbols on the sides* draws each side's
  symbol on the whole tablet, outward (on its side's outer edge, as
  corrected below) round a top a third of the square, with a switch to stand them upright, in the URL, the
  downloads and the image (`symbols` on the same slug and profile),
  released as magick-components 0.9.0 (`Tablet`'s `pyramidSymbols`,
  `enochian/pyramidMarks`). The Squares tab's large pyramid starts
  outward too (Gadi, 24 November). The tablet in 3D is
  [plan 101](101-tablet-in-3d.md).
  Corrected 26 November 2026: "outward" now stands each symbol on its
  side's outer edge, head toward the top, as Regardie's drawings (vol.
  4, pp.294 and 296) have them, where it had turned each head outward;
  which way the Order itself painted them is not settled;
  the page cites p.295 for the colours only and the Equinox's plates for
  the upright option; image profile v3, magick-components 0.9.1.
- The tablets' own pages ([plan 100](100-tablet-pages-and-images.md)),
  26 November 2026: `/enochian/tablets/earth`, `/air`, `/water`, `/fire`
  and `/union`, each with its lede and note, its names linked to the
  dictionary, the difference counts and its sources, and two images
  (flat, and as pyramids with their symbols outward, in the Golden
  Dawn's version) published as PNG and SVG under the page, in the
  sitemap, structured data and its own social card. `/api/render`'s
  tablet images are now `noindex` in every version. TODO: the pages'
  `Sources` link through magick-data's `sourceUrl` rather than the
  works registry's `<Cite>` (AGENTS.md, reference work, rule 4), as the
  hub's do; move both together.
- The tablet in 3D ([plan 101](101-tablet-in-3d.md)), built 27 November
  2026: the whole tablet as pyramids in WebGL (three.js 0.187), an
  *In 3D* switch after *Draw as pyramids* (`3d=1`), highlights and
  picking as on the flat drawing, a *Full screen* button (the browser's
  full screen where it has one, a window-filling dialog on an iPhone)
  for turning with a finger, keys, and nothing loaded or precached until
  asked (172 KB gzip, checked at build by `checkThreeBuild.mts`). TODO:
  the first frame on a GPU at 4× throttle, 60 fps on Gadi's phone, and
  Safari and Android Back on a device. Follow-ups,
  each with its trigger, are in the plan's last section: the relief mode,
  WebXR (the tablets in their quarters, the Union on the altar), turning
  inline on touch, picking in the full window, links from the tablets'
  own pages, a movable light, a move into magick-components.
- The 3D tablet's look ([plan 102](102-tablet-3d-look.md)), built 28
  November 2026 on `gate/102-tablet-look`: Gadi's look E from the spike
  (a key light 34° up from the front left and a faint fill, both fixed
  to the tablet; pyramids a quarter high; a chamfered plinth in the
  theme's ground colour, which picking ignores; a soft contact shadow; a
  card's grain kept off the marks and a crease under each flat top), the
  home view at 45° and the fit centred both ways, turning about a point
  on the tablet with the camera kept above the tops and the tablet kept
  whole and centred from every side. 1,704 counted lines
  (ceiling 1,750) and 174.1 KB lazy gzip; about 20 ms a frame at 375 px
  and 57 ms at 1,440 px at 4× throttle on SwiftShader, as the spike. TODO:
  Gadi's checks on a GPU and his phone (101's) now cover the grain's
  shimmer too.
- The tablets tool's script switch, 28 November 2026 (Gadi's request):
  the 3D view draws the tops' letters in the Enochian font too, so the
  switch no longer rests in 3D. The mark sheet module gained a layer,
  added to the sheet's SVG before it is rasterised, that redraws each
  letter's cell in the font, set as the flat drawing sets it (bold, 4
  units smaller, a stroke standing in for the bold the outliner does
  not make up); one script at a time keeps the cells at 186 px, and
  one texture at a time keeps plan 101's memory budget (switching
  rasterises the sheet again). Lazy JS 186.7 KB gzip. The
  Names tab spells its names, a version's letters, rotations and the
  other versions' and sources' spellings in the font, each isolated
  (so lists keep their order in a left-to-right page), the normalised
  names drawn in capitals by CSS, as the site sets Enochian words,
  while a screen reader reads them as before; the
  words around them stay in the interface's language. Left in Latin on
  purpose: the chosen name's sentence (also the live region's) and its
  dictionary link, which read the name in words. The Squares tab
  follows it too (29 November): its angels, Union letter and square's
  letter, and the large pyramid's top (set as the flat tablet's), with
  the helpers shared from `tablets/Spelling.tsx`.
- Two fingers turn the 3D tablet
  ([plan 103](103-tablet-3d-two-finger-touch.md)), 29 November 2026 on
  `gate/103-two-finger-touch` (Gadi's request): inline on a phone, as on
  an embedded map, one finger still scrolls the page and taps a square,
  while two fingers turn the tablet by the motion they share and zoom
  by a pinch, in the full window too, where one finger still turns. One
  finger scrolling over the view, or the plain wheel, shows a cover
  ("Use two fingers to turn the tablet.", "Use Ctrl and the wheel to
  zoom.", ⌘ on a Mac), which goes 1.5 s after; ⌘ with the wheel now
  zooms as Ctrl does. A page the reader has zoomed keeps two fingers to
  pinch it back out. Checked in Chromium with mobile emulation at 320,
  375 and 768 px and with a mouse at 1,440 px. 1,982 counted lines
  (ceiling raised to 2,000 by Gadi) and 187.7 KB lazy gzip. TODO: Gadi's
  phone check;
  Safari on an iPhone is unchecked, a gap Gadi accepted (the full screen
  remains the way to turn if it fails there).
- The 3D tablet closer, toward the pointer, and with buttons
  ([plan 105](105-tablet-3d-closer-and-controls.md)), 29 November 2026
  on `gate/105-closer-and-controls` (Gadi's request): the fit leaves a
  margin of 3.5% of the frame on every side, which ends the full
  window's crop, and the box takes the shape at which both axes bind
  (1.67 a Watchtower, 2.06 the Union; the plan's 1.56 and 1.91 came
  from the old fit, see As built). A Watchtower zooms in until a
  square spans 80% of the view's shorter side (about 0.126 from 0.25).
  Zooming heads for the point under the cursor, the pinch or the
  fingers, and zoomed in the point looked at stays put through turns
  and tilts, within a region that grows to the whole tablet at the
  closest zoom and is plan 102's centre again from a zoom of 1. Zoom
  out, zoom in, turn anticlockwise (↺) and turn clockwise (↻) buttons
  sit as two joined pairs at the row's end, the turn pair in that order
  in Hebrew too;
  the full window's row is above the tablet and its hint below it.
  Checked in Chromium on a production build by CDP probes. 2,188
  counted lines (ceiling 2,200) and 188.8 KB lazy gzip. TODO: Gadi's
  phone and Safari; Gadi to confirm the 1.67 and 2.06 boxes.
- The Enochian pyramids' own page
  ([plan 104](104-tablets-3d-page.md)), 29 November 2026 on
  `gate/104-pyramids-page` (Gadi's request): `/enochian/tablets/pyramids`
  opens the 3D view of Fire (a picker for all five, `?tablet=`), its code
  loaded after the page's load on idle, with a still as its poster until
  the first frame, the view sticking beside a 32rem column of text from
  1,200 px. A tap names the square with a link into the tool's Squares
  tab. The hub's pyramid section moved here, rewritten, every fact cited
  to its page; the hub keeps a summary under the same id. Each tablet's
  page gains its own still. The stills are fingerprinted by the values
  that decide them, and a test fails when one goes stale. After a
  fresh review (30 November): no layout shift as the view arrives, the
  full window's dialog loaded on first use, the Children of Horus
  reading labelled ours, the sphinx's tail confirmed on p.311; after a
  second, the lazy full window takes one history entry however often it
  is pressed while its code comes, and fetches it again after a failed
  load. 2,172 counted lines (ceiling 2,200), 191.9 KB lazy gzip, 324 KB
  first load, 51 KB over a text page's (the hub 417 KB); the six stills
  829 KB (ceiling 1.0 MB). Search Console (30 November 2026, design 11):
  since 1 August no `/enochian/tablets` page had an impression, and
  since May no query mentioning pyramids reached the site; "enochian
  tablet" and "enochian tablet of union" landed on `/enochian` (1 and
  2 impressions, positions 41–47), so the move cost nothing. TODO: the
  Hebrew interface checked in the browser; Safari and Gadi's phone. The
  light `magick-components` entry for the tablets' colours and
  proportions is built (plan 107): this page's first load 319.0 KB,
  46 KB over a text page's; with the pyramids' sides built on the
  server (plan 108) 304.9 KB, 32 KB over.
- Moving across the 3D tablet
  ([plan 106](106-tablet-3d-panning.md)), 30 November 2026 on
  `gate/106-panning` (Gadi's request): a right-drag, Shift-drag or
  Ctrl-drag grabs the ground and keeps it under the cursor, and W, A, S
  and D by position (or Shift with the arrows) move along the way the
  reader faces, at any zoom; a move opens the whole tablet to the point
  looked at, so turns and tilts go about it, zooming in keeps it, and
  zooming out eases it back to the centre at the farthest zoom (below
  the fitted zoom plan 105's rules stand). A mouse's menu on the view is
  not shown, and the one a right-drag's release opens is swallowed once.
  The mouse hints and the keys' description say how. Plan 104's
  follow-ups: the first open after a preload draws the full window in
  the click, a polite "Opening the full screen…", the preload on the
  press, and the busy button `aria-disabled`. Checked in Chromium on a
  production build by CDP probes. After two reviews a turn, tilt or
  resize raises a narrowed region's share as far as keeps a moved point
  (a point brought there by zooming alone turns as plan 105's did), and
  a move keeps it on the tablet's own area. 2,274 counted lines (ceiling
  2,300) and 192.5 KB lazy gzip. TODO: Gadi to confirm that only a moved
  point is held through turns; the menu on Windows, a Mac's Ctrl-drag
  and trackpad, Firefox and Safari, Gadi's phone.
- Held keys and a lighter first load
  ([plan 107](107-tablet-3d-held-keys-and-first-load.md)), 30 November
  2026 on `gate/107-held-keys` (Gadi's request): a key or a step button
  pressed moves exactly its step, eased over a tenth of a second unless
  the reader asks for less motion; held past 0.3 s it glides on, half
  the view's width, 60°, 45° or ×2 a second, easing in and out, keys
  combining at one key's speed and opposites cancelling. Every hold is
  let go where its release may be lost (the view's or window's blur, a
  hidden page, a modifier, a menu shown, the full window opening or
  closing), and pauses during a drag, a grab, two fingers or a pinch.
  The viewer ticks once a frame and draws only frames whose camera
  moved. `magick-components` 0.10.0 adds `enochian/tabletStyle`, the
  tablets' colours and proportions alone, which the 3D view and the
  page's key now use: the pyramids page's first load 319.0 KB (from
  324.1), the lazy JS 194.1 KB. 2,606 counted lines after the review's
  fixes (ceiling 2,650, Gadi's). Checked in Chromium by CDP probes;
  the speeds as built feel right to Gadi. TODO: publish `magick-components` 0.10.0 (Gadi); Safari, Firefox,
  Windows, a Mac's keyboard, a real phone and a screen reader. (Design
  12, the pyramids' sides on the server, is plan 108, built.)
- The 3D view's keys in a dialog
  ([plan 110](110-tablet-3d-keys-dialog.md)), 30 November 2026 on
  `gate/110-keys-dialog` (Gadi's choice of a keyboard drawing, 1c): "?"
  on the view, or the "?" button ending the mouse's hint, opens "Keys",
  the keys on a keyboard in their groups' colours with a table of caps
  and plain words, in Hebrew too; "?" again, Esc and Close close it,
  and in the full window it opens inside it. Loaded on demand (4.1 KB),
  the lazy 3D JS 189.9 KB. Gadi's answers recorded in the plan,
  including that the full window stays when the browser's Esc leaves its
  full screen under the dialog. TODO: how each real browser hands over
  that Esc; Safari, Firefox, a real phone, screen readers.
- The 3D kit for the next 3D work, 30 November 2026, no numbered plan
  (Gadi's request: keep the 3D code and UX discoverable, reused and
  consistent): the `magickli-3d` skill
  (`.agents/skills/magickli-3d/`: the map of general and tablet-specific
  code, the UX contract, the size and loading limits, the reuse rule,
  how to verify, plans 101 to 110 and their pitfalls), the browser
  probes committed as `scripts/three-probes/` (six probes and a runner
  that builds with `.env.ci` only, serves on 127.0.0.1 and stops it;
  not in the gate), `src/three/README.md`, and a line in AGENTS.md. All
  six probes passed from the repository on a fresh build. Nothing in the
  app changed.
- Enochian pronunciation as text
  ([plan 111](111-enochian-pronunciation.md)), 30 November 2026 on
  `gate/111-enochian-pronunciation` (Gadi's "Let's do it"): every
  dictionary entry that is a single word shows a reading in four styles,
  chosen by chips (GD · Regardie, GD · Crowley, Dee · Modern, Dee ·
  1580s; `?say=` in the URL), as a respelling with the IPA beside it, and
  opens on How? the rules that made it, letter by letter, each linked to
  its evidence. Dee's notes and Crowley's forms are shown as attested,
  with their pages. Three pages: `/enochian/pronunciation` and its Golden
  Dawn and Dee rules. Rules from Dee's notes, the Golden Dawn readers'
  recordings (figures only), Hart through Jespersen and Bullokar through
  Plessow. 2,933 counted lines (ceiling 3,000, Gadi's). The second landing,
  the same day on `gate/111-pronunciation-method`: the measuring scripts
  (`scripts/enochian-pronunciation/`, reading the engine through `pnpm
  enochian:pronounce`) with their README, every recording figure
  re-measured on the engine, Dee's lone Q as quu, and the overview's
  recordings section. TODO: Safari; the Hebrew interface once these pages
  have Hebrew editions; audio per word (now plan 113) and the Keys read
  aloud (plan three).
- The names' dictionary entries in a popup
  ([plan 112](112-tablet-names-dictionary-entry.md)), 30 November 2026
  on `gate/112-names-entry` (Gadi's choice, layout B, and "Signed off,
  build it"): each name in the tablets tool's Names tab ends with a book,
  then a chevron that turns when the name is open. The book opens the
  name's dictionary entry (its script, the pronunciation chips, meanings,
  gematria and "Open in the dictionary") in a popover from 900 px and in
  the dictionary's bottom sheet below; Back closes it. The dictionary
  offers it to any page (`dictionary/EntryPopup.tsx`, given a word),
  with every entry in one prerendered `/enochian/dictionary/entries.json`
  (29.5 KB gzipped) fetched with the popup's code (18.0 KB) on the first
  press. The style starts from the tablet's version, and a pick holds for
  the visit. The tool's first-load JS 420.3 KB (from 418.7); the
  dictionary's and translator's about 1.1 KB more, from webpack's split
  of the modules they now share with the popup. Checked in Chromium by
  `scripts/names-probes/` (71 checks) and plan 110's keys-dialog probe.
  1,357 counted lines (most of it tests; ceiling raised to 1,400 and
  the 1.1 KB accepted, Gadi's). TODO: Safari, Firefox, a real phone,
  screen readers.
- Enochian pronunciation audio
  ([plan 113](113-enochian-pronunciation-audio.md)), 1 December 2026 on
  `gate/113-pronunciation-audio` (Gadi's "Commit and build"): a speaker
  beside every reading, wherever one is shown, plays a synthetic voice
  (George, ElevenLabs through the AI Gateway) reading the engine's IPA
  for a dictionary word in the chosen style. A clip is rendered on first
  play and kept in R2 under `pronunciation/` by a key covering
  everything the voice is sent; stored clips are immutable and cached by
  the CDN. New renders have their own daily limits (100 a client, 2,000
  for the site; decision E: like search, not the AI allowance). 886
  counted lines (ceiling 1,200). TODO: Andrew (Azure) once its key and
  region are in the environment; a real R2 round trip and the CDN on a
  deployment; Safari and iOS; S1, listening to the voices' readings;
  pre-rendering the full sets once generation is stable; a speaker on
  the translator for whole translations (after plan three).
- The Keys' words in the entry popup, and other spellings
  ([plan 114](114-keys-words-and-spellings.md)), 1 December 2026 on
  `gate/114-keys-spellings` (Gadi's "go ahead and implement", in his
  absence): a word of the Keys opens the dictionary's entry popup under
  its place, Dee's English, the Golden Dawn's form and the row's note;
  two headwords (NORMOLAP) show both, and a word with none shows its
  reading from its spelling, without a speaker, and its other places.
  `WordPanel` and the entries the page shipped (11.9 KB gzipped) are
  gone for a headword map (1.3 KB gzipped) and the absent words'
  reasons (0.4 KB). The test's list of 104 words became `keys/keySpellings.ts`, read
  by `findParts` everywhere (the Keys, "In the Keys", the translator,
  whose `CHECK_VERSION` is now 3): 25 words have no headword. Every
  entry gains "Other spellings" (`spellings.json`, 3.4 KB gzipped) with
  witness, page, places and our reading; the dictionary's search finds a
  headword by them (CAOSAGO finds CAOSGO). Leitch is `leitch2010`, cited
  unlinked. Reviewed (adversarial) and fixed the same day. 1,805
  counted lines, over the 1,500 ceiling. Gadi, back the same day,
  accepted the build, the ceiling and the decisions taken in his
  absence but the first: the table moves to `magick-data`, probably with
  the next Keys or dictionary work. TODO: that move (a package release);
  Safari and a real phone, screen readers, first-load JS after a build,
  the expert's answers (plan 082) for the readings left to the expert.
- The keys of a board seen from above
  ([plan 109](109-tablet-3d-strategy-keys.md)), 30 November 2026 on
  `gate/109-108` (Gadi's choice): W, A, S and D or the arrows move the
  viewer across the tablet, Q and E turn the view (Q turning left, so the
  tablet clockwise, as the right-hand turn button), R and F or Page Up
  and Page Down tilt it, + and − zoom, 0 resets; all by position, Shift
  changing nothing, Ctrl, ⌘ and Alt left to the browser. Taps step and
  holds glide as plan 107's. The keys' description says so, in Hebrew
  too. Supersedes plan 107's arrows-turn note. Checked in Chromium by the
  updated CDP probes. 2,593 counted lines. TODO: Gadi's feel; a real
  AZERTY or Hebrew keyboard, Firefox, Safari, Windows and a Mac.
- The pyramids' sides worked out ahead
  ([plan 108](108-tablet-3d-sides-ahead.md)), 30 November 2026 on
  `gate/109-108` (Gadi's "Build it"): the 3D model reads each pyramid's
  sides from compact data (an element digit and a mark's place a side,
  one ink table by element) instead of running the Golden Dawn's rules
  in the browser. The pyramids page sends all five tablets' sides with
  its prerendered HTML (2.2 KB gzipped); the tool works them out from
  the rules its first load already has, once a tablet and version; the
  Squares links read which versions have pyramids from their own table.
  The model is bit for bit today's for every tablet, version and
  mirroring, and the stills' fingerprints did not move. The pyramids
  page's first-load JS 304.9 KB (from 318.4), its document 2.3 KB more
  gzipped, the lazy 3D JS 189.8 KB (from 194.1); a first tap of a
  square fetches the rules then (18.8 KB, unless the tool's route was
  prefetched). Static guards and the build check keep the rules off the
  page and out of the 3D code. 2,587 counted lines. TODO: Safari,
  Firefox, a real phone.
- The export controls ([plan 097](097-export-controls.md)), 23 November
  2026, on `gate/export-controls`: one row per format under every
  drawing (SVG and PNG, each with Save, Copy and Link), image links
  copied with Open in the confirmation, nothing under the box, and
  "Copy page link" replaced by the app bar's Share, which the rose
  sigils, kamea sigils and geomancy reading hand their link (personal
  pages never write typed text into the URL, plan 027); on 24 November
  a last row in the box, "This page", with the same Share and a hint
  ("Includes what you entered" on personal pages). TODO: PDF as a
  third row; the candlestick's version in its URL; Share by hand on
  Android, Firefox desktop and Safari
  ([plan 097](097-export-controls.md#follow-ups-not-in-this-plan)).
- Temple join codes ([plan 098](098-temple-join-codes.md)), 24 November
  2026, on `gate/098-temple-join-codes`, closing input-audit finding M2:
  the server makes every code (20 Crockford base32 characters, 100 bits)
  and admins can only make a new one or turn invitations off; each
  account may miss ten lookups a UTC day, on the join page and the join
  together. Migration 0030 replaces every existing code, so links and QR
  codes handed out before the release stop working. TODO: tell the
  admins of production temples to hand out their new links.
- Rate limiting for the public component image routes, the TODO from
  plans 027, 088 and 093, done 24 November 2026: personal images
  (`kamea-sigil`, `rose-sigil`, `astro-geomancy-chart`) count against
  daily per-client and site limits on each fresh render (`src/limits`),
  and the Vercel Firewall allows 20 a minute an address on them and 600
  on the other render routes ([limits README](../src/limits/README.md)).
- Outlined image size ([plan 099](099-outlined-image-size.md)), 24
  November 2026: a sigil's repeated square or rose is drawn once and
  reused (the Moon's 32 one-letter words, 6 MB to 0.2 MB), and every
  outlined image's coordinates are rounded to a hundred-thousandth of the
  drawing, so every image profile moved. Published offline bundles keep
  their bytes; each ritual's next publication draws the new images.
- 10 November 2026: Bing Webmaster Tools has magick.ly (and the old
  magick.li); each production release tells IndexNow (Bing, Yandex and
  the other participating engines; not Google) which pages changed:
  `scripts/indexnow.mjs` fingerprints every sitemap page before promotion
  and after, and submits the changed, new and removed ones. The key file
  is `public/<key>.txt`; the key is public by design. A failed snapshot or
  submission never fails the release.
- 11 November 2026: the planet pages ([plan 078](078-planet-pages.md)).
  Search Console had `/astrology/planet/sol` as "Discovered – currently
  not indexed", and the fifteen pages 4 impressions since August. They
  now lead with the names readers search for ("Sun (Sol) ☉", "North Node
  (Caput Draconis) ☊"), the seven planets have a Day row, the eight thin
  rows have texts in our own words from public-domain sources, the
  spheres list the ten heavens, and every planet description is 110 to
  160 characters. TODO: two weeks after release, read the planet pages'
  indexing state again; the grades and sephirot share the problem and
  wait on that measurement.
- 13 November 2026: no page in the sitemap has a meta description under
  110 characters, which Bing reports as too short. The planets were done in plan 078; the other
  13 short pages are fixed. Four hubs (`/astrology/zodiac`, `/gd/grades`,
  `/help/ritual-pug`, `/kabbalah/yhvh`) have new texts, accepted by Gadi.
  The grades now name their order and, where they fit, the grades on
  either side; the paths give their letter's glyph and meaning; the
  angels give their degrees of the zodiac; a Lenain chapter with no
  subtitle takes its English title. 94 descriptions change, and the tests
  hold every public, entity and chapter page to 110–160 characters. Found
  on the way: the zodiac table printed its dates as raw data and called
  Taurus "Bullm"; both fixed, the second in `magick-data` (a patch for
  the next npm release). The ten heavens on the sphere pages have row
  headers and a name. Not covered: a public SQL ritual's description
  (`src/app/doc/[_id]/page.tsx`) is its title and 85 characters, so a
  short title gives under 110; those pages are indexed but not in the
  sitemap.
- Done by 9 November 2026: Search Console lists only `/sitemap.xml`
  (197 pages, 28 images), last read 6 November with no errors;
  `/sitemap-0.xml` is gone ([plan 028](028-seo.md#follow-ups)).
- 9 November 2026: SEO and speed are measured with Vercel Web Analytics
  and Speed Insights (`src/analytics/`), next to Search Console. Public
  pages report their path; any other page reports only its section
  (`/temples/*`), unknown paths `/*`, and no query string, because private
  rituals, temples and invite passwords live in paths. After any private
  page, Speed Insights sends nothing until a full load, since its vitals
  carry CSS selectors from the measured page. Accepted limits: repeat
  views of one private section count once; an outside site's referrer
  is sent as its browser exposes it (its origin, under the default
  policy). Web Analytics was turned on in the Vercel project on
  9 November. On 13 November Speed Insights was checked: on, and a live
  page sends its vitals. Its scores are read in the Vercel dashboard
  only, and from 9 to 13 November the site had about 130 visitors, 9 of
  them from search, so they will be thin for a while.
- 13 November 2026: Lighthouse (mobile, three runs a page) found pages
  quick to load (LCP about 1 s, CLS 0, server about 60 ms) but the main
  thread blocked for up to 17 s. The closed drawer and title menu are
  kept mounted: the menu hidden with `visibility: hidden` in the
  viewport, the drawer just off its edge. Next 16 prefetches every link
  within 200 px of the viewport, hidden or not, so every page fetched
  and parsed the code of every page they list,
  among them the chat's 1 MB chunk (the AI SDK, zod, react-markdown and
  every Prism language). Blocking that chunk took the angel page from
  69 to 93-96. Their links now prefetch only while their menu is open
  (`src/app/MyAppBar.tsx`), which halves the JavaScript a page downloads
  (about 2.7 MB to 1.4 MB unzipped on the planet, angel, 72 angels and
  hall pages). Timings re-measured on a loaded machine were too noisy to
  report; re-measure the live site after release. TODO: visible links
  to `/chat` still prefetch that chunk: the home page's first screen,
  and the footer's on any short page or once a reader nears the end.
  Only a lighter chat page closes this: load its Markdown and
  highlighter lazily, or use Prism's light build with a few languages. TODO: the hall page draws
  for 2-7 s on a phone CPU even without the chat chunk; profile it. TODO,
  from Lighthouse: no page has a `<main>` landmark; the 72 angels page
  logs React hydration error 418 and has a link whose text is "here",
  and its 72 header links are small touch targets; the angel pages'
  trail link is low in contrast.
- 9 November 2026: on-site search work (breadcrumbs, a footer, section
  and tool text) in [plan 071](071-on-site-search.md), from a Search
  Console audit: 3 clicks in 28 days, most sitemap pages unseen. Stages
  1 to 4 are released; stage 5, the section and tool text, was built
  10 November on `gate/onsite-texts`, stacked on `gate/enochian-keys`.
  TODO: other American spellings in the data (such as "favor",
  "fulfill", "savior") stay until the language packs; Gadi chose
  "Splendour" alone for now.
- 10 November 2026: the geomancy credits checked against Gadi's copy of
  *The Golden Dawn Journal, Book 1: Divination*, edited by Chic Cicero and
  Sandra Tabatha Cicero (Llewellyn, 1994). The essay is Mitch and Gail
  Henson's "By the Signs of the Earth: Geomancy in the Golden Dawn",
  pp. 145-175; the reading's invocation is on p. 155, and the data's
  pages (147, 162, 164) fall in it. Both pages and the data files named
  it until plan 075 replaced its wording the same day. The other slips
  the stage 5 review found were fixed the same day: "ofThe", "Geomanic",
  the reference's and the reading's headings (now `h2`s) and the two
  `h1`s on `/books` and the book's own page.
- 10 November 2026: the geomancy texts no longer use the Hensons'
  wording ([plan 075](075-geomancy-own-words.md)). The figures' meanings
  and the house table are the Golden Dawn's, from Crowley's "A Handbook
  of Geomancy" (*The Equinox* I(2), 1909), abbreviations spelled out and
  "evil" read "unfavourable"; the houses and the reading's invocation
  are in our own words, from Agrippa's *Fourth Book* (Turner, 1655) and
  *Liber O*. Both pages credit those sources.
- 10 November 2026: the Enochian Keys complete and checked in
  [plan 073](073-enochian-keys.md): most Keys lack their Enochian (676 of
  1,014 rows), the 2023 text's source is unknown, so all of it is
  re-derived from Casaubon (1659) and Crowley (1912), with both
  traditions' readings and the nineteenth Call. Built 10 November on
  `gate/enochian-keys`. TODO: Dee's own copy, Sloane MS 3191, when the
  British Library's images return: his accents, the words Casaubon's
  print lost (Keys 13 to 16) and his Aethyr spellings, listed in
  [plan 083](083-british-library-needs.md); an expert may answer
  sooner ([plan 082](082-enochian-expert-questions.md)).
- 10 November 2026: English search in the Enochian dictionary, with a
  revamp of its page, in [plan 074](074-enochian-dictionary-search.md).
  The two boxes (Latin, and Enochian right to left) hold one query,
  searched both ways at once and grouped. Every row carries a meaning,
  in the prerendered HTML too. An Enochian keypad types by glyph. The
  entry opens beside the list or in a sheet, with where the Keys use
  the word. Links keep the search (`?q=`, `?w=`). Built 10 November on
  `gate/enochian-dictionary-search`. Its dark mode came with
  [plan 076](076-dark-mode.md) (step 4 checked the page in dark);
  TODO: the keypad is unchecked on iOS Safari (no device).
- 11 November 2026: dark mode, built on `gate/dark-mode`
  ([plan 076](076-dark-mode.md)). Pages follow the device's setting,
  with a Light / System / Dark switch at the foot of the menu drawer; the
  "Midnight" palette; black line art re-inked and dense drawings on a
  light plate, while downloads, server images, OG cards, help
  screenshots and print stay light. The ritual reader's dark colours and
  role names are Gadi's choice of 11 November. MUI's CSS variables and
  its inline colour-scheme script keep prerendered pages static with no
  flash. Light mode is pixel-identical to `main` on every page checked,
  and every commit passed the CI-equivalent gate. TODOs in the plan's
  follow-ups (account-wide choice, dark help screenshots, PWA splash);
  Safari and iOS are unverified (no device).
- 11 November 2026: FrankRuehl CLM, which is plain GPL-2, replaced by
  Frank Ruhl Libre (SIL OFL 1.1) in [plan 079](079-frank-ruhl-libre.md):
  the Hebrew text font is one self-hosted variable subset with an added
  upper dot (U+05C4) for Lenain and the angels' pointed names, and the
  halls' Hebrew is Frank Ruhl Libre Bold, which moves every hall image's
  identity (profile v2). Built on `gate/frank-ruhl-libre`. TODO: the
  double precache of the text font and a doubled dagesh in one angel
  name ([plan 079](079-frank-ruhl-libre.md#follow-ups)); Safari unchecked.
- 11 November 2026: publishing `magick-data` and `magick-components`, and
  an `/open-source` section, planned in
  [plan 080](080-open-source-packages.md), not built. The hub states the
  licences and introduces both packages; each table has a page with its
  rows, relations as links and a field list generated by the data build;
  each component has an explorer page whose controls come from its props
  types through `react-docgen-typescript`. `magick-data` publishes first,
  by hand as a release candidate, then from CI with provenance;
  `src/components` becomes `packages/magick-components`. Reviewed by
  Fable, spiked (field manifest, docgen, a packed package in a Next
  fixture, the registry) and mocked up. Both npm names were free on
  11 November. Stage A (the package ready to publish, `publish.yml` with
  the packument rule, CI's dry run of the verified tarball) is built on
  `gate/data-publish` (rebased onto `c768e5b1`) and both its reviews
  applied: `id-token` only in a publish job that installs nothing, CI's
  registry check off the deploy path, CI publishing directly with
  provenance (Gadi); then a `prepack` guard npm under pnpm cannot pass,
  a dated sign-off column in the README's Sources, and registry
  refusals that check what npm has. Merged on 12 November, after the
  `npm` environment was created. The provenance clean-up (the copied
  planet and house texts replaced, the Enochian letters in both
  traditions, citations) is merged too
  ([plan 080](080-open-source-packages.md#the-provenance-clean-up-12-november-2026)),
  and Gadi signed off every Sources row the same day
  ([plan 080](080-open-source-packages.md#the-sign-off-12-november-2026)).
  `0.1.0-rc.0` was published by hand the same day and `0.1.0` from CI
  with provenance through the trusted publisher; on 13 November `next`
  was removed and tokens disallowed, which completes stage A′
  ([plan 080](080-open-source-packages.md#010-12-and-13-november-2026)).
  Stage B, the `/open-source` hub (the licences, a card per package,
  `/about` and the pages' open-source line linking it, its place in the
  bar, footer, sitemap and search), is built on `gate/open-source-hub`,
  not merged, with its review applied (the licence wording narrowed to
  what the repository bears out)
  ([plan 080](080-open-source-packages.md#stage-b-13-november-2026)).
  Stage E (13 November) is built on `gate/magick-components`, on top of
  stage B, not merged: `src/components` is the workspace package
  `packages/magick-components`, with no app imports left, explicit
  extensions, a strict check (64 errors to none), `ref` as a prop, the
  nlopt optimiser in its own module, `RoseSigilImage` drawing any text,
  `"use client"` on Mercury, Moon and RoseSigil only, the hall fonts with
  `gd-hall.css`, a README and a smoke test that builds a Next fixture
  under both bundlers; still private at 0.0.0. No render hash moved
  ([plan 080](080-open-source-packages.md#stage-e-13-november-2026)).
  A final review's nine findings are fixed on
  `gate/components-hardening`, not merged: moon-phase's BSD notice for
  the Moon's paths, the Moon's background as a prop, named errors for
  unknown Tree ids and rose letters, two stray Inkscape trees deleted,
  the fylfot's ink as a prop, a smoke-test leg against the registry's
  magick-data with a robust `--before`, and the Tree's ids and
  stylesheet scoped per instance with its fonts a prop. No render hash
  or pixel moved
  ([plan 080](080-open-source-packages.md#before-publishing-13-november-2026)).
  Gadi approved the Tree's markup change. The app's own credit for
  moon-phase is on `/about` and `/open-source`, from stage F.
  Stage C, the field manifest from the data build, a description for
  every table and all 272 field paths with a test that requires them,
  `/open-source/data` and a page per table (rows as anchors, links
  between them, the fields, a JSON detail pane; not indexed), is built
  on `gate/open-source-data` on top of the components hardening, with
  its review applied, not merged; the manifest stays out of the
  published tarball until Gadi signs off its Sources row
  ([plan 080](080-open-source-packages.md#stage-c-13-november-2026)).
  Stage F (13 November) is built on `gate/open-source-components`, on
  top of stage C, not merged: an example module for each of fourteen
  components, the `react-docgen-typescript` props manifest committed
  with a freshness test, a description for every component and prop,
  `/open-source/components` (a tile each, from `/api/render` where a
  contract exists) and an explorer page per component (drawn live,
  controls from the props types, the JSX, the props table), which load
  `nlopt-js` and `astronomy-engine` only on the sigil's and Mercury's
  pages, with its review applied (the picker, long names on a phone,
  JSDoc written for the package's readers, an image parity test), and
  rebased onto stage C; its last commit puts `/open-source`'s packages
  above its licences and adds the moon-phase credit
  ([plan 080](080-open-source-packages.md#stage-f-13-november-2026)).
  The chakras' seated figure, of unrecorded source since 2020, is
  replaced by an original drawn for the package on 13 November: a
  woman seated cross-legged, hands on her knees in the meditation
  mudra. Built on `gate/chakras-figure` on top of stage F, not merged;
  nothing pinned moved. Gadi approved its look on 13 November
  ([plan 080](080-open-source-packages.md#the-chakras-figure-13-november-2026)).
  The Moon's intelligence now shows both names, Agrippa's "intelligence
  of intelligences" and Shelachel, each with a note on its source, on
  the planet page and the geomancy reference, from a new
  `planet.intelligenceOfIntelligences`; built on
  `gate/moon-intelligence` on top of the chakras' figure, not merged
  ([plan 080](080-open-source-packages.md#the-moons-two-intelligences-13-november-2026)).
  Released as `magick-data` 0.2.0 on 14 November
  ([plan 080](080-open-source-packages.md#magick-data-020-14-november-2026)).
  On 13 November two drawings were found to come from sources the
  package cannot use: the planetary spirits' sigils were traced from a
  1994 Llewellyn printing (and were the Rulers' geomantic sigils, not
  Agrippa's seals), and the Air Watchtower's sigil was two fonts'
  glyphs. Both are redrawn as our own drawings in code after
  public-domain printings, Heydon's *Theomagia* (1663/4) and the
  Equinox's Plate X (1912), on `gate/pd-sigils` on top of the Moon's
  two intelligences, not merged; Air's pins and four halls' moved, and
  the explorer's page for the sigils and the search vectors follow
  ([plan 080](080-open-source-packages.md#the-sigils-sources-13-november-2026)).
  TODO for Gadi: whether the old files' git history matters.
  A review of the three stacked branches found nothing critical or
  high; its findings (777's and the Golden Dawn's names are variants of
  Agrippa's, Regardie's coloured sigils are not all after Plate X, and
  smaller wording, pins and plan fixes) are fixed on top of
  `gate/pd-sigils`
  ([plan 080](080-open-source-packages.md#review-of-the-stacked-branches-13-november-2026)).
  The home page has an Open source tile, drawn from our own
  components, and an Open source item in its list, on
  `gate/home-open-source`, not merged
  ([plan 080](080-open-source-packages.md#stage-b-13-november-2026)).
  The pages that show the sigils now link the scans they follow
  (Heydon's pp. 13 and 15, the Equinox's Plate X), and the
  public-domain pages among them (Heydon's two and Agrippa's p. CXLIX)
  are mirrored in `public/sources` (643,838 bytes, kept out of the
  precache) and open in a lightbox, on `gate/sigil-sources` on top of
  the home page's, not merged
  ([plan 080](080-open-source-packages.md#source-links-and-mirrored-pages-13-november-2026)).
  The Air sigil's four marks are named as the Golden Dawn names them,
  Yods, drawn as small flames (likely, by our inference, for the 4 over
  the T in Dee's Sigillum Dei Aemeth), and redrawn closer to the
  Equinox's Plate X, as its sinuous flames with a point at each end,
  centred over the stem (Gadi:
  no documented reason for the plate's offset), on `gate/air-yods` on
  top of the source links, not
  merged; Air's pins and four halls' moved, the Yods' paths alone
  ([plan 080](080-open-source-packages.md#the-air-sigils-yods-13-november-2026)).
  On a phone (below 600 px) the source dialog now opens zoomed on the
  outline, at 3× or more, showing a column's head or a line's start;
  wider screens fit the whole page, and reset still shows it, on
  `gate/source-zoom`, not merged
  ([plan 080](080-open-source-packages.md#source-links-and-mirrored-pages-13-november-2026)).
  The tablet notes' new text goes out with `magick-data` 0.2.0
  ([plan 080](080-open-source-packages.md#magick-data-020-14-november-2026)).
  The components' public API is settled before the first publish
  (14 November), on `gate/components-api`, not merged: PascalCase
  entries, one component each, named and default; the hall's twelve
  subpaths down to `gd/hall`, `gd/hall/presets` and an unstable
  `gd/hall/editor`; the Tree linking nothing and defaulting to the Tree
  page's look, its click handler gone; consistent props (`tablet`,
  `spirit`, `activeSephirah`, `text`, `ref`, `label`); American
  identifiers, with `centre` and `grey` still read in halls; trimmed
  exports; the Moon's drawing as `astrology/Moon` and the tiles as
  `MoonWidget` and `MercuryWidget`. No pin moved; the explorer's
  Mercury page redirects to `mercury-widget`
  ([plan 080](080-open-source-packages.md#the-api-before-publishing-14-november-2026)).
  After a second review the same day, on the same branch: the Moon
  refuses an invalid date rather than hang, the Tree is well-formed XML
  and stating its defaults draws the bare Tree, `activeSephirah` and the
  renamed `activeChakra` throw on ids they do not have, `label={false}`
  marks a drawing decorative, the spirit's `ink` takes `var()`, and
  `gd/hall` exports the types its own use, named `Hall…`. Still no pin
  moved
  ([plan 080](080-open-source-packages.md#after-the-review-14-november-2026)).
  TODO: with Gadi's go-ahead, stage G; stage E's and F's deferred
  items. Follow-ups:
  [plan 080](080-open-source-packages.md#follow-ups),
  [stage B's](080-open-source-packages.md#stage-b-13-november-2026),
  [stage E's](080-open-source-packages.md#stage-e-13-november-2026) and
  [stage C's](080-open-source-packages.md#stage-c-13-november-2026).
- 12 November 2026: the Enochian dictionary's and Keys' gematria named as
  Gerald Schueler's (EMPM, 1985), Gadi choosing a label over removal. All
  190 entries that carry it cite EMPM (a test keeps it so). Each value
  is marked EMPM with a note that it is his modern system, from Hebrew
  letter values through the Golden Dawn's attributions, and that
  neither Dee's angels nor the Golden Dawn assigned the letters number
  values (Leitch, *The Angelical Language* vol. I ch. 5; Laycock, *The
  Complete Enochian Dictionary* pp. 43–44); the pages' copy and the
  dictionary's meta description agree, and the search vectors are
  republished. Built on `gate/enochian-gematria`, on top of the
  provenance clean-up.
  TODO: the few number-words in the Keys that Dee's English gives as
  numbers (inconsistent, Leitch notes) could be shown as Dee's own
  numbers, if Gadi wants them. TODO: two values are no sum of their
  letters (BAEQUIB 186, the letters 196; BASM 110, perhaps BAZM's);
  check them against EMPM.
- 11 November 2026: an experiment drafted, not built, in
  [plan 077](077-enochian-translator-experiment.md): can an LLM given our
  dictionary, the Keys and our own grammar notes translate Enochian well
  enough to replace the planned neural network? Leave-one-Key-out on the
  19 Keys, scored against Dee's English and Casaubon's words, with
  thresholds for building a translator. $100 cap, mostly Opus 5.5. Leitch's
  *Angelical Language* vol. II is extracted locally for it, outside the
  repository. TODO: an Enochian expert's review, from the running list
  of questions in [plan 082](082-enochian-expert-questions.md). It was
  to come before any translator is shown to readers; on 13 November
  2026 Gadi decided that the lookup translator, in
  [plan 081](081-enochian-translator.md), ships before it, with a
  notice above its English-into-Enochian results.
- 13 November 2026: plan 077 run on new text ($25.74 of $100). With our
  data, Opus 5.5 reads the context rather than its memory and stays
  honest, meeting every bar for translating Dee's words both ways and
  joining words lookup can't. New sentences fail (18 of 60 accepted,
  against 40): within attested vocabulary three in four are accepted,
  but beyond it every model left gaps rather than coin a marked word.
  By the plan's rule the translator stays a lookup tool with a model's
  help; see its "Results". TODO: Gadi's spot check of a tenth of the
  judged rows.
- 13 November 2026: plan 077's round 2 designed, then stopped by Gadi
  before any code or call: under "never coin", English into Enochian
  is mostly a lookup problem. The product is to be planned separately;
  the recommendation is strict lookup with gaps that suggest the
  nearest forms, and a model reading Enochian into English. Lookup
  now ignores "(see …)" cross-references in glosses (CABA "govern,
  to; (see 'cab')" matched "see"), done in plan 081's step C. The
  dictionary glossed AR (`EMPM`) "the sun, to prtect", which
  kept lookup from matching "protect"; EMPM prints "protect" (p. 263),
  so it was our typo, corrected in plan 081's step B.
- 13 November 2026: an Enochian translator by lookup designed in
  [plan 081](081-enochian-translator.md), decision by decision with
  Gadi, reviewed by Fable and spiked. Gadi confirmed its proposals the
  same day, adding Leitch's spellings as input, and said to build it.
  Stage 1 is a script in the browser, both directions, never coining
  a word; stage 2, an AI reading of Enochian on the existing chat
  allowance, is outlined. The two fixes above were its steps B and C.
  TODO:
  `keys.json5` marks the rows whose English we divided
  (`englishSplit`) but not where each of Dee's units begins (his entry
  of two words glossed together, or a line we split over several
  words), which the notes give only in prose. Recorded as data, the
  reading line could mark a run's edge that cuts a unit (plan 081,
  decision 14). Key 12's SOBA (row 19) lacks the flag though DOOAIN's
  note says "whose name" is split over the two.
- 13 November 2026: questions for an Enochian expert gathered into one
  running list, [plan 082](082-enochian-expert-questions.md), from
  plans 077 and 081, the grammar notes and the Keys. Gadi means to
  finish as much as we can, then show the expert our work and ask
  whether they would help. Any work that raises a question only an
  expert can settle adds it there.
- 13 November 2026: what we need from the British Library gathered into
  one running list, [plan 083](083-british-library-needs.md): the
  tables' and the Keys' readings from Dee's own copy, Sloane MS 3191,
  whose images were still unavailable that day, and the doubtful
  readings.
- 14 November 2026: plan 081's stage 1 built on
  `gate/enochian-translator`, in steps B to G, each gated and
  adversarially reviewed, then a final review by Fable: the lookup
  translator at `/enochian/translate`, both directions in the browser,
  with the text only in the URL fragment, and an "as a sentence"
  preview in the dictionary from three words. Of the 60 test sentences'
  622 words, 45% get a form, 18% a rule chip and 37% a gap; Dee's
  English gives his word back on 946 of 1,054 rows. Its "Build notes"
  record what the build settled and its known limits. TODO: the
  follow-ups in
  [plan 081](081-enochian-translator.md#follow-ups) (Safari unchecked;
  parts of speech for "do"). The same day the sign-in link stopped
  sending the dictionary's text to the server as it was typed (a
  prefetch of its address, query and all; plan 081 has the details).
- 15 November 2026: a layout pass on the Enochian dictionary, built on
  `gate/dictionary-ux`
  ([plan 074](074-enochian-dictionary-search.md#the-layout-pass--15-november-2026)):
  on desktop the list and the pane scroll on their own and the page's
  text fills the pane until a word opens; on a phone an info button
  shows it. Site-wide, the spacer under the app bar now matches the
  bar, which covered 8px of every page from 600px wide.
- 15 November 2026: the translator's lookup and data fixed after a
  spike on meaning-based suggestions (WordNet, embeddings, a
  part-of-speech tagger; $0.015): "range" no longer gives SONF, the
  compass adjectives read as their points, Dee's "'d" is -ed, WE's
  editorial notes stay out of the glosses, and seven WE meanings that
  ran into the next entry are parted (1,917 words; plan 081's
  "Follow-ups" has the list). TODO: check against the printed WE
  whether BORMILA is the headword, PURGEL's "FIRE OF FIRE", TIO's "12
  SQUAR" (ours or WE's), "GO (LE)" and GAPH's "I give Ga"; the
  Kerubic Archangel meanings that lack their element
  (`dictionary.json5` lines 1624, 7152, 9337, 9531, 13711, 13941,
  17073) and HXGSD's "FIR E OF AIR"; "Childrenof the Light" (IHEHUDZ)
  and "living braeth" (GIGIPAH).
- 16 to 18 November 2026: plan 081's stage 2 built in steps 2B to 2H,
  each gated: "Read with AI" on Enochian into English (GPT-6.1 Terra
  through the AI Gateway, OpenAI only, zero retention), checked word by
  word against our data on the server, on the reader's daily allowance
  with a $10 daily ceiling and a switch; a related-word hint for a gap
  in English into Enochian (SCOWL's words matched to our glosses by
  embedding, judged before shipping); and "Related by meaning" on
  dictionary entries. A final review by Fable and its fixes are 2H's
  ([plan 081](081-enochian-translator.md#the-stage-2-review-and-2h-18-november-2026)).
  TODO: Gadi's first live reading with 2D's checklist, and the rest of
  [plan 081's follow-ups](081-enochian-translator.md#follow-ups).
- Released on 10 November 2026: location for the planetary hours, the
  moon and the geomancy reading comes from Vercel's request headers
  through `/api/geo` instead of get.geojs.io, and the reader can choose
  a place ([plan 072](072-reader-location.md)). Production's
  `/api/geo` was checked after release.
- TODO: show a chosen place's hours on that place's own clock, not the
  device's ([plan 072](072-reader-location.md), decision 2).
- TODO: between the place's solar midnight and sunrise, the planetary
  hours page's first day is the coming one, so the night hour in progress
  isn't shown (`src/app/astrology/planetary-hours/planetaryHours.tsx`);
  it behaved the same before [plan 072](072-reader-location.md).
- TODO: the candlestick of 1909's loose ends: the seven churches as a
  magick-data table rather than the component's own, whether magick-data
  should spell Venus, Khamael and Haniel as the figure does (נוגה, כמאל,
  האניאל), whether its Mars lamp should keep the figure's swapped names,
  and a hall's data choosing its candlestick's version
  ([plan 080](080-open-source-packages.md#the-roses-and-the-candlesticks-versions-14-november-2026)).
- TODO: SEO content follow-ups from [plan 028](028-seo.md#follow-ups):
  public SQL rituals in the sitemap wait for a "list in search engines"
  option on the ritual (Gadi, 10 November 2026): marking a ritual public
  makes it readable by link, which is not the same as asking for it to be
  advertised, so only rituals whose owner ticks the option would be listed.
  The built-in rituals (`/doc/neophyte`, `/doc/zelator`,
  `/doc/theoricus`) are in the sitemap and indexable. `/study` prerenders its
  set list for the default filters, each set linked, as its Suspense
  fallback (10 November 2026). `/astrology/moon` already computes its
  dates only in the browser (`74fe9a51`, "Draw moon phases after
  hydration"). The
  app bar's fuller titles are done ([plan 071](071-on-site-search.md)). The raw
  JSON rows on the entity
  pages are done ([plan 036](036-entity-pages.md)). The archangel data fix
  (17 September) moved the Tree image identity to
  `magickli-tree-image-outlines-v2`; see
  [plan 028](028-seo.md#archangel-data).
- Development runs on Turbopack since 17 September (`pnpm dev`;
  `pnpm dev:webpack` for parity), and production still builds with webpack;
  see [plan 029](029-turbopack-development.md). TODO: move production builds
  to Turbopack when relevant. The service worker must first leave
  `@serwist/next`'s webpack plugin; the steps and revisit conditions are in
  [plan 029](029-turbopack-development.md#production-builds-on-turbopack-deferred).
- TODO: drop the `webpack` devDependency once Serwist's webpack plugin is gone;
  it settles that plugin's optional peer
  ([plan 029](029-turbopack-development.md#choices)).
- The Tree image identity moved to `magickli-tree-image-outlines-v3` on
  19 September, when the Tree's path data began rounding to three decimals to
  stop a hydration mismatch; the drawing is unchanged, within 0.000633 px. See
  [plan 030](030-tree-coordinate-rounding.md), including what it means for
  rituals published across the deploy. Since 20 September that profile names
  the renderer alone: the data an image draws is hashed beside it, so a data
  fix no longer bumps it (step 3b of [plan 032](032-data-layer.md#step-3b-1)).
- The data layer is rebuilt: `data/` keeps plain JSON tables, one
  declared graph describes every relation, and an eager `assemble()` replaces
  the barrel's in-place linking. See [plan 032](032-data-layer.md). Steps 0
  to 3 are recorded here; step 4, the `magick-data` package, further down.
  Step 0 pinned the pages the data changes touch, step 1 repaired the links,
  sentinels and field names the audit found (Luna's god name and the rulers
  of Cancer and Scorpio changed with it), and step 2 built the layer itself:
  JSON emitted from the JSON5 sources into gitignored `data/dist`, a
  declared graph over all 26 tables, row types derived from the JSON
  rather than copied by hand, `assemble()` over the 23 tables the
  graph links in place of the mutation, and a check that the data says what
  the graph says. Nothing a reader sees changed with step 2, no rendered
  image moved, and what a barrel route loads is within 5 KB of what it was.
  Step 3 is three gated branches, decided on 20 September; see
  [plan 032](032-data-layer.md#decided-on-20-september). Step 3a, types and
  checks, has landed with it: the three spheres of the Tree in the planet
  table say so in their own `kind`, so `PlanetId` is a declared fact rather
  than "the row has a symbol"; the row types are `readonly`, as the rows
  themselves have been frozen all along; every row the barrel hands out is a
  named interface rather than a mapped type, without which a package cannot
  emit a `.d.ts` for one at all; the reciprocal-`mirrors` check and a
  duplicate-key lint over the JSON5 sources run under `pnpm data:check`, so
  `pnpm build` rejects both; `dictionary.BIA` no longer carries `BIAB`'s
  meaning, which `BIAB` now holds from its own source; and `pnpm dev` builds
  the tables before the server starts and watches the sources after, so an
  edit reaches the running server. The whole branch type-checks 55,608
  instantiations *below* `main`. Two things a reader sees: a `kind` row in the
  field dump on `/astrology/planet/<id>`, and BIA's meaning on
  `/enochian/dictionary` and `/enochian/keys`.
  Step 3b, render identity, has landed too. A rendered image's identity named
  its renderer alone, so a data fix had to be published by bumping a shared
  profile string by hand, which re-identified every image under it. Each
  registered component now declares the fields of the data its render reads,
  and the resolved values of exactly those fields are hashed into
  `identity.inputs.sha256`; the profiles from here on name the renderer and
  move only when it does, and the rule they stand under is that bytes must not
  change under (profile, inputs hash, query). Links are resolved before they
  are hashed, so an edit two hops away is covered without a spec naming the
  table it is in. With that in place, `tribesOfIsrael.manasseh.name.he` stopped
  being Benjamin's, byte for byte, and became מנשה: the Table of Shewbread's
  bytes and inputs hash moved, every other image's bytes *and* hash did not,
  and that is asserted rather than observed. A reader sees the Gemini position
  on `/gd/symbols/shewbread` read מנשה. Every data-dependent image's identity
  changed once, bytes unchanged, which is the accepted one-time cost; published
  rituals keep their stored bytes and re-render at their next publication, and
  a publication begun before the deploy and retried after it is replayed,
  matched on manifest and policy, with its stored plan keeping the identity it
  was validated under; only a manifest change is refused. The
  `RENDER_INPUT_SWEEP=1` test behind it changed all 3,721 fields of the data in
  turn and found no image that could be redrawn without its hash moving.
  Step 3c, the consumers, has landed, and with it step 3. A row is looked up
  by a string id through a helper that keeps its type, so the four `[id]`
  routes no longer cast an id into `keyof` and 404 on a typed `undefined`
  instead; a dotted field path can be checked against the graph without
  rendering anything, and every path the app treats as public — the Tree's
  thirty fields, the grade tree's, the ritual documents' and the study sets'
  forty-five — is checked by a test that reads each list from the file that
  owns it; the Table of Shewbread and the geomancy chart read their links
  rather than indexing another table by hand; and nothing imports a `.json5`
  any more, so the webpack rule, the Turbopack rule and its loader, vitest's
  transform and the `*.json5` declaration that started all this are gone. The
  Enochian dictionary is emitted as a module with a hand-written type beside
  it, 19 types where a JSON import cost 19,300, and `/enochian/keys` resolves
  the 180 entries its 181 words need on the server: that page loads 243,702
  fewer bytes of JavaScript, 31,896 of them gzipped, and is 212,678 bytes
  lighter over the whole first visit. What a reader sees is on that page:
  `URBS`, `GIUI` and `GRSAM` gain the meanings the dictionary files under
  other spellings, and the pronunciation cell of a word with none is empty
  where it printed a literal `0`. Nothing else moved — every pinned image
  keeps its bytes and its inputs hash. See
  [plan 032](032-data-layer.md#step-3c-1).
- After step 3, the two dictionary findings it left are done: the 128
  repeated meaning and pronunciation objects are gone, the twenty-two
  numerals filed as numbers are strings, and the dictionary is held to its
  type — a strict schema beside the tables', and a check for a repeat — under
  `pnpm data:check`, so `pnpm build` rejects either returning. What a reader
  sees: on `/enochian/dictionary` and `/enochian/keys`, each meaning once
  where seventy-seven entries printed one twice. See
  [plan 032](032-data-layer.md#the-dictionary-after-step-3-1).
- Both entries step 3c found run together are parted: `CASARM`'s second
  meaning carried the whole of `CASARMA`'s entry and `G-RSAM`'s carried
  `GRU`'s — the fault step 3a parted `BIA` and `BIAB` on — and both are
  parted, so `CASARMA` and `GRU` are words of their own, `CASARMA` with the
  second Key's "whome" beside the meaning the string held. What a reader
  sees: on `/enochian/dictionary`, `CASARM`'s second meaning reads "whom,
  unto whom" and `CASARMA` and `GRU` are rows of their own; on
  `/enochian/keys`, `CASARMA` shows its meanings where it showed none — the
  page resolves all 181 of the words its Keys use, where it resolved 180 —
  and the gematria cell no longer prints "Gematria " with nothing after it
  for the 130 of those words that have none. See
  [plan 032](032-data-layer.md#the-dictionarys-run-together-entries).
- The eleven more that a scan of the whole file found while those two were
  parted are parted in their turn: ten `WE` glosses carried the entry after
  them run into the end — `BAMS`, `ES`, `ICZHIHAL`, `IZAZAS`, `LONDOH`,
  `MOMAO`, `NOR`, `ORMN`, `PI` and `ZIRDO` — and `THAHEBIOBEE` was the
  opposite fault, a key cut short with its own tail at the head of its
  gloss. What a reader sees: on `/enochian/dictionary`, each of the eleven
  reads as its own word, `BANAA`, `ICZHIHL`, `IZED`, `MOMAR`, `PIAD` and
  `ZIRENAIAD` are rows of their own, `ESE`, `LONSA` and `ORO` gain the
  meaning the string carried, and the key `THAHEBIOBEE` is
  `THAHEBIOBEEATAN`; on `/enochian/keys`, where `LONDOH`, `LONSA` and
  `ZIRDO` are words the Keys say, `LONDOH` loses the run-on row, `LONSA`
  gains "POWER" and `ZIRDO` reads "I AM". See
  [plan 032](032-data-layer.md#the-eleven-partings).
- TODO: the Enochian dictionary's entry `I` gives two of its objects an
  empty source, "(name of an angel, sol)" and the pronunciation "Ee", so the
  page prints "()" after the meaning; what they should cite is not in the
  repository. See [plan 032](032-data-layer.md#follow-ups).
- Done on 25 September: the four entity pages that printed a row as JSON
  — planet, grade, sephirah and path — lay out their correspondences, as
  Server Components, with seven back-links and each path's two sephirot
  added to the graph for them and a test holding each page to its whole
  row; `decycle` and the `cycle` dependency are gone, the angel page shares
  the pieces, and the grade, sephirah and path routes stop shipping the
  data barrel to the browser. Da'at's description calls it the hidden
  Sephirah and Ketu's title reads Cauda Draconis. Netzach's and Hod's god
  names spell Tzva'ot צבאות, which moved the Tree's inputs hash and the
  Theoricus ritual's Tree bytes under the same profile. See
  [plan 036](036-entity-pages.md#results). The Tree's stylesheet and the
  descriptions' trump names followed on 1 October, and so did
  [plan 039](039-correspondence-tables.md#results): body parts, stones and
  scents are tables linked by id, read through a `*` wildcard in field
  paths; the heavens are the planet rows; romanised Hebrew writes its
  prefixes as Israel's official romanisation does; and the planets quote
  the Key of Solomon verbatim from Mathers. On 2 October the Tree's labels
  were set closer, moving its profile to v4
  ([plan 039](039-correspondence-tables.md#after-the-owners-review)). The
  `magickTypes` was removed on 12 November 2026: it was copied from a 2020
  Llewellyn book
  ([plan 080](080-open-source-packages.md#the-provenance-clean-up-12-november-2026)).
- TODO: one small one left by step 3b
  ([plan 032](032-data-layer.md#follow-ups)): the `RENDER_INPUT_SWEEP=1`
  sweep compares the JSX handed to the outliner rather than the outlined
  bytes, which is stricter but not the published artefact.
- Step 4 of the data layer is done, on 3 October
  ([plan 052](052-data-package.md#results)): `data/` is
  `packages/magick-data`, the `magick-data` workspace package, which the
  app depends on as `workspace:*` and imports as `magick-data/…`, exactly
  as anyone else would. Each table is emitted as a module with a generated
  declaration that states its type, so a consumer needs no
  `resolveJsonModule` and loses no type without it, `kind` is a literal and
  `PlanetId` is derived; three tables are renamed before anything is
  published (`geomanticHouse`, `astrologicalHouse`, `treeOfLifePath`); the
  code is MIT and the data CC BY 4.0, by path; and a smoke test in CI packs
  the tarball, installs it and type-checks and loads it. Nothing a reader
  sees changed. Two images' inputs hashes moved and no byte did: the Tree
  of Life's, by the rename, and the Table of Shewbread's, which no longer
  hashes the two tribes no sign names. With it, `pnpm dev` rebuilds when
  `graph.ts` or `schemas.ts` changes, and the field-path test names the
  study sets asked through a function. The app's `package.json` is named
  `magickly`; every other `magickli` is a stored, hashed, sent or
  provisioned identifier and stays
  ([plan 052](052-data-package.md#magickli-stays)).
- `magick-data` 0.1.0 is on npm (plan 080, stages A and A′, 12 and 13
  November), published from CI with provenance; see the 11 November
  entry above. The Enochian dictionary stays out of the tarball: its
  entries come from Schueler's *Enochian Magic: A Practical Manual* and
  *The Whole Enochian Dictionary*, whose rights are not ours to give.
- The component explorer under `/open-source/components`, our own
  rather than Storybook, first raised in
  [plan 052](052-data-package.md#follow-ups), is built as plan 080's
  stage F, not merged; see the 11 November entry above.
- TODO: ritual editor follow-ups from
  [plan 055](055-ritual-editor-followups.md#follow-ups) (grade and variable
  shortcuts and empty-text normalization are done, see
  [plan 056](056-pug-grade-and-variable-shortcuts.md)): count footnotes
  inside source-only blocks when numbering, and
  harden the caret-follow scan for hand-typed multi-line attributes. Review
  later, deferred for now: real phones (the fixed-height editor with an
  on-screen keyboard, short landscape screens), Safari, IME and assistive
  technology.
- TODO: one small one left by step 3a
  ([plan 032](032-data-layer.md#follow-ups)): a source directory added while
  `pnpm dev` runs is not watched until it restarts, since the watch is one
  watcher per directory.
- Released on 18 September 2026 (run 35369283455): anonymous
  `/api/session` checks return 200 with a null user instead of 401 (changed
  17 September); see
  [plan 013](013-sql-auth-runtime.md#runtime-entrypoints-prepared).

- The 72 angels of the Shem HaMephorash are complete as of 19 September:
  all seventy-two entries restored from the 1823 scan and translated, with the
  prose split by language and loaded only when a reader opens one. See
  [plan 031](031-seventy-two-angels.md). TODO: the
  twenty-second entry's name comes from the model rather than the scan, whose
  heading is gone. The disagreements between the entries and
  Lenain's own tables are now resolved per entry against the 1823 printing
  and a manuscript copy (18 November; [plan 033](033-lenain-edition.md#other-witnesses-18-november-2026)):
  the scan is a reset reissue, and ten of its departures, three Hebrew names
  (37, 68 and 69) among them, are the reissue's rather than Lenain's. All
  seventy-two Hebrew names have since been read from the 1823 printing and
  held to their triads from Exodus 14:19–21 by a test: eight are Lenain's own spellings and 66 his own ending
  (מנקאה), each with a note. TODO: the
  Hebrew of 1, 4, 5, 7 and 8 wants a sharper 1823 image than the scan.
  The first table now sits beside its source, Kircher's plate of the names
  of God by nation, transcribed and mirrored (19 November; [plan 033](033-lenain-edition.md#other-witnesses-18-november-2026)):
  eighteen entries depart from it, each with a note, and all the departures
  are Lenain's but one, the reissue's Mongols for his Mogols (64).
- TODO: the sigils the 72 angels page has promised since 2023. The plates in
  the public-domain scan would serve, but only the OCR sidecar is in the repo,
  not the PDF. Vaughan's blog images are his own work.
- TODO: `public/docs/Lenain - La Science Cabalistique (1823) - Google.txt`
  ships the book twice, byte for byte, at a cost of about 264 kB. Trimming it
  changes the contents of a URL the page links, so it wants its own decision.

- Temple administration: a guide at `/help/temples`, member removal and
  leaving, editable ritual access and per-temple forums are done; see
  [plan 057](057-temple-administration.md). TODO from it: an audit log of
  access changes, the creator-rights gap when a ritual moves to a group, an
  opt-in for forum sharing of member emails, and a list of feature ideas
  ([plan 057](057-temple-administration.md#follow-ups)). Temple documents are a
  proposal with questions for the operator in
  [plan 058](058-temple-documents.md).

- Golden Dawn hall diagrams (`gdHall`): composable temple floor plans for the
  rituals; see [plan 061](061-gd-hall.md). Each stage below was built on
  its own gate branch and is on `main`: stages A to F and F's follow-ups
  were released on 22 October 2026 (run 39843512728), stages G and H, the
  tablet versions and stage I on 31 October (run 41182234108).
  Stages A, B and C are done: rituals hold halls (at the top level or
  in a note, summary, list item or todo), drawn in the reader and as
  one atom in the visual editor, after the planned compiler change
  (stage B; fix forward once a hall is saved); the `/hall` command and
  the Insert… dialog insert presets, `/gd/hall` copies a preset's Pug,
  and the Pug source editor shows hall warnings (stage C, with its
  review fixes: text typed without a keypress over a selected block
  now replaces it, as a key press does, instead of landing in the
  title). Stage D is done: "Edit hall" opens a visual hall editor in
  place (select, drag, scale, keys, a properties panel, a palette and
  the hall's warnings; one undo step per gesture), with its review
  fixes: a drag no longer reverts a field written or an undo made
  during it, Ctrl+X there no longer cuts ritual text, undo waits while
  the ritual is locked, and Ctrl+S saves a field still being typed.
  Stage E is done on `gate/gd-hall-e` (19 October 2026): `/gd/hall` is a
  hall editor (source, visual and split views, presets, undo, a draft in
  the browser, share links in the URL fragment, export), and the visual
  editor reorders dais and banner rows, stands objects on altars,
  platforms and thrones, and badges a hall's warnings outside edit mode,
  as Gadi decided that day, with its review fixes: an idle tab no longer
  writes an old draft over another tab's newer one (a newer draft is
  offered, and both tabs' changes are kept until the author chooses),
  links and drafts are capped (1,000 nodes, 64 KB) and typed source is
  read at a rest, so a small link can no longer freeze the page, and
  the editor says when its code cannot load. Stage F is done on
  `gate/gd-hall-f` (19 October 2026): kameas computed and drawn from
  their numbers, placeholder seals, the Tree on the Flaming Sword and
  Minutum Mundum boards, the veil, the white altar, gong, brazier and
  candle, the Portal's adepts in the ritual roles, and nine presets for
  Practicus, Philosophus and the Portal from the 1938 layouts; the
  editors' layout switch reads Source, Split, Visual, and `/gd/hall` no
  longer compares presets with the old drawings. Two follow-ups Gadi
  decided on 20 October 2026 are done on `gate/gd-hall-f2`: the hall
  editor's properties panel beside the drawing whenever it fits (split
  `/gd/hall` at the full width, its columns 2:3), otherwise docked at the
  foot of the screen as a strip the author can hide; and the kameas in
  magick-data (`astrology/kameas`) with a shared `Kamea` component the
  hall wraps. Stage G is done on `gate/gd-hall-g` (21 October 2026),
  after Gadi's split ratios of that day (`/gd/hall` split 3:5; the
  ritual editor's split 2:3 while a hall is open for editing):
  magick-data has the Golden Dawn's Water and Fire Watchtowers and the
  Tablet of Union, from Regardie's 1940 vol. 4 checked against The
  Equinox (1912) and Greer, squares with second letters and reversed
  letters marked; `Tablet`, `/enochian/tablets` and the image route draw
  Water and Fire, `Tablet` and the hall the Tablet of Union, and the
  Philosophus and Portal presets draw the tablets they had as markers;
  after its reviews `Tablet` is named as an image, and a hall editor
  that cannot load ends the editing instead of taking down the ritual
  editor. At Gadi's request the research on the tablets' versions is
  kept in magick-data (`enochian/tabletNotes`) and shown on
  `/enochian/tablets`, square by square where the sources differ.
  The core of stage H is done on `gate/gd-hall-h` (23 October 2026), in
  the flat-emblem style Gadi chose that day: the cup, chalice, censer,
  lamp and lantern, rose, salt (a shaker), bread (a round loaf) and fan
  are original drawings in the MIT package, in the old boxes so no hall
  moves; lamps and lanterns take a `light` colour (red, yellow or white;
  a lamp red and a lantern yellow by default), checked, offered in the
  properties panel and carried in the Pug; the Keryx's caduceus and the
  Sentinel's Eye of Horus are redrawn, `Lamen` is in
  `src/components/gd` and the third-party art list is empty. Its
  second part (24 October 2026), after Gadi's decisions that day: Pan,
  the Devil, Death and Typhon are emblem cards (`card(kind)`) in Portal
  2; the adepts wear the Portal rubric's lamens and the Portal's Hiereus
  and Hegemon their own (`grade="portal"`); the Keryx's wings dip round
  the ball and its coils narrow downward; and the Moon's and Venus'
  seals are drawn after Agrippa's 1533 woodcuts (public domain, cited by
  archive.org item and leaf). Its follow-ups (26 October 2026, Gadi's
  decisions): the Keryx's caduceus is design V1 with two turns, the hall
  editor adds from one button per palette group ("+ Officer" …
  "+ Text"), each menu drawing its entries, and the code notes that a
  5=6 hall's Chief Adept wears the Rose-Cross (the other two probably)
  and why the Portal
  Hiereus' ring is red; `/gd/hall`'s source panel reaches the screen's
  foot in Source view and stays in view, sticky, in split view.
  The tablet versions Gadi decided on 24 October 2026 are done on
  `gate/enochian-versions`: magick-data holds each source's reading of
  every square (Regardie 1940, the Equinox 1912, Greer, Dee's table of
  1584 as he corrected it and Raphael's of 1587, from Casaubon's 1659
  printing of Dee's records), and a version is a rule over them: the
  Golden Dawn's (the default, Earth and Air now included), Regardie's,
  the Equinox's, Dee's and Raphael's. `Tablet` draws any of them, with
  reversed letters optional and second letters in the corners;
  `/enochian/tablets` chooses one and says how it differs from each
  other; the image route takes `version`; the hall's `tablet` takes
  `version`, the Golden Dawn's when absent. In Gadi's words: "we want to
  accommodate Enochian practitioners from both traditions; for gdHall we
  use the Regardie/GD version, but we also accommodate Dee purists"
  ([plan 061](061-gd-hall.md#tablet-versions)). On this merge every
  tablet image's identity (`inputs.sha256`) moves, though only Earth's
  and Air's bytes do, so a catalog comparing the images' metadata
  re-identifies and republishes all four tablet images once.
  Waiting for Gadi from stages G and H (decision renders outside the
  repository, plan 061; the colours at the end of the project): the
  Water and Fire letter choices (a variants table in plan 061), the
  tablets' colours, and the Union on the page and the image route
  (done in [plan 090](090-tablet-layout-and-names.md), stage 4); from
  the versions, what Dee's two empty Fire squares mean and Cotton's x
  against Sloane's p (both built as recommended), Dee's Black Cross in
  the data, and the 1587 print's v in Fire's row 6 square 8. TODO: the British Library follow-up: re-check the catalogue
  (searcharchives.bl.uk, Sloane MS 3191), whose images have been
  offline since the Rhysida attack of October 2023 ("Images currently
  unavailable" on 24 October 2026; Cotton MS Appendix XLVI was never
  digitised), and when they return check the reformed table's folios
  (Peterson ff.53v–54r, Vovina and Burford ff.55v–56r), the 1587
  capitals, the Black Cross's placement, the letters Dee struck through
  in 1584, the two Fire squares where Sloane and Cotton differ, and the
  images' licence; all now in [plan 083](083-british-library-needs.md).
  TODO from earlier: Gadi's call on the Chiefs on the new presets' daises
  (after the merge; he leans towards Greer's redraws), the stage F
  markers and placeholders Gadi has yet to decide on (Eden and the Fall,
  with a proposal to make the pictures shown to the candidate cards
  like the Portal's; the Tree markers; the Minutum Mundum's path
  colours), the Portal Hiereus' ring colour (red as built, reading the
  rubric's "Black Collar" as a misprint for "Black Cloak"; black would
  be a dark grey ring), whether the Third Adept's lamen (blue ring, orange
  octagram) needs telling apart from the Praemonstrator's at icon size,
  the other five seals (hand-drawn after Agrippa like the Moon's and
  Venus'), and name sigils traced over a kamea (adapt `/gd/sigils`: a
  planet's square, the name's letters as numbers with an Aiq Bekar
  reduction where a value exceeds the square, a path through
  `kameaGeometry`'s cell centres, start and end marks as on the rose;
  `Kamea` hosts it as an overlay through `children`) once the sigil
  system handles the hard cases; recording officer movement between stations, a `gdVault` for
  the Adeptus Minor Vault, original Enochian letterforms, embedded fonts in the Tree
  of Life exports, Firefox and Safari checks of PNG export with embedded fonts,
  a credit for the RWS tarot images and the Pinterest hotlink in `2=9.pug`,
  single-word labels wider than their cell, which the layout cannot keep
  inside the walls, a hook-free id scheme for `GdHall` before halls are
  rendered on the server or exported from the reader, resvg-wasm's
  fallback to Noto Sans for the hall's quoted font stacks, Gadi's call on
  whether a hall's PNG export embeds Enochian Plain for its tablets,
  `//-` comments inside the built-in docs' halls (stage I) against their
  parity test, the docked panel checked outside headless Chromium, a
  `/gd/symbols` page for `Kamea`, the stage E follow-ups (free labels on hosts, a drawing of
  `/gd/hall` for search engines, share links' format 0 and the hall
  editor's new gestures outside Chromium; an app-wide `error.tsx`; the
  two-tab draft handling and the editor's error boundary outside
  headless Chromium; halls typed beyond the limits still read whole at
  each rest), Firefox, Safari and real-device
  checks of the hall editor's pointer and touch handling, the reader
  and documentation screenshots unchecked
  after the stage D review fixes (no publication storage locally), the
  warnings' second parse of
  the source (now in idle time), Chromium moving a selected block's DOM
  selection before input (ProseMirror reads it; seen in 3 of 28 CDP
  key presses) and a composition without an IME keydown not ending
  cleanly over a block next to another, Firefox and Safari checks of
  that input handling,
  the order-dependent `members` documentation screenshot, a server
  error on the temple membership page seen during the screenshot
  capture, and an import-boundary gap:
  `src/components/entity/entityFields.test.ts` reaches app code through
  `import.meta.glob("../../app/**/fields.ts")`, which the test cannot see
  ([plan 061](061-gd-hall.md#follow-ups)). `pnpm check:turbopack`, which
  failed on `main` on 18 October 2026 (`next/font/google` in Turbopack),
  passes again in the 1 November release run.
- Search pages for the temple halls: designed and built on 26 October
  2026 on `gate/hall-seo` ([plan 062](062-gd-hall-seo.md)), every commit
  gated; released on 31 October 2026. Each preset hall has a page under
  `/gd/hall/<slug>` with its licensed PNG and SVG, the presets are
  listed below the editor, the sitemap lists the images, and the
  editor's exports credit the art. The plan was revised after its
  adversarial review and Gadi's answers. Gadi's decisions that day: the
  hall images are CC BY 4.0, credited to Magick.ly (an `Organization`,
  not a person); one statically generated page per preset under
  `/gd/hall/<slug>`, with numbered slugs (`neophyte`, `zelator-1` …
  `portal-2`) and descriptive titles; `/gd/hall` stays the editor with a
  gallery below it; the social card with the hall first, the PNG
  second; editor exports credit the art only. The plan adds a `gd-hall`
  image contract drawn hook-free, static image files named after the
  slugs, licence metadata in the files and in `ImageObject` JSON-LD,
  sitemap image entries and links from `/gd` and the grade pages.
  Gadi then chose the outliner admitting the halls' gradients,
  patterns and clips for `gd-hall` only, the SVG indexable beside the
  PNG, and a 750 px image for phones. TODO from it: Enochian Plain's unknown licence,
  now drawn in CC BY hall images (Gadi: fine), and the IPTC Digital
  Source Type, left out as ambiguous for code-drawn art that AI agents
  wrote; revisit if a platform asks or Gadi wants to disclose the AI
  involvement. TODO now that it is released: the hall pages in Google's
  Rich Results Test, the sitemap resubmitted, whether Vercel answers the
  image files' conditional requests with a 304
  ([plan 062](062-gd-hall-seo.md#follow-ups)).
- TODO (Gadi, 26 October 2026; saved for after the current hall work):
  whether the hall editor gets "+ Image". The ritual renderer may
  already draw images, but offline bundles and rights need thought;
  options recorded, not decided: users upload images and assert their
  rights; rights may not matter for private temples; or an uploader
  consents to (donates under) CC BY 4.0, against keeping copyright for
  internal use ([plan 061](061-gd-hall.md#follow-ups)).
- Temple halls under `/gd/halls` and plan 061's stage I: built on 28
  October 2026 on `gate/halls-i`, every commit gated; released on 31
  October 2026. Gadi chose a routed index (`/gd/halls`), hall pages with a
  rail of every hall (a "Jump to hall" select on phones) and the editor
  alone at `/gd/halls/editor`, with permanent redirects from `/gd/hall`
  ([plan 062's amendment](062-gd-hall-seo.md#amendment-the-halls-under-gdhalls-28-october-2026)).
  The built-in rituals draw the presets and link each hall's page; the
  ritual reader now opens links to this site; the five old drawings in
  `public/pics` are gone, no longer cited as sources, and redirect to
  their halls' SVGs; their `/about` credits are removed
  ([plan 061](061-gd-hall.md#stage-i-plan-28-october-2026)). TODO for
  Gadi, due since the 31 October deploy: edit the production "0=0 Grade of the
  Neophyte" ritual once to draw the Neophyte hall (a read-only query
  of current revisions and of revisions with unfinished, unexpired
  publications, a local rehearsal, then save and publish at once; no
  publication backfill before; plan 061, I.3). TODO: reader export,
  deferred; plan 061's end-of-project review (prepared) and stage J
  (private hall sources) remain. TODO from the review of 28 October 2026: at 1,440 ×
  900 the hall pages' rail (804 px) scrolls within itself, leaving the
  Portal below the fold (smaller thumbnails, or two columns on short
  screens); on a phone the hall page's visual order differs from its
  DOM order (CSS `order` puts previous and next and the actions above
  the lede), so reorder the markup or accept it
  ([plan 062's amendment](062-gd-hall-seo.md#amendment-the-halls-under-gdhalls-28-october-2026), A4).
- Linked selection in the hall editor: planned and built on 29 October
  2026 on `gate/hall-sync` ([plan 063](063-hall-selection-link.md)),
  reviewed and answered by Gadi the same day, every commit gated;
  released on 31 October 2026. In `/gd/halls/editor`'s split view,
  selecting an item in the drawing moves the source caret to its tag,
  and moving the caret selects the item. The same link in the ritual
  editor's split view, between a hall item and its line in the whole
  ritual's source, while Edit hall is open: planned, built and
  code-reviewed on 30 October 2026 on `gate/ritual-hall-link`, every
  commit gated; released on 31 October 2026
  ([plan 064](064-ritual-hall-selection-link.md)). The install
  holds one `@codemirror/view` again (6.43.15) and one
  `@codemirror/commands` (6.11.1), since 30 October 2026.
- Deleting rituals: planned on 31 October 2026 on `gate/ritual-deletion`
  ([plan 065](065-ritual-deletion.md)); Gadi took all fourteen
  decisions. Delete hides a ritual and Recently deleted restores it for
  30 days, after which a nightly Vercel cron purges its rows and R2
  objects; administrators can delete permanently at once. It adds the
  `audit_events` table that plan 057's audit log can reuse. Neon's
  point-in-time restore window is 6 hours (free plan) and is not relied
  on; `CRON_SECRET` is in Vercel Production (31 October 2026). Gadi
  skipped both spikes (no Vercel cron rehearsal, no preview-bucket
  delete). Built on 1 November 2026 on the same branch and released that
  day (run 41293750989), commits 3 and 4 in one push. Spike 1(d), the
  cron's only test, passed: the first nightly run, on 2 November 2026 at
  03:17:25 UTC, reached deployment `dpl_E3tWBJUHYdHzcqLRoQkbzpUmEwrx`
  and returned 200 with no `purge` log line, so nothing was purged,
  deferred or failed (plan 065, "The first nightly run"); Gadi saw its
  heartbeat line, "(ok)", on Recently deleted. **Never roll
  production back past this release**
  without first purging what should go: the older code shows every
  soft-deleted ritual again and stops purging (plan 065, risk 12).
- 2 November 2026, on `gate/check-only-recheck`, awaiting release: a
  check-only mode for `/api/rituals/permission`. The Downloaded rituals
  recheck and the reader's refresh send a version 2 check, which returns
  the permission and the bundle's identity without the manifest (up to
  16 MB); the reader asks for the full version 1 delivery only when its
  copy is out of date or missing, and a server without version 2 gets
  one version 1 retry. Version 1 is unchanged
  ([plan 068](068-check-only-permission.md)).
- 1 November 2026, on `gate/mui-colour-status`, awaiting release: fifteen
  `Typography` colours that MUI 9 silently dropped are restored. Palette
  paths such as `color="warning.main"` and `color="text.secondary"` were
  system props, which MUI 9 removed (the app moved from MUI 7 to 9 on
  12 September 2026, `458225ce`), so the study sync warnings, the temple
  pages' confirmations and several notes rendered in the body colour; they
  now use the palette keys `warning`, `success` and `textSecondary`, and
  `src/muiColorProps.test.ts` fails on a palette path in a component's
  `color` prop, or in a `color` key passed outside `sx`. The
  `create-ritual` and `forum-settings` help screenshots were recaptured
  with them. TODO: the worktree capture (`magickli-docs-capture`) cannot
  take `forum-settings`, because it gives the server no secrets key and
  the forum form only renders when keys can be stored; it also starts
  `next dev` without building `magick-data`, so a fresh worktree needs
  `pnpm data:build` first. That shot was taken with `capture.mts` against
  a 127.0.0.1 dev server holding the same local settings and a throwaway
  secrets key.
- Temple halls index: planned, reviewed (Fable), spiked and built on
  8 November 2026 on `gate/temple-halls`
  ([plan 069](069-temple-halls-index.md)), every commit gated and
  reviewed, the whole branch reviewed by Fable; awaiting release. The
  branch sits on plan 068's `gate/check-only-recheck`, so releasing it
  releases plan 068 too. A Halls action in the reader lists and opens a
  ritual's halls full screen; `/gd/halls` gains a tab per temple the
  member belongs to, listing the halls in its published rituals they
  may read, fetched to the device; offline they are on the Downloaded
  rituals page. Editing halls outside rituals and shared halls are
  later steps. Not checked on Safari, on a real phone or with the
  network off in a production build (plan 069, "The build").
- TODO: a hydration mismatch in the Table of Shewbread art inside the
  Zelator and Theoricus halls, on `main` too (seen 8 November 2026):
  path coordinates differ in their last digits between server and
  client, so React warns and keeps the server's attributes. The drawing
  is the same; round the coordinates as plan 030 did for the Tree,
  which there moved the image identity: here the hall snapshots and
  the published hall images would change too.
- TODO: two follow-ups from the search vector storage S2 review
  ([plan 087](087-search-vector-storage.md#s2-review), 23 November
  2026). The dev watcher stops seeing row changes if the profile's
  `search-vectors/` directory is deleted and recreated (a checkout
  without rows and back); only a manifest change re-arms it. And
  `scripts/search/watch.mts`, `embed.mts`'s provider-only price filter
  and a rejected index load while the artifact changes have no tests.
- TODO (on or after 6 December 2026): Dependabot's critical alert on
  `cross-spawn` 7.0.6 (GHSA-ghv9-86vm-4v8m, command injection on Windows
  only; this app runs on Linux), through `@ai-sdk/mcp` and
  `@vercel/oidc`'s `execa`. The fix, 7.1.2, was published 29 November
  2026 and passes the workspace's 7-day `minimumReleaseAge` on 6
  December; add an override `cross-spawn@7: ^7.1.2` then, as the
  Serwist glob overrides do. The same day's medium alert on `glob`
  (GHSA-qxr8-q827-836c) is fixed by raising those overrides to 14.0.6.
- The Keys: a page per Key, versions, pronunciation and differences
  ([plan 115](115-keys-pages-versions-and-differences.md)), planned and
  reviewed 1 December 2026; Gadi took every recommendation the same day.
  Built the same day on `gate/115-keys-pages`, all five stages: a page
  per Key (`/enochian/keys/1` to `/19`, the index a list, old hash links
  redirected), version pills and the controls' rail, the pronunciation
  dropdown (P1 in Enochian, P2 in Both), "Show differences" with its
  legend, and the spelling table moved into `magick-data` 0.6.0 with
  each Key's `received` line. Reviewed independently the same day and
  fixed (the received lines dated by Casaubon's headings, with Key 2's
  undated heading and the 14 May weekday conflict recorded; fewer rows
  marked as damage; the nav menu, links, targets and translations).
  2,379 counted lines, over the 1,850 ceiling (the plan's "As built"
  says where). The full gate passed and it landed on
  1 December; Gadi approved the nineteen `received` lines on 2 December.
  `magick-data` 0.6.0 publishes itself when `main` is next pushed.
  Gadi's follow-ups of 2 December, built the same day on
  `fix/keys-table-enochian-font`: the Both table's Enochian letters at
  the column's end, 20 px (18 below 600 px), on one baseline, with a
  gap before the next column (his pick of two mock-ups); each word drawn
  right to left in the Enochian letters, which the word buttons had
  lost (the font's override isn't inherited); and a speaker after each
  respelling in the Said column, playing the dictionary's stored clip
  of a word whose Keys spelling is a headword (82 of Key 1's 88 rows),
  free, with one line saying it is a synthetic voice. Safari unchecked
  on a device.
- The translator's speaker ([plan 116](116-translator-speaker.md)):
  drafted and reviewed 1 December 2026; approach decided 2 December
  after a listening spike: one render of the whole phrase, a phoneme tag
  a word (Gadi: "B sounds best"). The joined per-word clips stay written
  down in case both are offered. Rewritten for the one render and
  reviewed (2 December): a POST route that derives the IPA itself,
  counted at 1 + 1 per 25 words with a $10 site ceiling, nothing stored,
  parts joined on the server. Gadi took every recommendation on
  2 December; stage 0 found that Vercel keeps none of the text but
  ElevenLabs, not a zero-retention provider on the gateway, may keep it,
  which the eighth limitation says. Built the same day on
  `feat/116-translator-speaker` (route, `SPEAK_POOL`, a `speaking`
  switch row by migration 0031, the render and MP3 join, the speaker and
  style menu in both result sections), reviewed independently and fixed
  (a unit also capped at 2,250 characters), with stage 1's paid checks
  ($0.74) and a browser check. About 2,600 counted lines against the
  1,700 ceiling. TODO: Gadi's listening check on the deployed site
  (stage 3); Safari unchecked on a device.
- The translator laid out as Google Translate's (Gadi, 2 December 2026,
  from a mock-up he approved): a language row above the boxes with
  "(detected)" and a swap button in place of "Reading as … · switch"
  (plan 081, decision 4); the right-hand box the translation, the
  Enochian as script, Latin letters and respelling (in the speaker's
  style), or the English word by word; the script under the input when
  it is Enochian, with a keyboard button for the keypad; the speakers
  and a copy button in the boxes; respellings on the tiles. Built on
  `feat/translator-gt-layout`; checked at 320 to 1,440 px, light and
  dark. Safari unchecked on a device.
- Suggestions for the translator's gaps
  ([plan 117](117-english-gap-suggestions.md)), from Gadi's question of
  2 December 2026 about an AI reading from English: drafted, reviewed
  for value (Fable 5.2 high) and revised to a staged path he approved
  the same day. Stage 1 (free): an unfilled gap shows its English in
  quotes, and the shortlist report. Stage 2: one paid test (about $2,
  capped at $5) of a model picking from our words by word alone, by
  sentence, and rearranging the sentence (his addition), with bars set
  in the plan. Stage 3 builds only what passes. Stage 1 built the same
  day (quoted gaps, the shortlist report); after its review, with the
  grammar words `isContent` lets through counted apart, the report found
  only 12 of 123 content-word gaps with a list keep a right candidate
  (57 right or loose). Gadi stopped the plan there the same day: the
  quoted gaps stay, stages 2 and 3 are not run (plan 117, Q5).
- The `/enochian` tiles redrawn as our own art (1 December 2026, mocked
  in a scratch worktree; Gadi's picks: Oration B, Keys B, Dictionary B,
  Translator A, Tablets A, Learn as a framed board with a chalk ledge),
  shipped as pre-rendered images. Built on `gate/enochian-tiles`: the
  drawings are `src/app/enochian/tiles/art.tsx`, drawn from the site's
  own data (the letters, the First Key, the dictionary, the tablets) and
  rendered by `pnpm enochian:tiles` (headless Chromium, no dev server)
  into 66 WebP files: each drawing in each scheme it follows (all but
  the tablets, which sit on a transparent ground), at three widths for
  the tiles' 160–300 px and at 1x and 2x. `Tiles` takes them as
  `images` and shows them as a CSS background keyed on the theme's
  `dark` class and a container query, so a reader downloads one image a
  tile: 72 KB for the six on a 375 px phone (was 44 KB of blurry
  photos and screenshots, plus the live tablet and translator), 32 KB
  on a 1x desktop (was 49 KB). The service worker leaves all 66 out of
  its precache (`PRECACHE_EXCLUDE` in `next.config.ts`) and caches the
  ones a reader sees when they are seen; every reader's worker had
  downloaded the old tiles' images on install (the three deleted ones
  alone 109 KB). The translator's tile has no speaker (plan 116 is on
  hold). The old tiles' images, among them
  `oration-thumb.jpg`, which carries a 2018 photo's GPS position and
  date and has been public since December 2024, are deleted, with the
  unused `src/app/enochian/img/30aethyrs.jpg`. TODO (Gadi's call):
  whether to rewrite history to remove it.
- TODO: the `Tiles` grid's `auto-fill` leaves empty tracks after the
  last tile on a wide screen (at 1,440 px the six end at about 1,234
  px, a seventh track empty); this predates the new tiles. `auto-fit`
  would stretch the six instead, past the widest tile image (272 px,
  `src/ui/tileImages.ts`), so it needs a maximum tile width or a
  fourth image width.
- TODO: read Dee's own words for every Key from the microfilm scans of
  Sloane MS 3191 found on 1 December 2026 (plan 083, "Microfilm scans
  online"): fills the empty Sloane slot in `keys.json5` and the words
  Casaubon's print lost in Keys 13–16, and answers much of plans 082 and
  083. A plan of its own; cite the scans, mirror nothing.
- [VR gateway](119-vr-gateway.md), 18 December 2026. `/vr` and
  `/he/vr` open a spatial carousel of all fourteen halls on screen or
  in a single headset session. The editor remains a separate link.
  Keep new WebXR destinations in the picker, directory and tests.
  The 19 December follow-up adds left-stick walking, right-stick turns,
  Quest Menu and the on-tablet cog for relief and script.
  Theoricus now uses the 1937 serpent board. The main Tree offers two
  readings of the serpent and an independent Flaming Sword.
  TODO on Quest 3: check stereo, comfort, controls and passthrough
  seated and standing, including a second hall in the same visit.

Majou2 and MyReiki were read-only skill-evaluation fixtures. Neither was migrated.

## Long-term goals

Ideas the owner wants kept in view, far beyond current work:

- A small neural network for translating between Enochian and English
  (Gadi, 10 November 2026), after the dictionary's English search. First,
  [plan 077](077-enochian-translator-experiment.md) tests whether an LLM
  with our data in its prompt makes one unnecessary.
- Language packs: the site and the data in other languages, beyond the
  French already given for Lenain (Gadi, 10 November 2026).
  [Plan 086](086-internationalization.md) records the 17 November URL,
  preference, public ritual translation, SEO and analytics design;
  the locale foundation, language preferences and initial Hebrew home/About
  editions are implemented. Ritual edition routing waits for the
  separate translation project; see the plan’s implementation record.

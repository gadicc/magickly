# The Keys: a page per Key, versions, pronunciation and differences — 1 December 2026

Status: **built** on `gate/115-keys-pages` (see "As built"), waiting for
review and Gadi's word on the `received` lines. Revised after an independent review (see
"Review" at the end); Gadi took every recommendation on 1 December 2026
("Decided with Gadi"). Builds on plan 073 (the Keys and
their data), plan 111 (pronunciation), plan 112 (the entry popup and
`useSay`) and plan 114 (the Keys' words in that popup, and
`keySpellings.ts`).

## Why

Gadi, 1 December 2026, after seeing mock-ups from a throwaway prototype
(worktree `../magickli-mock-115`, not committed; composites in the
session's scratch folder `p115-mocks/`, not in the repository). He
agreed to:

1. **Version pills** (Dee · Golden Dawn) in place of the Version
   dropdown, in the style of the dictionary's pronunciation chips.
2. **"Show differences"**: a switch that marks every word where the
   witnesses disagree about the word itself. Sound-spellings don't count:
   Casaubon's and Crowley's spellings differ almost everywhere.
3. **One page per Key** (`/enochian/keys/1` … `/19`), for search engines
   and readers: an H1 ("The First Key"), a line on when it was received,
   the controls, the text, the previous and next Keys, and the notes and
   sources below. `/enochian/keys` becomes a list of the nineteen.
4. **Pronunciation in the Key**: a dropdown (Off, or one of the four
   styles), with the respelling shown with the words.

Four choices are still his (see "For Gadi").

## What there is today

- **One page with an accordion** of nineteen Keys
  (`src/app/enochian/keys/keys.tsx:667`). Its state is all local
  (`:548` view, `:549` version). Links into it are hashes, read by
  `readAnchor` (`:426`): `#key-7`, `#key-7-word-12`, `#aethyr-3-word-4`.
- **Links in.** `keysLink` (`src/app/enochian/dictionary/entryHref.ts:33`)
  makes those hashes. It is used by the dictionary's "In the Keys"
  (`InTheKeys.tsx:53`), "Other spellings" (`OtherSpellings.tsx:96`), the
  translator (`translate/translator.tsx:863`), and the popup's "Elsewhere
  in the Keys" through `placeHash` (`keys.tsx:179–182`). `placeHash` keeps
  only the hash of `keysLink`. Plain `/enochian/keys` links in the hub,
  home, tablets, Oration and translator texts stay valid.
- **The page sends every Key** (`pageKeys()`), and the popup's
  "Elsewhere in the Keys" searches them all on the client (`keys.tsx:476`).
- **Today's word styles.** An uncertain word is always underlined dotted,
  and Crowley's form is always in italics (`keys.tsx:106–107`).
- **The pronunciation style** is `useSay` (`dictionary/EntryPopup.tsx:63–91`).
  It holds one of the four styles, with no Off. It is shared by the
  tablets' names (`tablets/NamesPanel.tsx:217`) and the Keys' popup
  (`keys.tsx:468`).
- **Search.**
  - Each Key is indexed under `/enochian/keys` as `key-N-en`,
    `key-N-eo` and `key-N-gd`, plus `aethyrs`
    (`src/search/catalogue.ts:506–545`).
  - Prose is read from public pages' literal JSX only
    (`scripts/search/buildProse.ts`, `prose.ts`). Data, such as a Key's
    note, is added as sections, as the tablets' pages are
    (`src/search/adaptedPages.ts`).
- **SEO and routes.**
  - The SEO entry is `src/seo/pages.ts:142`.
  - The route is placed public in `src/i18n/routePlacement.ts:54`, and
    `src/seo/routeClasses.ts:9` lists the entity routes, checked by
    `routes.test.ts`.
  - The Keys have no Hebrew edition (`src/i18n/publications.ts:4`), only
    translated interface text.
- **The app bar's title is the H1 only on known paths**
  (`src/app/MyAppBar.tsx:586`), so a Key page carries its own H1, as the
  Lenain division pages do.
- **Justified text** (`keys.tsx:90`): the words are buttons and can't
  hyphenate, so on a phone the lines open wide gaps.
- **The data's package.** The Keys live in `magick-data` 0.5.0,
  published, with the Keys described in its README (`README.md:286–300`).
  The header of `keys.json5` still says "edit by hand only once the
  stages are done".

## Measured (the prototype and the data, 1 December 2026)

Rows where the witnesses disagree about the word itself, out of 1,112
rows:

| Category | Rows | Mark (line style, colour) |
| --- | --- | --- |
| Crowley's form: Casaubon's print lost the word (`notInCasaubon`) | 51 | double, purple |
| Damaged or misprinted in Casaubon (`printed`, letters differ) | 59 (66 before the review) | wavy, red |
| Uncertain reading (`uncertain`) | 17 | dotted, amber |
| Left out by the Golden Dawn (`marker: "absent"`) | 12 | dashed, blue |
| **Rows with any mark** | **131 (12%; 136 before the review)** | |

- **Eight rows are in two categories** (ten before the review): six
  damaged and uncertain, and Key 1's two unspoken rows, which are
  uncertain and left out.
- **Per Key** the share runs from 1 row (Keys 2, 3 and 4) to 25 of 40
  (Key 14; 26 before the review). Keys 14 to 16 carry the most, because of Crowley's forms.
- **Not marked, because the difference is division or our reading:**
  - The Golden Dawn's joins (9), splits (51) and overlaps (2): Crowley
    divides the same words otherwise.
  - The 54 rows whose word `keySpellings.ts` maps to a headword spelled
    otherwise (kind `spelling`). That compares the Keys with our
    dictionary, not witness with witness, and 21 of the 54 are our own
    readings of where a word divides.
- **`printed` holds three kinds of thing**, 124 rows in all (as revised
  in review: our bracketed notes set aside, U and V one letter, Dee's Δ
  read as D, a stray token beside the word a stray mark):
  - 59 are damage or misprints: the letters differ (66 before).
  - 43 are words Casaubon printed run together, such as "ODCHIF" or
    "IVONPH (one entry)". The letters agree; only the division is ours.
  - 22 are stray marks only, such as "DS.", "V ML" or "QZ MOZ" (15
    before).
- **The popup lacks some of these facts.** `PageWord` has no `printed`,
  and 9 of the 12 left-out rows have no Golden Dawn note.
- **Long rows.** Key 19 has 163 rows. The longest English is Key 11.15
  ("Come away and they gathered themselves together and became"). The
  longest Golden Dawn form is Key 19.82 ("aji-la-tore-torenu").
- **`dictated` is research notes, not reader prose.** A mechanical
  shortening reads badly for Key 14 ("Enochian presumably 14 May 1584
  with Keys 5-18, but not printed in Casaubon. Saturday 14 May…").
- **The index's opening words for Keys 14 to 16 mix** Dee's capitals with
  Crowley's lowercase forms ("NOROMI bajihie pasahasa…").

## Invariants

1. **One static page and one canonical URL per Key.** Every old link
   still lands on the same word.
2. **A mark is a disagreement between witnesses, from the data alone.**
   Each category is computed from `keys.json5`. Every `printed` value falls
   into exactly one of its three kinds, and a value that fits none fails
   the build. Division, and our own readings, are never marked.
3. **Colour is never the only sign.** Each category has its own line
   style, a legend item and a plain line in the popup. The legend counts
   every category of every row, read from the rows' data attributes, so a
   category hidden by precedence still counts.
4. **Rendered once, placed by CSS** (AGENTS.md, layout rule 4). It works
   from 320 px with no sideways scroll, and uses logical properties.
5. **A Key's page sends that Key only.** The props hold its words, its
   marks and a small map for "Elsewhere in the Keys", never all nineteen
   Keys.

## Design

### D1. Routes, metadata and search

- **Routes.** `src/app/(public)/enochian/keys/[n]/page.tsx`:
  - `generateStaticParams` gives 1 to 19, and `dynamicParams = false`.
  - The page is a server component that builds the Key's props.
  - Register `"/enochian/keys/[n]"` as public in `routePlacement.ts`,
    and in `ENTITY_ROUTES` (`routeClasses.ts:9`).
- **SEO.** A `keyPages()` in a new `src/seo/enochianKeys.ts`. The closer
  model is `src/seo/lenain.ts` (a book's numbered parts), rather than
  `entityPages()`.
  - Title: "The First Enochian Key". Key 19: "The Enochian Call of the
    Thirty Aethyrs".
  - Description: the `received` line (D6) and the opening words in
    Enochian and English, under 160 characters.
  - The canonical URL is the path, with no query or hash.
  - Breadcrumbs from `entityTrail("/enochian/keys", …)`. The share card
    reuses `ART.enochianKey` (`src/seo/cards.ts:151`).
  - `sitemap.ts` adds `keyPages()` beside `lenainPages()`.
  - The index keeps its own entry (`pages.ts:142`), with its description
    rewritten for a list.
- **Key 19's Aethyrs stay on one page, chosen by the hash**
  (`/enochian/keys/19#aethyr-3`, `#aethyr-3-word-4`), because today's
  links use that form, and thirty near-identical pages would add nothing
  for search. There is no `?aethyr=` and no page per Aethyr.
- **Hebrew.** No public edition is added: the Keys' text is source data,
  not site copy. Interface labels go through Lingui as usual. The per-Key
  routes get no localized alias, and `LOCALIZED_SEO_ENABLED` stays false.
- **Search.**
  - `catalogue.ts` builds one document per Key page from `keyPages()`.
  - It moves `key-N-en`, `key-N-eo` and `key-N-gd` onto that page's
    document under the new titles, and the Aethyrs' record onto
    `/enochian/keys/19`.
  - It adds each Key's `received`, `note` and `dictated` as a section,
    since they are data and the prose reader can't see them, as
    `adaptedPages.ts` does for the tablets.
  - The index keeps its prose and aliases.
  - This re-keys about 85 records: the ~57 moved Key records (their
    titles change), 19 page records, and the index.
  - The stage that does it runs
    `pnpm search:publish gemini-embedding-2-768-search-v1` under the
    ledger rule in AGENTS.md (the estimate is printed first; a few cents
    are expected), and commits the rows and manifest.

### D2. Old links

- **`keysLink`** returns `/enochian/keys/N#word-M`, and on Key 19
  `/enochian/keys/19#aethyr-A-word-M`. Every caller listed above follows
  it, and its tests change with it.
- **`placeHash` uses the full `keysLink`** for a place on another Key, and
  the bare hash only for the Key shown. Keeping only the hash would point
  at row M of the current Key.
- **The Key page reads its hash** with `readAnchor`, cut down to
  `#word-M`, `#aethyr-A` and `#aethyr-A-word-M`. It marks the word, scrolls
  to it and sets the version to Dee's, as `keys.tsx:426` does now.
- **The index redirects old hashes on the client**, since a hash never
  reaches the server. On load, an effect maps `#key-N` to `/enochian/keys/N`,
  `#key-N-word-M` to `/enochian/keys/N#word-M`, and `#aethyr-A…` to
  `/enochian/keys/19#aethyr-A…`, with `location.replace`. So links from
  other sites, bookmarks and search results keep working. Without
  JavaScript the reader gets the list.
- **Check in the browser at build time.** On the same page, Next's
  `<Link>` to a hash doesn't fire `hashchange`. Plan 114 hit this, and
  its fix was a plain `<a href>`, with the popup closing before it
  navigates. Check In the Keys, Other spellings and Elsewhere in the Keys
  from a Key page to a word on the same Key.

### D3. The controls, and the visit's state

- **The controls are:**
  - View: English, Enochian or Both (radios).
  - Version: pills, as `Pronunciation.tsx:300` has them, with
    `aria-pressed`.
  - Pronunciation: a dropdown, Off or one of the four styles.
  - "Show differences": a switch.
  - Letters: the Enochian-font toggle, given a visible label.
- **Targets:** 24 px with a mouse, 44 px on a touch screen. The words
  in running text stay inline, as links in text do.
- **Layout:** A or B (For Gadi). Both are the same bar on a phone.
- **Nothing goes in the URL.** The view, version, pronunciation,
  differences and letters are the visit's preferences.
  - They are held in module state, so they carry from Key to Key by
    client navigation. Nothing is saved on the device, as plan 111 chose.
  - A `#word-M` link sets the version to Dee's, as now.
  - A shareable `?v=gd` is deferred: it wasn't agreed, isn't needed, and
    reading a query would cost the static prerender (Suspense around
    `useSearchParams`).
- **Pronunciation is two parts:**
  - Whether respellings show, a show/hide flag of the page's own,
    starting off.
  - Which style, from `useSay`, which the popup and the tablets share.
    The dropdown's Off sets only the flag; choosing a style sets the flag
    and `useSay`. So the style chosen here is the popup's style too, and
    "Open in the dictionary" carries `&say=`, while Off never reaches the
    tablets.

### D4. Pronunciation

- **The text reads the Keys' own spelling.** The respelling is
  `pronounce(lookupOf(word), style)`: Dee's capitals, or Crowley's form
  where Dee's is lost. It is the same in either version.
- **It can differ from the popup's entry.** Wherever `keySpellings.ts`
  maps the word to a headword spelled otherwise, the popup's
  pronunciation is the headword's (RESTIL reads as RESTIL in the text,
  RESTEL in the entry).
- The Golden Dawn styles read Dee's capitals, as the dictionary does.
  The Golden Dawn's own forms (lowercase, hyphenated) are not read.
- **A word with no reading shows nothing** and keeps its place: an
  unspoken row, or anything `pronounce` returns null for.
- **Computed on the client, only when the dropdown leaves Off.** The
  popup's lazy chunk already loads `pronounce`, so the page loads that
  chunk on the first choice and computes the Key's respellings in the
  style chosen. Sending all four styles as props would cost Key 19 about
  9.3 KB.
- **Key 19** computes its respellings for the Aethyr shown, including its
  slot words, so every one of the thirty Calls reads.
- **P1 (interlinear)** sets each word over its respelling (12 px,
  secondary colour) and drops justification. Key 1 grows from about 14 to
  about 27 lines at 375 px.
- **P2** adds a "Said" column in Both, with `white-space: nowrap`.
- Which to use is Gadi's choice (For Gadi).

### D5. Differences

- **Computed on the server** for the Key (`keys/differences.ts`): each
  row's categories, from the measured table above.
- **One line per word, by precedence:** Crowley's form, then damaged or
  misprinted, uncertain, left out. Every category is on the word as a
  data attribute and in its description.
- **Accessibility.**
  - A marked word gets `aria-describedby` pointing at each of its
    categories' legend items (by id), so a screen reader hears the
    categories, not a colour.
  - The popup gives one plain line per category. The page sends what the
    popup lacks now: `printed` (the damaged print, as printed) and a line
    from the `absent` marker where a row has no Golden Dawn note.
- **When differences are off,** today's always-on signs stay: dotted for
  uncertain and italics for Crowley's form. When they are on, the
  category's line replaces the dotted underline, and Crowley's form keeps
  its italics as well as its double line.
- **What is not marked:**
  - Division: run-together prints, the Golden Dawn's joins, splits and
    overlaps, and our spelling map.
  - Stray marks.
  - Recommended: keep these unmarked. The popup already says where a
    word is read as two (our reading).
- **Where the marks show.** A left-out word is marked in Dee's version
  (on Dee's word) and in Both (on its "(not in this version)"). The
  Golden Dawn's Enochian-only view doesn't show it, so nothing moves.
- **The legend counts the current Key**, hiding categories at zero. It
  sits under the controls in A, and in the right rail in B.
- **Key 19.** Marks are per row, the same for every Aethyr. The Aethyrs'
  own spellings (Aethyr 20, Chr against KHR) are not covered: they are
  `aethyrs` readings, not rows, and stay unmarked.
- **Colours** are set as tokens for light and dark (the prototype's pairs
  passed in both), each with its own line style, a 2 px line (3 px for
  double) and a 4 px offset.

### D6. The Key page, the index, and the findings

- **Order:** a link back to the list, the H1, the `received` line, the
  controls, the legend, the text, previous and next, then "About this
  Key". About this Key holds the full `dictated` text, the Key's note,
  what was checked, and its sources grouped by work with `<Cite>` per
  page.
- **`received`, a new field on each Key** in
  `packages/magick-data/src/enochian/keys.json5`:
  - One short sentence, such as "Received through Edward Kelley in Cracow
    on 13 and 14 April 1584, read backwards."
  - It cites its page with `<Cite>`, and keeps `dictated`'s hedges for
    Key 2 (no day printed) and Keys 14 and 15 (Enochian not printed in
    Casaubon, date presumed).
  - It is our wording, CC BY like the rest of the arrangement. The agent
    drafts all nineteen from `dictated` and Gadi reviews them. A test
    requires one per Key, under about 120 characters.
  - It changes the published package. `Keys.ts` gains the field, the
    README (`README.md:286–300`) describes it, the `keys.json5` header is
    corrected to say the file is now edited by hand, and the version
    rises.
  - **A magick-data release is needed, and it is Gadi's.** The spelling
    table is to move into magick-data soon as well, so the two may go in
    one release (For Gadi).
- **The index, as mocked:**
  - Each Key's number, its title linked, its `received` line, its first
    six words in Enochian and its first nine in English.
  - One column on a phone, three from 1,200 px. The page's prose
    (`KeysText.tsx`) is below, in the column, rewritten for the new pages.
  - **Opening words with Crowley's forms** are shown as the Key page
    shows them, in italics. No exception is made; the italics say whose
    they are.
- **Ragged below 600 px.** The text is set ragged on phones (the words
  are buttons and can't hyphenate) and justified above that. This
  applies to today's page too and lands in stage 2.
- **The popup's desktop placement** (it can cover the page header) is
  left as plan 112 built it.

## Decided with Gadi (1 December 2026)

"Go ahead with all your recommendations. All looks great!"

1. **Controls: B.** A bar above the text on a phone; from 1,200 px the
   controls move to a sticky rail at the inline start and the legend to
   the inline end.
2. **Pronunciation: P1 in the Enochian view, P2 in Both.** The
   respelling under each word in running text; a "Said" column in the
   table. P1 in Both stays the fallback if four columns don't fit at
   375 px.
3. **The nineteen `received` lines** are drafted in stage 1 and put to
   him for wording before the plan lands.
4. **One `magick-data` release, 0.6.0**, carrying both `received` and
   the spelling table (`keys/keySpellings.ts`, plan 114's decision 1,
   which he wants moved "probably now with some upcoming work"). The
   move is the last stage here; the app uses the workspace package, so
   nothing waits on the release, which he publishes.

## Tests

- **Routes:**
  - Every `n` from 1 to 19 renders, and 0 and 20 give 404s.
  - Each page has one H1 and its canonical URL.
  - The sitemap lists all nineteen.
  - `routePlacement` and `ENTITY_ROUTES` cover the route.
- **Links:**
  - `keysLink` gives the new shapes.
  - `placeHash` gives the full path for another Key, and the hash alone
    for the Key shown.
  - The index maps each old hash to the right place (Key, word, Aethyr).
  - A Key page's hash marks and scrolls to the word.
- **Differences:**
  - Each `printed` value is classified, and the totals are as measured
    (59, 43, 22 since the review). A new kind fails.
  - The category counts are pinned (51, 59, 17, 12; 131 rows; 8 rows in
    two, since the review; before it 51, 66, 17, 12; 136 rows; 10 rows in
    two categories).
  - The legend's counts equal the categories read from the rows' data
    attributes.
  - Each marked word's `aria-describedby` names its legend items.
  - With differences off, the dotted underline and italics remain.
- **Pronunciation:**
  - Nothing is computed while the dropdown is Off.
  - The respellings equal `pronounce()` for a sample of words, and on
    Key 19 for a slot word in several Aethyrs.
  - Words with no reading render empty.
  - Off leaves `useSay` untouched.
- **Size:** a Key page's props hold that Key only, under a byte budget,
  with Key 19 measured and stated.
- **Search:**
  - The catalogue puts each Key's records, and its `received`, `note`
    and `dictated` sections, under its page.
  - `pnpm search:build` reports full coverage after the publish.
- **Browser:**
  - Checked at 320, 375, 768 and 1,440 px, light and dark, with no
    sideways scroll.
  - The same-page hash links in D2 are checked.
  - `docs-screenshots` isn't affected (it doesn't show the Keys).

## Stages

1. **Pages and links.**
   - The `[n]` route with the current controls and the index list.
   - `received` for all nineteen, in magick-data (Gadi reviews the
     wording; the release is his).
   - `keysLink`, `placeHash`, the hash redirect, SEO, the sitemap, the
     search move and the publish.
   - The accordion and its all-Keys props are retired.
2. **Controls:** the pills, the visit's preferences, layout B, and
   ragged text on phones.
3. **Pronunciation:** the dropdown and its flag, P1 in Enochian
   and P2 in Both.
4. **Differences:** the module, the marks, the legend, the popup's lines,
   and the tests.
5. **The spelling table into `magick-data`** (decision 4): `keySpellings.ts`
   moves to the package as data with its type and test, the app reads it
   from there, and the package's version, README and changelog say 0.6.0.
   Not counted against this plan's ceiling, since it moves lines rather
   than adding them; its own diff is reported.

Built in order on one branch, a commit for each. Interface strings go
through Lingui with Hebrew in each stage (`pnpm i18n:extract`,
`i18n:check`). Landed by the tiered landing.

## Estimate

| Part | Counted lines |
| --- | --- |
| Route, server props, SEO, sitemap, route classes, search move and sections | ~260 |
| `received` in magick-data (type, loader, test), the README excluded | ~40 |
| Key page layout, header, previous and next, About this Key | ~200 |
| Index list and old-hash redirect | ~110 |
| Controls and the visit's preferences | ~140 |
| Pronunciation (the flag, client respellings, P1 and P2) | ~120 |
| Differences (module, marks, legend, `aria-describedby`, popup lines) | ~190 |
| Tests | ~450 |
| Retired (accordion, all-Keys props, `expanded` state) | about −150, not counted |
| **Total added** | **~1,510** |

**Ceiling: 1,850 counted lines** of TypeScript and TSX, tests included.
The `received` lines in `keys.json5`, the README and translations aren't
counted.

## Review (1 December 2026, Opus 5.5 high, independent)

**Found and changed:**
- `placeHash` would have pointed old "Elsewhere" links at the current
  Key. It now uses the full `keysLink` for another Key (D2).
- The "spelling" category is dropped. It compared the Keys with our
  dictionary, and 21 of its 54 rows were our own division readings. Four
  categories remain, recounted: 136 rows, not 193.
- The Golden Dawn's joins, splits and overlaps are division and are not
  marked; only `absent` is. The machinery that moved marks in the Golden
  Dawn's version is gone.
- The pronunciation dropdown is no longer `useSay` itself. `useSay` has
  no Off and is shared with the tablets, so the page's own show/hide flag
  is separate from the style (D3).
- Search: `received`, `note` and `dictated` are data, so they are added
  as sections in `catalogue.ts`. The re-keying is about 85 records, at a
  cost of cents.
- `?v=gd` is deferred, and the version is a visit preference.
- D4 no longer claims the text and the popup read the same spelling.
- Added: `aria-describedby` to the legend, the popup's per-category lines
  with the missing `printed` and `absent` facts, and what happens to the
  dotted underline and italics when differences are off.
- The legend counts from data attributes, since 10 rows have two
  categories.
- Key 19: per-row marks; the Aethyrs' own spellings are not covered; the
  respellings cover all thirty Calls' slot words.
- `received` changes the published magick-data: type, README, header,
  version and a release, which is Gadi's.
- `ENTITY_ROUTES` is added, and `lenain.ts` is named as the model.
- The Aethyr hash is kept because today's links use it.
- The same-page hash check from plan 114 is added (D2).

**Cut:**
- Server-side respellings in four styles; they are computed on the
  client only when asked.
- The legend's "(n shown only in Both)" and per-Aethyr counts.
- Key 19's sticky table header.

**Estimate:** ~1,520 → ~1,510; the ceiling stays 1,850.

## Not in this plan

- **Sloane MS 3191 readings** (Dee's own copy, listed under "not
  checked" today). Microfilm strips have been found online at
  phergoph.wordpress.com. Their source, completeness and rights need a
  plan of their own before any reading enters the data.
- **Marking division or our own readings**: run-together prints, the
  Golden Dawn's joins, splits and overlaps, the spelling map, and stray
  marks.
- **The Aethyrs' spellings as differences.**
- **A shareable version in the URL** (`?v=gd`).
- **A Hebrew edition of the Keys' pages**, and the Hebrew SEO launch.
- **A page per Aethyr.**
- **Reading a whole Key aloud** (the audio plan that follows plan 113).
- **Moving the popup on desktop.**
- **Key 19's sticky table header.**

## As built (1 December 2026, `gate/115-keys-pages`)

Six commits: one a stage, in the plan's order, and a small fix; then
the review's fixes (see "Review of the build" below).

1. `de55a208` **Pages and links.** `/enochian/keys/[n]` (1 to 19,
   `dynamicParams = false`) renders `KeyView` (`keys.tsx`) with
   `KeyParts.tsx`'s heading (back link, h1 "The First Key", the
   `received` line citing its Casaubon page with `<Cite>`), previous and
   next, and "About this Key" (the full `dictated`, the note, what was
   checked, and the sources grouped by work and field, page by page).
   `keyView()` (`keyEntries.ts`) sends that Key alone: its words, the
   headwords and reasons of its own words, and `keyElsewhere()`, where
   its words with no headword are said in any Key. The index is
   `KeyList.tsx` (one column, three from 1,200 px; Crowley's forms in
   italics) above `KeysText.tsx`, rewritten. `keysLink` gives
   `/enochian/keys/N#word-M` (Key 19 `#aethyr-A-word-M`), `placeHash`
   the bare hash only for the Key shown, `readAnchor` reads `#word-M`,
   `#aethyr-A` and `#aethyr-A-word-M`, and `OldKeyLinks.tsx` sends
   `#key-N…` and `#aethyr-A…` on with `location.replace`.
   `src/seo/enochianKeys.ts` gives `keyPages()` (titles such as "The
   First Enochian Key"; the description is the `received` line and as
   many opening words with their English as fit 160 characters) for the
   sitemap, the social cards and search. In magick-data, each Key has
   `received: { text, sources }` (type `KeyReceived`, a test, the README,
   and the `keys.json5` header now says it is edited by hand). The
   accordion, `pageKeys()` and the `expanded` state are gone.
2. `ca71c509` **Controls.** `KeyControls.tsx`: the view radios, the
   version pills (`aria-pressed`), the letters with a visible label; a
   bar on a phone, a sticky rail at the inline start from 1,200 px;
   targets 24 px, 44 px under `pointer: coarse`. The view, version and
   letters are module state (`useKeyPrefs`), carried from Key to Key by
   client navigation; a `#word-M` link still sets Dee's version. The
   text is ragged below 600 px.
3. `5e5e08a2` **Pronunciation.** A dropdown (Off and the four styles,
   by their chips' names) with the Enochian. A style sets the page's
   `said` flag and `useSay`; Off clears the flag alone. `useRespellings`
   imports `pronounce` on the first choice and reads `lookupOf(word)` in
   either version; P1 in the Enochian view, P2 ("Said") in Both.
4. `94a3b842` **Differences.** `differences.ts` classifies every
   `printed` value (damage 66, run together 43, stray 15, then; 59, 43
   and 22 after the review's fixes below; an unknown
   kind throws) and gives each row its categories in precedence
   (Crowley's form 51, damaged 66, uncertain 17, left out 12; 136 rows,
   10 in two, then; after the review, damaged 59; 131 rows, 8 in two;
   10 in two). "Show differences" (with the Enochian) marks each word
   with its first category's line and `aria-describedby` naming each of
   its categories' legend labels; `KeyLegend.tsx` counts the Key's rows
   per category, under the controls on a phone and in the inline-end
   rail from 1,200 px. Off, the dotted underline and the italics stay.
   The popup gives "Damaged or misprinted in Casaubon's print, which
   reads “…”." and "Left out by the Golden Dawn." beside the existing
   lines for Crowley's form and an uncertain reading.
5. `2ebc47be` **The spelling table into magick-data.**
   `magick-data/enochian/keySpellings` (`KEY_SPELLINGS`, `KeySpelling`,
   `SPELLING_HEADWORDS`), frozen, with its own test; the app keeps the
   tests that hold it to its lookup rules. magick-data is 0.6.0, its
   README describing the module and the release. 133 lines added and 85
   deleted in TypeScript, the move included (22 and 18 of it in the
   moved file). The npm publish is Gadi's.
6. `43dc8e23` **Fix:** with the differences and a pronunciation both
   on, a marked word's line ran into the respelling under it.

**Counted lines: 2,087** added in TypeScript and TSX for stages 1 to 4
and the fix (1,467 production, 620 tests; 403 deleted), **over the 1,850
ceiling by 237**. Stage 5 is not counted, as planned. Where it went
past the estimate: the controls (272 lines, against ~140: the visit's
store, four labelled groups, the dropdown and switch, and their target
and rail styles as `sx`), the legend and the marks' styles (141), and
the tests (620, against ~450: a file of its own for the respellings,
which mocks `pronounce` to show nothing is computed while Off, and
interaction tests for the pills and the visit's preferences, the old
links and the differences). Nothing was built beyond the plan.

**Search.** Two publishes, both under the ledger rule: stage 1
(estimate $0.0522, 16,752 tokens, 103 passages re-keyed) and stage 4
for the index's prose (estimate $0.0213, 581 tokens). `pnpm
search:build` reports 3,346 of 3,346 records.

**Where it differs from the plan, and why.**

- **The Keys are a section in `pathnames.ts`** (`keys: { "/": … }`).
  As a plain entry, `/enochian/keys/1` was "below a titled entry", so
  the app bar's title was an h1 too, and a Key's page had two.
- **`received` is `{ text, sources }`**, so the line cites its pages
  from the data; Key 4's has a leaf and no page, as its heading's
  printed number is unclear.
- **Search:** `received`, `dictated` and `note` are one section,
  "About this Key", linked to `#key-about`; each Key's page has its
  old title ("Key 4") as an alias.
- **The pronunciation dropdown and the differences switch show with the
  Enochian only** (the Enochian and Both views), as the letters do:
  both are about the Enochian words, and in English there is nothing
  under a word to read or mark.
- **The "Said" column breaks after a syllable's hyphen below 600 px**,
  so P2 fits at 320 px (decision 2's fallback, P1 in Both, was not
  needed); the table also scrolls in its own box if it must.
- **The popup's category lines show whether the differences are on or
  off**, as the lines for Crowley's form and an uncertain reading
  always have; one plain line per category.
- **The spelling table stays a TypeScript module**, listed in
  `fieldManifest.ts`'s `TEXTS` with no data file, rather than becoming
  a JSON5 data file: a new data file needs a row in the README's
  Sources signed off by the owner, and the release test refuses a
  version past 0.0.0 without it. Making it JSON5 is Gadi's call at
  release.
- **A link from the popup to another Key** ("In the Keys", "Other
  spellings", "Elsewhere in the Keys") loads that page anew, so the
  visit's choices go back to their defaults there; previous and next
  keep them. A link to a word on the same Key is followed in place.
- **The translator's store pin** names the table's new path and
  `dictionaryKeys.ts`'s new hash; no verdict can change (comments and
  an import path), so `CHECK_VERSION` stays.

**Checked in the browser** (headless Chromium over CDP, the dev server
on 127.0.0.1 with `.env.ci` only): Keys 1, 3, 4, 9, 10, 14, 15, 16 and
19 and the index at 320, 375, 768 and 1,440 px, light and dark, with no
sideways scroll; one h1 a page; the rail and legend placement; the pills,
the dropdown, the switch and the letters; preferences carried by "next";
the popup on a damaged word with its line; "In the Keys" to a word on
the same Key (popup closes, word marked) and to another Key; old
`#key-7-word-12` and `#aethyr-3-word-4` links redirected to their word.

**Not checked:** Safari and iOS (no device; built on platform rules);
a real touch screen; a screen reader's reading of `aria-describedby`
(checked in the DOM only); "Elsewhere in the Keys" clicked in a browser
(its link is unit-tested, and it follows the same path as "In the
Keys"); the Hebrew interface on these pages, which public pages take
from the URL and the Keys have no Hebrew edition (the labels are
translated in the catalogue); `pnpm build` and the full gate.

### Review of the build (1 December 2026, independent, adversarial)

Five commits after the review, then a rebase onto `main` (the hub's
tiles), which needed no conflict resolution:

- `22954506` **The received lines, dated by their headings.** Read
  again from the scan's leaves: Key 1 cites p.78 (n171) and p.82
  (n175), which carry its dates. Key 2's heading, "Wensday morning,
  Aprilis 1584" (p.99, n192), leaves the day blank; no Wednesday falls
  between Key 3 (Wednesday 25 April) and the undated Friday (p.102,
  n195) and Saturday 28 April (n197) after it, while before Key 3 Dee
  writes "Two keyes we have received" (p.93, n186). Its line now says a
  Wednesday morning in April, printed undated after Key 3; its
  `dictated` and the notes of Keys 2 and 3 give both readings and what
  would settle them (Cotton Appendix XLVI, or Sloane MS 3191). "Saturday,
  14 Maii" (p.118, n207) was a Monday on the new calendar Dee kept
  (p.72, n165), which every other dated heading here fits, as was the
  "Saturday ... 7 Maii" of p.115 (n204): Keys 5 to 18 say 14 May with
  no weekday, and their `dictated` records the conflict, which the print
  cannot settle. Keys 14 and 15 are mostly, not wholly, lost from the
  print; Key 16's line names its twelve lost words; Key 15's English
  came on 5 and 11 July; the list of first words is in the Wednesday 11
  July session (pp.199-200, n288-289), corrected in the notes of Keys
  11 to 18. A test holds each line to a table of the dated headings by
  leaf: the day and month, and any weekday it names, which must be both
  the printed one and the Gregorian date's.
- `ab1dff3d` **The rest of the review.** `printedKind` sets our
  bracketed notes aside, reads U and V as one letter and Δ as D, and
  takes a stray token beside the word as a stray mark: "V ML", "QZ MOZ",
  "S, FETHARZI", "Quar. (margin)" and "ΔS" are no longer damage, nor the
  margin's "Ol....." and "Darg....", whose letters agree (both stay
  uncertain). The popup quotes the print alone. Each category's label,
  line and popup sentence are one table. The Keys are a plain entry in
  `pathnames.ts` again (so the index's menu lists its siblings), and
  `siteNav` titles a Key's page as an entity below it (one h1). Links
  from "Elsewhere in the Keys" to another Key use Next's `Link` (no Key
  in today's data has such a place; the branch is unit-tested). Touch
  targets: the letters' buttons 44 px wide, the selects 44 px tall. The
  page's interface text is translated, and the received line's citation
  names its work. The version pills show with the Enochian only, as the
  other controls do, in one fragment. A hash that goes clears the marked
  word. One parser reads the Keys' hashes (`readKeysHash`), and
  `keyPage` reuses `keyName`'s ordinals.
- `2aabe7bb` **Shared style names, and main's tiles.** `STYLE_WORDS`
  moved to `dictionary/styleWords.ts` so the Key page's dropdown can
  share it without loading the entry; the hub's Keys tile (new on main)
  read Key 1 through the retired `pageKeys()` and now uses `pageKey`.
  The search rows for the re-keyed "About this Key" sections were
  published (estimate $0.0357, 8,897 tokens).
- `b595720a` the selects' touch height, which the first attempt set on
  an inner box MUI overrode.

**Counted lines after the review: 2,379** (1,651 production, 728
tests), measured as the branch's net TypeScript and TSX diff from
`main`, less stage 5's 130 lines, against the 1,850 ceiling. The review's
cuts (one category table, one hash parser, shared style names, one
fragment of controls) removed duplication, but its additions (the
headings table and its test, the `siteNav` rule and its test, the
translated labels, the tests for the new cases) outweigh them.

**The received lines now read** (Casaubon 1659 cited by page and leaf):
Key 1 "…on Friday 13 and Saturday 14 April 1584, read backwards"
(pp.78, 82); Key 2 "Received in Cracow on a Wednesday morning in April
1584, read backwards; Casaubon prints it undated, after Key 3" (p.99);
Keys 3 and 4 unchanged; Keys 5, 6, 8-13, 17, 18 "…on 14 May 1584; its
English on Thursday 5 July" (pp.118, 189); Key 7 the same with
Wednesday 11 July (pp.118, 199); Key 14 "Presumably received in Cracow
on 14 May 1584, its Enochian mostly lost from Casaubon's print; its
English on 5 July" (pp.118, 189); Key 15 likewise, "English on 5 and
11 July" (pp.118, 189, 193); Key 16 "Received in Cracow on 14 May 1584,
twelve of its words lost from Casaubon's print; its English on Thursday
5 July" (pp.118, 189); Key 19 "…on Thursday 12 and Friday 13 July 1584"
(pp.200, 206).

**For Gadi:** the nineteen `received` lines' wording, and Key 2's
date (Wednesday 18 April is our guess, recorded as one); the counted
lines over the ceiling (2,379 after the review); the spelling table as TypeScript or JSON5; and
the magick-data 0.6.0 release.

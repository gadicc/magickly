# The tablets' names: a dictionary entry in place — 30 November 2026

Status: **draft**, 30 November 2026, for Gadi's sign-off. Nothing is
built. Builds on plan 090 (the names and their dictionary links), plan
074 (the dictionary's entry and sheet), plan 110 (a dialog's code loaded
on demand) and plan 111 (pronunciation on the entry).

## Why

Gadi, 30 November 2026: now that the dictionary gives pronunciation, a
quick link from each name's row to its entry, and, further right and
spaced from it, an "expand" icon, so it is clearer that a name opens.
Then: "maybe even a popup with just the dictionary entry? maybe the
dictionary can provide the relevant component for other page consumers
to allow for such popups?"

Today a name's entry is one link at the end of its detail ("EDLPRNAA in
the dictionary"), below the sources, so a reader opens the name first and
then scrolls. Nothing on a closed row says it opens.

## What Gadi chose (30 November 2026)

From the mock-ups (`names/names-options.png` in the session's scratch
folder, not in the repository) he chose **B with a popup**:

1. In the tool's Names tab, each name's row ends with a **book** (MUI's
   `MenuBook`), then, further right, an **expand chevron** (`ExpandMore`,
   turned up while the name is open).
2. The book opens **the name's dictionary entry in place**: a popover
   anchored to the book on a wide screen, the dictionary's bottom sheet on
   a phone.
3. The entry's footer offers **"Open in the dictionary"** instead of
   "Copy link".
4. A name with **no headword has no book**; its space is kept, so the
   chevrons line up.

## Measured (30 November 2026, this branch's base `e55b04dd`)

By a script in the session's scratch folder (`p112/measure.ts`), over
`magick-data`'s dictionary and `tabletNameLinks()`; sizes are JSON as
`JSON.stringify` writes it, gzipped at level 9.

| What | Figure |
| --- | --- |
| Headwords in the dictionary | 1,917 |
| The whole dictionary | 238.9 KB raw, 29.7 KB gzipped (the json5 is 387.6 KB) |
| One entry | median 104 bytes, 90th percentile 166, largest 509 |
| Names a Watchtower has, GD versions / Dee's and Raphael's | 58 / 38 |
| Of them with a headword | 42 of 58 (the *Equinox*'s Earth 40; on Fire the 16 without are the servient archangels) / 38 of 38 |
| The Tablet of Union | 4 of 5 |
| Distinct headwords the tool links, all tablets and versions | 176 (43 a Watchtower, 4 the Union) |
| Those 176 entries | 20.6 KB raw, 1.7 KB gzipped |
| With their witnesses' readings (only IDOIGO has any) | 21.8 KB raw, 2.2 KB gzipped |
| The links map the tool already ships | 5.6 KB raw, 1.3 KB gzipped |
| `attested.json`, which the entry's pronunciation fetches | 152.8 KB raw, 24.9 KB gzipped |
| Linked headwords the Keys use | 1 (IDOIGO) |
| Linked headwords the pronunciation rules read | 176 of 176 |
| Headwords not plain A–Z ("A-", "GO (LE)", "fatesged"…) | 25 |
| Headwords that differ only by case | OBZa and OBZA |
| First-letter shards | 24; the largest, A, 27.2 KB raw, 3.7 KB gzipped |
| The tool's document (a build in this worktree, 30 November) | 416.9 KB raw, 65.5 KB gzipped |
| The tool's first-load JS (plan 110, as built) | 418.0 KB |
| Its build now | 965 prerendered routes, `prerender-manifest.json` 1.07 MB; the last full gate's build step 105 s |
| The entry's code, estimated (esbuild, minified, gzipped; React, MUI, Lingui and `@/ui` left out) | `Entry` with `Pronunciation` and the engine 12.2 KB; the engine alone 5.8 KB |

The last row is an estimate from a different bundler; the build's own
figure goes in "As built".

## The design

### 1. What the dictionary offers other pages

The dictionary gains a popup of one entry that any page can use, in
three pieces:

- **`dictionary/EntryPopup.tsx`** (client, in the consumer's first load,
  about 1 KB): the component a page renders once.

  ```tsx
  <EntryPopup
    shown={open}            // { word, from } while open, else undefined
    load={loadTabletEntry}  // (word) => Promise<PopupEntry | undefined>
    say={initialStyle}      // the style to start in (decision 1d)
    onClose={() => setOpen(undefined)}
  />
  ```

  It renders nothing until first opened. Then it loads its view with
  `React.lazy`, and `load` fetches the entry, both at once. It also
  exports `preloadEntryPopup(load)`, which a page calls as a pointer
  passes over a book or a book takes the focus, so both are usually there
  by the click. If either fails, it closes and calls `onFailed`; the next
  open tries again (plan 110's `KeysWindow`). `NotLoaded` moves from
  `tablets/FullWindow.tsx` to `src/ui/NotLoaded.tsx` for this, and
  `FullWindow` imports it from there.
- **`dictionary/EntryPopupView.tsx`** (the lazy chunk): the entry in a
  MUI `Popover` anchored to `from`, or in `EntrySheet` on a phone
  (decision 1b). It holds `Entry`, `Pronunciation` and the pronunciation
  engine, which nothing else on the tablets page loads.
- **`dictionary/popupEntries.ts`** (server-only): `popupEntries(keys)`,
  the entries for those headwords as `PopupEntry` (the dictionary's
  `EnochianEntry` and, where there are any, the Keys' witnesses'
  readings from `buildAttested()`). How each page carries them is its
  own choice (decision 2).

**a. What the popup shows.** The entry as the dictionary shows it,
less what costs a fetch of its own:

- the word, and the word in the Enochian script;
- the pronunciation block of plan 111: the chips, the respelling and IPA,
  what the reading is, and "How?" with its trace and rule links;
- "Attested", from the readings `PopupEntry` carries (IDOIGO's alone on
  the tablets) and Schueler's "Said";
- the meanings with their sources, and the gematria with its note;
- a footer with **"Open in the dictionary"** and Close.

Left out: **"In the Keys"** (it fetches `keys.json`, 141 KB raw, for one
linked word) and **"Related by meaning"** (`related.json`). "Open in the
dictionary" is the way to both. So that the popup fetches nothing else,
`Pronunciation` gains an optional `attested` prop: given, it does not
fetch `attested.json` (24.9 KB gzipped, for one word in 176). `Entry`
gains an optional `href`: given, its footer shows the link instead of
"Copy link". The dictionary and the translator pass neither, so they are
unchanged.

**b. Popover or sheet.** A popover from 600 px wide, the sheet below
(MUI's `sm`). The popover is 28rem wide at most (448 px, with 16 px kept
clear of each edge), its end lined up with the book's end, below it, or
above where there is no room; taller than the window, it scrolls inside.
It re-places itself as its content grows ("How?"), through MUI's
`updatePosition` on a `ResizeObserver`. The dictionary switches to its
sheet below 900 px because its list and entry sit side by side there; the
popup has no list beside it, and from 600 px a popover fits and keeps the
tablet and the names in view. The choice is made in the browser, after a
click, for content that is never prerendered and is rendered once, in one
container: not two copies chosen between (AGENTS, layout 4). Gadi may
prefer 900 px, as the dictionary has it (question 1).

**c. Focus and Esc.** The popover and the sheet are dialogs labelled by
the entry's heading (`aria-labelledby`, as the sheet is now), and modal.
On opening, the heading takes the focus (it already has `tabIndex={-1}`),
so a screen reader says the word first. Esc, Close, a click outside, or a
swipe down on the sheet close it, and the focus goes back to the book
explicitly, as plan 110's `useKeys` does, since Safari does not focus a
button it clicks. Back is not caught (question 3).

**d. The pronunciation style.** The tablets never write `?say=` (plan
111 wrote it only onto the dictionary's own entries, and chose no memory
on the device). So the popup holds the style itself:

- It **starts from the version shown**: the Golden Dawn's versions in
  "GD · Regardie", Dee's and Raphael's in "Dee · Modern"
  (`TABLET_NAME_TRADITIONS`). Plan 111 made GD the default because the
  tablets default to the GD version; this follows the version the reader
  has chosen instead.
- **A chip the reader picks holds** for every later popup until the page
  is left. `EntryPopup` keeps it in its own state, not in the URL or
  storage.
- **"Open in the dictionary" carries it** as `&say=`, left out for the
  dictionary's default, so the entry opens as it was read.

Gadi may prefer GD · Regardie everywhere (question 2).

**e. The link's address.** `dictionaryHref` moves from
`tablets/dictionaryLinks.ts` to the dictionary as `entryHref(key, say?)`
in a plain module (`dictionary/entryHref.ts`), so the dictionary owns its
URL and both the server's tablet pages and the client can call it.

### 2. How an entry reaches the page

Recommended: **(a′) one static file of the tablets' entries,
`/enochian/tablets/entries.json`**, fetched the first time a book is
pressed (or pointed at), at the same time as the popup's code.

- A route handler, `src/app/enochian/tablets/entries.json/route.ts`, with
  `export const dynamic = "force-static"`, returning
  `popupEntries(headwords of TABLET_NAME_LINKS)`. The dictionary's
  `keys.json`, `related.json` and `attested.json` are built the same way.
  Next 16 renders a `GET` handler dynamically by default (changed in 15);
  `force-static` prerenders it once at build time (`route.md`,
  `caching-without-cache-components.md` in `node_modules/next/dist/docs`).
  The repository does not use Cache Components, so no `use cache`.
- **2.2 KB gzipped**, one request, once a page load (memoised as
  `loadAttested` is). Nothing is added to the document or the first load.
- **No latency of its own.** The popup's code is a second request in any
  case; the two go together, so the reader waits for the slower, which is
  the code.
- **No daily limit.** A prerendered file is served from the CDN; no
  request renders or calls anything (`src/limits/README.md`: only work
  that costs money per request is capped).
- Like `related.json`, it is not precached by the service worker, which
  takes `public/` and the client chunks only.

The others, and why not:

- **(a) With the page, as a prop beside `links`.** Simplest, and the data
  is there at the click. But it adds about 21 KB raw and 1.7–2.2 KB
  gzipped to the tool's document on every load (+5% raw, +3% gzipped) for
  readers who never press a book. The fetch costs them nothing.
- **(b) A prerendered file per headword**
  (`/enochian/dictionary/entry/[word].json`, `generateStaticParams` with
  `dynamicParams = false`). The most general: any page could pop up any
  word with no data of its own. But it triples the build's prerendered
  routes (965 to 2,882), adds about 2 MB to `prerender-manifest.json`
  (about 1.1 KB a route today) and 3,834 output files; 25 headwords need
  their characters encoded, and OBZa and OBZA would be one file on a
  case-insensitive disk. The build time it adds is not measured; that
  would take a build. Worth it once several pages pop up arbitrary words
  (decision 7), not for 176.
- **(c) Shards by first letter.** General too, 24 files, but a reader
  opening five names may fetch five shards (A alone is 3.7 KB gzipped),
  more than (a′)'s one file for all of them.
- **(d) A dynamic route.** A function run per open: a fresh server
  render, which would need a daily-limit policy (`src/limits/`). No.

### 3. The row

Each `li.namesItem` becomes a grid of three columns: the toggle, the
book, the chevron.

- **The toggle** is the name's button, as now, spanning all three
  columns of the row's first line. It holds the name and its role, and,
  at its inline end, the chevron. Its content stops short of the book's
  column (padding at its inline end), so its text never runs under it.
- **The book** is a sibling of the toggle, after it, placed by the grid
  in the middle column, above it. A button cannot hold a button, so it
  cannot be inside the toggle. It is an `<a>` to the entry's page (`href`
  from `entryHref`), as the squares' links in the detail are: a plain
  click opens the popup and stops the link, a click with ⌘, Ctrl or Shift,
  or the middle button, opens the dictionary in a new tab, and if the
  popup cannot load, the page goes to the link. It has
  `aria-haspopup="dialog"`, and is named and titled "{word} in the
  dictionary" (the detail's existing message, already in Hebrew).
- **The chevron** (`ExpandMore`) is inside the toggle, at its end, so a
  press on it toggles the name. It is decorative (`aria-hidden`); it turns
  180° while the name is open, with no transition under
  `prefers-reduced-motion`.
- **A name with no headword** has an empty middle cell: nothing to focus
  or hear, and the chevron stays in its column.
- **Targets.** The book is at least 24 by 24 px with a mouse and 44 by
  44 px under `pointer: coarse`, where the row grows to 44 px with it, so
  the toggle is as tall. A gap of at least 8 px between the book and the
  chevron, as in the mock-up.
- **On a phone** the role wraps under the name, inside the toggle, before
  it would reach the book; the book and the chevron stay at the row's end,
  centred on it. At 320 px, with the 16 px gutter and the accordion's
  padding, about 256 px is left; the name's 6.5em, the role, the book (44)
  and the chevron do not fit on one line for the longer roles, so the role
  wraps.
- **Right to left.** Columns, padding and alignment in logical
  properties, so in Hebrew the book and the chevron sit at the left. The
  icons are not mirrored. The popover's end follows the theme's direction
  (MUI's `horizontal` origin is physical, so it is chosen by direction).
  The tool has no Hebrew edition (`/enochian/tablets` is in the fixed
  English root, `routePlacement.ts`); the tests render the row in Hebrew,
  as plan 110's did.
- **Focus order**: the toggle, then its book, then the next row's
  toggle: the order of the DOM. The detail, when open, comes after the
  book.
- **The preview.** Pointing at or focusing the toggle previews the name
  on the tablet, as now. The book is not inside the toggle, so pointing at
  it ends the toggle's hover and the preview with it, and focusing it
  blurs the toggle. Pressing the book neither chooses nor previews the
  name.
- **`aria-expanded` instead of `aria-pressed`.** With a chevron the row
  reads as something that opens, and a screen reader should say so:
  "expanded" or "collapsed", with `aria-controls` naming the detail (the
  detail gets an id). The toggle keeps choosing the name on the tablet;
  that is already announced by the panel's live region ("Edlprnaa, the
  King: row 7, square 5…"). Both attributes on one button would make it a
  toggle button and a disclosure at once, which screen readers announce
  confusingly. The names' `aria-pressed` assertions in `names.test.tsx`
  and `tablets.test.tsx` move to `aria-expanded`.

### 4. The detail's "in the dictionary" link stays

The book opens the entry to read in place; the detail's link goes to the
dictionary, where the Keys and related words are, and is where a reader
who has opened the name and read down finds it. It costs nothing, and
the popup's own "Open in the dictionary" is a step further away. It gains
`?say=` when the reader has picked a style (decision 1d). Gadi may prefer
it gone, as doubled (question 4).

### 5. First load

- **Nothing of the entry on the first load.** `Entry`, `Pronunciation`,
  `EntrySheet`, `pronunciation/pronounce.ts` and `rules.ts`, and the
  popup's view are reached only through the dynamic import. Added to the
  first load: `EntryPopup` (the shell, about 1 KB), the `MenuBook` icon,
  and the new message in the English catalog. Expected: under 1.5 KB
  gzipped on the tool's 418.0 KB.
- **The lazy chunk** is the popup's view and the entry, about 12 KB
  gzipped by the estimate above, plus `SwipeableDrawer` on a phone and
  any MUI parts the page lacks (`Popover` is already there, under the
  tool's `Select`s).
- **Checked** by an import-walk test, as `lightImports.test.ts` walks the
  pyramids page: from `(public)/enochian/tablets/page.tsx`, the static
  imports reach none of those modules and the dynamic ones do. And on a
  production build, as plan 110 measured: the tool's first-load JS, its
  document, the Fire tablet's page and `/about` on main and on the branch,
  the popup's chunks and `entries.json` fetched only on the first open.

### 6. Words, search, screen readers

- **Translations.** One new message, "Open in the dictionary"
  ("פתיחה במילון"), through Lingui with its Hebrew; the book reuses
  "{word} in the dictionary". `pnpm i18n:extract`, `pnpm i18n:check`, and
  `pnpm i18n:context` if the new modules join a scope. The entry's own
  labels (Meanings, Gematria, Close, Said) are the dictionary's
  untranslated `LABELS` (plan 074, decision 11) and stay so; the popup
  shows them as the dictionary does.
- **Search.** The popup is client-only, opened by a click, and its words
  are props and `t()` calls, not JSX children: nothing is indexed, no
  record re-keyed, no `search:publish`. `pnpm search:build`'s coverage is
  checked unchanged.
- **Screen readers.** Decisions 1c and 3: a link that says it opens a
  dialog, the dialog named by its heading, the heading focused, Esc and
  Close, the focus back on the book; the chevron silent; the toggle
  "expanded" or "collapsed".

### 7. Who else could use it (not in this plan)

- **The tablet pages' name lists** (`TabletNameList` in
  `TabletFigures.tsx`, on `/enochian/tablets/fire` and the others): each
  name is a plain link to its entry now; it could gain a book. Note: this
  is a static list of its own, not `NamesPanel`, which only the tool
  renders.
- **The Keys** (`/enochian/keys`), which already ship their words'
  entries from the server (`keyEntries.ts`): a word could open its entry
  in place.
- **The pyramids page** and the 3D view's square detail, where a square's
  letters spell names.
- **The pronunciation pages' examples**, which link to entries now.
- No Enochian angel pages exist yet; they would be a consumer when they
  do.

Once two or three pages pop up words they do not know in advance, the
per-headword files of decision 2(b) become worth their build cost.

## Invariants

1. The tool's first load carries nothing of the entry: no `Entry`,
   `Pronunciation`, pronunciation engine, `EntrySheet` or popup view, and
   no dictionary data until a book is pressed or pointed at.
2. The browser never receives the dictionary on the tablets page: only
   `entries.json`, the 176 linked entries.
3. The tablets' URL is unchanged: no `say`, no popup state. The
   dictionary's URL, its pane and sheet, and the translator are
   unchanged.
4. Choosing a name works as now (on the tablet, the live region, the
   detail, the focus); the book neither chooses nor previews.
5. The rows line up: every chevron in a list at the same inline position,
   with or without a book.
6. The house rules for pages: phone first (targets, no sideways scroll at
   320 px), logical properties, interface words through Lingui with their
   Hebrew, nothing rendered twice.

## Tests

- **Unit.** `popupEntries`: every headword `TABLET_NAME_LINKS` names is in
  `entries.json`, with its meanings, gematria and pronunciations as the
  dictionary has them, and IDOIGO with its witnesses; a link without an
  entry fails. `entryHref`: `say` written for a style other than the
  default, left out for the default; keys with spaces and parentheses
  encoded.
- **The row** (`names.test.tsx`): a book on every name with a headword
  and none on the others, the empty cell kept; the toggle's
  `aria-expanded` and `aria-controls`; the chevron `aria-hidden` and
  turned while open; tab order toggle, book, next toggle; pointing at the
  book calls no preview, and pressing it chooses nothing; a click with ⌘
  or Ctrl is left to the browser; in Hebrew, the row's logical
  properties.
- **The popup** (a new `entryPopup.interaction.test.tsx` beside the
  dictionary's): opens on the book, a dialog named by the heading, the
  heading focused; the chips start in the version's tradition, a chip
  picked holds for the next name, and "Open in the dictionary" carries
  it; no fetch of `attested.json`, `keys.json` or `related.json`; Esc,
  Close and a click outside close it with the focus on the book; the
  sheet below 600 px and the popover above (by `matchMedia`); a failed
  chunk or a failed `entries.json` closes it, goes to the link, and the
  next open fetches afresh (held back or failed as plan 110's
  `fullWindowDialog.ts` lets a test do); the code and the data fetched on
  the press or the pointer, not before.
- **First load.** The import walk of decision 5.
- **The dictionary and translator**, unchanged: their existing tests
  pass; `Entry` without `href` still shows "Copy link".
- **In the browser** (a production build on a fresh 127.0.0.1 port,
  headless Chromium, as plan 110's probes): at 1,440, 768, 375 and 320 px,
  light and dark, the Names tab of Fire with the King open and closed:
  the books and chevrons in one column each, the empty cells on the
  servient archangels, no sideways scroll, the role wrapping before the
  icons at 320 and 375, the book 24 px with a mouse and 44 px with
  touch. The
  popover at 1,440 and 768 under the book, inside the window, "How?"
  opened without leaving it; the sheet at 375 and 320. Esc, Close,
  outside, focus back. The chunk and `entries.json` fetched once, on the
  first open. Screenshots `names-1440-light`, `-1440-dark`, `-768-light`,
  `-768-dark`, `-375-light`, `-375-dark`, `-320-light`, and the popup
  open at each width. The sizes of decision 5, main against the branch.
  Plan 110's dialog probe and plan 109's held keys unchanged.
- **Not checkable here**: Safari (no device: its focus on a clicked
  button is why the focus goes back explicitly), Firefox, a real phone,
  screen readers, and Hebrew in the browser (no Hebrew edition).

## Estimate

| Part | Counted lines |
| --- | --- |
| `EntryPopup` (shell, preload, retry) and `EntryPopupView` (popover, sheet, focus, style) | ~230 |
| `popupEntries`, `entries.json` route, `entryHref` | ~50 |
| `Entry`'s `href`, `Pronunciation`'s `attested`, `NotLoaded` moved | ~30 |
| The row: grid, book, chevron, `aria-expanded` | ~90 |
| Tests (unit, row, popup, import walk, updated assertions) | ~380 |
| **Total** | **~780** |

**Ceiling: 900 counted lines** of TypeScript and TSX, tests included.

## Not in this plan

- Books on the tablet pages' lists, the Keys, the pyramids page or
  elsewhere (decision 7).
- The per-headword entry files (decision 2(b)).
- "In the Keys" and related words in the popup.
- Translating the dictionary's own labels.
- A history entry for the popup (question 3).
- Remembering the style on the device (plan 111, B).

## For Gadi

1. **Popover from 600 px, the sheet below** (recommended), or from 900 px
   as the dictionary switches?
2. **The popup's first style follows the tablet's version** (GD versions
   GD · Regardie, Dee's and Raphael's Dee · Modern; recommended), or GD ·
   Regardie always?
3. **No history entry for the popup** (recommended): Back on a phone
   with the sheet open leaves the page, sheet and all. A pushed entry
   would make Back close the sheet, as on the dictionary, but Forward
   would then reopen nothing the URL names, and the tool's own state
   would have to tell its entries from the popup's.
4. **Keep the detail's "in the dictionary" link** (recommended), or drop
   it now that every row has a book?
5. **The data as one static file fetched on first use** (2.2 KB gzipped;
   recommended), or with the page (+1.7–2.2 KB gzipped on every load, the
   entry there at the click)?

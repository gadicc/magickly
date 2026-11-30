# The tablets' names: a dictionary entry in place — 30 November 2026

Status: **signed off**, 30 November 2026 ("Signed off, build it"), with
both recommendations below; being built on `gate/112-names-entry`. Drafted
and revised the same day after a review (see "Review"). Builds on plan
090 (the names and their dictionary links), plan 074 (the dictionary's
entry and sheet), plans 104 and 110 (a window's and a dialog's code
loaded on demand) and plan 111 (pronunciation on the entry).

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

## The design

### 1. One popup, from the dictionary, for any page

The dictionary offers a popup of one entry that any page can use with
nothing of its own to prepare: no data file, no server code.

```tsx
<EntryPopup
  word={open?.word}      // the headword shown, or undefined when closed
  anchor={open?.from}    // the book that opened it
  say={say.style}        // the style it shows (decision 5)
  onSay={say.pick}
  onClose={() => setOpen(undefined)}
/>
```

- **`dictionary/EntryPopup.tsx`** is the shell, in the page's first load
  (about 1 KB). It renders nothing until first opened. On an open it
  fetches the popup's view (one `React.lazy`, made afresh for each
  attempt, since React keeps a rejection and a page restored from the
  back-forward cache must be able to try again) and the dictionary's
  entries (decision 2), both at once. It exports `preloadEntryPopup()`,
  which a page calls when a book is pressed (`pointerdown`) or takes the
  focus: not as a pointer passes over it, so that a page scrolled under a
  resting mouse fetches nothing, as Full screen (plan 104) and the keys'
  "?" (plan 110) do. It also exports `useSay(defaultStyle)` (decision
  5), and closes on Back through `src/ui/useBackToClose.ts` (decision 3).
- **`dictionary/EntryPopupView.tsx`** is the lazy chunk: the entry in a
  MUI `Popover` anchored to the book, or in `EntrySheet` (decision 4). It
  holds `Entry`, `Pronunciation` and the pronunciation engine, which
  nothing else on the tablets page loads.

**What it shows.** The entry as the dictionary shows it, less what it
would fetch separately:

- the word, and the word in the Enochian script;
- the pronunciation block of plan 111: the chips, the respelling and IPA,
  what the reading is, and "How?" with its trace and rule links;
- "Attested": the Keys' witnesses (fetched by `Pronunciation` itself, as
  now, only for a word that has any; below) and Schueler's "Said";
- the meanings with their sources, and the gematria with its note;
- a footer with **"Open in the dictionary"** and Close.

Left out: "In the Keys" (`keys.json`) and "Related by meaning"
(`related.json`). "Open in the dictionary" is the way to both.

**Changes to the dictionary's own components**, each optional, so the
dictionary and the translator are unchanged:

- `Entry` gains `openInDictionary`: given, its footer shows the link
  instead of "Copy link", its address made by `Entry` itself from the
  chip shown, so it always carries the current style.
- `Pronunciation` gains `witnessed`: `false` skips its fetch of
  `attested.json`; `true` or absent fetches, as now. The popup passes the
  entry's flag (decision 2), so it fetches the witnesses' readings for
  the 535 words that have any (1 of the 176 the tablets link: IDOIGO) and
  for no others.

**One address builder.** `entryHref(key, say?)` in a plain module,
`dictionary/entryHref.ts`, with `DEFAULT_SAY` moved there from
`urlState.ts` (which is `"use client"` and imports `rules.ts`; the new
module imports only the type). It builds with `URLSearchParams`, as the
dictionary writes its own URL: "GO (LE)" is `?w=GO+%28LE%29`. The
tablets' `dictionaryHref` goes; `wordLink` (Copy link) becomes the origin
joined to `entryHref`; the tablet pages' static lists call `entryHref`
too.

### 2. One file of entries, from the dictionary

**`/enochian/dictionary/entries.json`**, a route handler
(`src/app/enochian/dictionary/entries.json/route.ts`) with
`export const dynamic = "force-static"`: every headword's entry as the
dictionary has it (meanings, gematria, pronunciations), plus
`witnessed: true` on the 535 words the Keys' witnesses read. **1,917
entries, 242.1 KB raw, 30.2 KB gzipped.** `loadEntries()` in
`dictionary/entries.ts` fetches it once a page load and forgets a
failure, as `loadAttested` does.

- **Why one file for every page.** Any page can then pop up any word,
  with nothing per page: the reuse Gadi asked about. The dictionary
  already fetches files of this size when an entry first opens:
  `keys.json` (141.0 KB raw, 26.6 KB gzipped) and `attested.json` (152.8
  KB raw, 24.9 KB gzipped).
- **Built once.** Next 16 renders a `GET` handler dynamically by default
  (changed in 15); `force-static` prerenders it at build time (`route.md`
  and `caching-without-cache-components.md` in
  `node_modules/next/dist/docs`). The repository does not use Cache
  Components, so no `use cache`. One more prerendered file, served from
  the CDN; no request renders or calls anything, so no daily limit
  applies (`src/limits/README.md`).
- **Not precached.** The service worker precaches `public/` and the
  client chunks; this file is cached when fetched (Serwist's default for
  `.json`: network first, a day).
- **The fallback, if the build's numbers argue for it:** a file per page
  of only the words it links. For the tablets that is the 176 linked
  entries, 21.8 KB raw and 2.2 KB gzipped. It costs every consuming page
  a route of its own, so it waits until production shows the 30.2 KB
  matters.

Not chosen: the entries with the page as a prop (about 1.7–2.2 KB
gzipped on every load, for readers who never press a book); a file per
headword (965 prerendered routes become 2,882, about 2 MB more
`prerender-manifest.json`, 25 headwords to encode, OBZa and OBZA one file
on a case-insensitive disk); shards by first letter (several fetches for
several names); a dynamic route (a function run per open, which would
need a daily limit).

### 3. Opening, Back, loading and failure

- **Back closes the popup**, popover or sheet, as it closes the
  dictionary's entry (`urlState.ts` pushes an entry, and Close goes back)
  and the 3D full window (`three/Tablet3D.tsx`, about lines 290–330). The
  translator's sheet has no entry of its own; Back leaves the page.
  `src/ui/useBackToClose.ts`, about 35 lines, takes the 3D window's
  pattern: the popup appearing (after its load, so that a failed load
  leaves no entry behind) pushes `{ ...history.state, [key]: true }` with no
  change of URL; `popstate` closes when the state no longer has it;
  Close, Esc and a click outside go back once, however often pressed; on
  mounting, an entry left by a reload is neutralised in place. The 3D
  window keeps its own code in this plan.
- **"Open in the dictionary"** replaces the popup's entry rather than
  adding one, so Back from the dictionary returns to the tablets as they
  were before the book was pressed, not to an empty entry. A click with
  ⌘, Ctrl or Shift, or the middle button, opens a new tab as usual.
- **Loading.** While the code or the entries are coming, the book is
  busy, as Full screen is (plan 104; `View3DControls.tsx`): dimmed,
  `aria-busy` and `aria-disabled`, and a polite status, "Opening the
  entry…", since `aria-busy` on its own is silent for most screen readers
  (plan 106, design 10). A second press while busy does nothing.
- **Failure.** If the code or the entries fail, the popup closes. If
  that open is still the reader's current request (no Esc, no other book
  pressed since), the page goes to the book's address
  (`location.assign(href)`), so the press still reaches the entry. A
  request the reader has since cancelled or replaced is dropped. The next
  press tries again, with a fresh `lazy`.
- **Only a failure to load navigates.** `NotLoaded`, moved from
  `tablets/FullWindow.tsx` to `src/ui/NotLoaded.tsx`, catches any error
  under it, so a bug in `Entry` would otherwise send the reader to the
  dictionary with no sign of the bug. The loader marks its own failures
  (the import's and the fetch's) and `NotLoaded` passes the error to
  `failed`; the popup navigates only for those. Any other error closes the
  popup and is reported as an error, as an uncaught one would be. Moving
  `NotLoaded` touches plan 110's `KeysWindow.tsx` as well as
  `FullWindow.tsx`, so the build loads the `magickli-3d` skill and runs its
  keys-dialog probe again (`node scripts/three-probes/run.mjs --only
  keys-dialog`).
- **Offline.** The popup opens if its code and `entries.json` were
  fetched in the last day (Serwist's runtime caches). Otherwise its load
  fails and the book goes to the dictionary's page, which opens only if
  the service worker holds it.

### 4. Popover or sheet

- **A popover from 900 px wide (MUI's `md`), the sheet below**: where
  the tool itself turns wide (`tablets.tsx`), and where the dictionary and
  the translator switch between their pane and their sheet. A reader
  meets the same container at the same width everywhere.
- **Decided when the popup opens and kept until it closes.** Turning a
  phone or resizing the window does not swap one for the other under the
  reader.
- **The popover** is 28rem wide at most (448 px, 16 px kept clear of
  each edge), its end lined up with the book's end, below the book, or
  above where there is no room. Taller than the window, it scrolls inside.
  It re-places itself as its content grows ("How?"), through MUI's
  `updatePosition` on a `ResizeObserver`. Its end follows the theme's
  direction (MUI's `horizontal` origin is physical, so it is chosen by
  direction).
- **The sheet** is the dictionary's `EntrySheet`, unchanged.
- **Focus.** Both are modal dialogs labelled by the entry's heading. On
  opening, the heading takes the focus (it already has `tabIndex={-1}`),
  so a screen reader says the word first. On closing, the focus goes back
  to the book explicitly, as plan 110's `useKeys` does, since Safari does
  not focus a button it clicks.
- The choice is made in the browser, after a click, for content that is
  never prerendered and is rendered once, in one container: not two
  copies chosen between (AGENTS, layout 4).

### 5. The pronunciation style

The tablets never write `?say=` (plan 111 wrote it only onto the
dictionary's own entries, and chose no memory on the device, B). So the
page holds the style:

- **`useSay(defaultStyle)`**, exported by the popup's shell, returns the
  effective style (the reader's pick, else the default) and `pick`. The
  pick lives in the shell's module for the visit, not in the URL or
  storage, so it survives the Names tab being closed and opened again.
- **The default follows the version shown**
  (`TABLET_NAME_TRADITIONS`): the Golden Dawn's versions start in
  "GD · Regardie", Dee's and Raphael's in "Dee · Modern". Plan 111 made GD
  the default because the tablets default to the GD version; this follows
  the version the reader has chosen instead (question 1).
- **A pick holds across versions** for the visit. A reader who chose
  Dee · 1580s chose how to hear the words; changing the tablet's version
  changes its letters, not that. Before any pick, a version change moves
  the default with it.
- **Both links carry it**: the popup's "Open in the dictionary" and the
  detail's "in the dictionary" link, as `&say=`, left out for the
  dictionary's default.

### 6. The row

Each name's `li` gets a new class, `.nameRow`, for its grid. It keeps
`.namesItem`, which only sets the scroll margin and is shared with
`SquaresPanel`, `PyramidDetail` and the square-choice box; none of the
row's rules go there.

- **The grid**: `grid-template-columns: minmax(0, 1fr) var(--book)
  var(--chevron)`, fixed widths (the book's column 32 px with a mouse, 44
  px under `pointer: coarse`; the chevron's 24 px), so that every row's
  columns line up whether or not it has a book. A gap of 8 px.
- **The toggle** is the name's button, as now, spanning all three
  columns of the first line, with `grid-template-columns: subgrid`: the
  name and its role in column 1, column 2 empty under the book, the
  chevron in column 3. No padding is needed to keep its text from the
  book.
- **The book** is a sibling of the toggle, after it, placed in column 2
  of the first line, above the toggle. A button cannot hold a button, so
  it cannot be inside. It is an `<a>` to the entry (`entryHref` with the
  style): a plain click opens the popup and stops the link; a click with
  ⌘, Ctrl or Shift, or the middle button, opens the dictionary in a new
  tab, as the squares' links in the detail do. It has
  `aria-haspopup="dialog"`, and is named and titled "{word} in the
  dictionary" (the detail's existing message, already in Hebrew).
- **The chevron** is inside the toggle, so a press on it toggles the
  name. It is decorative (`aria-hidden`), and turns 180° while the name is
  open, with no transition under `prefers-reduced-motion`. It is smaller
  and quieter than the group headers' chevrons (20 px,
  `fontSize="small"`, in `text.secondary`, against the headers' 24 px), so
  the two levels read apart.
- **A name with no headword** (on Fire, the 16 servient archangels) has
  an empty column 2: nothing to focus or hear.
- **Targets.** The book at least 24 by 24 px with a mouse and 44 by 44
  px under `pointer: coarse`, where the row grows to 44 px with it, so the
  toggle is as tall.
- **On a phone** the role wraps under the name, within column 1; the
  book and the chevron stay at the row's end, centred on it. At 320 px
  about 256 px is left after the gutter and the accordion's padding; the
  name's 6.5em, the longer roles and the two icon columns do not fit on
  one line, so the role wraps.
- **Right to left.** Logical properties throughout, so in Hebrew the book
  and the chevron sit at the left; the icons are not mirrored. The tool
  has no Hebrew edition (`/enochian/tablets` is in the fixed English
  root, `routePlacement.ts`); the tests render the row in Hebrew, as plan
  110's did.
- **Focus order**: the toggle, its book, the next toggle (the DOM's
  order). The detail, when open, follows the book.
- **The preview.** Pointing at a name's row, its book included, previews
  that name on the tablet: the pointer handlers move from the toggle to
  the `li`. Focusing the toggle previews it, as now; focusing the book
  does not. Pressing the book neither chooses the name nor changes the
  preview.
- **`aria-expanded` instead of `aria-pressed`.** With a chevron the row
  reads as something that opens, and a screen reader should say so:
  "expanded" or "collapsed", with `aria-controls` naming the detail while
  it is open (it has an id then; when closed it is not on the page, so
  there is nothing to name). The toggle still chooses the name on the
  tablet; that is announced by the panel's live region ("Edlprnaa, the
  King: row 7, square 5…"). Both attributes on one button would make it a
  toggle and a disclosure at once, which screen readers announce
  confusingly. The names' `aria-pressed` assertions in `names.test.tsx`
  and `squares.test.tsx` move to `aria-expanded`; `tablets.test.tsx`'s
  are the squares' and Differences' buttons and stay.

### 7. The detail's "in the dictionary" link stays

The book reads the entry in place; the detail's link goes to the
dictionary, where the Keys and the related words are, and is where a
reader who has opened the name and read down finds it. It now carries the
style (decision 5).

### 8. First load, words, search

- **Nothing of the entry on the first load.** `Entry`, `Pronunciation`,
  `EntrySheet`, `pronunciation/pronounce.ts` and `rules.ts`, and the
  popup's view are reached only through the dynamic import; the entries
  only through `loadEntries`. Added: the shell (about 1 KB), the
  `MenuBook` icon and the new messages in the English catalog. Expected
  under 1.5 KB gzipped on the tool's first-load JS, which plan 110
  measured at 418.0 KB, gzipped (its script tags at level 9).
- **The lazy chunk** is about 12 KB gzipped by an esbuild estimate
  (minified; React, MUI and Lingui left out), plus `SwipeableDrawer` and
  any other MUI parts the page lacks (`Popover` is already there, under
  the tool's `Select`s).
- **Checked** by an import-walk test, as `lightImports.test.ts` walks the
  pyramids page (from `(public)/enochian/tablets/page.tsx`: the static
  imports reach none of those modules, the dynamic ones do), and on a
  production build from `pnpm build` (webpack), as plan 110 measured:
  first-load JS gzipped, the document raw and gzipped, for the tool, the
  Fire tablet's page and `/about`, on main and on the branch; the lazy
  chunks; `entries.json`'s size as served.
- **Translations.** New messages, through Lingui with their Hebrew:
  "Open in the dictionary" ("פתיחה במילון") and "Opening the entry…"
  ("פותחים את הערך…"); the book reuses "{word} in the dictionary". `pnpm
  i18n:extract`, `pnpm i18n:check`, and `pnpm i18n:context` if the new
  modules join a scope. The entry's own labels (Meanings, Gematria,
  Close, Said) are the dictionary's untranslated `LABELS` (plan 074,
  decision 11) and stay so.
- **Search.** The popup is client-only, opened by a click, and its words
  are `t()` calls and props, not JSX children: nothing is indexed, no
  record re-keyed, no `search:publish`. `pnpm search:build`'s coverage is
  checked unchanged.

### 9. Who else could use it (not in this plan)

With the dictionary's one file, any of these is a book and an
`<EntryPopup>`, nothing more:

- the tablet pages' name lists (`TabletNameList` in `TabletFigures.tsx`,
  a static list of its own, not `NamesPanel`, which only the tool
  renders);
- the Keys (`/enochian/keys`), word by word;
- the pyramids page and the 3D view's square detail;
- the pronunciation pages' examples, which link to entries now;
- Enochian angel pages, when there are any.

## Invariants

1. Nothing of the entry or the dictionary reaches the page before a book
   is pressed or takes the focus: no `Entry`, `Pronunciation`, engine,
   `EntrySheet` or popup view on the first load, and no `entries.json`.
2. The tablets' URL is unchanged: no `say`, no popup state (the popup's
   history entry changes no URL). The dictionary's URL, pane and sheet,
   and the translator, are unchanged.
3. Choosing a name works as now: on the tablet, the live region, the
   detail, the focus. Pointing at a row previews its name; the book
   neither chooses nor changes the preview.
4. The rows line up: every chevron in a list at the same inline
   position, with or without a book.
5. Back closes an open popup and nothing else; a failed load navigates
   only for the reader's current request.
6. The house rules for pages: phone first (targets, no sideways scroll at
   320 px), logical properties, interface words through Lingui with their
   Hebrew, nothing rendered twice.

## Tests

- **Unit.** `entries.json`: every headword, as the dictionary has it,
  `witnessed` exactly on the words `buildAttested` reads; every headword
  the tablets link is in it. `entryHref`: `say` written for a style other
  than the default and left out for it; "GO (LE)" as `?w=GO+%28LE%29`;
  `wordLink` equal to the origin and `entryHref`. `useSay`: the default by
  version, a pick holding across versions and a remount.
  `useBackToClose`: push on open, Back closes, Close goes back once, a
  reload's entry neutralised.
- **The row** (`names.test.tsx`): a book on every name with a headword,
  none on the others, columns kept; the toggle's `aria-expanded`, and
  `aria-controls` only while open; the chevron `aria-hidden` and turned
  while open; tab order toggle, book, next toggle; pointing at the book
  previews its name, focusing it does not, pressing it chooses nothing; ⌘
  or Ctrl left to the browser; in Hebrew, the logical properties. The
  `aria-pressed` assertions in `names.test.tsx` and `squares.test.tsx`
  moved.
- **The popup** (`entryPopup.interaction.test.tsx`, beside the
  dictionary's tests): a dialog named by the heading, the heading
  focused; the popover at 900 px and the sheet below, kept through a
  resize while open; the chips starting by version, a pick holding for the
  next name, both links carrying it; `attested.json` fetched for IDOIGO
  and not for a word without witnesses; no `keys.json` or `related.json`;
  Esc, Close, a click outside and Back close it, focus on the book;
  "Open in the dictionary" replacing the popup's entry; the book busy
  while loading, the status said, a second press ignored; a failed chunk
  or `entries.json` closing it and going to the address, but not after
  Esc or another book's press; the next press fetching afresh (held back
  or failed as plan 110's `fullWindowDialog.ts` lets a test do); a render
  error in `Entry` closing it without navigating; code and data fetched
  on `pointerdown` or focus, not on hover.
- **First load.** The import walk of decision 8.
- **The dictionary and translator**, unchanged: their tests pass; `Entry`
  without `openInDictionary` shows "Copy link".
- **In the browser** (a production build on a fresh 127.0.0.1 port,
  headless Chromium, as plan 110's probes): the Names tab of Fire with the
  King open and closed at 1,440, 768, 375 and 320 px, light and dark, and
  at 844 by 390 (a phone on its side, which gets the sheet): the books and
  chevrons in one column each, the servient archangels' empty cells, no
  sideways scroll, the role wrapping before the icons at 320 and 375, the
  book 24 px with a mouse and 44 px with touch. The popover at 1,440
  under the book and inside the window, "How?" opened without leaving it;
  the sheet at 768, 375, 320 and 844 by 390. Esc, Close, outside and Back,
  focus back. The chunk and `entries.json` fetched once, on the first
  press or focus. Screenshots of each width with and without the popup.
  The sizes of decision 8, main against the branch. Plan 110's
  keys-dialog probe passes again (decision 3).
- **Not checkable here**: Safari (no device: its focus on a clicked
  button is why the focus goes back explicitly), Firefox, a real phone,
  screen readers, and Hebrew in the browser (no Hebrew edition).

## Estimate

| Part | Counted lines |
| --- | --- |
| `EntryPopup` (shell, preload, busy, failure, `useSay`) and `EntryPopupView` (popover, sheet, focus) | ~260 |
| `useBackToClose`, `NotLoaded` moved and narrowed | ~50 |
| `entries.json`, `loadEntries`, `entryHref` and its callers | ~50 |
| `Entry`'s `openInDictionary`, `Pronunciation`'s `witnessed` | ~20 |
| The row: grid, subgrid, book, chevron, preview, `aria-expanded` | ~90 |
| Tests (unit, row, popup, import walk, moved assertions) | ~400 |
| **Total** | **~870** |

**Ceiling: 950 counted lines** of TypeScript and TSX, tests included.

## Measured (30 November 2026, this branch's base `e55b04dd`)

By scripts in the session's scratch folder (`p112/measure.ts`,
`p112/all.ts`), over `magick-data`'s dictionary, `tabletNameLinks()` and
`buildAttested()`; sizes are JSON as `JSON.stringify` writes it, gzipped
at level 9.

| What | Figure |
| --- | --- |
| Headwords in the dictionary | 1,917 |
| `entries.json` as designed (every entry, the `witnessed` flag on 535) | 242.1 KB raw, 30.2 KB gzipped |
| The dictionary's lazy files today: `keys.json` / `attested.json` | 141.0 / 152.8 KB raw, 26.6 / 24.9 KB gzipped |
| One entry | median 104 bytes, 90th percentile 166, largest 509 |
| Names a Watchtower has, GD versions / Dee's and Raphael's | 58 / 38 |
| Of them with a headword | 42 of 58 (the *Equinox*'s Earth 40; on Fire the 16 without are the servient archangels) / 38 of 38 |
| The Tablet of Union | 4 of 5 |
| Distinct headwords the tool links, all tablets and versions | 176 (43 a Watchtower, 4 the Union) |
| Those 176 with their witnesses (the fallback file) | 21.8 KB raw, 2.2 KB gzipped |
| Linked headwords with witnesses' readings / in the Keys | 1 (IDOIGO) / 1 |
| Linked headwords the pronunciation rules read | 176 of 176 |
| Headwords not plain A–Z ("A-", "GO (LE)", "fatesged"…) | 25 |
| Headwords that differ only by case | OBZa and OBZA |
| The tool's document (a build in this worktree, 30 November) | 416.9 KB raw, 65.5 KB gzipped |
| The tool's first-load JS (plan 110, as built) | 418.0 KB gzipped |
| The build now | 965 prerendered routes; `prerender-manifest.json` 1.07 MB; the last full gate's build step 105 s |
| The entry's code (esbuild estimate) | `Entry` with `Pronunciation` and the engine 12.2 KB gzipped; the engine alone 5.8 KB |

## Not in this plan

- Books on the tablet pages' lists, the Keys, the pyramids page or
  elsewhere (decision 9).
- The per-page file of decision 2, unless the build's numbers call for
  it.
- "In the Keys" and related words in the popup.
- Translating the dictionary's own labels.
- Moving the 3D window onto `useBackToClose`.
- Remembering the style on the device (plan 111, B).

## Review (30 November 2026)

A review of the first draft the same day. What changed:

- **Reuse.** The per-tablet file and its server helper went; the
  dictionary serves one `entries.json` for every page, so the popup
  needs nothing per page (decisions 1 and 2). The per-page file is the
  fallback.
- **Back closes the popup** (decision 3), as on the dictionary and in
  the 3D window; the draft's question on it is settled.
- **Loading and failure** made consistent: a busy book, navigation only
  for the current request and only on a failure to load, a fresh `lazy`
  each attempt, offline stated (decision 3).
- **The preview** follows the pointer onto the book (decision 6).
- **The style** is held by the page through `useSay` and carried by both
  links; a pick holds across versions (decision 5).
- **Popover or sheet** at 900 px, decided at open (decision 4); the
  draft's question on it is settled.
- **Details**: a class of its own for the rows; `subgrid` with fixed
  columns; `aria-controls` only while open; the right test files;
  `NotLoaded`'s move rerunning plan 110's probe; one address builder;
  preloading on press and focus only; the chevrons told apart; sizes from
  the webpack build, gzipped.
- **The detail's link stays** (decision 7), decided rather than asked.

## Gadi's answers, 30 November 2026

1. **The popup's first style follows the tablet's version**: the GD
   versions start in GD · Regardie, Dee's and Raphael's in Dee · Modern;
   a pick holds for the visit (decision 5).
2. **One dictionary-wide `entries.json`** (30.2 KB gzipped on the first
   press, once a visit, for every word on every page), for the reuse; the
   file of only the tablets' words (2.2 KB) stays the recorded fallback
   (decision 2).

## As built (30 November 2026, `gate/112-names-entry`)

Built as designed, in two commits after the sign-off, `refactor
(dictionary)` (the address builder and the shared `NotLoaded`) and
`feat(tablets)` (the entries, the popup and the rows), then
`fix(tablets)` after the review the same day (see "Review of the
build" below).

**What was built**

- `src/app/enochian/dictionary/entryHref.ts`: `entryHref(key, say?)` and
  `DEFAULT_SAY`; `urlState.ts`'s `wordLink` is the origin joined to it;
  the tablet pages' lists, both of the Names tab's links and the
  pronunciation pages' examples (`pronunciation/text/parts.tsx`) use
  it, and the tablets' `dictionaryHref` is gone.
- `entries.json/route.ts` (`force-static`): every headword as the
  dictionary has it, `witnessed: true` on the 535 the Keys' witnesses
  read; `entries.ts`'s `loadEntries()` fetches it once a page load and
  forgets a failure, and holds `NotFetched`, the mark of a failure to
  load.
- `EntryPopup.tsx`, the shell on the first load: `useSay`,
  `preloadEntryPopup`, one request per press, a fresh `lazy` per request
  until the view and entries have come, the popover or the sheet chosen
  from MUI's `md` at the press and kept, the busy state and its status
  line, the request cancelled while it loads by Esc, a press elsewhere
  or the button losing the focus, Back through `src/ui/useBackToClose.ts`,
  the focus back on the button, and the failure rule: a `NotFetched`
  (the view's import, `entries.json`, or a headword missing from it)
  sends the reader's current request to `entryHref` (through
  `entryPopupImport.ts`'s `goTo`); any other error closes the popup and
  goes to `reportError`. A cancelled or replaced request has lost its
  boundary, so its failure reaches nothing.
- `EntryPopupView.tsx`, the lazy view: `Entry` with its footer's "Open
  in the dictionary" (a Next `Link` to `entryHref` in the style shown,
  `replace`, no prefetch, the book icon), in a MUI `Popover` (a modal
  dialog named by the heading, 28rem at most, its end at the button's by
  the theme's direction) or the unchanged `EntrySheet`, the footer
  sticky in either; the heading takes the focus as it mounts. The
  popover goes below the button if it fits, else above if it fits, else
  takes the window's height and MUI moves it over the button (under the
  backdrop); placed before it is painted and again as it grows or the
  window changes.
- `Entry` gains `actions` (in place of Copy link) and `witnessed`
  (passed to `Pronunciation`, whose `witnessed={false}` skips
  `attested.json`). Without them both are as before.
- `src/ui/NotLoaded.tsx`, moved from `FullWindow.tsx`, passing the error
  to `failed`; `FullWindow.tsx` and `KeysWindow.tsx` import it.
- `src/ui/useBackToClose.ts`: an entry of its own while shown; Back
  closes; `close` goes back once; closed another way, it goes back once
  by itself; `onClosed` only for what is shown; an entry left marked by
  a reload is unmarked in place.
- The row (`NamesPanel.tsx`, `.nameRow`, `.nameBook`, `.nameChevron` in
  `tablets.module.css`): the toggle on a subgrid over three fixed
  columns (32 or 44 px for the book, 24 for the chevron, 8 px apart),
  the name and role wrapping in column 1; the chevron a `span` inside
  the toggle and the book a plain sibling `<a>`
  (`aria-haspopup="dialog"`, named "{word} in the dictionary",
  `aria-busy` only while busy), both drawn once by CSS masks of the
  MenuBook and ExpandMore icons, with forced colours kept; the chevron
  turned while open, with no transition under reduced motion; `aria-expanded` and
  `aria-controls` (while open) on the toggle; a mouse's pointer on the
  `li` previews the name, a touch's does not; the code and entries
  fetched on the main button's press or the book's focus.
- Messages: "Open in the dictionary" (פתיחה במילון) and "Opening the
  entry…" (פותחים את הערך…). The translation context's snapshot was
  acknowledged; the Enochian scope's description still holds.
- Search: unchanged. `pnpm search:build` printed the same record-order
  matrix (`e56b0e35…`, 3,305 of 3,305 records) on main and the branch.

**Tests.** `entries.json/route.test.ts` (every headword as the
dictionary has it, `witnessed` exactly where `buildAttested` reads, 535
of them, the 176 linked headwords present); `entryHref.test.ts`;
`src/ui/useBackToClose.test.tsx` (push, Back, `close` once, going back
by itself, a reload's entry); the row in `names.test.tsx` (books where
there are headwords, 42 of 58 on Fire, no icon element, no title, the
disclosure, tab order, a mouse previewing and a touch not, focus not
previewing, the book choosing nothing, fetching on the main button
only, modified clicks left to the browser as a dispatched click's
`defaultPrevented` false, Hebrew and the CSS's logical properties);
`entryPopup.interaction.test.tsx`, which drives `EntryPopup` from a
page of plain buttons (popover and sheet, kept through a resize;
`attested.json` for IDOIGO only; no `keys.json` or `related.json`; Esc,
Close twice, outside and Back going back once, the focus back; busy,
said, a second press ignored; cancelled by Esc, a press elsewhere or a
blur; the code, the entries or a missing headword navigating, a
replaced request not; the next press fetching afresh; a bug in `Entry`
closing without navigating, reported, no history entry left) and the
tool's wiring in one case (the style by tradition, a pick holding
across names, versions and a remount, both links carrying it), and
`Entry` keeping Copy link; and the import walk in `lightImports.test.ts`.
`pnpm test src/app/enochian src/ui src/three scripts` after the review:
118 files, 1,828 passed, 2 skipped.
The names' and squares' `aria-pressed` assertions moved to
`aria-expanded`, and the detail's link is found inside the detail.

**In the browser.** `scripts/names-probes/names-popup.mjs`, run by the
3D probes' runner (`node scripts/three-probes/run.mjs --only
names-popup`, a folder of its own as it is not 3D), on a production
build served by the runner with `.env.ci` only: **71/71**. Nothing
fetched on loading or pointing at a book, which previews its name; the
first press fetching `entries.json` and the popup's code once, the
second nothing; at 1,440 by 900 the King's popover at the book's end,
inside the window, its footer in view, the heading focused, still so
with "How?" open; a book near the window's top hanging the popover
below it, one near its foot above it, footer in view; Esc, Close,
outside and Back closing it with the focus on the book, Back leaving
the URL and the history's length as they were; "Open in the
dictionary" opening `?w=EDLPRNAA`, and Back from it returning to the
tool with no popup. At 1,440, 768, 375 and 320 px and 844 by 390,
light and dark: no sideways scroll, books and chevrons each in one
column, 42 books on 58 rows, the book 30 px with a mouse and 44 px with
touch, the roles ending before the books and wrapping under the name at
375 and 320, the popover (1,440) or sheet (the rest) inside the window,
the footer in view at 1,440 and 844 by 390. Plan 110's `keys-dialog`
probe, after `NotLoaded`'s move: **23/23**.

**Sizes**, from `pnpm build` (webpack, `.env.ci` only), each page's
script tags gzipped at level 9; main is `e55b04dd`, built in this
worktree:

| | main | plan 112 |
| --- | --- | --- |
| The tool's first-load JS | 418.7 KB | 420.3 KB (+1.6) |
| Its document, raw / gzipped | 410.1 / 65.2 KB | 413.9 / 65.5 KB |
| The Fire tablet's page / `/about` | 283.0 / 273.4 KB | 283.1 / 273.5 KB |
| The dictionary's first-load JS | 361.2 KB (30 scripts) | 362.4 KB (31, +1.2) |
| The translator's first-load JS | 396.3 KB (33 scripts) | 397.4 KB (34, +1.1) |
| The popup's code, on the first press | — | 18.0 KB, 4 files (`Entry` and the engine 10.7) |
| `entries.json` as built | — | 242.3 KB raw, 29.5 KB gzipped |
| Lazy 3D JS (`checkThreeBuild`) | 189.9 KB | 189.9 KB |

The dictionary's and translator's growth is webpack's: their modules
that the popup's lazy view shares (`Entry`, `Pronunciation`,
`EntrySheet`, MUI's media query) are split into chunks of their own, so
each page loads one more, smaller file (`5763`, 49.1 KB, and four small
ones become `7545`, 38.7 KB, `2937`, 11.0 KB, and three small ones);
`Entry` itself is 7 counted lines larger. The service worker precaches
only `entries.json`'s empty route chunk, as for `attested.json`, not
the file.

**Lines**: 1,357 counted (TS and TSX, no blank or comment lines): 568
of code (estimate ~470) and 789 of tests (estimate ~400). **Over the
ceiling of 950**, mostly by the tests.

**Review of the build** (30 November 2026), and what changed:

1. The popover hid its footer when the entry was taller than the room
   on either side (the first build capped it at that side's room):
   now below if it fits, else above, else the window's height, moved
   over the button; the footer is sticky. Probe checks added.
2. Entry's footer cost the dictionary and the translator bytes: a slot
   (`actions`) replaces the boolean, and the lazy view builds the link.
3. Each row carried an icon component and SVG: the book is a plain link
   and the chevron a span, drawn once by CSS; no `title`; `aria-busy`
   only while busy. The tool's document went from +19.2 KB raw (+1.1
   gzipped) to +3.8 (+0.3), its first-load JS from +2.4 KB to +1.6.
4. `useBackToClose` left the pushed entry after a render error: it now
   goes back by itself, and calls `onClosed` only for what is shown.
5. A tap's emulated mouse events left a preview behind: pointer events,
   mouse only.
6. A slow load could open a modal after the reader moved on: a press
   elsewhere or a blur cancels it.
7. A headword missing from `entries.json` now navigates to its page.
8. Smaller: preloading on the main button only, a dead guard gone, the
   pronunciation pages' examples on `entryHref`, the probe in the
   runner, the interaction tests on a plain page.

**Deviations from the design, and why**

1. **The popover may cover the button** when the entry fits on neither
   side, under the popover's backdrop, so that its footer stays in the
   window (the review's choice).
2. **The sheet's footer is sticky too**, set by the view on its own
   wrapper, `Entry` and `EntrySheet` unchanged: at 844 by 390 the sheet
   would otherwise scroll its footer out of view.
3. **`EntryPopup` has `onBusy`**: the design's props had no way for the
   page to dim the book while the code comes.
4. **The shell always renders an empty status line**, as Full screen
   does, so "Opening the entry…" is announced; nothing else until
   asked.
5. **`Entry` gains `witnessed`** as well as the actions slot, to pass
   the flag to `Pronunciation`.
6. **`goTo`** sits beside the import in `entryPopupImport.ts`, so that
   a test can see where a failed load sends the reader.
7. **The first loads grew more than the 1.5 KB expected on the tool**
   (+1.6), and the dictionary and translator grew by about 1.1 KB each
   from webpack's chunking (above).
8. **A cancelled pending open** (a press elsewhere, a blur) is beyond
   the design's Esc.
9. **The names probe** has a folder of its own but runs from the 3D
   probes' runner, which now takes a probe's folder.

**Not checked here**: Safari (why the focus goes back explicitly),
Firefox, a real phone, screen readers, and Hebrew in the browser (no
Hebrew edition; the tests render the row in Hebrew).

**Open questions for Gadi**

1. The line ceiling: 1,357 against 950, mostly tests. Keep them, or
   trim?
2. The dictionary's and translator's first loads each grew about
   1.1 KB gzipped from webpack splitting the modules they share with
   the popup. Accept it, or look for a chunking setting that keeps them
   whole?

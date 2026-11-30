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

Built as designed, in two commits after the sign-off: `refactor
(dictionary)` (the address builder and the shared `NotLoaded`) and
`feat(tablets)` (the entries, the popup and the rows).

**What was built**

- `src/app/enochian/dictionary/entryHref.ts`: `entryHref(key, say?)` and
  `DEFAULT_SAY`; `urlState.ts`'s `wordLink` is the origin joined to it;
  the tablet pages' lists and both of the Names tab's links use it, and
  the tablets' `dictionaryHref` is gone.
- `entries.json/route.ts` (`force-static`): every headword as the
  dictionary has it, `witnessed: true` on the 535 the Keys' witnesses
  read; `entries.ts`'s `loadEntries()` fetches it once a page load and
  forgets a failure.
- `EntryPopup.tsx`, the shell on the first load: `useSay`,
  `preloadEntryPopup` (on `pointerdown` and focus), one request per
  press, a fresh `lazy` per request until the view and entries have
  come, the popover or the sheet chosen from MUI's `md` at the press and
  kept, the busy state, Esc while loading cancelling, Back through
  `src/ui/useBackToClose.ts`, the focus back on the book, and the
  failure rule: the loader marks its own failures (`NotFetched`), which
  send the reader's current request to `entryHref` (through
  `entryPopupImport.ts`'s `goTo`); any other error closes the popup and
  goes to `reportError`. A cancelled or replaced request has lost its
  boundary, so its failure reaches nothing.
- `EntryPopupView.tsx`, the lazy view: `Entry` (with `witnessed` and
  `openInDictionary`) in a MUI `Popover` (a modal dialog named by the
  heading, 28rem at most, its end at the book's end by the theme's
  direction, placed again on a `ResizeObserver`) or the unchanged
  `EntrySheet`; the heading takes the focus as it mounts.
- `Entry` gains `openInDictionary` (a Next `Link` to `entryHref` with
  the style shown, `replace`, no prefetch, "Open in the dictionary") and
  `witnessed`, passed to `Pronunciation`, whose `witnessed={false}`
  skips `attested.json`. Without them both are as before.
- `src/ui/NotLoaded.tsx`, moved from `FullWindow.tsx`, passing the error
  to `failed`; `FullWindow.tsx` and `KeysWindow.tsx` import it.
- The row (`NamesPanel.tsx`, `.nameRow`, `.nameBook`, `.nameChevron` in
  `tablets.module.css`): the toggle on a subgrid over three fixed
  columns (32 or 44 px for the book, 24 for the chevron, 8 px apart),
  the name and role wrapping in column 1, the chevron inside the toggle
  (`aria-hidden`, 20 px, `text.secondary`, turned while open, no
  transition under reduced motion), the book a sibling `<a>` with
  `aria-haspopup="dialog"`, named and titled "{word} in the dictionary";
  `aria-expanded` and `aria-controls` (while open) on the toggle; the
  pointer's preview on the `li`.
- Messages: "Open in the dictionary" (פתיחה במילון) and "Opening the
  entry…" (פותחים את הערך…). The translation context's snapshot was
  acknowledged; the Enochian scope's description still holds.
- Search: unchanged. `pnpm search:build` printed the same record-order
  matrix (`e56b0e35…`, 3,305 of 3,305 records) on main and the branch.

**Tests.** `entries.json/route.test.ts` (every headword as the
dictionary has it, `witnessed` exactly where `buildAttested` reads, 535
of them, the 176 linked headwords present); `entryHref.test.ts`;
`useSay.test.tsx`; `src/ui/useBackToClose.test.tsx`; the row in
`names.test.tsx` (books where there are headwords, 42 of 58 on Fire,
the disclosure, tab order, preview on pointing and not on focus, the
book choosing nothing, modified clicks left to the browser, Hebrew and
the CSS's logical properties); `entryPopup.interaction.test.tsx` (the
popover and the sheet, kept through a resize; the style by tradition,
a pick holding across names, versions and a remount, both links
carrying it; `attested.json` for IDOIGO only; no `keys.json` or
`related.json`; Esc, Close twice, outside and Back going back once,
the focus on the book; busy, said, a second press ignored; a failed
chunk or `entries.json` navigating, but not after Esc nor for a
replaced request; the next press fetching afresh; a bug in `Entry`
closing without navigating and reported; fetching on press or focus,
never on hover; `Entry` without the prop keeping Copy link); and the
import walk in `lightImports.test.ts`. The names' and squares'
`aria-pressed` assertions moved to `aria-expanded`, and the detail's
link is now found inside the detail, since the book has the same name.
`pnpm test src/app/enochian src/ui src/three scripts`: 119 files, 1,827
passed, 2 skipped.

**In the browser.** `scripts/names-probes/names-popup.mjs` (a folder of
its own, as it is not 3D; it uses `scripts/three-probes/lib.mjs` and is
run alone against a served build, as that README describes), on a
production build served on 127.0.0.1 with `.env.ci` only: **65/65**.
Nothing fetched on loading or pointing at a book, which previews its
name; the first press fetching `entries.json` and the popup's code once,
the second nothing; the popover at 1,440 under the book, its end at the
book's end, inside the window, heading focused, still inside with "How?"
open; Esc, Close, outside and Back closing it with the focus on the
book, Back leaving the URL and the history's length as they were; "Open
in the dictionary" opening `?w=EDLPRNAA`, and Back from it returning to
the tool with no popup. At 1,440, 768, 375 and 320 px and 844 by 390,
light and dark: no sideways scroll, books and chevrons each in one
column, 42 books on 58 rows, the book 30 px with a mouse and 44 px with
touch, the roles ending before the books and wrapping under the name at
375 and 320, the popover (1,440) or sheet (the rest) inside the window.
Plan 110's `keys-dialog` probe, after `NotLoaded`'s move: **23/23**.

**Sizes**, from `pnpm build` (webpack, `.env.ci` only), each page's
script tags gzipped at level 9; main is `e55b04dd`'s code, built in this
worktree before any change:

| | main | plan 112 |
| --- | --- | --- |
| The tool's first-load JS | 418.7 KB | 421.1 KB (+2.4) |
| Its document, raw / gzipped | 410.1 / 65.2 KB | 429.3 / 66.3 KB |
| The Fire tablet's page / `/about` | 283.0 / 273.4 KB | 283.1 / 273.5 KB |
| The dictionary's first-load JS | 361.2 KB (30 scripts) | 362.8 KB (31 scripts, +1.6) |
| The popup's code, on the first press | — | 17.5 KB, 4 files (`Entry` and the engine 10.8) |
| `entries.json` as built | — | 242.3 KB raw, 29.5 KB gzipped |
| Lazy 3D JS (`checkThreeBuild`) | 189.9 KB | 189.9 KB |

The service worker precaches only the route's empty client chunk, as
for `attested.json`, not the file.

**Lines**: 1,328 counted (TS and TSX, no blank or comment lines): 541
of code (estimate ~470) and 787 of tests (estimate ~400). **Over the
ceiling of 950**, by the tests: the popup's interaction test alone is
433 lines for the cases listed under Tests.

**Deviations, and why**

1. **The popover's height is capped by its side's room**, so it scrolls
   inside rather than covering the book: the probe found the King's
   entry, centred at 1,440 by 900, taller than the room on either side,
   and MUI's clamping slid it up over the book. It goes below where it
   fits, else to the side with more room.
2. **`EntryPopup` has `onBusy`**: the design's props had no way for the
   page to dim the book while the code comes.
3. **The shell always renders an empty status line**, as Full screen
   does, so the "Opening the entry…" it later holds is announced; it
   renders nothing else until asked.
4. **`Entry` gains `witnessed` as well as `openInDictionary`**, to pass
   the flag on to `Pronunciation`.
5. **`goTo`** sits beside the import in `entryPopupImport.ts` so that
   a test can see where a failed load sends the reader (jsdom cannot
   navigate).
6. **The first loads grew more than expected**: the tool's by 2.4 KB
   (expected under 1.5); the row's markup adds 19 KB raw (1.1 KB
   gzipped) to its document. The dictionary's grew by 1.6 KB and one
   script: `Entry` now imports `MenuBook`, Next's `Link` and the
   translator `t()`, and webpack split the modules the dictionary shares
   with the popup's view into a chunk of their own (the translator's
   page loads that chunk too; it was not measured).
7. **Pointing anywhere on the `li` previews**, as designed, which
   includes the open detail under it (the chosen name, previewed).

**Not checked here**: Safari (why the focus goes back explicitly),
Firefox, a real phone, screen readers, and Hebrew in the browser (no
Hebrew edition; the tests render the row in Hebrew).

**Open questions for Gadi**

1. The line ceiling: 1,328 against 950, the overage being tests. Keep
   them, or trim the popup's interaction test?
2. The dictionary's own first load grew 1.6 KB gzipped for the popup's
   footer. Drop the footer's book icon, or accept it?

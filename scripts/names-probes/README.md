# The tablets' names' browser probe

Plan 112's checks of the Names tab in a real browser, on a production
build: each name's book and chevron, and a name's dictionary entry opened
in place, a popover from 900 px and the dictionary's sheet below. Not part
of `pnpm gate` or CI, which have no browser; run it when a change touches
the names' rows, the entry popup (`src/app/enochian/dictionary/EntryPopup*`)
or the dictionary's `Entry`.

It shares the 3D probes' library and conventions
([`../three-probes/README.md`](../three-probes/README.md)): headless
Chromium over the DevTools protocol, a fresh profile removed on exit, a
`check`/`report` tally and screenshots under `output/names-popup/` (or
`$PROBE_OUT/names-popup/`). It is not 3D, so it is not in that runner's
list; serve a build there as that README says (the gate's environment,
127.0.0.1 and a free port) and run it alone:

```sh
node scripts/three-probes/run.mjs --only keys-dialog   # builds; or serve one yourself
PROBE_URL=http://127.0.0.1:3500 PROBE_NEXT=.next node scripts/names-probes/names-popup.mjs
```

| Probe | Checks | Passing (30 Nov 2026) |
| --- | --- | --- |
| `names-popup` | Fire's Names tab: nothing of the entry fetched on loading or pointing at a book, which previews its name; the first press fetching `entries.json` and the popup's code once; the popover at 1,440 px under the book, its end at the book's, inside the window, the heading focused, still inside with "How?" open; Esc, Close, a click outside and Back closing it with the focus back on the book, Back leaving the URL and history as before; "Open in the dictionary" going to the entry, Back from it returning to the tool without the popup. At 1,440, 768, 375, 320 px and 844 by 390, light and dark: no sideways scroll, the books and chevrons in one column each, 42 books on 58 rows, the book 24 px with a mouse and 44 px with touch, the roles ending before the books and wrapping under the name at 375 and 320 px, the popover or sheet inside the window, Esc closing it. | see plan 112's As built |

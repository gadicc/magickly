# The Keys' words: the entry popup, and other spellings — 1 December 2026

Status: **built**, 1 December 2026, on `gate/114-keys-spellings` (see
"As built" at the end). Gadi, stepping out: review the
plan with an independent reviewer, then "go ahead and implement",
reviewed again, and land and push. The questions the draft left open were
settled in his absence, as recorded there; each is his to overturn. Builds on
plan 073 (the Keys, and decision 9: words not in the dictionary are
allowed and listed), plan 074 (the dictionary's entry and sheet), plan
081 (Leitch's spellings for the translator), plan 111 (pronunciation and
the witnesses' readings) and plan 112 (the entry popup any page can use).

## Why

Gadi, 1 December 2026: use the tablets' dictionary popup (plan 112) for
the dictionary lookup on the Keys page too, and retire the old one. Then,
on the words that popup cannot show: "Should we be adding them to the
dictionary?" After the numbers below: agreed that most should be mapped
to the headwords they spell rather than added, and:

> Maybe it's ok to have "not in the dictionary" but still have the
> pronunciation section or anything else relevant? And I think even in
> general, the dictionary should have a section to show these alternate
> spellings when they exist, preferably with the context/source/history
> when known/presumed.

## What there is today

- **The Keys page's lookup** is `WordPanel` in
  `src/app/enochian/keys/keys.tsx`: a sticky panel at the foot of the
  page with Dee's word, the entry or entries the word is filed under,
  Dee's English, the Golden Dawn's form where it differs, the row's note,
  and "Key N, word M". Nothing else uses it.
- **The page ships its entries.** `KEY_ENTRIES` (`keyEntries.ts`)
  resolves every Keys word on the server and the page receives them as
  props: 57.2 KB of JSON, 11.9 KB gzipped. Which word is filed under
  which headword(s), where that is not the word itself, is 1.4 KB (0.6
  KB gzipped).
- **The popup** (`dictionary/EntryPopup.tsx`, plan 112) shows one
  headword, fetched with `entries.json` on the first press.
- **The words not found.** 104 of the 733 distinct words the Keys look
  up (116 of 1,112 places) resolve to no headword, even as two parts.
  Each is already listed with a reason, in a test only
  (`NOT_IN_THE_DICTIONARY` in `keyEntries.test.ts`, with `DO_NOT_SPLIT`
  from `dictionaryKeys.ts`), so a new one fails the build. Their
  reasons:

  | The reason given | Words | Examples |
  | --- | --- | --- |
  | A spelling of a headword the reason names | 63 | ZOMDV (ZOMD), IALPURG (IALPRG), BALATIMA (BALTIM), RESTIL (RESTEL) |
  | Two words run together, one of one letter, which the split will not try | 17 | FETHARZI (F, ETHARZI), QCOCASB (Q, COCASB), ITA (I, TA) |
  | Crowley's form, where Casaubon's print lost the word, with no headword | 5 | TOLAHAME, ODAZODI |
  | Not in the dictionary | 19 | SOBHAATH, IRGILCHISDA, CHISTAD, and Key 19's GMICALZOMA |

  The 63 include the two the reasons map to two words (TAPVIN as TA and
  PUIM, FGAOSGA as F and CAOSGA). Key 19's words count once here but are
  said in all thirty Aethyrs' calls.
- **Other spellings are recorded already, in pieces.** The Keys' rows
  hold each witness's form: Casaubon's print, the letters as dictated
  (from the last), Dee's pronunciation note, and Crowley's form in *The
  Equinox* I(8) (`keys.json5`; 274 rows have a dictated form, of which 242 are the word
  backwards, 8 the word itself, and 24 otherwise). Plan 111
  shows Dee's notes and Crowley's forms under "Attested", for the sound
  (`attested.ts`, keyed by Dee's word). It skips the rows Casaubon's
  print lost, so Crowley's form there (TOLAHAME, CAOSAGO) is shown
  nowhere. `translate/leitchSpellings.ts` (plan 081) maps 32 of
  Leitch's lexicon forms to the Key rows they read, for the translator
  only. The dictionary's search finds headwords by spelling, but no other
  spelling: CAOSAGO does not find CAOSGO.
- **Pronunciation needs no entry, but its speaker does.**
  `Pronunciation` derives a reading from the word itself (`pronounce(word,
  style)`); the entry adds only Schueler's "Said" line. The audio route
  (plan 113) renders only headwords (`api/enochian/say/…/route.ts`, a 404
  for any other word), under its paid limits.

## What Gadi has chosen (1 December 2026)

1. **The Keys' words open the entry popup**, with the word's place in
   its Key above the entry (option 1 of the mock-ups:
   `mock/phones.png`, `mock/desktop.png` and `mock/desk-normolap.png` in
   the session's scratch folder, not in the repository, from a throwaway
   prototype). `WordPanel` and what only it uses are retired.
2. **Spellings are mapped, not added.** A Keys spelling of a headword
   leads to that headword. The dictionary gains no entry its sources do
   not have.
3. **A word with no headword still shows what we know**: its place, Dee's
   English, its pronunciation, the witnesses' readings, its other places.
4. **Every entry shows its other spellings** where there are any, with
   the witness, the place, and why, where that is known or presumed.

## Invariants

1. **No entry is invented.** A dictionary entry's meanings come only
   from its sources (EMPM, WE). What the Keys say of a word (Dee's
   English) is shown as the Keys', never as a meaning of an entry.
2. **Every word of the Keys resolves or is listed.** To one or two
   headwords, through the rules or the table (D1), or as absent with its
   reason. A new word that does neither fails the build, as plan 073's
   test does now.
3. **Every spelling shown says whose it is.** Its witness and the page
   (`<Cite>`), its place in the Keys (a link), and, where we link it to
   a headword, that the link is our reading and what it rests on.
4. **Leitch's spellings stay in the app**, as plan 081 put them: not in
   `magick-data`, whose data is CC BY 4.0. Only the spelling, its place
   and the page are taken.
5. **The Keys page gets lighter, not heavier.** Its first load gains
   nothing of the entry or the dictionary, and its props lose the
   entries (about 11 KB gzipped).

## Design

### D1. One table of the Keys' spellings

`NOT_IN_THE_DICTIONARY` becomes data the app reads
(`src/app/enochian/keys/keySpellings.ts`), not a test's list. One record
for each word of the Keys the rules do not resolve:

```ts
interface KeySpelling {
  /** The Keys' word, as `lookup` has it. */
  form: string;
  /** One headword, two for a join, none if absent. */
  headwords: readonly string[];
  /**
   * `spelling`: Casaubon's print spells a headword (or two) otherwise.
   * `crowley`: every row with this lookup is one Casaubon's print lost,
   * so the form is Crowley's. `absent`: no headword.
   */
  kind: "spelling" | "crowley" | "absent";
  /** Why, as the test's reasons say it now: the evidence. */
  reason: string;
}
```

- **Every link in it is our reading**; the reason says what it rests
  on. A join is two headwords; there is no separate kind for it.
- **A spelling is the whole word.** It differs from its headword in
  letters (U and V, I and J and Y, a vowel added or dropped, a doubled
  letter, a misprint the row's note records), never by a syllable more
  or less. A form the reasons map to a part of it (ICORSCA to ORSCA,
  ADOHI to LOADOHI, AGLTOLTORN to TOLTORN, and any other found so)
  stays `absent`, its reason naming the near headword, and goes on the
  expert's list (plan 082).
- **Its places are not repeated.** They come from the Keys' rows whose
  word is the form, so the table cannot drift from the text.
- **The lookup** (`findParts` in `dictionaryKeys.ts`) consults the
  table before the split. `DO_NOT_SPLIT` folds into it (RESTIL to
  RESTEL; GMICALZOMA and OMAXA absent). Its comment that the translator
  imports it is corrected.
- **The 104** become, from the reasons: the 63 that name their headword
  (fewer, by the part-for-whole rule), the 17 one-letter joins (DSONF,
  DS and SONF sharing the S, is a join of two whole headwords; DUIV is D
  and VIV, by the U and V rule), and the rest `absent`.
- **Its tests:** every headword named exists; every Keys word resolves
  by the rules or the table; no row is one the rules already resolve;
  `crowley` exactly where every row with the lookup lacks Casaubon's
  word.

### D2. "Other spellings" on every entry

A section of the entry, in the dictionary's pane and sheet and in the
popup, after "Attested", listing forms of the headword other than its
own. Only forms that are spellings, so nothing repeats "Attested":

- **The Keys' table (D1):** each form that leads to the headword, with
  its places, its kind ("Casaubon's print" or "Crowley's form, where
  Casaubon's print lost the word"), its page (`<Cite>`) and the reason,
  marked as our reading.
- **The letters as dictated**, only where they differ from the word
  backwards (24 rows); a dictation that runs two words together
  (HODNOLSO for OS and LONDOH) once, marked as joined.
- **Leitch's spellings**: the 6 of kind `spelling` in plan 081's table
  (his 26 joins are not spellings). Leitch is registered in
  `src/sources/works.ts` with no link, and his page is marked as worked
  out ("p. 243, about").
- **One line per form**, its places listed, as `attested.ts` does.

**Where the data comes from.** One new prerendered route,
`/enochian/dictionary/spellings.json` (force-static, as `keys.json`),
keyed by headword, each a list of `{ form, from, page?, leaf?, places,
reason? }` (`from`: `casaubon1659`, `equinox1912no8`, `dictated`,
`leitch`). The entry fetches it once per page load, as "In the Keys"
fetches `keys.json`, and shows nothing until it comes. Plan 111's
`attested.ts` is unchanged.

**Search.** The dictionary's search finds these forms: CAOSAGO lists
CAOSGO, "Crowley's form". The dictionary page gets a map of form to
headword(s) as a prop (budget: 2 KB gzipped, measured when built), and
a search `Hit` gains the form it was found by.

### D3. The Keys page opens the popup

As prototyped (option 1), with the fixes the prototype and the review
showed:

- **Pressing a word** opens `EntryPopup`, anchored to the word, with a
  header: "Key N, word M" (on Key 19, "Key 19, the Call of Aethyr N",
  as the dictionary's `LABELS.place` has it; and the version when it is
  the Golden Dawn's), Dee's English, the Golden Dawn's form where it
  differs, and the row's note, always.
- **A word filed as two headwords** (NORMOLAP as NOR and MOLAP) shows
  both entries, the pronunciation style's chips once (the second
  entry's reading follows the same style), and one footer with a link
  to each in the dictionary. Each entry's speaker is its headword's.
- **A word with no headword** shows the header with the word as its
  heading, "Not in the dictionary" and the table's reason (D1, after
  stage 2), its pronunciation from the Keys' spelling, said to be
  derived from it, **with no speaker** (the audio route renders
  headwords only; widening it is a limits change, not this plan's), the
  witnesses' readings, Crowley's form included where Casaubon's print
  lost the word, and its other places in the Keys, Key 19 counted once.
  `Pronunciation` takes an optional entry and an optional speaker.
- **The dialog's name.** The first headword's heading names the dialog
  and takes the focus, as now; with none, the header's word does.
- **A failure to load** goes to the first headword's dictionary page,
  as now; with none, the popup closes and the error is reported.
- **`EntryPopup` gains** a `context` slot and a list of headwords, zero
  to two, with the form to pronounce when there is none. The tablets'
  use is unchanged.
- **The word buttons** say they open a dialog (`aria-haspopup="dialog"`,
  `aria-expanded` while open) instead of `aria-pressed`. A word reached
  by a link is marked by a class and `aria-current="location"`.
- **Retired:** `WordPanel` and the Keys' `Entry`, the sticky panel, its
  live region (the popup is a named dialog) and the page's Escape
  handler; and `KEY_ENTRIES`, `entriesFor`, `pageEntries`, `PageEntry`
  and `keysOf`, which only the page and tests use (`keyUses.ts` and
  `nameLinks.ts` call `findParts` and `findWord` themselves). The page
  receives a map, built on the server, of each word that is not its own
  headword to its headwords, `[]` for an absent word (about 2 KB, 0.6
  KB gzipped); the browser reads a word missing from it as its own
  headword.
- **A link to a word** (`#key-1-word-4`, from the dictionary) opens its
  Key and marks the word, as now. It does not open the popup (decision 4).
- **Not changed here:** a popover taller than the window opens from the
  top and covers the word, as on the tablets (plan 112).

### In every stage

- **Interface words** through Lingui (`t()` in the popup's parts, the
  scoped translator on the page), `pnpm i18n:extract`, their Hebrew in
  `src/locales/he/messages.po`, `pnpm i18n:check`. Witness forms, notes
  and reasons are data, not interface text.
- **Search embeddings.** Retiring `WordPanel`'s text re-keys the Keys
  page's record; a stage that changes indexed text runs
  `pnpm search:publish` under the ledger rule in AGENTS.md.
- **Phones first**, checked at 375, 768 and 1,440 px, light and dark.

## Stages

1. **D3, the popup**, on the current lookup: absent words are the 104
   in the test's list. The page loses its entries.
2. **D1, the table**, replacing the test's list. The Keys' "Not in the
   dictionary" falls from 104 words to about 25.
3. **D2, the section and the search.**

Built in order on one branch, a commit for each, landed together by the
tiered landing.

## Estimate

| Part | Counted lines |
| --- | --- |
| D3: header, two headwords, absent view, `EntryPopup` and `Pronunciation` props, the page, the map | ~300 |
| D3: tests | ~250 |
| D1: table (104 rows), lookup, tests | ~300 |
| D2: `spellings.json`, the section, search, Leitch's work, tests | ~450 |
| **Total** | **~1,300** |

**Ceiling: 1,500 counted lines** of TypeScript and TSX, tests included;
translations not counted.

## Decided in Gadi's absence (1 December 2026)

He asked for the plan to be built while he was away, so each question
takes the recommendation, or the option easier to undo where the
recommendation would commit him to more.

1. **The table lives in the app**, beside the lookup
   (`src/app/enochian/keys/`), not in `magick-data`. Its links rest on
   public-domain prints and our reading and could go in the package, but
   a change there is a package release, which is his to make. Moving it
   later is a move, not a redesign.
2. **"Other spellings" lists spellings; "Attested" stays as plan 111
   built it.** Crowley's forms for words Casaubon's print has are
   respellings of the sound and stay under "Attested" only; his forms
   for words the print lost are listed as spellings. So no form appears
   in both. Built without the mock-up the house rules ask for, since he
   asked for the build; screenshots go to him with the result.
3. **Keys-only words in the dictionary: not in this round.** The popup
   shows them on the Keys page (D3). Whether the dictionary's search
   finds them is left to him.
4. **A link to a word does not open the popup.** It marks the word and
   scrolls to it, as now; a press opens the popup.
5. **The letters as dictated are shown** only where they are not the
   word backwards (24 rows), marked as dictated.

## Review (1 December 2026, Opus 5.5 high, independent)

Addressed in the text above:

- An absent word's speaker would always fail: the audio route renders
  headwords only. No speaker for it (D3).
- `attested.ts` skips the rows Casaubon's print lost, so Crowley's forms
  there had no source. The absent view reads them from the Keys' rows
  (D3), and `spellings.json` carries them for D2.
- 242 of the 274 dictated forms are the word backwards; only the 24
  others are shown (decision 5).
- D2 now names its data (`spellings.json`) and the search's prop and
  budget.
- Crowley's vocalised forms would have repeated "Attested" on nearly
  every entry; only the print's lost words' forms are listed (decision
  2), and only Leitch's 6 spellings, not his joins.
- The failure fallback, the dialog's name, the word buttons' roles, the
  Key 19 header, and the note shown always (no de-duplication that
  would shift as `attested.json` arrives).
- `KEY_ENTRIES` has no other consumer: retired, with the map's rule.
- D1's `by` and `joined` dropped; `crowley` defined; part-for-whole
  mappings stay absent.
- Translations and search embeddings in every stage; Leitch registered
  without a link; the estimate and ceiling raised to fit.

## Not in this plan

- Meanings for the absent words: the dictionary's sources are
  copyrighted (plan 073, decision 9). Dee's English stays the Keys'.
- The translator's own spelling input (plan 081) beyond reading the same
  table.
- Sloane MS 3191's readings, whose images are offline (plan 073).
- The expert's answers (plan 082), which can move a word between groups.

## As built (1 December 2026, `gate/114-keys-spellings`)

Three commits, one a stage, in the plan's order.

1. **D3, the popup.** A word of the Keys opens `EntryPopup` under
   `KeyContext` (keys.tsx): its place ("Key 4, word 51"; on Key 19 "Key
   19, the Call of Aethyr N, word M"), "The Golden Dawn's version" when
   it is, the Keys' word where the dictionary files it otherwise
   ("NORMOLAP is in the dictionary as two words, NOR and MOLAP."), Dee's
   English, the Golden Dawn's form, "Uncertain reading.", Crowley's form
   standing in, and the row's note, always. `EntryPopup` and its view take
   `headwords` (zero to two), `context` and `absent`; two headwords show
   both entries with the chips on the first and the footer, with a link
   to each, on the second (`Entry`'s `chips` and `footer`); none shows the
   word as the heading, "Not in the dictionary." with the table's reason,
   its reading with no speaker and a line saying it is read from its
   spelling in the Keys (`Pronunciation`'s optional `entry`, `speaker`,
   `chips` and `also`), the witnesses' readings (Crowley's form for a lost
   word, cited by its row's page, which `PageWord.cite` now carries), and
   "Elsewhere in the Keys" (Key 19 once). A row with no word ("(not
   spoken)") opens the header alone. A failure goes to the first
   headword's page, or with none closes and is reported. The buttons have
   `aria-haspopup="dialog"` and `aria-expanded`, a linked word
   `aria-current="location"` and `.key-current`. `WordPanel`, the Keys'
   `Entry`, the sticky panel, its live region, the Escape handler,
   `KEY_ENTRIES`, `entriesFor`, `pageEntries`, `PageEntry`,
   `PageEntries` and `keysOf` are gone. `keysLink` moved to
   `entryHref.ts`, with `placeName`.
2. **D1, the table.** `keys/keySpellings.ts` holds the 104 words as a
   pipe-separated table parsed at import: 49 `spelling` (20 of them joins
   of two headwords), 36 `crowley` (30 with a headword, 6 without), 19
   `absent`. `findParts` reads it after the whole word and before the
   split; `DO_NOT_SPLIT` is gone (RESTIL is RESTEL, GMICALZOMA and OMAXA
   have none). Words with no headword fall from 104 to 25. A row's
   reason says only what the kind and headwords don't (see the review
   below); the Keys page is sent the 9 such reasons for words with no
   headword (`keyReasons`).
3. **D2, other spellings.** `dictionary/spellings.ts` builds each
   headword's forms: the table's (labelled as our reading, cited by the
   page of the row's Enochian, or Crowley's form's, and the reason where
   there is one), the letters as dictated where they are
   neither the word nor the word backwards (24 rows; two rows sharing one
   dictation marked as written as one), and Leitch's 6 spellings with his
   worked-out page. `/enochian/dictionary/spellings.json` serves it
   (force-static); `OtherSpellings.tsx` shows it after "Attested" in every
   `Entry` (pane, sheet, popup and the translator's sheet). The search
   prop `spelledAs` maps each form to its headwords and witness, and an
   exact form pins its headwords in "Enochian word" with "as CAOSAGO,
   Crowley's form". Leitch is `leitch2010` in `works.ts` with `scan:
   null`; `<Cite>` renders such a work as unlinked text, and `citeUrl`,
   `workUrl` and `mirrorOf` take linked works only (`LinkedWorkId`).

**Measured.** The Keys page's props: the headword map 3.4 KB (1.3 KB
gzipped) and the reasons 0.6 KB (0.4 KB gzipped), in place of the
entries' 11.9 KB gzipped. `spellings.json` 18.4 KB (3.4 KB gzipped), 95
headwords. The dictionary's `spelledAs` prop 4.7 KB (1.0 KB gzipped,
budget 2 KB), 98 forms. The pages' first-load JS was not measured.

**Counted lines: 1,805** added (1,299 production, 506 tests; 829
deleted), over the 1,500 ceiling: 1,689 before the review's fixes. The
table alone is 162; the rest is spread over the popup's three views, the
section, the data builders and their tests, after folding the Keys
popup's tests into `entryPopup.interaction.test.tsx`'s harness rather
than a second copy of it. The review's size cuts (one fetch-once helper
for "In the Keys" and "Other spellings") shrink the code but count as
added lines, since they rewrite lines `main` has.

**Where it differs from the plan, and why.**

- CRPL is read as CRP + L, not as a spelling of CRP: its English is
  "but one", and L is "one". JUMD is read as IVMD (I and J, U and V),
  as its row's note says; TAXS as FAXS, by Dee's margin on p. 194 ("T or
  F indifferently used"). The test's reasons had all three as spellings
  or absent; each reason now says what the reading rests on.
- `crowley` also covers the 6 lost-row forms with no headword, so the
  kind follows the evidence ("every row lacks Casaubon's word") and
  "absent" means a word of Casaubon's print with none.
- The rules split RESTIL, GMICALZOMA and OMAXA wrongly, so those three
  rows are ones the rules "resolve", not ones they leave; the test
  checks that the table changes their reading instead.
- The translator reads the same table through `findParts`: DSONF is now
  DS + SONF in its check, so `CHECK_VERSION` is 3 and
  `keys/keySpellings.ts` is among the check's pinned inputs; its tests
  use PIAMOL and GMICALZOMA where they used ZOMDV and DSONF. The table
  (with its reasons) is in the translator's browser bundle: its source
  is 7.5 KB, 2.9 KB gzipped (the bundle itself not measured).
- "In the Keys" (`keyUses.ts`) now lists the mapped forms' places under
  their headwords, by the same lookup.
- A form's page is its first place's. Crowley's "caosago" under
  "Attested" (for Casaubon's CAOSGO) and CAOSAGO under "Other spellings"
  (Key 14, which the print lost) are the same letters at different
  places: decision 2's "no form appears in both" holds by place, not by
  letters.

**Checked.** `pnpm gate:quick` before each commit; the Enochian, search
and sources tests; in headless Chromium at 375, 768 and 1,440 px, light
and dark: no sideways scroll, the heading focused on open. After the
review, from SOBA's popup on the Keys page at 1,440 and 375 px: "Key 9,
word 13" under "Other spellings" closes the popup, opens Key 9 and marks
SOBCA in view; the history is no longer than before, the popup's entry
consumed, and the focus is not thrown back to SOBA. Back returns to
`#key-1`, and Back again leaves the page. The screenshots are in the session's scratch folder,
not the repository.

**Review (adversarial, 1 December 2026).** Fixed in one commit:

- Forms were cited by a row's first Casaubon source, often the page of
  the English (BLIORA p. 191 for 121, LALPRT 193 for 200, 44 forms in
  all). They now take the Enochian's page (`sourceOf` from
  `attested.ts`, field `enochian`; `gd` for Crowley's).
- The place links were Next links: on the Keys page a same-path hash
  link fired no `hashchange`, so the Key never opened. They are plain
  links, and a press on one in the popup closes it by its own way out
  (Back's entry with it) and then sets the hash (`EntryPopup`).
- The header and absent view vanished while the popup slid away; the
  request keeps them.
- Repeated text: a reason now carries only what the kind and headwords
  don't say. The rule (`keySpellings.test.ts`): a reading needs a reason
  unless its letters explain it, one headword with the same consonants
  once U is V, I is J and Y, and vowels and doubled letters are set
  aside, or two run together. Words with no headword keep a reason only
  where it adds evidence. The header says "ZOMDV, read as ZOMD (our
  reading)" for every mapping, the split rule's included, since that is
  our lookup's reading too; the section labels the table's forms as our
  reading and shows a reason line only when there is one.
- Two headwords' footer: "Open in the dictionary:" and each word, on one
  line.
- A test fails if a form ever has two witnesses (`spelledAs` names one).
- One fetch-once helper; `keysLink` imported from `entryHref.ts`.
- The readings to put to the expert are in plan 082.

**TODO.** Safari and a real phone; screen readers; the page's first-load
JS after a build; the expert's answers (plan 082) for ICORSCA, ADOHI,
AGLTOLTORN, FBLIARD, VIVIAPRT and the weakest one-letter readings;
whether the dictionary's search should find the 25 words with no
headword (decision 3).

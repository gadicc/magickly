# Enochian pronunciation, as text — 30 November 2026

Status: **built** on `gate/111-enochian-pronunciation`, 30 November
2026 (first landing; see "As built"); the method (D4) followed the same
day on `gate/111-pronunciation-method` (see "Second landing"). **Signed off** by Gadi, 30 November 2026 ("Decisions 7-13 all
look good. Let's do it."; A–C "Yes, all three"; decisions 16 and 17),
after a value review and an adversarial review the same day (below).
The spikes, their scripts and every figure below are in
`~/.cache/magickli-pronunciation-spike/work/`, outside the repository
(spikes 1–9 of the draft notes there); this plan commits what they found
and, in its second landing, the method that found it.

## Why

Gadi, 28 November 2026: a pronunciation section for every dictionary
entry, in more than one style (Dee, the Golden Dawn, different authors),
each with its provenance; a page explaining the rules; later, audio in
each style and the Keys read aloud with the words lit as they are said.
On 30 November he chose to start with the text: "we can still definitely
start showing pronunciation and respelling on the site … maybe even click
on it to show how all the rules are applied (and which rules) … quite a
useful learning resource", with the rules for each style somewhere of
their own. Audio is plan two; the Keys read aloud, plan three.

## What Gadi chose (28–30 November 2026)

1. **Two traditions, Dee and the Golden Dawn**, split where witnesses
   disagree systematically.
2. **Readings generated from the word by rules**, one rule set per
   style. Copyrighted witnesses check the rules privately; the repository
   records the agreement and the exceptions.
3. **Dee in two Englishes**: modern, and the English of the 1580s.
4. **Words no witness covers get the rules' reading**, labelled derived.
5. **Text first** (30 November): IPA and a respelling on each entry, the
   derivation on a click, the rules pages; no audio in this plan.
6. **Commit the method, not the recordings**: the measuring scripts and
   their findings, with a README for repeating them with your own copy of
   a recording. No recording, clip or synthesised audio is committed.

### Invariants (agreed 30 November)

- **I1. A derivation shown is the engine's own trace.** No reading is
  typed in by hand, except an attested one, which is shown as its source
  prints it.
- **I2. Attested and derived are always labelled**, and every attested
  reading cites its page through `works.ts`.
- **I3. No copyrighted witness enters the repository**: agreement
  figures and their categories only (see decision 13).
- **I4. One rule set serves everything**: the entries, the rules pages
  and the committed measuring scripts. Tests pin the agreement figures
  that can be recomputed from the repository, so a rule change that moves
  them fails until the published figures move with it.
- **I5. The house rules for pages**: phone first, prose as JSX children
  for search, interface text through Lingui, nothing rendered twice.

**Ceiling: about a week, 3,000 counted lines of TypeScript and TSX,
tests included, for the first landing** (2,400, raised to 2,800 after
the value review, C, and to 3,000 after the adversarial review, 17); the method (D4) is a second landing with its own count. The research scripts (Python) and data files are
counted separately and reported, not capped. Estimate below.

## What the spikes found

### The Golden Dawn is two practices (spikes 1, 2, 5)

The rule every GD source gives: a consonant before another consonant
takes the vowel of its Hebrew letter's name (B "beh", D "dah", N "nu"…),
Z is "zod". Where they part is the end of the word and the letter X:

- **Regardie** (his recordings of Keys 1–11, *The World of Enochian
  Magic*): a final consonant takes its vowel (OD "o-dah"; D 54:11, P 7:0,
  S 13:8 on clearly heard words; 61:11, 13:0, 18:13 re-measured on the
  engine), except L, Q and F; X "ex".
- **Crowley** (his recordings of Keys 1 and 2, and his *Equinox* forms): a
  final consonant mostly bare; X "tz". His print fits his own voice best
  (37:26), so a Key word shows his printed form as attested.
- On Regardie's 11 Keys his style beats Crowley's 89:22; on Crowley's
  two, Crowley's wins 14:9. The rules match Crowley's printed forms for
  389 of 650 words (60%); most misses are his own variation. (Re-measured
  on the engine: 344 in Crowley's style, 385 in Regardie's.)
- Both readers: final E "ay"; G before a consonant "jee"; letter by
  letter (Westcott, Schueler) fits neither.
- **Stress is not fixed** in either practice: the two agree on 22 of 51
  words (22 of 50 re-measured, paired by row); Regardie leans to the second-to-last syllable (40–42%), Crowley
  to the last (tentative). So the GD styles mark no stress (decision 9).
- Added vowels are long (Regardie 136 of 204 words; 137 of 205
  re-measured), with S, L, R
  leaning short in his speech: recorded as a tendency, not a rule.

### Dee, modern English (spike 8)

Every rule rests on one of Dee's notes beside the Keys (Casaubon 1659):
letters as English (CH "k" but final "tch"; G soft before E, I and
finally after R; initial I before a vowel "y"); every vowel letter its
own syllable; a vowelless R "ur"; a consonant no vowel can carry said by
its letter name, Z as "zod"; a final L or M after a consonant its own
syllable; vowels long in an open syllable, short in a closed one; final E
silent. Stress: two syllables, the last if closed, else the first; three,
the second-to-last; four or more, the third from the end.

- Dee's accents: **51 of 62** in the spike (by length 12/19, 30/32,
  9/11); **70 of 93** as built, counting every accented note (see As
  built).
- Dee's sound notes: **16 of 23** in the spike (**67 of 92** as built,
  every sound note judged); the seven misses are word-specific
  and become exceptions (Ipamis "the A short", Loholo "first syllable
  accented", Ul "as yew", Tage "Tagé", Lansh "as Lonsh", Znrza "Zurza",
  Casarmg "g as in scurge").
- The private check (870 words of a modern reference lexicon): exact
  51%, syllable count 86%, consonants 76%, stress 68%. Its stress pattern
  is the one above; what remains is vowel length word by word.

### Dee, 1580s English (spike 9)

The same syllables, letters and stress (they come from Dee's notes);
only the sounds differ, about sixteen values, each from Dee's
contemporaries, public domain:

- **Hart**, *An Orthographie* (1569), read through Jespersen, *John
  Hart's Pronunciation of English* (1907): A a back "ah" (pp. 30–31); I
  "ei" (pp. 42–43); O open (p. 32); short U not yet the "cut" vowel
  (p. 32); long U commonly "iu" (p. 33); the English sounded Latin's
  vowels "rightly", I aside (p. 27).
- **Bullokar**, *Booke at large* (1580), in Plessow's reprint (1906):
  E in Latin "the onely sound of e flat" (p. 255), so E "eh", not "ee";
  O in Latin its name only (p. 258); U "iu" where it ends a syllable, short
  where a consonant closes it (pp. 259–260); C and G soft before E and I;
  the letter names (be', de', ef, el, ka; p. 254); and **I before a vowel
  "as the olde name of g"** (p. 256), so a reader of 1580 said IAD "jad":
  which is why Dee kept writing "Iad, as Yad".
- No witness gives 1580s readings word by word, so every 1580s reading
  is derived, its evidence the value table.

## What Gadi chose, round two (30 November 2026)

7. **Four styles**: GD (Regardie), GD (Crowley), Dee (modern), Dee
   (1580s). Schueler and the letter-by-letter practice stay witnesses
   without a style.
8. **Default style: GD (Regardie)**, as the tablets default to the GD
   version; the reader's choice is remembered on their device and carried
   in the URL (`?say=`), like the tablets' `?version=`.
9. **Stress**: Dee styles mark it (Dee's accents support the rule); GD
   styles mark none, and the rules page says why.
10. **Shown on the entry**: the respelling first (TELOCH in Dee, 1580s: "tay-LOTCH"), IPA beside
    it (/teː.ˈlɔtʃ/), the style named, "derived" or the witness named.
    The respelling key follows Wikipedia's pronunciation respelling
    (ay, ee, eye, oh, oo, ah, uh, ur) so readers meet a familiar system;
    1580s sounds with no modern match (aː, eː, ɔː, ei) use the nearest
    spelling and the key explains them.
11. **Pages**: `/enochian/pronunciation` (the traditions, how to read the
    respelling and IPA, what the recordings show), and
    `/enochian/pronunciation/golden-dawn` and `/enochian/pronunciation/dee`
    (every rule with its anchor, its sources and examples linking to
    entries). The section page links all three.
12. **Exceptions from public-domain witnesses override the rules** in
    their style (Dee's seven notes, in both Dee styles), and the
    derivation shows the override with its page. Crowley's printed forms
    do not override; they are shown beside the derived reading.
13. **Per-word exceptions only for public-domain witnesses.** Listing
    every word where a copyrighted lexicon differs (about 430) would
    rebuild its list; for those the repository keeps the figures and the
    categories of difference. This narrows decision 2, so it is Gadi's.

14. **A modern-style respelling for every style, 1580s included**
    ("I can't read IPA at all and most other people not either"). The
    1580s sounds take the nearest familiar spelling, each explained in
    the key: aː "ah", a "a", eː "ay" (held, no glide), ɛ "e", iː "ee",
    ei "ei" (as in *vein*), ɔː "aw", ɔ "o", ʊ "uu" (as in *put*), iu
    "yoo", ɪ "i", ə "uh"; the r always sounded (revised after the
    adversarial review). So TELOCH "tay-LOTCH", MADRIAX "mah-DREI-aks",
    GOHO "GAW-haw", BUSDIR "buus-DIRR" (i as in *bid*,
    the r sounded). The key is checked against every value in the build.
15. **Dee's syllable breaks are shown, not scored.** Each entry quotes
    Dee's note as Casaubon prints it ("Ca ósg", "Ia í don"), cited by
    page: the reader sees his breaks and accents themselves. No figure is
    published for agreement with the breaks, since some are dictation
    chunks (capi-ma-on, dspa-a-ox), not syllables; the accents and sound
    notes are the published figures (70 of 93 and 67 of 92 as built).

16. **The picker is chips** (mock-up B, 30 November): "GD · Regardie",
    "GD · Crowley", "Dee · Modern", "Dee · 1580s", all visible, wrapping
    to two rows on a phone (Gadi: "Chips are good... maybe we'll call the
    other one 'Dee · Modern'").
17. **Ceiling 3,000 counted lines** for the first landing (Gadi, after
    both reviews: "Raise to 3,000").

## Value and scope review (Fable 5.2, 30 November 2026)

A fresh review of value and scope, before correctness. Its findings, each
checked against the code, and what changed:

- **The engine is a rewrite of the spike rules with no proof it matches**
  (I4). Every figure was measured on the Python rules. → **Golden
  fixtures** (D1): the spike rules' IPA for every word, per style,
  committed; the TypeScript engine must equal them or list each
  difference with its reason.
- **Per-word data from Regardie's recordings** would be a word-by-word
  phonetic transcript of a performance in copyright (I3). → Kept out:
  his figures as aggregates only (Gadi's call, A below).
- **The estimate was low**: 3,200–3,600 as listed. Pages run at about
  1 line per 2–3 words of prose with examples and citations (plan 104's
  `PyramidsText.tsx`); this package's tests run at 1:1 or more. → The
  method (D4) and the recordings section move to a second landing;
  exceptions and the witness join are cut; ceiling asked again (C below).
- **D5's figure tests overbuilt** (a TypeScript port of the scorers).
  → `agreement.json5` records each figure with the hash of the golden
  fixture it was measured on; a rule change that alters the fixture fails
  until the figures are re-run. The scorers exist once, in Python.
- **`exceptions.json5` is hand-typed readings** (against I1). → Dee's
  seven notes become word-scoped rules, applied and traced by the
  engine like any other rule.
- **Placing the engine in `magick-data`** adds an owner sign-off per
  published file (`readme.test.ts`'s provenance gate), and the
  dictionary is not published anyway. → The engine lives in the app,
  `src/app/enochian/pronunciation/`, reading `letters.json5` from the
  package as today. `witnesses.ts` is cut: attested forms come off the
  Key rows `keyUses.ts` already joins.
- **I2 needs works**: Casaubon 1659 and *Equinox* I(8) are not in
  `works.ts`. → Added with the build. Schueler stays named at work level
  (EMPM gives no page per word), and a rule resting on recordings cites
  its figure in `agreement.json5`, not a page.
- **Missing sentences**, now in the design: Lingui for the new labels
  (the dictionary has none today); respelling and IPA are data, not
  translated; the pages are English editions, as the tablets' prose is;
  the routes registered for search and `search:publish` run; a mock-up of
  the entry block before the build; dictionary keys that are not plain
  words ("A-", "TULE ILRO") get no reading; the Keys page and translator
  keep showing what they show now.

## For Gadi: chosen 30 November 2026 ("Yes, all three")

A. **Regardie's recordings: aggregates only.** The committed findings
   give his figures (D 54:11, 89:22 and so on), never what he was heard to
   say word by word. The original decision allowed per-word data for
   Crowley on the assumption his recordings were public domain.
   **Correction, 28 December 2026.** We cannot establish that status.
   Keep both readers' phonetic rows private. See [plan 120 on the session
   and the rights](120-historical-voices.md#dating-crowleys-keys).
B. **The style choice in the URL only** (`?say=`), as the tablets do,
   not also remembered on the device: remembering needs storage the
   Enochian pages don't use and makes the first paint flash. Recommended
   for now; memory can come later.
C. **Ceiling 2,800 counted lines** (chosen), with the method (D4) as a second
   landing under the same plan and its own count. Plan 107 set 2,400 and
   was raised to 2,650 after the build; this estimate is ~2,650.

## Adversarial review (Fable 5.2, 30 November 2026)

It ran the four spike styles over every headword and Key word (2,045
distinct): deterministic and total, the 1580s value table equal to the
spike's map on 2,015 of 2,020 plain words. Its findings, checked, and
what changed:

- **H1. `letters.json5`'s `sounds.gd` is not the GD rule's table.** It
  is Westcott's letter-by-letter list (D "deh", L "el", N "en"), which
  fits neither reader; the readers and the Hebrew letter names give D
  "dah", N "noo". → The engine keeps its own GD table; the Golden Dawn
  page shows both, says whose each is, and that the recordings follow
  the letter names (AGENTS "say whose a discrepancy is"). The published
  data is not changed by this plan.
- **H2. Dee's notes the rules miss are more than seven, and "16 of 23"
  had no script.** COCASG and CASARMG "g as dg", HOLQ "Holquu", Q "Quu",
  explicit syllable counts (QAA, PILAH, CA, POILP), IADPIL "accent ad".
  → New rule from the notes: **a final G after a consonant is soft**
  (Casarmg, Cocasg; Ag "agg in nag" keeps it hard after a vowel). Every
  sound note becomes a committed judgment (`deeNotes.ts`: the note, its
  page, what it implies: a sound, a syllable count or a stressed
  syllable), and a test computes the published figures from them with
  the engine; a note the rules miss is a listed exception, and a new miss
  fails. This lands in the first landing, so its figures do (M5).
- **H3. The spike is not a clean oracle.** Raw letters for CH, PH, QU
  and medial J used as letter names (CHRISTEOS, PHRA, QTING, BEVEGJAH);
  AQLO's two vowels in one syllable; GD treating vocalic V and U
  differently (DVN against DUN, 18 of 67 words); five 1580s artefacts
  (IUDRA, ZED…); Z left "zed" in ten Dee words; refusals. → The engine
  fixes each; the golden fixture is exported after the refusal filter;
  `golden/reasons.ts` lists every difference by class, and a test
  requires each difference to have one.
- **H4. One hash over all readings fails on any new word** and needs
  the private witnesses to clear. → Per figure: a hash of the canonical
  list (word, style, IPA, sorted, one line each) of that figure's own
  words, plus its repository inputs. Golden files excluded from Biome's
  formatting, as `related/table.json` is.
- **M1. `?say=` is lost when an entry closes**: `close()` goes back to
  the history entry before the open, which has no `say`. → `say` is
  re-applied with `replaceState` after the pop and carried by
  `wordLink`.
- **M2. Examples made by the engine are not indexed** (search reads
  literal JSX children). → Examples are written as literal children,
  and a test pins each to the engine's reading.
- **M3. The Key rows carry no readings.** → A small join in the app over
  `keys.json5`: whole-word rows only (not a compound's parts), every
  distinct note and Crowley form, the row's own `note` shown with it
  (GOHO's "GOTTO." misprint), cited by the row's `enochian` source.
- **M4. Rules that exist only in code, and syllable division not a
  trace step.** → Division is a step; every rule's evidence is a page, a
  figure, or "our convention" (said so on the page), and a test requires
  one. A test also checks the trace's sounds join to the IPA.
- **Respelling.** eː is not "eh" (Wikipedia's "eh" is short, as in
  Schueler's forms beside it). → 1580s E "ay" (held, no glide), 1580s I
  "ei" (as in *vein*), final CH "tch" ("tay-LOTCH"); and the missing
  values: ɪ "i", ə "uh", ʊr "uur", letter-name iː "ee". The test over
  every producible value stays.
- **I2 and Schueler.** → I2 reads: every attested reading cites its
  page, except Schueler's, which EMPM gives without one (named at work
  level, as now). His 200 forms predate I3 and stay.
- **Sources.** Plessow's own death date is not established, so his
  reprint is `unsettled` (linked, never shown), which is all the plan
  does with it; Bullokar's text is 1580. Jespersen `public-domain`.
  Keys `casaubon1659` and `equinox1912no8`, as `keys.json5` names them.
- **Labels** through `UiText` or the scoped translator (not
  `UiRichText`, whose message is indexed), then `pnpm i18n:context`.

## The design

### D1. The engine (`src/app/enochian/pronunciation/`)

- `rules.ts`: per style, the value tables and rules as typed data, each
  rule with an id (`gd.final-vowel`, `dee.vowelless-r`, `dee.word.ipamis`
  …), a short name and its citations (`works.ts` keys with page or
  leaf, or a figure id). Dee's seven notes are word-scoped rules.
- `pronounce.ts`: `pronounce(word, style)` returns syllables, stress,
  IPA, respelling and a **trace**: per letter or letter group, the sound
  it gave and the rule id; added vowels and stress are trace steps too.
  The 1580s style is its own value table on the shared syllable and
  stress steps, not a map over the modern output, so its trace is real.
  GD styles have their own table (H1), not `letters.json5`'s `sounds.gd`. A word with characters
  outside the rules' alphabet, or more than one word, gets no reading.
- `respell.ts`: IPA to the respelling key (decisions 10, 14); a test
  checks every value the four tables can produce has a respelling.
- `golden/*.json`: the spike rules' readings for every dictionary
  headword and Key word, per style, exported once from the Python; the
  engine's test compares against them.

### D2. The entry (`src/app/enochian/dictionary/`)

The "Said" line becomes a short pronunciation block: the style picker,
the respelling with the IPA beside it, its label ("derived", or the
witness), and a "How" button that opens the derivation as a table
(letter, sound, rule linked to its anchor). Attested readings follow:
Dee's note as Casaubon prints it and Crowley's form, each with
`<Cite>`, and Schueler's as now. Labels in a words module through
Lingui with Hebrew entries; the readings themselves are data. At 320 px
the table scrolls inside its own box. `?say=` in the URL (B). A mock-up
at 375 and 1,440 px goes to Gadi before it is built.

### D3. The pages (`src/app/(public)/enochian/pronunciation/`)

Three routes, English editions: the overview (the traditions and the
respelling key; the recordings section comes with D4), Golden Dawn and
Dee. Prose as children of `ToolLayout`. Each rule's section is written by
hand; its examples come from the engine. A test checks every rule id has
exactly one section and every section a rule id. The routes go into
`src/seo/pages.ts`, `routePlacement.ts` and `pageTexts.test.tsx`, and
`search:publish` runs under the AGENTS.md budget.

### D4. The method, second landing (`scripts/enochian-pronunciation/`)

The Python alignment and scoring scripts, reading the engine's readings
from `pnpm enochian:pronounce --json` instead of their own copies of the
rules (I4). A README: the recordings by name, source and SHA-256, the
model and its SHA-256, the CPU environment, the start offsets, how to run
each step. Committed results are now aggregates for both readers (A).
The overview page's recordings section lands with it.

### D5. The figures

`agreement.json5`, beside the engine: every published figure, its
method (script and inputs), date, and the hash of the golden fixture it
was measured on. A test fails when the engine's readings no longer hash
to that value, until the figures are re-run.

## Estimate

| Part | Counted lines |
| --- | --- |
| Engine, four styles, trace, refusals | ~850 |
| Respelling | ~80 |
| Engine tests (golden, trace, respelling, refusals) | ~650 |
| Entry block, picker, derivation, `?say=`, words | ~380 |
| Three pages (TSX prose with examples) | ~450 now; recordings section with D4 |
| Page, entry and registration tests | ~240 |
| Dee notes judgments and figure test (H2) | ~200 |
| `?say=` with the sheet's history (M1), reasons (H3) | ~90 |
| **First landing** | **~2,940** |

Second landing (D4): Python ~700, README, results; the recordings
section ~150 TSX.

## Sources settled

- Jespersen 1907, archive.org `johnhartspronunc00jespuoft`: printed page
  p is `/page/n(p+9)` (p. 26 = n35, checked by eye).
- Plessow 1906, `geschichtederfab00plesuoft`: Bullokar's pp. 251–260
  are n406–n415 (p. 257 = n412, checked by eye; p = n − 155 there).
- Jespersen is public domain (d. 1943). Plessow's reprint is `unsettled`
  (his own death date not established; see the adversarial review), so it
  is linked, never shown. Both added to `works.ts` with the build.

## As built (first landing, 30 November 2026)

Three stages by Opus 5.5 subagents (high), each checked before the next;
a fresh code review (Opus 5.5, high) and its fixes; 2,933 counted lines
(TS and TSX, tests included) against the ceiling of 3,000. To fit, the
value tables are written as compact strings (`"b=b c=k …"`) through one
helper; the golden test pins their readings.

- **The engine**: 62 rules, each with its evidence; every A–Z word reads
  in all four styles (a seeded test of 3,000 random words), others get no
  reading. Against the spike's golden readings, every difference is listed
  by class in `golden/reasons.ts` (GD vocalic V/U, raw-letter bugs, CHR and
  PHR onsets, AQLO, soft final G, Z "zod", the five 1580s artefacts, word
  rules, and `stressed-a`).
- **Rules changed from the plan**: a final G after a consonant is soft
  (Dee's "g as dg" on COCASG and CASARMG; QTING's "dg" makes final NG
  soft too), except ABRAMG and DSABRAMG ("g, not as dg") and after G;
  a Q no vowel follows is its own syllable "kwa"; a silent H closes no
  syllable, and a stressed or only vowel is never reduced to "uh" (CA
  "kay", SAPAH "SAY-puh"). Eight word rules from Dee's notes, not seven.
- **Dee's figures**, now judged on every note in `keys.json5`
  (`deeNotes.ts`): accents **70 of 93**, sound notes **67 of 92** (65 in
  the 1580s style), syllable counts **3 of 7**. Each miss is listed with
  its reason. Notes are cited to the Enochian column's page, where
  Casaubon prints them (COCASG's "g as dg" on p. 131, leaf 220, checked
  by eye), not the English column's.
- **The figures from recordings** keep their per-figure hashes over word
  lists only; the private lexicon's figure has none.
- **The entry**: chips, the respelling with IPA, How? with the trace and
  rule links, attested readings from a static `attested.json` (the Keys
  stay out of the page's bundle), `?say=` kept through open, close and
  Back, and written only onto the dictionary's own entries.
- **The pages**: `/enochian/pronunciation`, `/golden-dawn` and `/dee`;
  every rule one section with its anchor, examples pinned to the engine,
  rule names indexed for search from `RULES`. Embeddings published:
  77 rows, estimate $0.038.
- **Not checked**: the Hebrew interface in a browser; Safari.

| Commit | What |
| --- | --- |
| 56460455 | The works the plan cites |
| 014b5152 | The engine, four styles |
| 4ee23a2e | Dee's notes judged by the rules |
| 7de7a454 | The Keys' witnesses per word (`attested.json`) |
| ef1050e5 | `?say=` in the dictionary's URL |
| c3a2772c | The entry's pronunciation block |
| 58d16f31, 14c457b1 | The rules pages, linked |
| 1565e5d3 … 8f8a08b6 | The code review's fixes |
| ea2d4962 | Search embeddings |

## Second landing (30 November 2026)

The method (D4) by an Opus 5.5 subagent (high); the figure decisions,
the lone Q and the overview section by the orchestrator (Opus 5.5).

- **`pnpm enochian:pronounce`** prints the engine's readings with their
  traces (`--json`), every Key row with its readings (`--keys`) and the GD
  tables (`--tables`); the Python scripts in
  `scripts/enochian-pronunciation/` read only that, so no rule is copied
  (I4). README, `recordings.json` (SHA-256s, start offsets, the model's
  revision and hash), and `results/`: counts only for Regardie (A),
  per-word for Crowley at that landing (now private, see A). The re-emitted
  Crowley Key 2 matched the spike's emissions exactly; alignment matched on every word but one.
- **Every recording figure is now measured on the engine.** gd.styles,
  gd.final-e and gd.added-vowels first reproduced unchanged; gd.stress
  paired the readers by row of the Key, where the spike paired any row
  with the same word. Two
  figures the spike had measured with its own copy of the rules did not
  reproduce, and we publish what the committed scripts give:
  - gd.finals, one measure throughout (the reader's own style, only the
    final voiced or bare): Regardie D 61:11, N 21:1, P 13:0, S 18:13,
    except L 14:8, Q 3:1 and F 3:0 bare (B 1:2 and M 6:6 too few or too
    even to say); X "ex" 5:0 on five words, not the spike's two; Crowley
    bare 24:19, weaker than the spike's 19:10, which no script recorded.
  - gd.crowley-print: 344 of 650 in Crowley's style, 385 in Regardie's
    (the spike's 389 used its first rules: every final voiced, X "tz").
    His print voices more finals than his reading does.
- **The code review (Opus 5.5, high)** found the tokeniser joining
  sounds across letters (uo, ui, th: 19 of Crowley's printed forms
  misread) and gd.styles counting identical readings as ties against the
  print. Readings are now tokenised sound by sound, ties dropped, and
  every figure re-run on fresh emissions (identical to the spike's):
  Crowley's print fits him better than either style (37:15 against
  Regardie's, 32:13 against his own); Regardie's final E 28 of 38; the
  readers' stress agrees on 22 of 50, Regardie's second-to-last 40–41%,
  Crowley's last 59%; added vowels long 137 of 205. Each figure now
  quotes its numbers from `results/` by JSON path, and the test fails
  when value and results drift; its hash covers the trace (and, for the
  finals, the GD tables), not only the IPA.
- **Dee's lone Q is quu** (Gadi: "whatever the sources say"): four notes
  say quu (HOLQ, Q, VIRQ, AQLO), two qua (OQ, LORSLQ), and nothing in the
  spelling parts them. Sound notes 69 of 92 (1580s: 67).
- **A final Z stays joined.** Four notes say "zod" (PARADIZ, ETHAMZ,
  OMICAOLZ, MICAOLZ in Key 18), about seven split notes join it ("Fi
  falz", "Dám ploz", "Cord ziz", "Priáz", "Mi ca olz" in Key 3); no
  letter before the Z parts them, so the four stay listed misses.
- **The overview's recordings section**: how the recordings were
  measured, what they show, and where the figures and scripts are.
- **The Hebrew interface** cannot be checked in a browser: the
  dictionary and these pages are English-only routes, so the Hebrew
  strings show only when they get Hebrew editions.
- Python 1,333 lines (uncapped, written to be read); TypeScript 203 in
  `scripts/`, plus the figures' quotes and test.

## Follow-ups (plans two and three)

- Audio per word and style: voices compared (George, pure vowels, the
  favourite; MAI voices lose the phonemes), files keyed by a hash of what
  was rendered. Gadi, 30 November: render on first request while the
  rules still move, so a word nobody plays is never re-rendered; once
  generation has been stable for a while, pre-render the full sets with
  an operator script (same keys and storage). The assessment is in the
  spike's notes (`work/plan/audio-assessment.md`).
- The Keys read aloud with the words lit as they are said.
- The 19th Call and the 1st Aethyr recordings, not yet aligned.

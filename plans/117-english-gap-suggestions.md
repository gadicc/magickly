# Suggestions for the translator's gaps — 2 December 2026

Status: **stopped after stage 1** (Gadi, 2 December 2026: "Yes, stop
here"). Stage 1 shipped: a gap shows as its English in quotes, and the
shortlist report is committed. Stages 2 and 3 are not run, since stage
1's report found a right candidate for only 12 of 123 content-word gaps
(below, "Stage 1 as built"). The staged path was approved by Gadi after
an independent value review (Fable 5.2 high, below). Stage 1
is free and ships first; stage 2 is one paid test whose bars are fixed
here; stage 3 builds only what the test supports. Follows
[plan 081](081-enochian-translator.md) (the translator, whose S12 left
"English into Enochian by a model" out) and
[plan 077](077-enochian-translator-experiment.md) (why a model must not
write the Enochian).

## Decided with Gadi (2 December 2026)

He asked: "I wonder if we can do an AI reading from English too... like
maybe give the LLM the complete dictionary and have it do its best to
use a similar meaning if one exists, otherwise I guess just re-use the
english word as is in the enochian translation? in inverted commas or
something? Or could we use embeddings for some or part of this
potentially? If we don't already? Or both? :)"

Of four ways he chose **D**: the lookup writes the sentence; for each
gap, embeddings shortlist our nearest words and a model picks one or
none from that closed list, shown as "suggested"; a gap with no pick
keeps its English in quotes. Not chosen: **A**, a model with the whole
dictionary writing the Enochian (plan 077's arm A3); **B** alone; **C**,
embeddings alone, which the gap hints already are.

Shown the staged path below, he answered "Yes please.", and added: "It
would also be nice if the LLM besides just picking words could fix up
sentence structure etc too, if relevant." That is arm **R** of the test
(§3), within the closed-set rule.

## Why

Plan 077's 60 task-3 sentences give 267 forms and 225 gaps. With the
whole dictionary, the Keys and the notes (arm A3), Opus 5.5 failed three
of task 3's four bars (`plans/077-enochian-translator-experiment.md:655-657`);
of its 66 forms sharing no word with the English, a hand reading found
about 16 right (RNAH "sunrise" for "dawn"), 15 arguable and 35
stretched or wrong (DLUGA "give" for "dedicate", IP "not" for "never")
(`:849-860`). Gadi stopped round 2: "under 'never coin', English into
Enochian is mostly a lookup problem" (`:17-18`); "The translator never
coins" (`:800`). Plan 081 kept that (`081:124`) and left one door open:
"a model offering synonyms for a gap, marked as suggestions, never
written into the text" (`081:374-377`). D moves the risk: the model can
only choose among a few of our words already near in meaning, or none,
and a script holds it to them.

## Review (2 December 2026, Fable 5.2 high)

An independent value review of the first draft (a press-time route with
its own pool and a per-tile "Use"). What it found, and what changed:

- **Coverage counted lists, not picks.** "151 of 155 gaps" meant a
  shortlist exists, not that it holds a right word; my own hand reading
  found none in many. Stage 1's report now counts, per cut-off, the gaps
  whose list keeps a hand-judged right candidate, and the cut-off is
  chosen on that yield.
- **The estimate was low.** Restated from plan 116's *built* files
  (route 485 lines, client 406, their tests 1,025), a press-time route
  is about 3,200 to 3,500 counted lines, not 1,940.
- **A precomputed alternative**: if the word alone is enough (arm W),
  picks are made once offline and shipped as hint rows, with no route,
  pool, allowance or migration, and decision 19 untouched.
- **The test**: task 3 is the development set, so a held-out set written
  after the prompts are frozen decides; a hand list of hard negatives;
  one wrong-pick bar; right and loose reported apart, Gadi setting the
  line; a yield bar on gaps with no hint today.
- **Smaller**: no new pool (the readings' ledger, with a real hold);
  nothing written into the output, so copy can't carry an unmarked
  suggestion; consistent words (§6); suggestions only above the cut-off;
  picks may differ between readers, said; tables as modules; dollars
  throughout; judge counts derived; house rules apart from invariants.

## What there is today

- **Gaps** (plan 081, decision 12, `081:204-211`): a `GapToken` has its
  English, words and up to three nearest forms by stem
  (`translate/toEnochian.ts:144-150`); a form tile lists its rivals as
  `alternatives` (`FormOption`s, `:80-86`, `:131`). The gap tile shows
  "no form", the English, the nearest forms and any hint
  (`translator.tsx:612-636`).
- **The output box** shows the script, the Latin letters and the
  respelling (`boxes.tsx:432-469`). A gap is "…" there (`GAP_SHOWN`,
  `spoken.ts:115`; `latinLine`, `:137-150`); the script line is the same
  string in the Enochian font (`boxes.tsx:452-455`), so English there
  would be drawn as Enochian letters. Copy takes the Latin line
  (`:466`); the speaker makes a gap a pause (`spoken.ts:162`).
- **The gap hints** (plan 081, S11, `081:606-623`): SCOWL's size-35
  words and our glosses embedded once with `google/gemini-embedding-2`
  (`hints/README.md:70-76`); each word keeps its best gloss at z ≥ 7.0
  only (`:77-81`): 1,660 words, 11,316 bytes gzipped (`:155-158`), under
  a 150 KB budget (`scripts/enochian-hints/table.ts:25`), judged with
  `score` (`table.ts:405`). Shown for a one-content-word gap
  (`translator.tsx:537-558`) as "related: RNAH ‘sunrise’ suggested by
  meaning, not reviewed" (`:565-587`). The private vector cache
  (`cache.ts:1-5`) makes `build` free (`README.md:190-193`); the paid
  run's cap is `spend.ts` (`refuseOverCap`, `:41`; input prices only).
- **The AI reading**: Terra at medium (`reading/prompt.ts:98-101`),
  OpenAI only, zero retention (`:93-95`), routing checked
  (`gateway.ts:31-60`); 1 unit plus 1 per 100 words
  (`passage.ts:98-99`); a $10 a day ledger holding a worst case
  (`worstCaseMicroUsd`, `prices.ts:39-48`; `ledger.ts:19`) and a switch
  (`ledger.ts:22-38`); its sentence is shown as "the model's sentence,
  not checked" (`081:557-560`; `limitations.ts:36`). Terra costs $1 a
  million input tokens and $5 output (`prices.ts:12-21`).
- **The words**: the lookup's eight limitations
  (`translate/limitations.ts:24-33`), quoted by plan 081; the second
  says a gap is shown, the seventh that a related word is "never put
  into the translation". The page's gap bullet says the same
  (`TranslatorText.tsx:51-55`) and is indexed for search.

### Measured (2 December 2026)

By a read-only script on main (`bb66cb36`), no network: the shipped
lookup, the hints' builders (`hintWords`, `hintGlosses`, `englishOnly`),
SCOWL's extracted lists and the private cache. Stage 1 commits it as
`report`.

| Plan 077's 60 task-3 sentences | |
| --- | --- |
| Tiles | 267 forms, 73 chips, 225 gaps |
| Gaps of a grammar word (pronoun, modal, "to", "never") | 70 |
| Gaps of one content word (none spanned two) | 155 |
| … with a shortlist (top 8, z ≥ 3.0) | 151; not "watchtower", "tuesday", "oclock", "sunday" |
| … with a hint today (z ≥ 7.0) | 15 |
| Best z of the 151 | min 3.01, median 4.73, max 9.89 |
| Sentences with a shortlisted gap | 46 |

A shortlist is not a pick. By my unreviewed hand reading, many lists
hold a right word (dawn RNAH "sunrise"; stayed PAAOX "remain"; asleep
BRGDA "sleep"; pick GER "choose"), many none (dog, bread, piano, coffee,
all six "who"), and some a trap (sunset: RNAH "sunrise"; forty: ES
"fourth"; rained: SONF "reign"; sister: PASBS "daughters"). Over all
38,643 hint words, a top-8 table at z ≥ 3.0 is 1,186 KB of TSV (426 KB
gzipped); at z ≥ 3.5, 764 KB (267 KB).

## The design

### §1. Stage 1: gaps as their English, in quotes (free, ships now)

- **The Latin line and copy** show an unfilled gap as its English in
  quotes: `MICMA ‘dawn’ …`. Not quite as typed: the tokenizer's
  `english` has accents off, "’" as "'" and a contraction's expanded
  piece ("can't" shows `‘can’ ‘not’`), and the quote marks a reader typed
  around a word are dropped so it isn't quoted twice (a possessive's
  "s'" keeps its apostrophe). `latinLine` writes that word in ‘ ’ where
  it now writes `GAP_SHOWN`; `ShownEnochian`
  gains `script`, today's string with "…", for the script line, since
  English can't be drawn in Enochian letters. The respelling and the
  speaker are unchanged (a gap is a pause); the swap (`movedLatin`)
  still drops gaps.
- **The words**: the second limitation becomes "Where our data has no
  exact word, you see a gap, shown in the translation as your word in
  quotes, with the nearest forms when we have any. It never makes up
  Enochian."; the page's gap bullet gains "shown in the translation as
  your word in quotes". Plan 081's quote changes with it; the page's
  records re-key and are published by AGENTS.md's recipe.
- **The shortlist script** (`scripts/enochian-hints/shortlist.ts`, a
  `shortlist report` command); no table is written yet. For cut-offs z ≥
  3.0, 3.5, 4.0, 4.5 and 5.0 it prints, on task 3: gaps with a list,
  **gaps whose list keeps a hand-judged right candidate**, mean list
  length, and the whole table's size. The hand judgments are a committed
  file beside it (`task3-right.tsv`: each of the 151 gaps, its right
  candidates or "none"), made by Claude by hand and labelled so, Gadi
  spot-checking 20 (AGENTS.md, reference work 3). The cut-off is chosen
  where more list stops buying yield, and only gaps with a list above it
  are offered suggestions.

### §2. The shortlist

A gap of one content word (`translator.tsx:537-538`) gets its hint
word's top 8 glosses at the chosen cut-off, from the hints' glosses and
rules (`README.md:43-66`: names, notes, hub forms and both denylists
out). Grammar-word gaps get none (plan 081's decisions 9 and 10; "never"
as IP is one of plan 077's stretches). Embedding at run time was
dropped: on task 3 it reaches four more gaps, for a second paid call
and provider.

### §3. Stage 2: one paid test, bars fixed before the run

As plan 077 did: the bars are set here; a failure stops what it tests.

- **Development set**: task 3 (60 sentences). The prompts are written
  and tried on it, then frozen, their hash recorded.
- **Held-out set**, written after the freeze by a fresh agent that has
  seen neither the prompts nor the shortlists, Gadi free to edit: 40
  sentences in task 3's three kinds, and 5 passages of about 150 words
  with up to 20 gaps (for a press-time route, §5). Only this set
  decides.
- **Controls**: 30 gaps given another gap's list sharing no candidate
  (right: none); a fixed hand list of hard negatives, each a gap whose
  list holds a look-alike (sunset/RNAH, forty/ES, rained/SONF,
  sister/PASBS, phone/JUMD "call", battery/LONSA "power", kitchen/CARBAF
  "sink", four/ES; right: none or another candidate); 15 known-good and
  15 known-wrong pairs to check the judges.
- **Arms**, all Terra at low effort, routed as the reading (OpenAI only,
  zero retention, routing checked); Terra at medium only if low fails:
  - **W, the word only**: the English word and its numbered list
    (`1. RNAH ‘sunrise’`), no sentence; 50 words to a call.
  - **S, the sentence**: the sentence with its gaps numbered (`… what we
    have [2 asked] to [3 see].`), the lookup's line, each gap's list.
  - **R, restructure** (Gadi's addition): as S, and the model may also
    reorder the lookup's tiles and choose among each form tile's listed
    `alternatives` and the shortlist picks. A closed set: a script
    rejects any form not in a tile's alternatives or a gap's list, and
    any form tile with a content word left out.
  - Each answers JSON only (`{"gaps":[{"n":1,"pick":3}]}`, 0 for none;
    R adds `"order"`, tile numbers with each choice); no reasons.
- **The check** (I1): a pick outside its list is none, a reply failing
  as a whole is a failure; counted, never shown.
- **R is judged, not verified.** Plan 077 could check forms by script
  but sentences only by model judges ("task 3 alone never decides the
  build", `077:1128-1131`), and the reading shows its sentence as "not
  checked" (`081:557-560`). R's order and form choices are likewise
  judged against Dee's own word order and the grammar notes (Laycock:
  Enochian order follows English closely, `077:80-81`), apart from its
  picks.
- **Judges**: Opus 5.5 and GPT-6.1 Sol, fresh, shown the sentence, the
  gap and the pick or list, never the arm or z. A pick is right (this
  sense), loose (near, or another part of speech) or wrong (stretched,
  another sense, the topic only). R's arrangement, set beside the
  lookup's in random order, is better, the same or worse. Gadi reads 30
  picks and 20 arrangements blind.
- **Bars** (each share with its exact binomial interval):

| Bar | Line |
| --- | --- |
| Judges' check: known-good accepted, known-wrong rejected, each judge | 13 of 15 each, or no judged bar is measured |
| Forms outside the lists | 0 (by the check) |
| **Wrong picks** (either judge says wrong) | at most 10% of picks |
| Right picks; loose picks | reported apart; Gadi sets the line (Q1) |
| **Yield**: right picks on gaps with no hint today | at least 20% of those gaps (Q1) |
| Shuffled controls answered none | at least 27 of 30 |
| Hard negatives not given their trap | at least 90% |
| R: changed arrangements both judges call better, and either calls worse | better at least twice worse; worse at most 10% of changed |

- **What Gadi's blind reading decides**: it can fail an arm the judges
  pass (more than 3 of his 30 picks wrong, or the lookup's order
  preferred in more than a third of his 20), never pass one they fail.
- **Which arm wins**: S (or R) "clearly beats" W when its yield is at
  least 5 points higher on the same gaps and its wrong share no higher;
  else W, the cheaper to run and keep.
- **Cost**: W a few calls a set; S and R one a sentence or passage
  (about 50 each); the controls about 60. The judges follow from that:
  about 260 picks and 50 arrangements, each judged by two, in batches of
  20, about 30 judge calls. Terra about $1, the judges about $1: **about
  $2, capped at $5** by the script (which prints its estimate and
  refuses above it), in a ledger of its own. Gadi's approval (Q3).
- **Afterwards**, either way, the picks and the judges' splits go to
  plan 082's question on synonyms (`082:66-67`).

### §4. Stage 3, if W wins: picks made once, shipped as hint rows

- **An operator run** (Gadi's) asks W of every hint word above the
  cut-off, 50 to a call. At z ≥ 3.0 that is 37,942 words, about 2 to 4
  million input tokens and 1 million output: **about $5 to $10, capped
  at $15** by `spend.ts`'s `refuseOverCap`, extended to price output.
  Picks are cached by word, list and prompt hash, so a rerun pays only
  for what changed.
- **Judged as the hints were**: a random 200 by a fresh judge, through
  the existing `score` step (90% right or loose, at most 5% wrong), the
  sample committed beside the table.
- **Committed** as rows of the hints table (its `format` bumped), within
  its 150 KB budget, or the cut-off rises. The tile shows "suggested:
  RNAH ‘sunrise’, picked by AI from our words, not reviewed", in place
  of the "related" hint for the same word.
- **Nothing else**: no route, pool, switch, migration or allowance; the
  text never leaves the browser (decision 19 untouched); every reader
  sees the same pick.

### §5. Stage 3, if S or R clearly wins: a slim route at press time

- **`POST /api/enochian/suggest`**, same-origin, JSON `{ text }`, capped
  at the size tested (a sentence, or 150 words and 20 gaps if the
  passages passed). The server runs the lookup and the shortlists itself
  (the table imported as a module, not read from disk) and makes one
  call.
- **Paid as a reading**: one unit of the reading's allowance; the
  readings' $10 ledger, holding `worstCaseMicroUsd` for the call's
  prompt and output cap, settled to the reported cost; the readings'
  switch (off stops both), so no migration; refusals as
  `src/limits/README.md` sets them (`refusalHeaders`, `no-store`, fail
  closed). No store, so the button's line says picks may differ between
  readers.
- **Shown on the tiles only**, marked as in §4. Nothing is written into
  the output box, copy, speaker or link. R's arrangement, if built, is a
  separate line under the box, "The model's arrangement, not checked"
  (Q2), never the translation.
- **The limitations**: the sixth adds "or a request for suggestions" to
  what sends your text; a list with the button says a model (Terra)
  picks only among our words, may be wrong, is unreviewed, and that the
  text goes to OpenAI under zero retention, kept by no one, one unit a
  request.
- **An empty result** (no pick) is said, and counted in the logs, which
  hold counts and codes, never the text.

### §6. The words, kept consistent

"Related" stays the hints' word (near in meaning, free, unpicked);
"suggested" is a model's pick. Whichever stage 3 builds, the seventh
limitation, the page's gap bullet (`TranslatorText.tsx:51-55`), the
hints README and plan 081's quote change together, and the page's
records are published again.

## Invariants

- **I1. A closed set.** Every form a suggestion or arrangement shows is
  in that gap's shortlist or that tile's alternatives; a script checks
  every reply; the translator still never coins.
- **I2. The translation is the lookup's.** No pick or arrangement is
  written into the output box, copy, speaker or link; a gap stays a gap,
  shown as the reader's word in quotes.
- **I3. Marked as a machine's.** A pick says it was picked by AI from
  our words and not reviewed, its gloss whole; an arrangement says it is
  the model's, not checked.
- **I4. Decided by the held-out test.** Nothing past stage 1 is built
  unless its arm meets §3's bars on the held-out set.
- **I5. Paid within an existing ceiling.** A press-time call is held
  against the readings' $10 and the reader's allowance before it is
  made; a precomputed run is the operator's, under its script's cap.

House rules apply as on every page: 44 px targets on touch, no hover,
one rendering placed by CSS, checked at 375, 768 and 1,440 px in light
and dark; no text in logs.

## Files

- Stage 1: `spoken.ts`, `boxes.tsx`, `translator.tsx` (the `script`
  string); `limitations.ts`, `TranslatorText.tsx`, plan 081's quote;
  `scripts/enochian-hints/shortlist.ts`, `cli.mts`'s `shortlist report`,
  `task3-right.tsv`.
- Stage 2: `scripts/enochian-suggest-eval/` (sets, controls, the three
  arms' prompts, the check, judges, bars, a capped ledger), reusing plan
  077's `transport.ts` and `judge.ts` where they fit; the held-out set
  and its prompt hash committed.
- Stage 3 (W): the precompute run in `scripts/enochian-hints/`, the
  hints format and table, the tile's line, the words (§6).
- Stage 3 (S or R): `translate/suggest/` (shortlist module, prompt,
  check, `respond.ts`), the route, `Suggestions.tsx`, the tile's line,
  the arrangement line if R, the words.

## Tests

- Stage 1: a gap as ‘english’ in the Latin line and copy, "…" in the
  script line, the speaker and `movedLatin` unchanged; the report's
  counts on a fixture; `limitations.test.ts` with plan 081.
- Stage 2: the check refuses a form outside the lists, a dropped content
  word and a malformed reply; the bars' arithmetic; the cap refuses.
- Stage 3: W's rows judged and within budget (as `table.test.ts`); or
  the route's order, hold, refusals and `no-store`, no text logged, and
  the page never writing a pick into the box, copy, speaker or fragment.

## Estimate

Counted lines of TypeScript and TSX, tests included; plans, data files
and catalogs not counted.

| Stage | Estimate | Ceiling |
| --- | --- | --- |
| 1. Quoted gaps (~60); the report and its test (~110) | ~170 | 230 |
| 2. The test scripts | ~600 | 750 |
| 3, if W: precompute run, hints rows, tile, words | ~1,200 | 1,500 |
| 3, if S or R: from plan 116's built route (485) and client (406) with their tests (1,025), and the reading's `check.ts` (692) | ~3,200 to 3,500 | 3,800 |

## Stages

1. **Quoted gaps and the report** (§1): no paid call; ship, and choose
   the cut-off from the report.
2. **The test** (§3), on Gadi's approval: develop on task 3, freeze,
   write the held-out set, run, report. Stop if no arm passes.
3. **Build** §4 or §5 by the result; first a mock-up of a suggested tile
   (and R's line) at real sizes for Gadi (AGENTS.md, layout 5).
4. **Gadi's check** on the deployed site. A commit a stage, landed by
   the tiered landing.

## Stage 1 as built (2 December 2026)

Built in `1148c3bb`: a gap shows in the Latin line and the copy as the
reader's English in quotes (`NIIS ‘down’ ‘to’ ‘us’ ‘at’ ‘dawn’ OD
‘show’ ‘us’ OLPIRT ‘master’. OD PRGE`), the script line keeps "…", and
the speaker, respelling and swap are unchanged; checked in a browser.
The quoted word is the tokenizer's English (see the review's fixes
below), not quite as typed.
The second limitation and the page's gap bullet use §6's proposed
wording, pending Gadi's Q4. The shortlist script and its `report`
command are committed without a table; the hand reading
(`scripts/enochian-hints/task3-right.tsv`, every one of the 756
candidates at z ≥ 3.0, an agent's unreviewed reading of 2 December:
13 right, 102 loose, the rest wrong) is labelled as such, for Gadi to
spot-check 20. 384 counted lines, over the 230 ceiling: the report and
its test took 298 against ~110 (the page part 86 against ~60).

**After an independent review (2 December 2026)**, fixed the same day:

- **Quote marks**: a gap's word was the tokenizer's `surface`, so a
  reader's own quotes nested or clashed (`GOHUS ‘'master'’ PURGEL`,
  `‘dawn'’`). `gapWord` (`spoken.ts`) now drops a leading `'`/`‘` and a
  trailing `'`/`’`, keeping a possessive's "s'" (the gap token now
  carries the tokenizer's `possessive`) and an elision's "'neath";
  `tokens.ts` is untouched, as the reading store pins its bytes. What is
  quoted is the tokenizer's English, not quite as typed: accents off,
  "’" as "'", a contraction as its expanded piece (`OL ‘can’ IP`).
- **Screen readers** heard a quoted gap as Enochian. The Latin line is
  now built from pieces (`latinParts`), each gap followed by a hidden
  "(no form)", as the dictionary's preview marks its gaps; the copy is
  still the plain line.
- **The hand reading is checkable from the repository**: each line of
  `task3-right.tsv` now also holds the z-scores and glosses (our
  dictionary's wording) its verdict was made against, written by
  `shortlist report --write-reading` from the read-only cache; no
  verdict changed. The report says whether those columns still match.
- **Grammar words**: 28 of the 155 one-word gaps were grammar words that
  `isContent` passes (who ×6, so, when ×3 each, and others); the report
  now counts them apart (`FUNCTION_WORDS`), since §2 gives a grammar
  word no shortlist. None had a right candidate; 18 had a loose one.
- Tests for a gap at the start, consecutive gaps, a reordered possessive
  gap, a gap before "?" or "!", and the Latin and script lines having
  the same number of words.

**What the report found changes stage 2's case.** Of the 127 content-word
gaps (155 one-word gaps less 28 grammar words), 123 have a list, and
only **12 keep a right candidate**, at every cut-off from 3.0 to 4.0 (10
at 5.0):

| z ≥ | Gaps with a list | Right kept | Right or loose kept | Mean length | Table words | Table JSON (gzipped) |
| --- | --- | --- | --- | --- | --- | --- |
| 3.0 | 123 | 12 | 57 | 6.03 | 37,941 | 1,315 KB (439 KB) |
| 3.5 | 116 | 12 | 48 | 3.74 | 33,122 | 895 KB (282 KB) |
| 4.0 | 95 | 12 | 46 | 2.60 | 25,050 | 588 KB (178 KB) |
| 4.5 | 70 | 11 | 38 | 1.97 | 17,271 | 380 KB (112 KB) |
| 5.0 | 48 | 10 | 33 | 1.98 | 11,359 | 245 KB (73 KB) |

(Before grammar words were counted apart: 151 with a list at 3.0, 12
right, 75 right or loose.) So even a perfect pick gives a right word
for about 9% of content-word gaps, under the proposed 20% bar (§3), and
the rest of any gain is loose words (another part of speech or a near
sense). Whether stage 2 is still worth running, and on what bar, is
Gadi's (Q5).

## Questions for Gadi

- **Q1. The lines** you set: the share of picks that must be right (or
  right or loose), and the 20% yield on unhinted gaps.
- **Q2. R's display**, if it wins: a separate line under the box marked
  "The model's arrangement, not checked", or only in the tiles' notes?
- **Q3. Stage 2's spend**: about $2 under a $5 cap, run by the agent
  with the gateway key alone; and the held-out set written by a fresh
  agent, for you to edit.
- **Q4. Stage 1's words** for the second limitation and the page.
- **Q5. Stage 2 at all**: with 12 of 123 content-word gaps holding a right candidate
  (stage 1's report), run the test with right-or-loose as the yield
  measure (a loose word marked as such on the tile), or stop here with
  the quoted gaps and the free hints?
  *Answered 2 December 2026:* stop here. Q1 to Q3 lapse with stage 2;
  Q4's wording stands as built until Gadi amends it.

**If this is taken up again**: the report (`pnpm enochian:hints
shortlist report`) and the hand reading (`task3-right.tsv`) are the
starting point; a better source of candidates than the hints' gloss
vectors (more right words in the lists) would have to come first,
since no pick can be better than its list.

## Kept for later

**A per-tile "Use"** (the first draft's recommendation): a reader could
take a suggestion into the output box, speaker and copy with "Use" and
"Undo", in the page's state only, never in the link, the box marking
taken words with a dotted underline and "Includes 2 suggested words you
chose". Dropped with the review: plain-text copy can't carry the mark,
and the translation would stop being the lookup's. Its own pool
(`SUGGEST_POOL`, 500 presses a day) went with it.

## Not in this plan

- Shortlists for words outside SCOWL's lists, grammar-word gaps or gaps
  of several words; embedding at run time.
- A model writing, coining or joining forms (option A); suggestions in
  Enochian into English, which the AI reading covers.
- A Hebrew edition of the translator's labels.

# The translator's speaker — 1 December 2026

Status: **approach decided** (2 December 2026): one render of the whole
phrase, a phoneme tag a word (the listening spike's version B, below).
The choices and design further down are still the joined-clips draft
and are to be rewritten for the whole render, then reviewed; the joined
design stays as the record of the other way, in case both are offered.
Follows [plan 113](113-enochian-pronunciation-audio.md)
(a dictionary word's reading in a synthetic voice, on main), which
deferred this feature to a plan of its own, and
[plan 081](081-enochian-translator.md) (the translator).

## Decided with Gadi (2 December 2026)

**The speaker renders the whole phrase in one call, a phoneme tag a
word** (version B of the listening spike). Gadi, having heard all four
versions: "B sounds best. But keep some notes around in case we ever
want to offer both (since it's so cost effective)." So the joined
clips (choice 1 and its caps and caching, sections 1, 3 and 4) are not
built now, and stay written down as a possible second, cheaper mode:
the clips already exist for every headword, cost nothing once stored,
and need no new route or store.

### The listening spike (2 December 2026)

Five sentences, each voiced four ways by George (ElevenLabs Flash v2
through the AI Gateway, `mp3_44100_64`), in GD · Regardie, the readings
from the live engine (`pronounce`) and each tag as the live adapter
writes it (`voiceInput`: `ɡ` for `g`, Dee's points dropped, `x` as the
tag's text). Three were English put through the shipped lookup
(`createTranslator(buildKeysTable(), dictionary).toEnochian`), voiced as
the forms it gave; two were Enochian as a reader would type it, the
openings of Key 2 (ADGT UPAAH ZONG OM FAAIP SALD) and Key 3 (MICMA GOHO
PIAD ZIR COMSELH AZIEN BIAB OS LONDOH). FETHARZI, which the lookup gave
for "visit us", is not a headword, and was voiced (answer B below).

| Version | What was sent | "I reign over you, says the God of justice" (6 words) |
| --- | --- | --- |
| A. Joined, 250 ms (this draft's choice 1) | each word alone, joined by ffmpeg with 250 ms of silence | 6.1 s |
| A′. Joined, 80 ms | the same clips, 80 ms apart | 5.3 s |
| **B. One render, a tag a word** (chosen) | the words' tags in one call, separated by spaces | 3.1 s |
| C. One render, one tag | the sentence's IPA, words separated by spaces, in a single tag | 3.5 s |

The one-call versions ran 30 to 50% shorter than A on every sentence
(Key 3's opening: 8.8 s joined, 5.2 s as B), and are heard as connected
speech, where A and A′ are a list of words. Gadi preferred B to C by
ear. The spike was 35 calls, 3,122 characters, about $0.125 by
plan 113's $0.00004 a character. B's input is the per-word tags summed,
about 49 characters a word: $0.006 for three words, $0.012 for six,
$0.019 for nine, and about $0.52 for all 60 of plan 077's task-3
sentences (13,084 characters, "Measured" below).

The scripts, the sentences, every clip and the listening page are kept
outside the repository, in
`~/.cache/magickli-pronunciation-spike/work/listen-116/` (`words.mts`
builds the sentences with no paid call; `render.mjs` prints its estimate
and renders only with `--go`, refusing over $0.30; `join.mjs` joins the
clips and writes the page). Not checked: the other three styles, and
whether George keeps each word's reading when the words run together
(plan 113's S1), beyond Gadi's ear on these five.

### Gadi's answers (1 December 2026)

He read the speaker as **one render of the whole phrase**, in one go,
"using our cloud services", up to a sensible limit. This draft
recommended the opposite (choice 1: the stored per-word clips joined in
the browser), which the spike above settled in his favour. His answers,
as he gave them:

- **A.** Option 2, counted against the reader's allowance, unless the
  reader asks for a single dictionary word, which the existing say route
  serves free as now.
- **B.** Allow the words that aren't headwords. He asked whether the
  whole sentence's IPA goes to the voice in one tag; under a whole
  render it does, and B needs no route change.
- **C.** All four styles, with good UX: the button plays GD · Regardie
  straight away, and the others are a choice beside it.
- **D.** The limitation's new sentence: yes.
- **E.** Agreed (200 words played; the per-press cap belongs to the
  joined approach).
- **F.** Enochian only; no English, or later other languages, read
  aloud. Both directions speak Enochian: the tiles in English into
  Enochian, the reader's own Enochian in Enochian into English.

What the whole render brings that the joined draft did not need, for the
rewrite: a POST route (the reader's text leaves the browser), whether
and how long its audio is stored (with a purge and a ceiling, like the
readings' $10 in `reading/ledger.ts`), the count against the allowance
(answer A), the length cap, and the limitation's new sentence (D).

## Why

Gadi, 30 November 2026, in plan 113's "Not in this plan": a speaker on the
Enochian translator, "to voice a translation the way Google Translate's
speaker does". Plan 113 left three questions for this plan: whose
allowance it draws on, a length cap, and whether it is built from the
per-word clips or rendered whole. It also named the obstacle: a
translation is the reader's text, so a render of it breaks plan 113's I1
(the say route renders only a dictionary headword's own IPA).

His rule (15 November 2026, restated 1 December for this feature): any AI
Gateway call a reader triggers counts against that reader's daily chat
allowance when signed in, or the shared anonymous pool's, not a budget of
its own. Readings count 1 + 1 per 100 words (plan 081, "Decided with
Gadi", 15 November). The exceptions so far are site search and plan 113's
clips, because one short call then serves everyone.

## What there is today

- **The say route** (`src/app/api/enochian/say/[voice]/[style]/[word]/[key]/route.ts`)
  answers a known voice, style and dictionary headword with a 64-hex key,
  or 404, before any storage or database call (`route.ts:75-81`). It
  serves a stored clip by its key, uncounted (`:84-88`). Otherwise, from
  the site's own pages only (`:94`), it checks the key against the
  engine's reading (`:97-99`), reserves `SAY_CLIENT` and `SAY_POOL`
  together (`:101-113`), renders once and stores the clip (`:116-127`).
  Every answer but a clip is `no-store`.
- **The limits**: `SAY_POOL`, 2,000 renders a day for the site
  (`src/limits/policies.ts:124-128`), and `SAY_CLIENT`, 100 a client,
  signed in or not (`:131-136`). The README gives the reason and the cost:
  a render is at most about $0.0028, at $0.00004 a character of the
  phoneme tag, measured 30 November (`src/limits/README.md:63-73`).
- **One voice is live**: George, ElevenLabs through the AI Gateway, MP3 at
  64 kbps (`src/app/enochian/pronunciation/voice/voices.ts:34-46`). Andrew
  waits for the owner's Azure key (`:28-33`). A voice is sent
  `<phoneme alphabet="ipa" ph="…">x</phoneme>` (`voices.ts:60-63`). A
  clip's key and URL are `voice/key.ts:12-26`.
- **The dictionary's speaker** (`src/app/enochian/dictionary/Speaker.tsx`)
  shares one `<audio>` element across speakers (`:11-16`), calls `play()`
  in the tap so iOS lets it sound later (`:66-71`), fetches the clip rather
  than pointing the player at the URL, to read a refusal (`:74-78`), and
  turns 429, 404 and 403 into plain messages (`:102-115`). Its line says
  what it is: "A synthetic voice, {voice}, reading the IPA" (`:128`, plan
  113's I4). Its targets are 24 px with a mouse and 44 px on touch
  (`Pronunciation.tsx:94-101`).
- **The translator** (`src/app/enochian/translate/translator.tsx`) reads up
  to 500 words (`tokens.ts:328`) in the browser; the text lives in the
  fragment and never reaches the server (`fragment.ts:6-11`, plan 081
  decision 19). English into Enochian gives tiles: a form (`FormOption`:
  the shown spelling and its dictionary keys, `toEnochian.ts:80-86`), a
  chip for a word a grammar note leaves out, or a gap with no form
  (`:132-147`). Enochian into English gives each input word's readings, the
  first one the line uses (`toEnglish.ts:27-43, 68-79`). Each direction is
  a section with its own heading (`translator.tsx:753-785, 789-816`).
- **The translator shows no pronunciation.** Its opened entry is `Entry`
  without `say` (`translator.tsx:894-917`), which shows only Schueler's
  "Said" line (`dictionary/Entry.tsx:191-205`). So the translator has no
  style picker; the dictionary's default style is GD · Regardie
  (`dictionary/entryHref.ts:11`).
- **The lookup's sixth limitation** says "Only an AI reading sends it, when
  you ask for one" (`translate/limitations.ts:30`), quoted word for word in
  plan 081 under `limitations.test.ts`.

### Measured (1 December 2026)

By a read-only script running the shipped lookup and engine on main
(`createTranslator(buildKeysTable(), dictionary)`, `pronounce`,
`voiceInput`), on plan 077's 60 task-3 sentences (620 English words) and
on Dee's 19 Keys. No paid call.

| | 60 sentences, English → Enochian | 19 Keys, Enochian → English |
| --- | --- | --- |
| Enochian words | 267 forms (4.5 a sentence), with 225 gaps and 73 chips | 1,059 words read |
| Of them, spelled exactly as a headword | 248 (93%); 19 more have an entry under another spelling; 2 aren't one word of A–Z | 924 (87%) |
| Distinct headwords | 133 | 537 of the Keys' 665 distinct words |
| Per-word phoneme tags, summed (GD · Regardie) | 13,084 characters (~49 a word) | — |
| One tag for the whole IPA, a sentence | median 81 characters, at most 128 | Key 1: 859; Key 19 (163 words) is the longest |

The dictionary has 1,917 headwords; 21 aren't one word of A–Z (no
reading), and 4 have lower-case letters (`fatesged`, `lutudah`, `OBZa`,
`onphe`), so a word is matched through a token's `entries`, not by its
shown, upper-cased spelling. The count of 248 matched exact spellings;
matching through `entries` can only add to it.

**Edge silence**, measured on the spike's George clips with ffmpeg's
`silencedetect` (-45 dB, 30 ms; 14 clips in
`~/.cache/magickli-pronunciation-spike/work/spike/audio/`, outside the
repository): 0 to 50 ms before the word, 40 to 150 ms after it (about
80 ms typical). Those clips are 128 kbps from the spike's settings, not
the live 64 kbps ones; the stored clips themselves are unmeasured (they
are in the production bucket). The pauses below are set with that
margin in mind and are one constant each, to be tuned at the listening
check.

## The choices

### 1. Built from the per-word clips, joined in the browser

**Recommended: join the stored headword clips in the browser.** The
speaker fetches each distinct headword's clip from the existing say route
and plays them in order, with pauses. No route, provider call, storage or
limit is added; the say route gains one request header (choice 3).

| | Joined clips (recommended) | One render of the whole IPA |
| --- | --- | --- |
| New server code | a header on the say route | a POST route, the text in its body |
| Cost of a first play | at most $0.0028 for each word nobody has played in that style and voice, then nothing for anyone, ever | ~$0.0032 for a median sentence, ~$0.034 for Key 1, about $0.07 for Key 19, for every distinct text |
| Whose allowance | choice 2 | the chat allowance, 1 + 1 per 100 words |
| Storage | the existing clips | new: audio derived from the reader's text, with retention, a purge, and the readings' $10 ceiling or one like it (`reading/ledger.ts:19`) |
| What leaves the browser | the distinct headwords, alphabetically (choice 4) | the whole Enochian text, in order |
| Words that aren't headwords | not spoken (7% of forms, 13% of Key words) | spoken, which is exactly what plan 113's I1 forbids |
| Prosody | a list: each word in its citation form, with pauses | perhaps joined; **unverified**: S1 (does George honour one word's phoneme tag in every style?) is still deferred, and a tag holding a whole phrase has never been tried in the live adapter |
| Latency | stored clips from the CDN, all fetched before the first word; new words ~1 s a render, four at a time | one render, ~1–3 s, and nothing stored for the next reader |

The whole render's one real advantage, connected speech, is the one thing
nobody has heard work, and it costs a route, a store, a purge, a ceiling
and a new limitation. The joined speaker costs a component. If a
listening test later shows the list of words is unbearable, the whole
render can be a later plan with S1's evidence in hand.

**How the browser joins them: one rendered file, not a clip at a time.**
Playing clip after clip on `ended`, with a `setTimeout` for each pause,
breaks where it matters: a background tab's timers are throttled, a
locked iPhone stops running them, and changing an element's `src` fires
`emptied` and `pause`, which `Speaker.tsx:87-95`'s listeners read as the
end. A live `AudioContext` scheduling buffers avoids the timers but is
suspended by iOS when the screen locks. So the speaker decodes the
fetched clips in an `OfflineAudioContext` (mono, 24 kHz), places each at
its time with the silence between them, renders the whole run once,
writes it as a WAV `Blob` (about 25 lines) and plays that one file on
the shared, tap-unlocked `<audio>` element. No timers, one `src` a run,
it keeps playing in a background tab or on a locked phone as any audio
file does, and Stop is `pause()`. The cost is memory: 200 words of about
1.2 s with their pauses is about 4 minutes, 11 MB of 16-bit PCM at
24 kHz, freed when the next run replaces it. Listeners are attached to
the run's own token, as `Speaker.tsx`'s `turn` is, so an event from a
replaced run is ignored.

The server does not join: it would receive the word list in order and
gain nothing the browser lacks.

### 2. Whose allowance: two options, for Gadi

Every provider call the speaker can cause is a plan 113 render of one
headword's reading, by the same route, kept for every reader after. A
stored clip costs no call and counts nothing. **The worst case, either
way:**

- one client: at most 100 new renders a day (`SAY_CLIENT`), about $0.28;
- the site: at most 2,000 a day (`SAY_POOL`), about $5.70;
- **in the translator's one style and voice, the renders are bounded by
  the vocabulary**: at most 1,917 headwords, ever (about $5.40 at the
  worst-case $0.0028, about $3.80 at the average $0.002), until a change
  to the rules or the adapter re-keys clips. The translator adds no new
  ceiling and no new surface for abuse (anyone can already ask the say
  route for every headword); it only uses the vocabulary up sooner.

**Option 1: weight 0.** The translator's plays draw nothing from the chat
allowance, signed in or not; each fresh render takes 1 of `SAY_CLIENT`
and 1 of `SAY_POOL`, reserved together before it starts
(`route.ts:101-113`), as AGENTS.md's "Daily limits on paid work" asks.
Cost: nothing to build. It makes the translator a third exception to his
rule, on the grounds of plan 113's decision E (one short call, then free
for everyone).

**Option 2: counted, as bookkeeping.** The translator's speaker sends a
header, `X-Say-For: translation` (a header, not a query parameter, so
the URL and the CDN's copy stay the dictionary's). On a storage miss with
that header, the route also counts the render against the chat allowance,
at **1 unit per 25 new renders**: a `SAY_TRANSLATION_CLIENT` counter
(per signed-in reader or per client) is reserved together with `SAY_*`,
and when its count is 1 more than a multiple of 25 the route also
reserves 1 chat unit, from `CHAT_USER` when signed in or `CHAT_CLIENT`
and `ANONYMOUS_POOL` when not (`app/chat/usage.ts:24-47`), refusing with
the chat allowance's 429 when there is none. Whole units only, because
`reserveTogether` takes whole units (`limits/counters.ts:141-144`); 1
unit a render would be too harsh, since `CHAT_CLIENT` is 20 a day and one
Key can need 50 new words. It needs a session lookup on a miss, about 60
route lines, tests, a README row and about 5 client lines. Said plainly:
**it is bookkeeping, not a limit.** The header can be forged or left out,
the dictionary's plays of the same clips aren't counted, and `SAY_*`
stays the real bound on cost.

**Which I'd pick: option 1**, because option 2 adds a counter and a
session lookup that bound nothing the `SAY_*` limits don't already bound,
and the money at stake is the vocabulary's one-off ~$5. But the rule is
his and was restated for this feature, so if he wants every
reader-triggered Gateway call visible in the reader's allowance, option 2
is the honest way to do it (question A).

**When renders are refused.** The say route checks storage before it
reserves (`route.ts:84-88` before `:101`), so a 429 only refuses words no
one has played yet. The speaker plays every clip it got, leaves a pause
for each word it couldn't get, and says: "{n} words weren't heard: too
many new words today. Try again after midnight UTC." (Under option 2, a
refusal of the chat allowance says the reader's allowance is used up, as
the AI reading's message does.)

### 3. Caps: 200 words played, 30 new renders a press

- **Played: the first 200 headwords of the result.** Every Key fits whole
  (Key 19, the longest, is 163 words), so a reader hearing a Call is never
  cut. Past it, the line says "Reads the first 200 words." The lookup's
  own cap (500 words) is unchanged.
- **New renders: at most 30 a press.** One press could otherwise use up
  an address's 100 (which readers behind one address, a phone network's
  shared address or an office, share), and about 20 presses the site's
  2,000. The speaker first asks for every word with a header
  `X-Say-Only: stored`, on which the route answers a miss with 204
  `no-store` instead of rendering (about 5 route lines; a stored clip is
  served as now, so the CDN's copy is the same). Then it asks for at most
  30 of the misses to be rendered, four at a time. Words past the 30 are
  silent with a pause, and the line says "{n} words haven't been voiced
  yet. Press again to hear more." Each press voices up to 30 more, and
  every word voiced is then stored for everyone.
- **The limits README's row for the clips** (`src/limits/README.md:69-70`,
  "100 is far more new words than a reader plays in a day") gains: "The
  translator's speaker (plan 116) renders at most 30 new words a press, so
  one press can't use up an address's 100, which readers sharing an
  address share."

### 4. Caching and privacy: no new store; the words, not their order

- **Nothing new is stored on the server.** The clips are plan 113's, keyed
  by IPA and voice (`key.ts:12-26`), stored once and served to anyone. No
  rendered translation exists to store or share, so there is no
  retention, purge or key to design.
- **In the page, a map from clip key to `Blob`** lives as long as the page.
  Stop pauses playback only; fetches already started finish into the map,
  so pressing again pays for nothing twice and starts at once. A clip
  is about 8 KB, so a long session's map is a few MB at most.
- **What reaches the server.** The speaker asks for the distinct
  headwords' clips in alphabetical order, at most four at a time, with
  `referrerPolicy: "origin"`, by the same URL the dictionary's speaker
  uses (`clipPath`), so the browser's and the CDN's copies are shared.
  Each request carries one headword: never the English, the order, the
  gaps or the fragment. But the requests come from one address within
  seconds, and **our host's logs record each request's path, CDN hits
  included**, so the logs can show which Enochian words a translation had.
  In Enochian into English those are the reader's own typed words. The
  limitation below says so.
- **No-store** stays the route's: every answer but a clip is `no-store`
  (`route.ts:33-37`), the new 204 included.
- **Logs.** The route logs errors without the word (`route.ts:90, 124,
  129`); the speaker logs nothing.
- **The sixth limitation is reworded** (question D): "The lookup runs in
  your browser, and your text stays in the page's address after the #
  sign, which isn't sent anywhere. Only an AI reading sends it, when you
  ask for one. Hearing a translation asks our server for each of its
  Enochian words, once each and in alphabetical order, so our host's logs
  can show which words, though not their order or your English." Plan
  081 quotes the list word for word, so its quote changes in the same
  commit.

### 5. What is spoken

- **The Enochian side, whichever it is.** English into Enochian: each
  form tile, in the tiles' order. Enochian into English: each input
  word's first reading's words, so a reader who types a Key hears it in
  the dictionary's forms. Recommended for both (question F), since one
  pure function serves them; plan three (the Keys read aloud, words lit)
  will do the Keys page itself.
- **Only headwords are spoken** (plan 113's I1, and plan 114's rule that a
  word with no headword has no speaker). A word is resolved through its
  token's `entries`: the dictionary key that spells the shown word,
  letters compared without case (so `fatesged` is found), with a reading
  from `pronounce` as the route requires (`route.ts:97-99`). A form whose
  only entry is spelled differently (19 of 267 forms, such as a Casaubon
  spelling of an entry), a form that isn't one word of A–Z and a word
  not found are not spoken: each leaves a pause, and the line says "{n}
  words have no sound: they aren't dictionary headwords." Speaking an
  entry's headword for a different spelling would voice a word the tile
  doesn't show. Widening the route to the Keys' own spellings (a closed
  set of 665) is a limits change, Gadi's (question B).
- **Pauses.** 250 ms of added silence between words (with the clips' own
  edges, about 300 to 350 ms in all); 700 ms for a gap or a word not
  heard, so the rhythm keeps the sentence's places. Chips (an article or
  "of" that a note leaves out) are silent and take no pause. Both are
  constants, tuned at the listening check.
- **The style: GD · Regardie** (`DEFAULT_SAY`), the dictionary's default,
  since the translator has no picker. Its line names it. The
  dictionary's four chips (`Pronunciation.tsx:44-63, 293-307`) could be
  added for about 20 lines; recommended not now (question C).
- **The voice**: `VOICES[0]`, George; the voice chips appear, as in
  `Speaker.tsx:131-143`, only once a second voice is live.
- **Labelled as a machine's** (plan 113's I4): "A synthetic voice, George,
  reading each word by the Golden Dawn rules, as Regardie reads them, one
  word at a time."

### 6. The interface

- **Where.** In each result section's heading row: beside "Enochian" over
  the tiles (English into Enochian), and beside the heading of the
  Enochian-into-English section, which reads the input. One section shows
  for most texts; a short ambiguous one shows both, and the shared player
  means starting one stops the other. The entry pane on the wide screen
  is untouched; the button sits in the main column, rendered once and
  placed by CSS.
- **One toggle button each**, an `IconButton` with `VolumeUp`, then
  `Stop`: 44 px under `pointer: coarse`, 24 px with a mouse, as
  `.say-speaker` has it. Distinct names, since both may show: "Hear the
  Enochian translation" (English into Enochian) and "Hear your Enochian"
  (Enochian into English), then "Stop". Nothing needs a hover.
- **States.** Idle; loading, with progress in the line ("Getting 12 of 40
  words"; 30 new renders at four at a time take about 8 s, and 100 would
  have taken about 25 s), the button a Stop; playing (Stop); afterwards
  idle again, with the line saying what wasn't heard and why; failed
  (nothing could be played), with the message. Messages go in a
  `role="status"` region keyed per run, as `Speaker.tsx:145-148` does; the
  progress is updated there at most once a second. No button when the
  result has no headword to speak, or without Web Crypto or
  `OfflineAudioContext`, as the dictionary's speaker hides without Web
  Crypto.
- **Failures, word by word.** A 429 or 403: that word and every later new
  one unheard, no more renders asked for this press, the stored ones
  played. A 503 or a network error: that word unheard (a render it caused
  stays counted, as the route keeps it), the run goes on. A 404 on a word
  (the page's rules are older than the server's): that word unheard and
  the line adds "Reload the page to hear every word"; the run goes on.
  Only when no clip at all came back does the run fail. A clip that won't
  decode is a word unheard.
- **Stop** pauses the player; fetches already started finish into the
  page's map (choice 4). Changing the text, the direction or leaving the
  page stops it the same way.
- **Phones first.** The heading row wraps; the line wraps under the
  heading at 320 px; nothing scrolls sideways.
- **Words.** The button names, line and messages go through Lingui (`t()`
  with `/*i18n*/`, as `Speaker.tsx` does, so site search doesn't index
  them), reusing the dictionary speaker's messages where they are the
  same, with Hebrew in `src/locales/he/messages.po`. The translator's other
  labels are English-only in `labels.ts`, and the page has no Hebrew
  edition; the speaker follows the dictionary's speaker, whose code it
  shares.

## Invariants

- **I1. Every sound is a plan 113 clip.** The speaker adds no provider
  call and no storage; it plays only what the say route serves for a
  dictionary headword, so plan 113's I1 to I3 hold unchanged.
- **I2. Only the words leave the browser, and the reader is told.**
  Requests carry one headword each, each word once, in alphabetical order,
  with only the origin as referrer: never the English, the order or the
  fragment. The limitations say the host's logs can show which words.
- **I3. Paid work is counted before it starts**: a fresh render takes 1
  of `SAY_CLIENT` and `SAY_POOL` (and, under option 2, its share of the
  chat allowance) before the call; a stored clip counts nothing; one
  press asks for at most 30 renders.
- **I4. It says what it is and what it left out**: a synthetic voice
  (named), the style, one word at a time, and how many words weren't
  heard and why.
- **I5. The house rules**: 44 px on touch, no hover, Lingui with Hebrew,
  one rendering placed by CSS, checked at 375, 768 and 1,440 px in light
  and dark; Safari stated as unchecked on a device.

## Design

- **`translate/spoken.ts`** (pure, ~70 lines): `spokenWords(translation,
  cap)` gives the run, in order, as `{ key } | { pause: "short" |
  "long" }`, the distinct headwords to fetch (sorted), and the counts
  unspoken and cut. A word is a headword through its token's `entries`
  (choice 5).
- **`dictionary/clips.ts`** (~50 lines, partly moved out of
  `Speaker.tsx`): the shared player, the in-tap unlock, the page's
  key-to-`Blob` map, and `fetchClip(voice, style, word, { storedOnly,
  signal })` giving a `Blob`, "missing" (the 204) or the route's status.
  `Speaker.tsx` keeps its behaviour and its tests.
- **`translate/joinClips.ts`** (~50 lines): decode in an
  `OfflineAudioContext`, place with the silences, render, write a WAV.
- **`translate/TranslationSpeaker.tsx`** (~160 lines): the button, the two
  passes (stored, then at most 30 renders, four at a time), progress, the
  run on the shared player, stop, the line and messages.
- **The say route** (~5 lines): `X-Say-Only: stored` answers a miss with
  204 `no-store`. Option 2 adds its counting (~60 lines).
- **`translator.tsx`** (~15 lines): the speaker in both result sections'
  headings, given the section's result.
- **`limitations.ts`** and plan 081's quote: the sixth item reworded.
  **`src/limits/README.md`**: the clips row's new sentence (and, under
  option 2, the new counter's row).

## Tests

- `spoken.test.ts`: both directions; gaps and unspoken words give long
  pauses, chips none; a Casaubon spelling whose entry is spelled
  otherwise is unspoken; a lower-case key (`fatesged`) is found through
  `entries`; the 200 cap counts headwords and reports the cut; the fetch
  list is distinct and sorted.
- `joinClips.test.ts`, with a stubbed `OfflineAudioContext`: buffers start
  at the expected times; the WAV header is right.
- `translationSpeaker.interaction.test.tsx`, with `fetch`, `Audio` and the
  join stubbed:
  - every request's URL equals the dictionary speaker's `clipPath` for
    that word (shared browser and CDN copies), in sorted order, at most
    four in flight, and none contains the English or the fragment;
  - the first pass sends `X-Say-Only: stored`; at most 30 renders follow,
    and the line reports the rest;
  - a 429 on some words plays the rest and reports the count; on all,
    says so and stops; a 503 and a network error leave one word unheard
    and the run goes on; a 404 on one word leaves it unheard, adds the
    reload hint and goes on;
  - Stop pauses; a second press uses the map and asks for nothing again;
  - unmounting and changing the text stop it; an event from a replaced
    run is ignored;
  - no button without `crypto.subtle`, without `OfflineAudioContext`, or
    without a headword; the two buttons have different names.
- The say route's test: `X-Say-Only: stored` gives 204 `no-store` on a
  miss with no reservation and no render, and the clip on a hit. Under
  option 2: the header counts 1 chat unit per 25 renders, a refusal is
  the chat 429, and a request without it counts none.
- `limitations.test.ts` passes with plan 081's quote updated;
  `policies.test.ts` with any new row.
- `Speaker`'s existing tests pass after the move to `clips.ts`.

## Estimate

| Part | Counted lines |
| --- | --- |
| `spoken.ts` | ~70 |
| `clips.ts`, net of what leaves `Speaker.tsx` | ~30 |
| `joinClips.ts` | ~50 |
| `TranslationSpeaker.tsx` | ~160 |
| The say route's stored-only answer | ~5 |
| `translator.tsx`, `limitations.ts` | ~20 |
| Tests | ~320 |
| **Total, option 1** | **~655** |
| Option 2: route counting, client header, tests | +~100 |
| **Total, option 2** | **~755** |

**Ceiling: 800 counted lines** of TypeScript and TSX under option 1, 900
under option 2, tests included; translations and plans not counted.

## Stages

1. **`spoken.ts`, `clips.ts` and `joinClips.ts`**, with their tests, and
   the route's stored-only answer; the dictionary's speaker unchanged to
   the reader.
2. **The speaker in the translator**, the reworded limitation, the
   README sentence, Lingui and Hebrew (and option 2's counting, if
   chosen). The browser check at 375, 768 and 1,440 px, light and dark,
   on a dev server, with the say route's requests answered by the
   browser's request interception (the headless Chromium's CDP `Fetch`)
   with short tones made by ffmpeg outside the repository, since a
   localhost page can't read production's clips (no CORS) and a dev server
   must not write to the production bucket. A run with no interception
   checks the failed state (503, as plan 113's check found).
3. **A listening check (Gadi)**: three of the 60 sentences and Key 1 on
   the deployed site, tuning the two pause constants. The renders it
   causes are the ones any reader's first play would: about $0.30 for
   every headword of the 60 sentences, about $1.10 for all of the Keys'.

One branch, a commit for each, landed by the tiered landing.

## Review (1 December 2026, Opus 5.5 high, independent)

An independent review of the first draft. Taken in full:

- **The allowance** was framed as a recommendation against Gadi's
  restated rule. Now two options are put to him plainly, with the worst
  case: $0.28 a client, $5.70 the site a day, and the translator's renders
  bounded by its 1,917-headword vocabulary (about $5.40, ever, until
  clips are re-keyed). Option 2 counts 1 chat unit per 25 renders through
  a header, and is called bookkeeping (choice 2).
- **Privacy** overclaimed ("but not your text"): sorted fetches from one
  address still show the translation's words, the reader's own in
  Enochian into English, and the host logs paths, CDN hits included. The
  limitation's new sentence and I2 now say so (choice 4).
- **A press could use up an address's 100 renders**: at most 30 new
  renders a press, through a stored-only first pass; the README's row
  gains a sentence (choice 3).
- **Stop then press again** paid twice: fetches finish into a page-long
  map (choice 4).
- **Failures**: 503, network errors and a 404 on one word are now per
  word, and the run goes on; the clip-after-clip player with timers and
  `Speaker.tsx`'s listeners is replaced by one file rendered offline,
  which keeps playing in a background tab or on a locked phone (choice 1).
- **Smaller**: references corrected (`key.ts:12-26`, `route.ts:97-99`,
  `Pronunciation.tsx:94-101`); words resolved through `entries` (four
  lower-case keys); the stage 2 check no longer fetches production clips
  from localhost; the clips' edge silence measured on the spike's clips
  (the stored ones unmeasured); progress shown; distinct names for the two
  buttons; tests for shared URLs, 503, four at a time, and stopping on
  unmount and on a text change; the estimate and ceiling raised.

## Open questions for Gadi

A. **The allowance.** Option 1, weight 0: renders stay on `SAY_CLIENT`
   and `SAY_POOL`, bounded at $0.28 a client and $5.70 the site a day, and
   at about $5.40 for the whole vocabulary, ever. Or option 2: the
   translator's renders also count 1 chat unit per 25, through a header
   that can be forged or left out (~100 more lines). I'd pick option 1;
   it is your rule.
B. **Words that aren't headwords** (7% of forms in the sentences, 13% of
   the Keys' words): silent with a pause (recommended), or widen the say
   route to the Keys' own 665 spellings, a limits change?
C. **The style**: GD · Regardie only (recommended), or the dictionary's
   four chips beside the speaker?
D. **The sixth limitation's new sentence** (choice 4), whose list you
   confirmed on 13 November.
E. **The caps**: 200 words played (every Key whole), and 30 new renders a
   press.
F. **Directions**: both (recommended), or English into Enochian only,
   leaving typed Enochian to plan three?

## Not in this plan

- Rendering a translation whole, with connected speech: a later plan, if
  the listening check calls for it, after S1 shows what George does with
  a phrase's phoneme tag; it would draw on the chat allowance at 1 + 1 per
  100 words.
- Lighting each tile as its word is said (plan three does this for the
  Keys).
- A pronunciation block in the translator's opened entry (`Entry` with
  `say`), which would give it the dictionary's speaker per word.
- Pre-rendering the translator's vocabulary (the Keys' 537 headwords, about
  $1.10 a style for George): plan 113's decision 2, later.
- English read aloud.

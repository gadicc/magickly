# The translator's speaker — 1 December 2026

Status: **built** (2 December 2026); stage 3, Gadi's listening check on
the deployed site, is left. The approach was
decided by a listening spike: one render of the whole phrase, a phoneme
tag a word (version B, below). Gadi took every recommendation of Q1 to
Q6 (below), and stage 0 is done (§6). The joined clips of the first
draft are kept, condensed, under "Kept for later".
Follows [plan 113](113-enochian-pronunciation-audio.md)
(a dictionary word's reading in a synthetic voice, on main), which
deferred this feature to a plan of its own, and
[plan 081](081-enochian-translator.md) (the translator).

## Decided with Gadi (2 December 2026)

**The speaker renders the whole phrase in one call, a phoneme tag a
word** (version B of the listening spike). Gadi, having heard all four
versions: "B sounds best. But keep some notes around in case we ever
want to offer both (since it's so cost effective)." So the joined
clips of the first draft are not built now, and stay written down
("Kept for later", below) as a possible second, cheaper mode:
the clips already exist for every headword, cost nothing once stored,
and need no new route or store.

### Gadi's answers to Q1–Q6 (2 December 2026)

"Yes, go ahead with all. Re 6, if it's not ZDR we can just say so, we'll
still offer it." (His "6" is the retention question, the sixth item of
the summary he was sent, Q5 here.) So: the rate is one unit plus one per
25 words (Q1); `SPEAK_POOL` is the voicing's own $10 a day (Q2); nothing
is stored (Q3); the limitations are as §6 words them (Q4); the speaker
is offered although the voice keeps no zero retention, and the
limitation says so (Q5); stage 1's paid checks, about $0.60 under a $1
cap, are approved (Q6).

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
| A. Joined, 250 ms (the first draft's design) | each word alone, joined by ffmpeg with 250 ms of silence | 6.1 s |
| A′. Joined, 80 ms | the same clips, 80 ms apart | 5.3 s |
| **B. One render, a tag a word** (chosen) | the words' tags in one call, separated by spaces | 3.1 s |
| C. One render, one tag | the sentence's IPA, words separated by spaces, in a single tag | 3.5 s |

The one-call versions ran 30 to 50% shorter than A on every sentence
(Key 3's opening: 8.8 s joined, 5.2 s as B), and are heard as connected
speech, where A and A′ are a list of words. Gadi preferred B to C by
ear. The spike was 35 calls, 3,122 characters, about $0.125 by
plan 113's $0.00004 a character. B's input is the per-word tags summed,
about 49 characters a word: $0.006 for three words, $0.012 for six,
$0.018 for nine, and about $0.52 for all 60 of plan 077's task-3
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
"using our cloud services", up to a sensible limit. The first
draft recommended the opposite (the stored per-word clips joined in
the browser), which the spike above settled in his favour. His answers,
as he gave them:

- **A.** Option 2, counted against the reader's allowance, unless the
  reader asks for a single dictionary word, which the existing say route
  serves free as now.
- **B.** Allow the words that aren't headwords. He asked whether the
  whole sentence's IPA goes to the voice; under the one render it
  does, in one call, each word as its own tag (the spike's B).
- **C.** All four styles, with good UX: the button plays GD · Regardie
  straight away, and the others are a choice beside it.
- **D.** The limitation's new sentence: yes.
- **E.** Agreed (200 words played; the per-press cap belongs to the
  joined approach).
- **F.** Enochian only; no English, or later other languages, read
  aloud. Both directions speak Enochian: the tiles in English into
  Enochian, the reader's own Enochian in Enochian into English.

How the design below takes each answer: A is §4 (counted, one plus one
per 25 words; a single headword free by the say route); B is §2 (every
word of A–Z is voiced); C is §7 (the button plays GD · Regardie, a menu
beside it the other three); D is §6, whose sentences are new and so are
put to him again (Q4); E is §5 (200 words); F is §2 (Enochian only, both
directions). Sections of the design are §1 to §7; the open questions
are Q1 to Q6.

## Why

Gadi, 30 November 2026, in plan 113's "Not in this plan": a speaker on the
Enochian translator, "to voice a translation the way Google Translate's
speaker does". Plan 113 left three questions for this plan: whose
allowance it draws on, a length cap, and whether it is built from the
per-word clips or rendered whole. It also named the obstacle: a
translation is the reader's text, so a render of it breaks plan 113's I1
(the say route renders only a dictionary headword's own IPA). That I1
stays the say route's; the translator's speaker is a route of its own,
with its own invariants (below).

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
- **The counters** (`src/limits/counters.ts`): `reserveDailyUsage` takes
  whole units from one bucket (`:66-95`); `reserveTogether` takes the
  same number of units from several, in one statement (`:132-144`).
- **The AI reading's allowance** (`translate/reading/allowance.ts`):
  `reserveReading(db, who, units, now)` takes a signed-in reader's units
  from `CHAT_USER` (100 a day), or a signed-out client's from
  `READING_CLIENT` (10) and `ANONYMOUS_POOL` (500) together, and
  `returnReading` gives them back, in a transaction, when no call was
  made (the reading uses `@/db/neonFull` for it, `reading/database.ts:16-20`,
  `dependencies.ts:8`). A provider's refusal before anything is generated
  (401, 403, 404, 429) costs the reader nothing (`respond.ts:199-205`).
  The card says what a request will use before it is pressed
  (`labels.ts:161-172`, "uses {n} of today's …") and words each refusal
  (`:236-252`). The readings' $10 a UTC day is a ledger of holds settled
  to the gateway's reported cost (`reading/ledger.ts:19`), with a switch
  that turns readings off by hand (`readingsOff`, `respond.ts:333`). Each
  call asks the gateway for zero retention and stops when the gateway
  doesn't report it (`reading/gateway.ts:10-40`).
- **One voice is live**: George, ElevenLabs Flash v2 through the AI
  Gateway, MP3 at 64 kbps (`src/app/enochian/pronunciation/voice/voices.ts:34-46`).
  A voice is sent `<phoneme alphabet="ipa" ph="…">x</phoneme>`
  (`voiceInput`, `voices.ts:60-63`); `renderClip` makes one call for one
  IPA, with no retry, and `playable` refuses anything over 256 KB
  (`voice/render.ts`). Its MP3s begin with an ID3v2.4 tag and an Info
  (LAME) frame from the provider's encoder (`Lavf`), and are CBR 64 kbps,
  44.1 kHz, mono (the spike's files, 2 December).
- **The dictionary's speaker** (`src/app/enochian/dictionary/Speaker.tsx`)
  shares one `<audio>` element, the object URL it holds and a turn
  counter across speakers (`:11-16`), calls `play()` in the tap so iOS
  lets it sound later (`:66-71`), fetches the clip rather than pointing
  the player at the URL, to read a refusal (`:74-78`), revokes the held
  URL when the next clip replaces it (`:81-83`), and turns 429, 404 and
  403 into plain messages (`:102-115`). Its line says what it is: "A
  synthetic voice, {voice}, reading the IPA" (`:128`, plan 113's I4).
  Its targets are 24 px with a mouse and 44 px on touch, in
  `Pronunciation.tsx`'s own styles (`:75-82`). The four styles' names and
  labels are `dictionary/styleWords.ts` ("GD · Regardie", "GD · Crowley",
  "Dee · Modern", "Dee · 1580s").
- **The translator** (`src/app/enochian/translate/translator.tsx`) reads up
  to 500 words (`tokens.ts:328`) in the browser; the text lives in the
  fragment and never reaches the server (`fragment.ts:6-11`, plan 081
  decision 19). English into Enochian gives tiles: a form (`FormOption`:
  the shown spelling and its dictionary keys, `toEnochian.ts:79-86`), a
  chip for a word a grammar note leaves out, or a gap with no form
  (`:126-147`). Enochian into English gives each input word's readings
  (`toEnglish.ts:27-43, 68-79`). Each direction is a section with its own
  `h2` (`translator.tsx:764`, `:805`).
- **The translator shows no pronunciation.** Its opened entry is `Entry`
  without `say` (`translator.tsx:892-917`), so it has no style picker.
- **The lookup's limitations** are seven (`translate/limitations.ts`); the
  sixth says "Only an AI reading sends it, when you ask for one" (`:30`).
  Plan 081 quotes the list word for word, held by `limitations.test.ts`.

### Measured (1 December 2026)

By a read-only script running the shipped lookup and engine on main
(`createTranslator(buildKeysTable(), dictionary)`, `pronounce`,
`voiceInput`), on plan 077's 60 task-3 sentences (620 English words) and
on Dee's 19 Keys. No paid call. Re-measured by the review (2 December)
in GD · Regardie: the Keys' words average 50.9 characters of tag, the
headwords 51.8.

| | 60 sentences, English → Enochian | 19 Keys, Enochian → English |
| --- | --- | --- |
| Enochian words | 267 forms (4.45 a sentence), with 225 gaps and 73 chips | 1,059 words read |
| Spelled exactly as a headword | 248 (93%); 19 more have an entry under another spelling; 2 of the 267 aren't one word of A–Z | 924 (87%) |
| Per-word phoneme tags, summed (GD · Regardie) | 13,084 characters (~49 a word) | Key 19: 8,578, with 162 spaces |
| Longest | — | Key 19, 163 words; Key 1 86; Key 4 51 |

So the voice is sent about 50 characters a word, about $0.002 a word:
about $0.009 for an average sentence, $0.17 for Key 1, $0.35 for Key 19,
and about $0.42 for the 200 words a press may voice (§5). A reading of
about 75 words costs $0.0165 to $0.08 (plan 081, "Cost"); voicing the
same 75 words costs about $0.15. Voicing is the dearer of the two per
word, which §4's rate reflects. The longest headword has 15 letters
(THAHEBIOBEEATAN), and its tag 71 characters.

## The design

### §1. One render a press, of the Enochian in the order read

The speaker sends the Enochian of the result, in order, to a new route,
which derives each word's IPA in the chosen style, renders the phrase
with a phoneme tag a word (the spike's B), and answers one MP3, which
the page plays on the dictionary's shared player. Nothing is stored on
the server (§6). A text of more than 60 words is rendered in parts, all
at once, and joined on the server into one file (§5).

### §2. What is spoken

- **Enochian only** (answer F), in both directions:
  - **English into Enochian**: each form tile's shown spelling, in the
    tiles' order. A chip (a word a grammar note leaves out) is not
    spoken. A gap (no form) is a pause.
  - **Enochian into English**: the reader's own words as typed, in
    order, since every word of A–Z can now be voiced (answer B), so a
    reader who types a Key hears their own spelling of it.
- **Every word of A–Z is voiced**, headword or not (answer B). The page
  makes a word's letters the same way the route reads them: accents
  taken off (NFD, then the combining marks dropped), then split at
  anything outside A–Z (`Z-OL` is Z and OL, `TULE ILRO` two words, `Ä`
  is A); anything left with no letter is dropped. `pronounce` reads any
  such word in every style. A word of more than 24 letters is cut into
  pieces of 24 (the longest headword has 15), so no one word can buy
  more voicing than a long real one (§4).
- **Pauses come from the text.** Between two spoken words the speaker
  puts one mark:
  - a **full stop** between words from two different sentences (each
    tile's span says which sentence of the English it came from; in
    Enochian the sentence ends are `.`, `!`, `?` and line breaks);
  - a **comma** for a gap, or where the text has `,`, `;` or `:` between
    the two words (in English into Enochian, between two consecutive
    tiles' spans; where a note reordered tiles, as possessives are, no
    comma is taken from inside the reordered group);
  - else a **space**.

  The voice is sent the same mark between the two words' tags.
  **Unverified**: the spike sent spaces only; stage 1 tries the marks,
  with gap-heavy sentences among them (225 gaps among the 60
  sentences' 267 forms).
- **Nothing to say**: a result with no word of A–Z (all gaps, say) has no
  speaker button.
- **The style**: GD · Regardie unless the reader picks another (§7).
- **The voice**: `VOICES[0]`, George. A second voice adds the dictionary's
  voice chips, as in `Speaker.tsx:131-143`, once one is live.

### §3. The route: `POST /api/enochian/speak`

- **In order:**
  1. the site's own pages only (`isSameOrigin`, else 403), first, as the
     reading checks it (`respond.ts:295-297`);
  2. the body: `Content-Type: application/json`, at most 8 KB read
     (`boundedText`, as the reading's `readBody` does), `{ voice, style,
     text }`, where `text` is words of `A`–`Z` (either case, at most 24
     letters each) joined by exactly one of `" "`, `", "` or `". "`, at
     most 200 words, with a known voice and style; anything else is a
     400;
  3. the switch (§4): off is a 503;
  4. the reader, as the reading reads them;
  5. the reservation (§4), in one statement: a 429 with
     `refusalHeaders(resetAt)` for the reader's allowance, a 503 with
     them for the site's ceiling; a database or session failure is a
     503 and no call (fail closed, `README.md:124-125`);
  6. the render (below).
- **The client sends no IPA.** The route reads each word with `pronounce`
  in the style and builds the voice's input itself, from the words'
  tags (as `voiceInput` makes each) and the fixed marks between them
  (`renderPhrase`), so the voice says only what the engine reads from
  letters (I1). This is the phrase's input, a format of its own; nothing
  rendered is stored or keyed, so `Voice.adapter`, which is in a clip's
  key, is unchanged.
- **The render**: `renderPhrase(voice, style, words, marks, signal)`, one
  call a part (§5), each with `AbortSignal.timeout(40_000)`, not asking
  for zero retention, which the voice doesn't offer (stage 0, §6). An answer is an MP3 when it starts with
  an ID3 tag or a frame's sync bits, is at least 1 KB, and is at most
  4 KB plus 400 bytes a character of that part's input (the spike: 6.0
  to 7.3 KB a word, about 125 to 150 bytes a character, ID3 and Info
  frame included). It goes by characters, not words: a ceiling a word
  would refuse a real run of long words, and the call would still count.
- **Failures**: a part the provider refused before generating anything
  (401, 403, 404, 429, as `respond.ts:199-205` takes them) costs nothing;
  any other failure, a timeout, or an answer that isn't an MP3 may have
  cost and stays counted. Parts are all started at once, so a failure
  doesn't stop the others, which may already have cost. Only a
  provider's refusal (401, 403, 404, 429), or a failure of our own before
  the call is sent, counts as nothing generated; any other exception, a
  timeout included, stays counted.
  If no part was generated, the reader's units and the pool's characters
  go back (`returnReading` and the pool's own return, in one transaction,
  as the reading does) and the page is told to try again later (503);
  otherwise it is a 502, counted. An exception before any call gives
  everything back the same way.
- **The answer**: `200`, `audio/mpeg`, `Cache-Control: no-store`, and the
  units it used in a header (`X-Speak-Units`) for the page's line. Every
  other answer is `no-store` JSON with a code the page words.
- **Logs**: codes, counts (words, characters, units, parts), times, and a
  failure's error class and HTTP status only, never the text and never
  the error object, whose request body holds the tags (the say route
  logs whole errors, `route.ts:129`; the reading doesn't, `respond.ts:61-63`
  and its log type at `:137-158`).
- `runtime = "nodejs"`, `maxDuration = 60`.
- **What it allows**: any string of A–Z goes through Enochian's rules, so
  George can be made to say English-like strings. They are paid from the
  reader's own allowance, never stored, and have no URL to share; low
  risk, noted rather than prevented.

### §4. Whose allowance, the site's ceiling, and a switch

- **Counted against the reader's allowance** (answer A): **one unit, plus
  one per 25 words, and at least one per 2,250 characters sent to the
  voice** (so a unit buys at most about $0.09 whatever the words), from
  the reading's buckets: a signed-in reader's
  `CHAT_USER` (shared with chat and the readings, as his rule has it), or
  a signed-out client's `READING_CLIENT` and `ANONYMOUS_POOL` (so a
  signed-out address's 10 a day pay for readings and hearings alike). An
  average sentence is 1 unit, Key 1 (86 words) 4, Key 19 (163) 7, 200
  words 9. At about $0.002 a word, a unit buys $0.025 to $0.05 of
  voicing, within what a reading's unit costs ($0.0165 to $0.08 for about
  75 words). Words are cut at 24 letters, but one letter can make a long
  tag (24 of Dee · Modern's `W` are 234 characters), so the characters
  cap what a unit buys; real text, about 50 characters a word, never
  reaches the cap. The line before a press counts words; a run of
  unusual words can use more, which the line after says (the answer's
  `X-Speak-Units`, or a refusal's units). The reading's own rate
  (1 per 100 words) would make Key 19 2 units, $0.16 a unit, two to ten
  times a reading's.
- **A single dictionary word is free** (answer A): when the run is one
  word whose letters equal a dictionary key's (case aside, through its
  token's `entries`, so `fatesged` is found), the speaker plays that
  key's clip from the say route instead, as the dictionary does, stored
  for everyone and uncounted against the allowance (a first render takes
  1 of `SAY_CLIENT` and `SAY_POOL`, as now). A single word spelled
  otherwise than its entry goes by the counted route, so the reader hears
  their own spelling. The say route's refusals keep the dictionary
  speaker's words (`Speaker.tsx:102-115`).
- **The site's ceiling: `SPEAK_POOL`**, a pool counted in hundreds of
  characters sent to the voice, **2,500 a day, about $10**. Units alone
  don't bound the day: 500 signed-out units and every signed-in reader's
  100 could buy far more. Counted in characters, it bounds the cost
  exactly, since the route knows what it will send before it calls. $10
  is about 28 hearings of Key 19 a day; three signed-in readers using
  their whole 100 units on voicing (about $4.40 each) reach it. When it
  refuses, voicing stops for everyone until midnight UTC, and the page
  says so.
- **One statement, narrowest first**, as the README asks
  (`README.md:96-104`): `reserveTogether` gains units per bucket (about
  10 lines; every existing caller passes the same units to each, and its
  tests hold that), and the route takes `[READING_CLIENT, ANONYMOUS_POOL,
  SPEAK_POOL]` signed out or `[CHAT_USER, SPEAK_POOL]` signed in, in one
  statement. A refusal names its bucket, so the page can say which.
  Nothing is given back but by the failure rule (§3).
- **A switch**, as the readings have: a row of the readings' switch table
  (`enochianReadingSwitch`, id `speaking`), read before the reservation;
  off answers 503 and the page says hearing is turned off for now. So a
  misbehaving voice is stopped without a deploy.
- **Why not the readings' $10 ledger**: it holds a worst case and settles
  to the gateway's reported cost; the voice's cost is known from the
  characters, so a counter does it with no hold and no settling, and
  keeps the readings' budget their own (Q2).

### §5. Caps and parts

- **200 words a press** (answer E). Every Key fits whole (Key 19 is 163).
  Past 200, the page sends the first 200, and its line says "Reads the
  first 200 words." The lookup's own cap (500 words) is unchanged.
- **Parts of at most 60 words, packed greedily**: whole sentences are
  added to a part while it stays within 60 words; a sentence of more
  than 60 is cut at its commas, else every 60 words. So 200 words are at
  most four parts (three or four for Key 19), all rendered at once, and
  a part's prosody breaks only where the text pauses anyway.
- **The join**, on the server: from each part, the ID3v2 tag at its start,
  its first frame when that is an Info, Xing or LAME header, and an
  ID3v1 or APE tag at its end are removed; every frame header is then
  read, and the join is refused (a 502, counted) if any frame's
  sampling rate, channel mode or bitrate differs from the first's; else
  the frames are joined in order. The browser then reckons the length
  from the constant bitrate. Each join keeps about 25 ms of the
  encoder's delay and padding, which falls at a full stop or comma, where
  it isn't heard. Verified by the review on the spike's files: three
  parts joined, stripped as above, are 440 frames, 11.49 s, decoded by
  ffmpeg (Chromium's decoder) with no error. **Unverified**: Safari's
  playing of a joined file, and how long a 60-word call takes; stage 1
  times one, and lowers the part's size if a part takes over about 10 s.

### §6. Storage and privacy

- **The route stores nothing**: neither the text nor the sound. A reader
  who presses again on the same text in the same style plays the page's
  copy: the page keeps the last 10 MP3s it got, as `Blob`s, by voice,
  style and text, for as long as it is open. A second reader of the same
  text pays again. A shared store, as the readings have (a day, then
  purged), would make a repeated text free for everyone, for a table or
  a bucket, a purge and a retention to state; I'd leave it until the
  logs show the same texts voiced often (Q3).
- **What leaves the browser**: the Enochian voiced, in order, never the
  English or the fragment. In English into Enochian that is the forms the
  lookup chose, which carry the English's meaning; in Enochian into
  English it is the reader's own text. The route sends it on to
  ElevenLabs through Vercel's AI Gateway. A single dictionary word goes
  instead by the say route, by its word in a URL, which our host's logs
  record, and its clip is stored for everyone, as the dictionary's are.
- **What the providers keep: stage 0 (2 December 2026).**
  - **Vercel keeps none of it.** The AI Gateway "does not retain the
    prompts or responses"; it records each call's metadata (model,
    provider, cost, duration, routing), kept 30 days in its logs
    ([Vercel, "Zero Data Retention", "Vercel"](https://vercel.com/docs/ai-gateway/security-and-compliance/zdr#vercel);
    [FAQ, "What does AI Gateway log"](https://vercel.com/docs/ai-gateway/faq#what-does-ai-gateway-log-about-my-requests)).
  - **The voice has no zero retention.** ElevenLabs isn't among the
    gateway's zero-retention providers (the list in the same page, read
    2 December). A probe (one call each way, the tag for GOHO, by the
    agent with the gateway key alone) confirmed it: with
    `zeroDataRetention: true` the gateway answered 400, "No ZDR (Zero
    Data Retention) providers or ZDR-attested BYOK credentials available
    for model: elevenlabs/eleven-flash-v2", at no cost; without it, 200,
    metadata naming `finalProvider: "elevenlabs"`, `credentialType:
    "system"` (Vercel's own ElevenLabs account) and `cost: "0.0018"` for
    45 characters, plan 113's rate.
  - **What ElevenLabs keeps.** By default it keeps a text-to-speech
    request's text and audio in the account's history; zero retention
    there is an Enterprise option asked per request
    (`enable_logging=false`), which the gateway's provider doesn't send
    (`@ai-sdk/gateway` 4.0.125 has no such option)
    ([ElevenLabs, "Zero Retention Mode"](https://elevenlabs.io/docs/eleven-api/resources/zero-retention-mode)).
    How long Vercel's account keeps it isn't published.
  - **What is sent** is the words' IPA in phoneme tags, not their
    letters, though the letters are easily read back from it.
  - **So** the route doesn't ask for zero retention (the call would be
    refused) and has no routing check; the eighth limitation says the
    text may be kept by ElevenLabs. Gadi (Q5): offer it, and say so.
- **The limitations** (answer D, worded anew; Q4). The lookup's sixth
  becomes: "The lookup runs in your browser, and your text stays in the
  page's address after the # sign, which isn't sent anywhere. Only an AI
  reading sends your text, and hearing it read aloud sends the Enochian,
  when you ask." And an eighth, as built (`translate/limitations.ts`):
  "Hearing it read aloud sends the Enochian you hear, in order, to
  ElevenLabs through Vercel. Vercel keeps none of it, but ElevenLabs may
  keep it under its own terms, since it offers this voice no zero
  retention. In English into Enochian, what is sent carries your
  English's meaning, though not its words. Hearing it uses your daily
  allowance: one, plus one per 25 words; we keep neither the text nor
  the sound. A single dictionary word is free: it plays the dictionary's
  stored recording, fetched by its word." Its wording was smoothed from
  Q4's: stage 0's sentence on Vercel and ElevenLabs follows the first
  instead of breaking into it, "it carries" became "what is sent
  carries", and "It uses" became "Hearing it uses". The comment
  above the lists ("The lookup's seven", `limitations.ts:16`) becomes
  eight. Plan 081 quotes the list word for word, so its quote changes in
  the same commit.

### §7. The interface

- **Where.** In each result section's heading row, after its `h2`:
  over the tiles (English into Enochian), and over the reading of the
  reader's Enochian (Enochian into English). One section shows for most
  texts; a short ambiguous one shows both, and the shared player means
  starting one stops the other. Rendered once, placed by CSS.
  *Since the translator's Google-style layout (plan 081), the speakers
  sit in the boxes instead:* the output box's under the Enochian
  translation, the input box's under the reader's Enochian. A text read
  both ways now shows one speaker, in its source's box: the direction
  the language row names, whose box the text is in.
- **Two controls, side by side** (to be shown to Gadi as a side-by-side
  mock-up at real sizes, against the dictionary's chips, before stage 2,
  as AGENTS.md's layout rule 5 asks):
  - **The speaker**, an `IconButton` with `VolumeUp`, then `Stop`: it
    plays the chosen style at once (GD · Regardie by default, answer C).
    Distinct names, since both sections may show: "Hear the Enochian
    translation" and "Hear your Enochian", then "Stop".
  - **The style**, a small text button naming it ("GD · Regardie", with a
    `▾`), opening a menu of the four styles, each with its name and its
    label from `styleWords.ts`, by keyboard as by touch. Choosing one
    sets the style for both sections, for as long as the page is open,
    and plays at once.
  - 44 px under `pointer: coarse`, 24 px with a mouse, in the speaker's
    own styles (`Pronunciation.tsx`'s are its own); nothing needs a
    hover; the row wraps at 320 px.
- **What it will use, before the press**: the line under the heading
  says it, in the reading's words ("Hearing this uses 3 of today's 100",
  or of the shared allowance, `labels.ts:161-172`), or that a single
  dictionary word is free.
- **States.** Idle; voicing ("Voicing 42 words…"), the button a Stop;
  playing (Stop), the line saying what it is (I4): "A synthetic voice,
  George, reading the words by {style's label}"; then idle, the line
  saying what it used ("It used 3 of today's 100"). Failures in the
  reading's words where they are the same: the allowance's three
  refusals (`labels.ts:244-252`, "This reading needs" becoming "Hearing
  this needs"), the site's ceiling ("Hearing Enochian read aloud has
  stopped for everyone today: the day's limit is reached. It starts again
  at {time}."), the switch ("Hearing Enochian read aloud is turned off
  for now."), a 503 with units returned ("Couldn't voice it just now; it
  used none of your allowance. Try again later."), a 502, which stays
  counted ("Couldn't voice it; it used {units} of your allowance. Try
  again later."), and anything else ("Couldn't voice it. Try again.").
  The voicing and playing lines and the failures go in a `role="status"`
  region, a failure keyed per press, as `Speaker.tsx:145-148` does.
- **The player**: the dictionary's shared `<audio>`, unlocked in the tap
  (`Speaker.tsx:66-71`), since the render takes seconds and iOS would
  otherwise refuse to play after the wait. `dictionary/player.ts` takes
  all that `Speaker.tsx` shares (the element, the held object URL and the
  turn), so both speakers use one; `Speaker.tsx` keeps its behaviour and
  its tests. The page's copies are `Blob`s, and each play makes a fresh
  object URL, which the player revokes as it does today.
- **Stop and again.** Stop pauses the player. A render already asked for
  finishes into the page's copies but doesn't play; pressing again while
  it is under way joins it rather than asking twice; pressing again
  after plays the copy, with no call. Changing the text or the direction,
  or leaving the page, stops it the same way.
- **Words.** The translator's words live in `labels.ts`, English only, as
  the page's other labels and the reading's do (the page has no Hebrew
  edition); the style names reuse `styleWords.ts`'s Lingui messages.

## Invariants

- **I1. The voice says only what the engine reads.** The page sends
  letters and marks; the route derives every phoneme with `pronounce`
  in a known style and voice. No IPA, SSML or free text from the page
  reaches the voice.
- **I2. Counted before the call, in one statement.** The reader's units
  and the site's characters are reserved together before any render; a
  refusal makes no call; they go back only when nothing was generated;
  a call that may have cost stays counted. A single headword goes by the
  say route, under its own limits.
- **I3. Nothing kept by us.** The route stores neither the text nor the
  sound, and logs neither (nor an error that holds them); every answer
  is `no-store`. The limitations say where the text goes and that
  ElevenLabs may keep it (stage 0).
- **I4. It says what it is**: a synthetic voice, named, the style, and
  what a press uses, before and after.
- **I5. The house rules**: 44 px on touch, no hover, one rendering placed
  by CSS, checked at 375, 768 and 1,440 px in light and dark; Safari
  stated as unchecked on a device, including its playing of a joined
  file.

## Files

- **`translate/spoken.ts`** (pure, ~90 lines): `spokenRun(translation,
  cap)` gives the run's `text` (words and marks), its word count, whether
  it was cut, its units, and the one dictionary key when the run is a
  single word spelled as one (for the say route).
- **`pronunciation/voice/phrase.ts`** (~140 lines, server): `parseRun`
  (the body's grammar), `renderPhrase` (§3), `partsOf(run, 60)` (§5) and
  `joinMp3(parts)` (§5). Its own module, so `voices.ts` and its clip keys
  don't change.
- **`translate/speak/respond.ts`** (~220) and
  `app/api/enochian/speak/route.ts` (~10): §3's order, the units, the
  reservation, the switch, the parts, the failure rule, the join, the
  logs; dependencies injected as the reading's are, for tests.
- **`src/limits/counters.ts`** (~10): units per bucket in
  `reserveTogether`. **`policies.ts`** (~10): `SPEAK_POOL`, and its row
  in the README's table with its reason.
- **`dictionary/player.ts`** (~40, moved out of `Speaker.tsx`, ~10 net).
- **`translate/TranslationSpeaker.tsx`** (~260): the two controls, the
  states, the line, the page's copies and in-flight joins, the say route
  for one word.
- **`translator.tsx`** (~20): the speaker in both result sections'
  heading rows, the style held for the page.
- **`labels.ts`**, **`limitations.ts`** and plan 081's quote: the words,
  the sixth limitation reworded and the eighth added.

## Tests

- `spoken.test.ts`: both directions; tiles in order, chips silent, a gap
  a comma, a full stop between sentences, no comma from inside a
  reordered group; `Z-OL` split, `Ä` read as A, words with no letter
  dropped, a 30-letter word cut at 24; the 200 cap counts words and
  reports the cut; units at 1, 25, 26, 86 and 200 words; one word spelled
  as its key (`fatesged`, through `entries`) goes to the say route, one
  spelled otherwise and one non-headword don't; an all-gap result has
  nothing to say.
- `phrase.test.ts`: the grammar refuses IPA, SSML, `<`, other marks, a
  25-letter word, 201 words and an unknown style; the voice's input is
  the words' tags with the marks; parts pack sentences greedily to 60,
  then commas, then 60 words; `joinMp3` on two small committed fixtures
  (silent CBR 64 kbps MP3s of a fraction of a second, with ID3v2, an Info
  frame and an ID3v1 tag, made once by ffmpeg and described in a README
  beside them, since CI has no ffmpeg) leaves one stream with no tag or
  Info frame past its start, whose frames all parse, and refuses a part
  of another bitrate.
- `respond.test.ts`, the dependencies stubbed: 403 from another origin
  before the body; 400 for a bad type, body or size; the switch's 503;
  the reservation's buckets and units signed in and out, in one call; a
  429 and the ceiling's 503 make no call and carry `Retry-After` and
  `no-store`; a database failure is a 503 with no call; a provider 429 on
  every part gives everything back (503), on one of two parts keeps it
  (502), the other part having started with it; a timeout and a bad answer stay
  counted; parts all at once; every answer `no-store`; an error whose
  message holds the text leaves no text in the log.
- `translationSpeaker.interaction.test.tsx`, `fetch` and the player
  stubbed: the body is the run and nothing else (never the English or
  the fragment); one word spelled as its key goes to the say route's
  `clipPath`, with the dictionary speaker's refusals; the line before and
  after; Stop then press again makes no second call; a press during a
  render joins it; a render landing after Stop doesn't play; a new style
  makes one call; each refusal's words; unmounting and changing the text
  stop it; the two buttons' names differ; the style menu works by
  keyboard; no button for an all-gap result.
- `counters.test.ts` for units per bucket; `policies.test.ts` with
  `SPEAK_POOL`; `limitations.test.ts` with plan 081's quote; `Speaker`'s
  tests after the move to `player.ts`.

## Estimate

Revised upward after review, against the reading's own tests (its
`respond.test.ts` is 1,285 lines, `aiReading.interaction.test.tsx`
1,154) and `Speaker.tsx` (152 lines for a far simpler control).

| Part | Counted lines |
| --- | --- |
| `spoken.ts` | ~90 |
| `phrase.ts` | ~140 |
| The route and `respond.ts` | ~230 |
| `counters.ts`, `SPEAK_POOL`, the switch's row | ~30 |
| `player.ts`, net of what leaves `Speaker.tsx` | ~10 |
| `TranslationSpeaker.tsx` | ~260 |
| `translator.tsx`, `labels.ts`, `limitations.ts` | ~60 |
| Tests | ~650 |
| **Total** | **~1,470** |

**Ceiling: 1,700 counted lines** of TypeScript and TSX, tests included;
plans, catalogs and the two fixtures not counted.

## Stages

0. **Retention** (done, 2 December): Vercel keeps none of the text;
   ElevenLabs has no zero retention on the gateway and may keep it (§6).
   Gadi, ahead of the finding: offer it and say so (Q5).
1. **The route**, with `spoken.ts`, `phrase.ts`, the counters,
   `SPEAK_POOL`, the switch and their tests, and two checks with real
   calls, run by the agent with the gateway key alone, under a $1 cap the
   script enforces (about $0.60 in all, Q6):
   - **the marks and the styles**: the spike's five sentences and two
     gap-heavy ones, with commas and full stops, in all four styles
     (about $0.18), for Gadi to hear;
   - **time and parts**: Key 4 (51 words) whole and Key 19 in parts,
     timed, the joined file played through in Chromium and checked with
     `ffprobe` (about $0.45).
2. **The mock-up** of the two controls beside the dictionary's chips, at
   real sizes, for Gadi (§7). Then **the speaker in the translator**, the
   player's move, the labels and limitations. The browser check at 375,
   768 and 1,440 px, light and dark, on a dev server with the route
   answered by the headless Chromium's request interception (a short
   tone made by ffmpeg outside the repository), so no paid call and no
   production storage; a run without interception checks the failures.
3. **A listening check (Gadi)** on the deployed site: a few sentences and
   a Key in each style.

One branch, a commit for each, landed by the tiered landing.

## As built (2 December 2026)

About 2,300 counted lines of TypeScript and TSX against the 1,700
ceiling (the estimate was 1,470), tests about half of them; the second
review's fixes, below, bring it to about 2,600. Where the build differs
from the design above:

- `parseRun` lives in `speak/run.ts`, with the body's other shared
  pieces, so the page and the route import it alike; `phrase.ts` keeps
  the render, the parts and the join.
- `renderInput` is split out of `renderClip` (`voice/render.ts`), so a
  clip and a phrase make the same call.
- The switch's check is renamed `enochian_reading_switch_ids`
  (migration 0031), to allow the `speaking` row.
- A body with any other field is a 400.
- A one-part answer is the provider's MP3 as returned; only two parts or
  more are joined.
- The reservation runs on `@/db/neonFull`, for the give-back's
  transaction.
- `spokenRun(result, text, cap)` takes the text, and `toEnochian` gives
  each tile an optional `pause`; `tokens.ts` is untouched, as its hash is
  pinned.
- The playing line is two sentences: "A synthetic voice, George, reading
  the words." then the style's label.
- The reading's allowance refusals take a subject ("This reading" or
  "Hearing this").
- The second review's findings, fixed: a unit is also capped at 2,250
  characters (§4); an answer's size is checked by characters (§3); the
  join refuses a part with no audio frames, or whose ID3 size runs past
  its end; the body may be 8 KB; and on the page, a `play()` that rejects
  after Stop, or after another speaker took the player, shows no
  failure, Stop pauses the player only while this speaker holds it, a
  section goes idle when another takes the player, a dictionary word
  that can't use the say route (no Web Crypto) is counted and says so, a
  502 says what it used, and the voicing and playing lines are in the
  status region.

- The speakers moved into the boxes with the translator's Google-style
  layout (plan 081, 2 December): the output box's speaker under English
  into Enochian's three lines, the input box's under the reader's
  Enochian in the script and respelled. A short text read both ways shows
  one speaker, in its source's box, where §7 had one in each result
  section; the tiles below still show both readings.

**Stage 1's paid checks** (2 December, by the agent with the gateway key
alone, $0.74 of the $1 cap by the gateway's reported costs: $0.0018 for
stage 0's probe, $0.2837 and $0.457 for the two below; scripts, clips
and pages in `~/.cache/magickli-pronunciation-spike/work/listen-116/`):

- **The marks and the styles** (`marks.mts`, `render-marks.mjs`, 28
  calls): the spike's sentences, two gap-heavy ones from plan 077's task
  3, and the openings of Keys 2 and 3, with commas and full stops, in all
  four styles. A comma or full stop between two tags makes a pause of
  0.15 to 0.27 s (ffmpeg's `silencedetect` at −35 dB), where the spike's
  spaces made none. Sent to Gadi to hear.
- **Time and parts** (`keys-timing.mts`, through the branch's own
  `partsOf`, `renderPhrase` and `joinMp3`, GD · Regardie): Key 4, 51
  words in one call, took 1.5 s and is 21.4 s long; Key 19, 163 words in
  parts of 60, 60 and 43 started at once, took 1.3 to 1.7 s a part, 1.7 s
  in all, and joined is 77.8 s (the parts' sum less the stripped
  headers), decoded by ffmpeg with no error. So a part needs no lowering
  (§5's 10 s). Each part passed the size check.

**The browser check** (2 December, a dev server of this branch with
CI's placeholder environment, the route answered by a short tone through
a stubbed `fetch`, so no paid call): the body is the Enochian and its
marks only (`OL SONF VORSG, GOHO IAD BALT. MICMA OLPIRT GRAA` for "I
reign over you, says the God of justice. Behold the light of the moon.",
and `MICMA, GOHO PIAD, ZIR COMSELH. AZIEN BIAB OS LONDOH` typed in
Enochian); voicing, playing and "It used 1" in turn; pressing again
plays the page's copy with no call; the style menu works by keyboard
and plays at once, one call a new style; the ceiling's and a 502's
words; one dictionary word goes to the say route (which answered 503
without storage) and its line says it is free. At 320 px nothing
scrolls sideways and the two controls share a row; they are 44 px under
`pointer: coarse` and 34 px with a mouse; checked at 375, 768 and
1,440 px, light and dark. Safari is unchecked on a device, including its
playing of a joined file.

## Review (2 December 2026, Opus 5.5 high, independent)

A fresh review of this draft against the code, with read-only scripts
on the engine and a join made from the spike's files. Taken in full:

- **Blocking: a unit could buy far more than claimed.** One 3,800-letter
  word made 8,241 characters of tag, about $0.33 for 1 unit, so a few
  addresses could empty the day's ceiling. Words are now cut at 24
  letters (§2) and refused longer by the route (§3); the most a unit
  buys is about $0.09.
- **The reservation** broke the README's "one statement" without saying
  so: `reserveTogether` gains units per bucket, and the reader's units and
  the site's characters are taken together (§4).
- **A provider's refusal before generating** now costs nothing, as the
  reading's does, and a failure stops further parts (§3).
- **The limitations** contradicted each other and overclaimed for the
  single word (stored by the say route, its word in a logged URL):
  reworded (§6).
- **Logging** would have held the text through an error object; only the
  class and status are logged now (§3).
- **The render path**: `renderClip` can't render a phrase and `playable`
  would refuse a long part; `renderPhrase`, a size check by bytes a word
  and a timeout a call (§3).
- **The player and the page's copies**: `player.ts` carries all three
  shared things; copies are `Blob`s with a fresh URL each play; a press
  joins a render under way; a render landing after Stop doesn't play (§7).
- **The join**: verified on the spike's files; now also drops Xing and
  end tags, refuses mismatched frames, states the 25 ms a join and the
  Safari gap, and tests on committed fixtures, since CI has no ffmpeg (§5).
- **Smaller**: parts packed greedily; retention moved first (stage 0)
  with the reading's zero-retention check cited correctly; an off switch;
  the free word only when spelled as its key, with the say route's
  refusals; letters defined the same way on both sides; the mock-up
  before stage 2; refusal headers and the JSON type; the estimate raised
  to ~1,470 lines (ceiling 1,700); references corrected (`Pronunciation.tsx`,
  `respond.ts`, `toEnochian.ts`, `translator.tsx`); the arithmetic
  re-measured (Key 19 $0.35, 200 words $0.42, the average sentence);
  the questions renamed Q1 to Q6; the empty result, a database failure
  and the limitations' count stated.

## Questions put to Gadi (answered 2 December 2026)

- **Q1. The rate**: one unit plus one per 25 words (Key 19 costs 7 of a
  signed-out address's 10, which also pay for its AI readings), or
  another? The reading's 1 per 100 would price a voicing unit at about
  $0.16, two to ten times a reading's.
- **Q2. The ceiling**: a separate $10 a day for voicing (`SPEAK_POOL`,
  about 28 hearings of Key 19), or shared with the readings' $10?
- **Q3. Storage**: none (recommended), or a day's shared store, as the
  readings have, so a text voiced again within the day is free for
  everyone?
- **Q4. The limitations**: the sixth reworded and the eighth added, as
  in §6.
- **Q5. Retention**: if stage 0 finds that Vercel or ElevenLabs may keep
  a speech call's text, go on with the limitation saying so, or stop?
- **Q6. Stage 1's paid checks**: about $0.60 of voice calls by the agent,
  under a $1 cap, approved with the plan?

## Kept for later: the joined clips (a second, free mode)

Gadi, 2 December: "keep some notes around in case we ever want to offer
both (since it's so cost effective)." The first draft of this plan
(1 December, reviewed) designed it in full; this is what it found.

- **What it is.** The speaker fetches each distinct headword's stored
  clip from the say route and plays them in order with pauses (250 ms
  added to the clips' own 40 to 150 ms edges; 700 ms for a gap or a word
  not heard; chips silent). No new route, store or provider call: every
  sound is a plan 113 clip, so plan 113's I1 to I3 hold.
- **What it costs.** A stored clip costs nothing and counts nothing. A
  first render is at most $0.0028 a word, bounded by `SAY_CLIENT` (100
  a client a day, $0.28), `SAY_POOL` (2,000 a day, $5.70) and, in one
  style and voice, the vocabulary: the 1,896 headwords that can be
  voiced, about $5.30 ever, until the rules or the adapter re-key the
  clips. Gadi's rule would count its renders (that draft's option 2: a
  header, `X-Say-For: translation`, and 1 chat unit per 25 new renders,
  called bookkeeping, since the header can be forged); weight 0 was the
  draft's pick.
- **What it gives up.** A list of words, each in its citation form (the
  spike's A: twice as long as the one render, and heard as a list), and
  only headwords spelled as such: 7% of the sentences' forms and 13% of
  the Keys' words would be silent, since the say route voices only
  headwords.
- **How to play it.** Not clip after clip on `ended` with timers (a
  background tab throttles them, a locked iPhone stops them, and a new
  `src` fires `emptied`, which `Speaker.tsx` reads as the end), and not a
  live `AudioContext` (iOS suspends it when the screen locks): decode the
  clips in an `OfflineAudioContext` (mono, 24 kHz), place each with its
  silence, render once, write a WAV `Blob` (about 25 lines) and play that
  one file on the shared player. 200 words is about 4 minutes, 11 MB.
- **Caps.** 200 words; at most 30 new renders a press, through a first
  pass with `X-Say-Only: stored` that the route answers with 204 on a
  miss (about 5 route lines), so one press can't use up an address's
  100; four requests at a time.
- **Privacy.** The distinct headwords, alphabetically, one a request,
  never the order or the English; but our host logs every path, CDN hits
  included, so the logs can show which words a translation had. Its
  limitation said so.
- **Its review** (1 December, Opus 5.5 high): the allowance put to Gadi
  as two options; privacy not overclaimed; the 30-a-press cap; Stop then
  press paying twice (fix: a page-long map of clips); per-word failures
  (a 503, a network error or a 404 leaves that word silent and the run
  goes on); the offline join in place of timers.

Offering both would put a second choice beside the styles ("Word by
word, free"), reusing this section; the one render's route needs no
change for it.

## Not in this plan

- The joined clips as a second mode (above).
- Lighting each tile as its word is said (plan three does this for the
  Keys).
- A pronunciation block in the translator's opened entry (`Entry` with
  `say`), which would give it the dictionary's speaker per word.
- Pre-rendering the Keys whole: plan three, the Keys read aloud.
- English, or other languages, read aloud (answer F).

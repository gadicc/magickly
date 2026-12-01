# Enochian pronunciation, audio — 30 November 2026

Status: **signed off**, 1 December 2026 ("Commit and build"), with
Gadi's answers A–E and the review's fixes; being built on
`gate/113-pronunciation-audio`. Follows [plan
111](111-enochian-pronunciation.md) (the readings as text, on main) and
the audio assessment in the spike's notes
(`work/plan/audio-assessment.md`, outside the repository).

## Why

Gadi, 30 November 2026: a speaker beside each reading, "in the same
style"; audio "a long-term, evolving layer", maybe with several voices
for the reader to choose; files "cached for future use … keep a version
or hash of rules … re-generate on change". And on how to render: "For now
… we might still iterate a lot, so some words might never be heard but
still get constantly regenerated. That's what I'm trying to save against,
just at this stage … once we're totally happy and the generation process /
params / criteria have been stable for a while, we can pre-generate the
full sets."

## What Gadi has chosen

1. **Render on first play, keep the clip** while the rules and the voice
   settings still move. A word nobody plays is never rendered.
2. **Pre-render the full sets later**, by an operator script, once
   generation has been stable for a while; same keys, same storage, so
   every clip already made is kept.
3. **Two voices at launch**: ElevenLabs George and Azure Andrew (US)
   (A, 30 November).
4. **All four styles at once** (B): on demand, an unplayed style costs
   nothing.
5. **Limits of 100 renders a client and 2,000 for the site a day** (C),
   on their own, not against the readers' AI allowance (E): the second
   exception after site search, for the same reason.
6. **A ceiling of 1,200 counted lines** (D).
7. **S1 deferred.** Clips go live with the adapter as it stands; the
   listening test comes later. A changed adapter has a new version, so
   it re-keys and re-renders only what is played again. Gadi: "great
   example of why we don't want to pre-generate everything".

## Invariants

- **I1. A clip is the engine's own reading of a dictionary word.** The
  server renders only a dictionary headword (`Object.hasOwn` on
  `magick-data/enochian/dictionary`, checked before anything else), and
  only the IPA `pronounce()` gives it; it never renders IPA or text a
  request supplies. So the route cannot be used to voice anything else,
  and the longest thing it ever sends is 71 characters (measured as
  built).
- **I2. Paid work is counted before it starts.** A render reserves a
  client bucket and a site pool (`src/limits/`); a stored clip costs
  nothing and counts nothing. Every answer but a clip is `no-store`.
- **I3. A clip's key covers everything the voice is sent**: the IPA, the
  voice, the model, its settings, the output format, and the version of
  the adapter that turns IPA into the voice's input. The adapter takes
  the IPA alone (the phoneme tag's fallback text is fixed, not the word,
  since 110 IPA strings are shared by different words), so the key
  covers the whole input by construction. No audio in the repository.
- **I4. Labelled as a machine's.** The speaker says what it is: a
  synthetic voice (named) reading the style's IPA, not a recording.
- **I5. The house rules**: phone first (44 px target), Lingui labels with
  Hebrew, nothing that needs a hover, plays in Safari (stated as
  unchecked on a device: there is none here).

**Ceiling: 1,200 counted lines of TypeScript and TSX, tests included**,
for the first landing (Gadi, D). The review's estimate after its cuts is
about the ceiling, so the on-demand path stays thin: it is dropped when
the full sets are pre-rendered.

## Design

### D1. The voices and the key (`src/app/enochian/pronunciation/voice/`)

A voice is data: id, label, provider, the provider's voice id, settings,
output format, and an adapter version. The voices file lists only voices
that are live; there is no runtime check for a missing key.

- **George**: `elevenlabs/eleven-flash-v2` through the AI Gateway
  (`generateSpeech`, `maxRetries: 0`, an abort signal). The Gateway's
  default came back as MP3 at 44.1 kHz, 128 kbps (15 KB a word in S2). A
  lower bitrate through the provider options is unverified, and the
  format is in the key, so one call confirms it before launch.
- **Andrew**: `en-US-AndrewNeural` from Azure Speech, called directly
  (the Gateway has no Azure neural voices), SSML with the same phoneme
  tag, an MP3 format. It needs an Azure Speech key and region in
  magickli's environment, which are the owner's to add (the spike used
  another project's). Andrew's entry in the voices file lands in the
  commit after they are added; until then the route would answer 503.

The adapter turns the engine's IPA into the voice's input: the phoneme
tag, `ɡ` for `g`, syllable points dropped, and whatever S1 later shows a
voice needs (a new adapter version, so new keys).

Key = SHA-256 of a canonical JSON of {ipa, voice id, model, settings,
format, adapter version}, about 15 lines shared by the page (Web Crypto)
and the server. The engine's version is not in the key: a rules change
re-renders only words whose IPA changed, and only when played.

### D2. The route (`/api/enochian/say/[voice]/[style]/[word]/[key]`)

GET only (Next answers HEAD with GET, so HEAD is gated the same way). In
this order:

1. **Shape.** A known voice, a known style, a dictionary headword (I1),
   a key matching `/^[0-9a-f]{64}$/`. Otherwise 404 `no-store`, before
   any storage or database call.
2. **Stored?** Look up `pronunciation/<voice>/<key>.mp3`. If it is there,
   serve it, `public, max-age=31536000, immutable`. Only server-rendered
   readings are ever stored, so this holds I1, and it serves the clip
   for the IPA the page shows even when the page runs older rules than
   the server (the service worker keeps old JS until every tab closes).
   The engine is not run on this path.
3. **Not stored.** Only from the site's own pages (`isSameOrigin`). The
   server reads the word (I1) and computes the key; if it differs from
   the request's, 404 `no-store` and the button says to reload. Else it
   reserves (D4), renders, checks the audio (an MP3 header, at least a
   floor of bytes; otherwise 503 and nothing stored), stores, and serves.
   If storing fails after a good render, it still serves and logs.
4. Refused: 429; failed: 503; cross-site: 403. All `no-store`.

Two readers asking for the same new clip at once may both render it:
harmless, same key, counted twice. The player fetches rather than
pointing `<audio>` at the URL: to read 429 and 503 for the button, and
to keep Safari's Range requests off a function. It sends
`referrerPolicy: "origin"`, as `loadEntries` does, so `?q=` stays home.

Accepted: Safari before 16.4 sends no fetch metadata and no `Origin` on
a same-origin GET, so those readers hear stored clips only.

### D3. Storage

A new module with its own client, fixed to the `pronunciation/` prefix,
GET and PUT by key with no database row, built on Loom's raw
`createS3FileStorage` over `readRitualStorageConfig` (as `r2Purge.ts` and
`legacyPublicR2.ts` compose it). The app's files adapter cannot be used:
it reads only recorded `ritual-files/` objects and refuses generic
writes (`src/files/storage.ts`). Storage and Gateway env load lazily, on
the paths that use them, since `.env.ci` has neither. The existing purges
admit only their own prefixes, so they cannot touch these.

About 8 to 15 KB a clip; all four styles for one voice is 5,864 distinct
readings, 50 to 90 MB, so pruning can wait. A prune script (keys no
current reading produces) comes with the pre-render script.

### D4. The limits

`SAY_CLIENT` (client, 100 renders a day) and `SAY_POOL` (pool, 2,000 a
day), as Gadi chose (C), reserved together and recorded in
`src/limits/README.md`. They do not draw on the readers' daily AI
allowance (E). Plays of stored clips never count; a failed render stays
counted.

**What a render costs (S2, measured 30 November 2026).** ElevenLabs
through the Gateway bills the whole phoneme tag: 61 characters cost
$0.00244 and the bare word (8) $0.00032, both exactly $0.00004 a
character. With the fixed fallback letter, a tag averages 50
characters and is at most 71 (measured as built), so a render is
~$0.002 and at most ~$0.0028; the whole set for George (5,864 distinct
readings) is ~$12, and the pool bounds a day at ~$5.70. Azure,
by its documentation, bills all SSML markup except `<speak>` and
`<voice>`, so the tag counts there too: at its standard neural rate
(about $15 a million characters, to be confirmed on Azure's pricing
page) Andrew's whole set is ~$5.

Query-string variants of a stored clip's URL miss the CDN and each cost
a function call and a storage read, never a render. A Vercel Firewall
rule on `/api/enochian/say/*` would stop that; it is the owner's, and
goes in the README's "Outside the app" table either way.

### D5. The entry

A speaker button beside the respelling, in the chosen style, wherever a
reading is shown (the dictionary, the entry popup, the tablets' names,
the translator's word list). States: idle, loading, playing, and failed
with a message (a refusal says when to try again). One shared `<audio>`
element: the tap handler calls `play()` on it at once, which unlocks
iOS, then sets the clip and plays when the fetch resolves. A line under
it names the voice ("a synthetic voice, George, reading the IPA"). With
two voices, a choice beside it, held in the component (George first),
not the URL. A heard clip replays from the browser's HTTP cache
(immutable); the service worker never caches `/api/` routes and is not
changed for this. The speaker needs a secure context (Web Crypto), so it
is absent over a LAN `http://` address.

## Spikes

- **S1 (deferred by Gadi, 30 November). The voice reads our IPA.**
  Render 30 words chosen to stress it through the renderer D1 describes
  (SONF, OD, ZODACARE, CAOSGO, words with a final voiced consonant, X
  "ex" and "tz", the Dee styles' quu, 1580s vowels aː eː ɔː iu): does
  George honour the phoneme tags in all four styles, the syllable
  points, ˈ, long marks? The yod he put before uː ("son-yoof") is in the
  adapter's hands (D1), not the rules'. About $0.10. Gadi listens.
- **S2 (done, 30 November). Is the phoneme tag billed?** Yes, every
  character of it (D4): ~$13 a voice for ElevenLabs, not ~$1.30. Two
  calls, $0.00276; the script and clips are in the spike's notes
  (`work/plan/s2/`).

## Review (30 November 2026)

A Fable review (value, then correctness), its main claims checked
against the code before they went in. Taken in full:

- The route voiced any string of letters (`pronounce()` accepts
  `/^[A-Za-z]+$/`), so the pool bounded renders, not dollars, and a
  voice ignoring the tag would speak the request's text: only a
  dictionary headword now (I1, D2 step 1).
- The files adapter refuses these objects: a storage module of its own
  (D3).
- The service worker never caches `/api/`: the offline claim is gone
  (D5).
- A stale page's key would 404 for every clip after any adapter change:
  stored clips are served by key first (D2 step 2).
- The tag's fallback word wasn't in the key: the adapter takes the IPA
  alone (I3).
- iOS unlock, every non-200 `no-store`, HEAD, a bad render stored for
  a year, `generateSpeech`'s default two retries, old Safari, the
  referrer, a secure context, the counts (5,864 distinct readings, not
  6,201).
- Cut: `&voice=` in the URL, a runtime check for Andrew's key, a
  separate "refused" state.

## For Gadi

A. ~~Voices~~: George and Andrew.
B. ~~Styles~~: all four.
C. ~~Limits~~: 100 a client, 2,000 for the site.
D. ~~Ceiling~~: 1,200 counted lines.
E. ~~Which allowance~~: their own limit, like site search (Gadi,
   30 November). His rule of 15 November puts every AI call a reader
   triggers on their daily allowance, with search the one exception
   because it is one short call used site-wide; a render is the same,
   and once made its clip serves every reader. `src/limits/README.md`
   says so beside the two policies.

## Not in this plan

- Pre-rendering the full sets and pruning (decision 2, later).
- The Keys read aloud with the words lit as they are said (plan three);
  this plan's key, storage and voices are what it will build on.
- A reader's own choice of voice remembered on the device (as with
  `?say=`, the URL only).
- **A speaker on the Enochian translator** (Gadi, 30 November), to voice
  a translation the way Google Translate's speaker does. Deferred until
  the dictionary audio and plan three are done. It breaks I1 (a
  translation is the reader's text, not a fixed reading), so it needs
  its own plan: whose allowance it draws on, a length cap, and whether
  it is built from the per-word clips or rendered whole.

## As built (1 December 2026, `gate/113-pronunciation-audio`)

| Commit | What |
| --- | --- |
| `ca598e64` | The voices, the adapter (`voiceInput`: `ɡ`, no syllable points, fixed fallback `x`), the key (`key.ts`, Web Crypto) and the server's render (`render.ts`: George through the Gateway, `mp3_44100_64`, `maxRetries: 0`; Andrew through Azure REST) and clip storage (`storage.ts`, Loom's raw S3 storage under `pronunciation/`) |
| `5ffa9ba7` | The route (`/api/enochian/say/[voice]/[style]/[word]/[key]`), `SAY_CLIENT` and `SAY_POOL`, and their rows in `src/limits/README.md` |
| `bf673d09` | The speaker (`dictionary/Speaker.tsx`) in `Pronunciation.tsx`, so on every page that shows a reading; Hebrew labels |
| `26aabb0f` | The review's route fixes: `s-maxage` on a stored clip (Vercel's CDN keeps a function's response only for that, as the angel sigils found), the render no longer cancelled by the reader leaving, the store in `after()`, `maxDuration` 45 |
| `9f175c46` | The review's speaker fixes: a stale or superseded tap, playback stopped on unmount, honest refusal messages |

**Reviews.** Opus 5.5 (high), independent: nothing critical; I1, the
reservation before every render and `no-store` on every non-200 hold.
Its findings are the last two commits. A script over the dictionary
found 5,864 distinct IPA strings giving 5,864 distinct keys, every clip
URL round-tripping to a headword, and no IPA character that needs
escaping in SSML.

**Checked.** The full test suite and the quick gate on `9f175c46`. A
real render through the module (ZACAR, GD · Regardie: a playable 7.6 KB
MP3 at 64 kbps, about $0.002), whose key matched the one the browser
asked for. The entry at 375 px (dark) and 1,440 px (light): the speaker
is a 44 px target on a phone, nothing scrolls sideways, and with no
storage configured a tap gets 503 and says so.

**Not checked.** A real R2 read and write (that would write to the
production bucket from a dev server); iOS and Safari (no device); the
CDN's caching on a deployment; Andrew (no key); whether George honours
the phoneme tag for every style (S1, deferred).

**Counted lines:** 886, against the ceiling of 1,200.

**For the owner.** Andrew goes live when `AZURE_SPEECH_KEY` and
`AZURE_SPEECH_REGION` are in magickli's environment and his entry is
added to `voice/voices.ts`. The optional firewall rule on
`/api/enochian/say/*` is in the limits README's "Outside the app" table.

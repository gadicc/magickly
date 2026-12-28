# Enochian pronunciation: the measuring scripts

How plan 111 measured its Golden Dawn figures from two readers'
recordings of the Keys (`src/app/enochian/pronunciation/agreement.ts`,
shown on `/enochian/pronunciation/golden-dawn`), so anyone with a copy of
the recordings can repeat or extend them.

Every reading the scripts score comes from the site's own engine,
`src/app/enochian/pronunciation/pronounce.ts`, through
`pnpm enochian:pronounce` (plan 111, I4): no script here holds a copy of
the rules. A variant a figure needs (a final with and without its vowel,
the added vowels shortened) is made from the engine's trace and its
tables, never from rules of its own.

## What is committed, and what never is

- Committed: the scripts, `recordings.json` (each recording's name,
  source, file name, SHA-256 and start offset; the model's source,
  revision and SHA-256) and `results/`.
- For both readers, `results/` holds aggregate findings. The phonetic
  analysis of each word stays in the private work directory. Plan 111
  originally made an exception for Crowley on an unverified assumption
  about the recordings' US copyright status.
- Never committed: audio, clips, emissions, the aligned words
  (`<work>/aligned/*.json` holds each reader's words with timings and
  what was heard), or anything from a copyrighted lexicon.

The work directory defaults to `.private/enochian-pronunciation/`, which
git ignores. Pass `--work DIR` to put it elsewhere.

## The recordings

| Name | Reader | Where to get it |
| --- | --- | --- |
| `crowley-1`, `crowley-2` | Aleister Crowley, the First and Second Keys | archive.org item `aleister-crowley-the-master-therion-speaks-restored`, files `01. The Call of the 1st Aethyr (Enochian).flac` and `03. The Call of the 2nd Aethyr (Enochian).flac` (the item calls them Aethyr Calls; they are Keys 1 and 2) |
| `regardie-1` … `regardie-11` | Israel Regardie, Keys 1 to 11 | *The World of Enochian Magic* (Original Falcon), CD 15, tracks `10 1st Key (Enochian).mp3` … `31 11th Key (Enochian).mp3`; in copyright, so buy your own copy |

**Crowley's session.** The [restoration notes](https://archive.org/details/aleister-crowley-the-master-therion-speaks-restored)
describe cylinders from the 1910s and 1920s. We prefer the
[27 October 1942 entry](https://aleistercrowleytimeline.com/Years/1942.html#:~:text=Tuesday%2C%2027%20October%201942)
for Levy's Sound Studios, London, because it specifically identifies
both Keys in both languages. We have no transfer history connecting
these files to the session. Neither the date nor the uploader's
licence establishes permission to reuse the original recordings.
See [plan 120](../../plans/120-historical-voices.md#dating-crowleys-keys)
for the conflicting accounts. Use a lawfully held copy.

`recordings.json` has each file's SHA-256 and the second at which its
Key begins (after the readers' English introductions). The scripts refuse
a file whose SHA-256 differs; a different rip of the CD will, so pass
`--unchecked` to use it anyway, knowing the figures may move a little.
Keep the files where they are and name their directories with
`--audio-dir` (once per directory); nothing is copied.

## Environment

Measured on 30 November 2026, CPU only (no GPU needed):

- Python 3.12.14 with `torch` 2.15.0+cpu, `numpy` 2.5.5, `transformers`
  5.24.1 (and its `tokenizers` 0.23.3, `safetensors` 0.8.0,
  `huggingface_hub` 2.5.0); nothing else outside the standard library;
- `ffmpeg` (n9.0.2) on the path, to decode the audio;
- Node 24 and this repository installed (`pnpm install`), for the engine;
- the model `facebook/wav2vec2-xlsr-53-espeak-cv-ft` at revision
  `2c733782da5604684829819a5eb744c193fe9398` (Apache-2.0), a phoneme
  recogniser that writes IPA; `pytorch_model.bin` is checked against
  its SHA-256.

The environment was made with uv (0.13.6):

```bash
uv venv --python 3.12 ~/venvs/enochian
uv pip install --python ~/venvs/enochian torch==2.15.0 \
  --index-url https://download.pytorch.org/whl/cpu
uv pip install --python ~/venvs/enochian numpy==2.5.5 transformers==5.24.1
~/venvs/enochian/bin/hf download facebook/wav2vec2-xlsr-53-espeak-cv-ft \
  --revision 2c733782da5604684829819a5eb744c193fe9398 \
  --local-dir ~/models/xlsr-espeak
```

Run the scripts from this directory with that Python (`python` below),
under Node 24 (`nvm use`): they call the engine through Node.

## The steps

0. **The engine's readings.** `pnpm -s enochian:pronounce --json --keys`
   prints every row of every Key (Dee's word, Crowley's printed form and
   its marker) with the engine's reading in all four styles and the
   trace; `--json WORD …` reads words, `--json --tables` gives the GD
   letter sounds. The scripts call it themselves.
1. **Emissions**, `emit.py`: for each 20 ms of a recording, the model's
   log-probability of every phoneme token, in 20 s windows stitched with
   2 s of overlap, with the model's vocabulary copied beside them (every
   later step checks its SHA-256). The only slow step (about 20 s a Key on
   24 cores); re-made on 30 November 2026, all thirteen were identical to
   the spike's.

   ```bash
   python emit.py --model ~/models/xlsr-espeak \
     --audio-dir ~/audio/crowley --audio-dir ~/audio/regardie
   ```

2. **Alignment and scores**, `align.py`: Crowley's printed forms of each
   Key, read letter by letter as IPA, are aligned to the emissions in one
   pass from the Key's start (CTC Viterbi), which places each word. Per
   word: GOP (how well the frames fit the print: the mean, over the
   word's frames, of its token's log-probability less the frame's best;
   above −1.5 counts as heard clearly), the phones the model hears, and
   the CTC loss of each candidate reading (the engine's two GD styles and
   Crowley's print) over the word, extended to the next word's start so
   that a vowel he does not print is not cut off. Lower loss fits better.
   A reading is tokenised piece by piece (a letter of the print, a step
   of the engine's trace): the model's symbols span many languages, and
   matching across pieces would read O-QUO's u and o, or T and H, as one
   sound. `findstart.py NAME` suggests a Key's start offset.
3. **The figures**, one script each, writing `results/`:

   | Figure (`agreement.ts`) | Script | Needs |
   | --- | --- | --- |
   | `gd.styles` | `figure_styles.py` (also `<work>/crowley-words.json`, private) | step 2 |
   | `gd.finals` | `figure_finals.py` | step 2 |
   | `gd.final-e` | `figure_final_e.py` | step 2 |
   | `gd.added-vowels` | `figure_added_vowels.py` | step 2 |
   | `gd.stress` | `figure_stress.py --audio-dir …` | step 2 and the audio (loudness and pitch) |
   | `gd.crowley-print` | `figure_crowley_print.py` | the engine only |

4. **The word sets**, `figure_words.py`: writes
   `src/app/enochian/pronunciation/data/figureWords.json`, the words each
   figure rests on (word lists only). `agreement.test.ts` hashes the
   engine's readings of them (and the trace and tables where the script
   reads those), so a rule change that alters them fails until the
   figures are measured again: rerun steps 2 to 4, copy the new values
   into `agreement.ts`, and take the new hash from the failing test. Each
   figure there also names the paths in `results/` of the numbers it
   quotes, and the test checks them against these files.

Each script's opening comment says exactly what it counts. Two readings
are compared only where the model's symbols for them differ (the print's
short ɑ and the rules' ɑː are one symbol); equal losses that remain are
counted apart as ties.

## Caveats

- The recogniser was trained on modern speech. Historical recordings
  and Enochian both test its limits. Only words heard clearly count,
  and each figure describes a tendency.
- A word's "heard" phones are read from its aligned frames widened by
  three frames each side, and its scores from its frames up to the next
  word's start, so either can take in a sound of the next word.
- Stress is measured on the vowels of Crowley's printed form, not on the
  engine's readings; its hash guards only the word set.

## What moved from the spike

The spike measured the figures with its own copy of the rules; the
scripts here measure them on the engine. Where that moved a figure:

- `gd.finals`: the spike counted D, P and S by comparing the two styles
  on words ending in each letter (54:11, 7:0, 13:8), which differ in
  more than the final. Trying each final both ways with nothing else
  changed gives D 61:11, P 13:0, S 18:13; Q is 3:1 bare where the spike
  had 4:0, and Crowley's finals 24:19 bare where it had 19:10, two
  counts it left no script for. X ex, "two words" in the spike, is 5:0
  on five words.
- `gd.crowley-print`: the spike's 389 of 650 used its first, simpler
  rules (every final voiced, X always "tz"). The engine's Crowley style,
  which voices a final only in words of two or more vowels, matches 344;
  its Regardie style 385.
- Tokenising piece by piece (30 November) made two more of Regardie's
  words clear (301), which moved several counts by one; comparing
  readings as the model hears them turned the 23 ties on Crowley's Keys
  into no ties ("37:26" became 37:15).

## Your own lexicon

`lexicon.py YOUR.tsv` scores the engine's Dee style against a lexicon
you own (one `WORD<TAB>IPA` line per word): readings, syllable counts,
consonants and stress equal, counts only. The published `dee.lexicon`
figure was measured privately on the same four counts against a lexicon
in copyright, with a converter from its respelling to IPA that is not
committed; neither its words nor its readings are in the repository.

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
- `results/` holds **counts only for Regardie** (decision A): never what
  he was heard to say word by word, no per-word rows, no timings. For
  Crowley's cylinders, which are in the US public domain,
  `results/crowley-words.json` gives every word: its GOP, the phones
  heard and the readings that fit best.
- Never committed: audio, clips, emissions, the aligned words
  (`<work>/aligned/*.json` holds each reader's words with timings and
  what was heard), or anything from a copyrighted lexicon.

The work directory defaults to `.private/enochian-pronunciation/`, which
git ignores. Pass `--work DIR` to put it elsewhere.

## The recordings

| Name | Reader | Where to get it |
| --- | --- | --- |
| `crowley-1`, `crowley-2` | Aleister Crowley, the First and Second Keys, wax cylinders | archive.org item `aleister-crowley-the-master-therion-speaks-restored`, files `01. The Call of the 1st Aethyr (Enochian).flac` and `03. The Call of the 2nd Aethyr (Enochian).flac` (the item calls them Aethyr Calls; they are Keys 1 and 2) |
| `regardie-1` … `regardie-11` | Israel Regardie, Keys 1 to 11 | *The World of Enochian Magic* (Original Falcon), CD 15, tracks `10 1st Key (Enochian).mp3` … `31 11th Key (Enochian).mp3`; in copyright, so buy your own copy |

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
   2 s of overlap. The only slow step (about 20 s a Key on 24 cores).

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
   `findstart.py NAME` suggests a Key's start offset.
3. **The figures**, one script each, writing `results/`:

   | Figure (`agreement.ts`) | Script | Needs |
   | --- | --- | --- |
   | `gd.styles` | `figure_styles.py` (also `crowley-words.json`) | step 2 |
   | `gd.finals` | `figure_finals.py` | step 2 |
   | `gd.final-e` | `figure_final_e.py` | step 2 |
   | `gd.added-vowels` | `figure_added_vowels.py` | step 2 |
   | `gd.stress` | `figure_stress.py --audio-dir …` | step 2 and the audio (loudness and pitch) |
   | `gd.crowley-print` | `figure_crowley_print.py` | the engine only |

4. **The word sets**, `figure_words.py`: writes
   `src/app/enochian/pronunciation/data/figureWords.json`, the words each
   figure rests on (word lists only). `agreement.test.ts` hashes the
   engine's readings of them, so a rule change that alters a reading
   fails until the figures are measured again: rerun steps 2 to 4, copy
   the new values into `agreement.ts`, and take the new hash from the
   failing test.

Each script's opening comment says exactly what it counts. Ties (equal
loss: two readings the model cannot tell apart) are counted apart, and
in `gd.styles`'s "print fits him best (37:26)" they count against the
print.

## Not yet measured on the engine

Two published figures still rest on the spike's own copy of the rules
(`measuredOn: "spike"` in `agreement.ts`), because measuring them on the
engine moves them by more than a count or two:

- `gd.finals`: the spike counted D, P and S by comparing the two styles
  on words ending in each letter, which `figure_finals.py` repeats exactly
  (54:11, 7:0, 13:8). Its own measure tries each final both ways with
  nothing else changed: L stays 14:8 bare, but Q is 3:1 bare where the
  spike had 4:0, and Crowley's finals 24:19 bare where it had 19:10, a
  measure the spike left no script for.
- `gd.crowley-print`: the spike's 389 of 650 used its first, simpler
  rules (every final voiced, X always "tz"). The engine's Crowley style,
  which voices a final only in words of two or more vowels, matches 344;
  its Regardie style 385.

## Your own lexicon

`lexicon.py YOUR.tsv` scores the engine's Dee style against a lexicon
you own (one `WORD<TAB>IPA` line per word): readings, syllable counts,
consonants and stress equal, counts only. The published `dee.lexicon`
figure was measured privately on the same four counts against a lexicon
in copyright, with a converter from its respelling to IPA that is not
committed; neither its words nor its readings are in the repository.

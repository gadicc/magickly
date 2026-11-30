"""Step 2: find each word in each recording and score the readings.

For each recording: the Key's words as Crowley printed them are aligned
to the emissions in one pass (CTC Viterbi over the whole Key, from the
recording's start offset), which gives each word its frames. Then, per
word:

- GOP (goodness of pronunciation): the mean, over the word's aligned
  frames, of its token's log-probability less the frame's best; a word
  above −1.5 is "heard clearly";
- the phones heard: the recogniser's own best tokens over the word;
- the CTC loss of each candidate reading over the word's window (its
  frames, extended to the next word's start): the engine's two GD styles
  and Crowley's print. Lower fits better. Each reading is also kept as
  the recogniser's symbols, so a figure can tell readings it cannot hear
  apart (the print's short ɑ and the rules' ɑː are one symbol).

Writes `<work>/aligned/<name>.json`. These files hold what each reader was
heard to say, word by word: they stay in the work directory and are never
committed (plan 111, decision A for Regardie). The engine's readings are
read fresh each run (`pnpm enochian:pronounce --json --keys`).

    python align.py [--work DIR] [NAME ...]
"""

import argparse
import json
from pathlib import Path

import numpy as np

import common

NEG = -1e30


def viterbi(emissions, target, blank):
    """The best CTC path for the token sequence: each frame's state.

    States alternate blank, token, blank …; a frame stays, moves one on, or
    skips a blank between two different tokens."""
    states = 2 * len(target) + 1
    ext = np.array([blank if s % 2 == 0 else target[s // 2] for s in range(states)])
    skip = np.zeros(states, bool)
    for s in range(2, states):
        skip[s] = ext[s] != blank and ext[s] != ext[s - 2]
    frames = emissions.shape[0]
    score = np.full((frames, states), NEG)
    back = np.zeros((frames, states), dtype=np.int8)
    score[0, 0] = emissions[0, ext[0]]
    score[0, 1] = emissions[0, ext[1]]
    for t in range(1, frames):
        prev = score[t - 1]
        stay = prev
        step = np.concatenate([[NEG], prev[:-1]])
        jump = np.where(skip, np.concatenate([[NEG, NEG], prev[:-2]]), NEG)
        options = np.stack([stay, step, jump])
        best = options.argmax(0)
        score[t] = options[best, np.arange(states)] + emissions[t, ext]
        back[t] = best
    s = states - 1 if score[-1, states - 1] > score[-1, states - 2] else states - 2
    path = [0] * frames
    for t in range(frames - 1, -1, -1):
        path[t] = s
        s -= int(back[t, s])
    return path


def heard(frames, tokens):
    """The recogniser's own reading of the frames: best tokens, repeats and blanks dropped."""
    out, previous = [], None
    for k in frames.argmax(1):
        if k != previous and k != tokens.blank:
            out.append(tokens.inverse[int(k)])
        previous = k
    return out


def gd_reading(reading):
    """What the figures need of a GD reading: its IPA and trace."""
    return reading and {"ipa": reading["ipa"], "trace": reading["trace"]}


def align(recording, rows, emissions, tokens):
    """The recording's words, each with its frames, GOP, phones heard and scores."""
    first_frame = int(recording["start"] / common.FRAME)
    end_frame = int(recording["end"] / common.FRAME) if recording["end"] else len(emissions)
    span = emissions[first_frame:end_frame]

    prints = [common.print_pieces(row["print"]) for row in rows]
    sequences = [tokens(pieces) for pieces in prints]
    target = [t for seq in sequences for t in seq]
    path = viterbi(span, target, tokens.blank)
    frames_of = {}  # target token index -> its frames
    for t, state in enumerate(path):
        if state % 2:
            frames_of.setdefault(state // 2, []).append(t)

    words, at = [], 0
    for row, pieces, seq in zip(rows, prints, sequences):
        indices = range(at, at + len(seq))
        at += len(seq)
        mine = [f for i in indices for f in frames_of.get(i, [])]
        gop = (float(np.mean([span[f, target[i]] - span[f].max()
                              for i in indices for f in frames_of.get(i, [])]))
               if mine else -99.0)
        words.append({
            "key": row["key"], "row": row["row"], "dee": row["dee"],
            "print": row["print"], "print_ipa": common.print_ipa(row["print"]),
            "print_pieces": pieces,
            # Frames counted from the start of the recording.
            "first": first_frame + (min(mine) if mine else 0),
            "last": first_frame + (max(mine) if mine else 0),
            "gop": gop,
            "tokens": [[tokens.inverse[target[i]],
                        first_frame + min(frames_of[i]) if i in frames_of else None,
                        first_frame + max(frames_of[i]) + 1 if i in frames_of else None]
                       for i in indices],
            "readings": {style: gd_reading(row["readings"][style])
                         for style in common.GD_STYLES},
        })
    for i, word in enumerate(words):
        following = (words[i + 1]["first"] if i + 1 < len(words)
                     else min(end_frame, word["last"] + 25))
        # Scored from three frames before the word (never before the Key's
        # start) to the next word's start: the alignment is made on
        # Crowley's print, which cuts off a final vowel he does not print,
        # and the gap to the next word gives it back.
        word["window"] = [max(first_frame, word["first"] - 3),
                          max(word["last"] + 4, following)]
        own = emissions[max(first_frame, word["first"] - 3):word["last"] + 4]
        word["heard"] = heard(own, tokens)
        frames = common.window(emissions, word)
        candidates = {style: common.trace_pieces(r["trace"])
                      for style, r in word["readings"].items() if r}
        candidates[common.PRINT] = word["print_pieces"]
        # What the recogniser can tell apart: two readings with the same
        # symbols are one reading to it, whatever their IPA.
        word["symbols"] = {name: tokens.symbols_of(pieces)
                           for name, pieces in candidates.items()}
        word["loss"] = {name: common.ctc_loss(frames, tokens(pieces), tokens.blank)
                        for name, pieces in candidates.items()}
    return words


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    parser.add_argument("names", nargs="*", help="recordings or readers (default all)")
    args = parser.parse_args()

    config = common.load_config()
    rows = common.engine_keys()
    out = Path(args.work) / "aligned"
    out.mkdir(parents=True, exist_ok=True)
    for recording in common.recordings(config, args.names):
        emissions, vocab = common.load_emissions(args.work, recording["name"])
        tokens = common.Tokens(vocab)
        words = align(recording, common.spoken_rows(rows, recording["key"]),
                      emissions, tokens)
        data = {"name": recording["name"], "reader": recording["reader"],
                "key": recording["key"], "words": words}
        (out / f"{recording['name']}.json").write_text(
            json.dumps(data, ensure_ascii=False, indent=1))
        clear = sum(1 for w in words if common.clear(w))
        print(f"{recording['name']}: {len(words)} words, {clear} heard clearly")


if __name__ == "__main__":
    main()

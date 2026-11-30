"""Figure gd.stress: which syllable does each reader stress?

Neither Crowley's print nor the rules mark stress, so it is measured from
the sound. For every word with GOP above −2.0 and two or more vowels in
Crowley's printed form, each vowel's stretch (half-way to the sounds on
either side) is given three measures: its loudest frame (dB), its median
pitch (autocorrelation, 70–300 Hz) and its length; each is z-scored within
the word and the three summed. The vowel with the highest sum is the
stressed one. Also measured without length, which the reader may stretch
for other reasons.

Counts only: by number of syllables, where the stress fell (first,
second-to-last, last, earlier); how often a fixed rule would have been
right; and on Keys 1 and 2, which both read, how often the two readers
stress the same syllable of the same word. Needs the audio, not only the
emissions (loudness and pitch), checked against `recordings.json`.

    python figure_stress.py --audio-dir DIR [--audio-dir DIR] [--work DIR] [--unchecked]
"""

import argparse
import collections

import numpy as np

import common

STRESS_GOP = -2.0
VOWELS = {"ɑː", "ɛ", "i", "oʊ", "u", "a", "e", "o", "iː", "uː", "eɪ", "aɪ"}
SAMPLES_PER_FRAME = 320
RATE = 16000


def features(samples):
    """Per 20 ms frame: loudness (dB over 50 ms) and pitch (Hz, or NaN where unvoiced)."""
    frames = len(samples) // SAMPLES_PER_FRAME
    loudness = np.empty(frames)
    pitch = np.full(frames, np.nan)
    shortest, longest = RATE // 300, RATE // 70
    for t in range(frames):
        centre = t * SAMPLES_PER_FRAME + SAMPLES_PER_FRAME // 2
        seg = samples[max(0, centre - 400):centre + 400]
        loudness[t] = 20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-9)
        if len(seg) < 800:
            continue
        seg = seg - seg.mean()
        ac = np.correlate(seg, seg, "full")[len(seg) - 1:]
        if ac[0] <= 0:
            continue
        ac = ac / ac[0]
        lag = shortest + int(np.argmax(ac[shortest:longest]))
        if ac[lag] > 0.45:
            pitch[t] = RATE / lag
    return loudness, pitch


def z(values):
    values = np.asarray(values, float)
    spread = np.nanstd(values)
    if not spread or np.isnan(spread):
        return np.zeros_like(values)
    return (values - np.nanmean(values)) / spread


def measurable(word):
    """The word's aligned tokens and which are vowels, or None when it cannot be measured."""
    tokens = [t for t in word["tokens"] if t[1] is not None]
    vowels = [i for i, t in enumerate(tokens) if t[0] in VOWELS]
    if word["gop"] <= STRESS_GOP or len(vowels) < 2:
        return None
    return tokens, vowels


def stressed(word, loudness, pitch):
    """The stressed vowel's index, with and without length, or None when not measurable."""
    if not measurable(word):
        return None
    tokens, vowels = measurable(word)
    starts = [t[1] for t in tokens]
    loud, high, length = [], [], []
    for i in vowels:
        a = (starts[i - 1] + starts[i]) // 2 if i > 0 else max(word["first"] - 2, starts[i] - 4)
        b = (starts[i] + starts[i + 1]) // 2 if i + 1 < len(starts) else min(word["last"] + 5, starts[i] + 8)
        b = max(b, a + 1)
        loud.append(loudness[a:b].max())
        voiced = pitch[a:b]
        high.append(np.nanmedian(voiced) if np.any(~np.isnan(voiced)) else np.nan)
        length.append(b - a)
    without = z(loud) + np.nan_to_num(z(high))
    return {"n": len(vowels), "all": int(np.argmax(without + z(length))),
            "no-length": int(np.argmax(without))}


def place(k, n):
    return "first" if k == 0 else "last" if k == n - 1 else "second-to-last" if k == n - 2 else "earlier"


def summary(measured, mode):
    """Where the stress fell, by syllable count, and how often each fixed rule is right."""
    buckets = {}
    for label, test in (("2", lambda n: n == 2), ("3", lambda n: n == 3), ("4+", lambda n: n >= 4)):
        sub = [m for m in measured if test(m["n"])]
        counts = collections.Counter(place(m[mode], m["n"]) for m in sub)
        buckets[label] = {"words": len(sub), **dict(counts.most_common())}
    rules = {"first": lambda m: 0, "second-to-last": lambda m: m["n"] - 2,
             "last": lambda m: m["n"] - 1}
    right = {name: sum(rule(m) == m[mode] for m in measured) for name, rule in rules.items()}
    return {
        "words": len(measured),
        "by syllables": buckets,
        "rule right": right,
        "rule right (%)": {name: common.percent(n, len(measured)) for name, n in right.items()},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--audio-dir", action="append", required=True)
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    parser.add_argument("--unchecked", action="store_true",
                        help="use a copy whose SHA-256 differs from recordings.json")
    args = parser.parse_args()

    config = common.load_config()
    by_name = {r["name"]: r for r in config["recordings"]}
    measured = collections.defaultdict(list)
    for name, rec in common.load_aligned(args.work).items():
        audio = common.find_audio(by_name[name], args.audio_dir, args.unchecked)
        loudness, pitch = features(common.decode_audio(audio))
        for w in rec["words"]:
            m = stressed(w, loudness, pitch)
            if m:
                measured[rec["reader"]].append({**m, "key": rec["key"], "row": w["row"]})

    # The same word in the same Key, counted with the same number of vowels.
    crowley = {(m["key"], m["row"], m["n"]): m for m in measured["crowley"]}
    agree = {}
    for mode in ("all", "no-length"):
        both = [(m, crowley[(m["key"], m["row"], m["n"])]) for m in measured["regardie"]
                if (m["key"], m["row"], m["n"]) in crowley]
        agree[mode] = {"words": len(both), "same syllable": sum(a[mode] == b[mode] for a, b in both)}

    common.write_result("gd-stress", {
        "figure": "gd.stress",
        "how": "words with GOP > −2.0 and two or more vowels in Crowley's print; the stressed vowel has the highest sum of z-scored loudness, pitch and length ('all') or loudness and pitch ('no-length'); counts only",
        "readers": {reader: {mode: summary(measured[reader], mode) for mode in ("all", "no-length")}
                    for reader in ("regardie", "crowley")},
        "agree, Keys 1 and 2": agree,
    })


if __name__ == "__main__":
    main()

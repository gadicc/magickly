"""Score the engine's Dee style against your own lexicon (figure dee.lexicon).

The published figure was measured against a modern reference lexicon in
copyright, privately: neither its words nor its readings enter the
repository (decision 13). To repeat the check with a lexicon you own, put
its readings in a TSV of your own, one word a line:

    WORD<TAB>IPA

with the IPA's syllables split by "." and "ˈ" before the stressed one,
as the engine writes its own (`pnpm enochian:pronounce`). Prints counts
only: readings equal, syllable counts equal, consonants equal, and the
stressed syllable where both have the same number of two or more. How a
lexicon's own respelling becomes IPA is yours to decide, and moves the
first and third figures most.

    python lexicon.py YOUR.tsv [--style dee-modern]
"""

import argparse
import re

import common

MARKS = re.compile(r"[ˈˌ.ː]")
VOWELS = set("aeiouyæɑɒɔəɛɜɪʊʌɐ")


def syllables(ipa):
    """The syllables of an IPA reading and the stressed one's index (None if unmarked)."""
    parts = ipa.split(".")
    stress = next((i for i, p in enumerate(parts) if "ˈ" in p), None)
    return [MARKS.sub("", p) for p in parts], stress


def consonants(ipa):
    return [ch for ch in MARKS.sub("", ipa) if ch not in VOWELS]


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("tsv")
    parser.add_argument("--style", default="dee-modern")
    args = parser.parse_args()

    theirs = {}
    with open(args.tsv, encoding="utf-8") as f:
        for line in f:
            if "\t" in line:
                word, ipa = line.rstrip("\n").split("\t")[:2]
                theirs[word.strip().upper()] = ipa.strip()
    ours = common.engine(*theirs)

    n = exact = count = cons = stress_n = stress_ok = 0
    for word, ipa in theirs.items():
        reading = ours.get(word, {}).get(args.style)
        if not reading:
            continue
        n += 1
        mine, my_stress = syllables(reading["ipa"])
        other, other_stress = syllables(ipa)
        exact += mine == other
        count += len(mine) == len(other)
        cons += consonants(reading["ipa"]) == consonants(ipa)
        if len(mine) == len(other) > 1 and other_stress is not None:
            stress_n += 1
            stress_ok += my_stress == other_stress

    def pct(a, b):
        return f"{a} of {b} ({a / b:.0%})" if b else "none"

    print(f"{n} words read ({len(theirs) - n} without a reading)")
    print(f"exact: {pct(exact, n)}; syllable count: {pct(count, n)}; "
          f"consonants: {pct(cons, n)}; stress: {pct(stress_ok, stress_n)}")


if __name__ == "__main__":
    main()

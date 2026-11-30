"""Figure gd.added-vowels: are the vowels the GD rules add long, short or a schwa?

The vowels the rules add are those of the Hebrew letter names: after a
consonant before another consonant, and after a voiced final (the trace's
`added` steps by rules gd.hebrew-vowel, gd.final-vowel and
gd.final-vowel-crowley; G's "jee" and Z's "zod(a)" are letter names said
whole and are left as they are). Each word heard clearly that has one is
scored in the reader's own style three ways, Dee's own vowels untouched:
the added vowels long (as the rules give them), short (eɪ→ɛ, ɑː→ʌ, uː→ʊ,
iː→ɪ, oʊ→ɒ) and as schwas. Then per letter: only that letter's added
vowels shortened, against all long (a tie counts for long).

    python figure_added_vowels.py [--work DIR]
"""

import argparse
import collections

import common

ADDED = {"gd.hebrew-vowel", "gd.final-vowel", "gd.final-vowel-crowley"}
SHORT = {"eɪ": "ɛ", "ɑː": "ʌ", "uː": "ʊ", "iː": "ɪ", "oʊ": "ɒ"}
STYLE_OF = {"regardie": "gd-regardie", "crowley": "gd-crowley"}


def is_added(step):
    return step["kind"] == "added" and step["rule"] in ADDED


def variant(trace, word, change, letter=None):
    """The reading with its added vowels changed (only `letter`'s, if given)."""
    out = []
    for step in trace:
        sound = step.get("sound", "")
        if is_added(step) and (letter is None or word[step["at"]] == letter):
            sound = change(sound)
        out.append(sound)
    return "".join(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    args = parser.parse_args()

    readers = {}
    for reader, style in STYLE_OF.items():
        best = collections.Counter()
        letters = collections.defaultdict(lambda: {"long": 0, "short": 0})
        for name, rec in common.load_aligned(args.work, reader).items():
            score = common.Scorer(args.work, name)
            for w in rec["words"]:
                reading = w["readings"][style]
                if not (common.clear(w) and reading):
                    continue
                trace, dee = reading["trace"], w["dee"].upper()
                if not any(is_added(s) for s in trace):
                    continue
                long = score(w, reading["ipa"])
                options = {
                    "long": long,
                    "short": score(w, variant(trace, dee, lambda v: SHORT.get(v, v))),
                    "schwa": score(w, variant(trace, dee, lambda v: "ə")),
                }
                best[min(options, key=options.get)] += 1
                for letter in sorted({dee[s["at"]] for s in trace if is_added(s)}):
                    one = score(w, variant(trace, dee, lambda v: SHORT.get(v, v), letter))
                    letters[letter.lower()]["long" if long <= one else "short"] += 1
        readers[reader] = {
            "style": style,
            "words": sum(best.values()),
            "best": {k: best[k] for k in ("long", "short", "schwa")},
            "by letter (long : short)": dict(sorted(letters.items())),
        }
    common.write_result("gd-added-vowels", {
        "figure": "gd.added-vowels",
        "how": "clear words (GOP > −1.5) with an added vowel, in the reader's own style: which of long, short and schwa added vowels fits best (lowest CTC loss); by letter, that letter's added vowels shortened against all long (ties count for long)",
        "readers": readers,
    })


if __name__ == "__main__":
    main()

"""Figure gd.crowley-print: how often the GD rules spell a word as Crowley printed it.

Crowley's *Equinox* I(8) prints the Keys in his own spelling, the vowels
he added written out ("Balata" for BALT). For every distinct pair of
Dee's word and Crowley's form in the Keys (a row joined to the one before,
or marked, is left out), the engine's reading in a GD style is spelled
back from its trace (each letter as Dee wrote it, Z "zod", X "tz", a G
before a consonant "ji", a Q said "kw" with no U after it "qu", each added
vowel as its letter) and compared letter for letter, C and K, I, Y and
J, U, V and W, G and J counting as one. A miss is counted by its edit
cost against the print (an added or dropped letter 1 or 2, a changed one
3). No recording is used.

    python figure_crowley_print.py
"""

import argparse
import collections
import re

import common

SPELL_VOWEL = {"ɑː": "a", "eɪ": "e", "uː": "u", "iː": "i", "oʊ": "o"}
SAME = {"c": "ck", "k": "ck", "i": "iyj", "y": "iyj", "j": "iyj",
        "u": "uvw", "v": "uvw", "w": "uvw"}


def letters(word):
    return re.sub(r"[^a-z]", "", word.lower())


def spell(reading):
    """A GD reading spelled back from its trace, as Crowley spelled his forms."""
    out = []
    trace = reading["trace"]
    for i, step in enumerate(trace):
        after = trace[i + 1] if i + 1 < len(trace) else {}
        if step["kind"] == "added":
            out.append(SPELL_VOWEL[step["sound"]])
        elif step["rule"] == "gd.z-zod":
            out.append("zod")
        elif step["rule"] == "gd.x-tz":
            out.append("tz")
        elif step["rule"] == "gd.x-ex":
            out.append("ex")
        elif step["rule"] == "gd.g-jee":
            out.append("j")
        elif step["letters"] == "Q" and step["sound"] == "kw" and after.get("letters") not in ("U", "V"):
            out.append("qu")  # a Q with no U written after it
        else:
            out.append(step["letters"].lower())
    return "".join(out)


def alike(a, b):
    return a == b or b in SAME.get(a, "") or {a, b} <= set("gj")


def same(spelled, printed):
    a, b = letters(spelled), letters(printed)
    return len(a) == len(b) and all(alike(x, y) for x, y in zip(a, b))


def cost(a, b):
    """Edit cost from a to b: an inserted letter 1, a dropped one 2, a changed one 3."""
    a, b = letters(a), letters(b)
    row = [j for j in range(len(b) + 1)]
    for i in range(1, len(a) + 1):
        previous, row[0] = row[0], 2 * i
        for j in range(1, len(b) + 1):
            current = min(previous + (0 if alike(a[i - 1], b[j - 1]) else 3),
                          row[j - 1] + 1, row[j] + 2)
            previous, row[j] = row[j], current
    return row[-1]


def pairs(rows):
    """Each distinct pair of Dee's word and Crowley's form, by its letters, with its first row."""
    out = {}
    for row in rows:
        if row["dee"] and row["print"] and not row["marker"]:
            out.setdefault((letters(row["dee"]), letters(row["print"])), row)
    return out


def main():
    argparse.ArgumentParser(description=__doc__.splitlines()[0]).parse_args()
    word_pairs = pairs(common.engine_keys())
    styles = {}
    for style in common.GD_STYLES:
        tally = collections.Counter()
        for row in word_pairs.values():
            reading = row["readings"][style]
            if not reading:
                tally["no reading"] += 1
                continue
            spelled = spell(reading)
            if same(spelled, row["print"]):
                tally["same"] += 1
            else:
                c = cost(spelled, row["print"])
                tally["off by 1" if c <= 1 else "off by 2" if c <= 2 else "off by more"] += 1
        styles[style] = {**dict(sorted(tally.items())),
                         "same (%)": common.percent(tally["same"], len(word_pairs))}
    common.write_result("gd-crowley-print", {
        "figure": "gd.crowley-print",
        "how": "distinct pairs of Dee's word and Crowley's printed form in the Keys (rows joined or marked left out); the engine's reading spelled back from its trace and compared letter for letter",
        "pairs": len(word_pairs),
        "words": len({row["dee"] for row in word_pairs.values()}),
        "styles": styles,
    })


if __name__ == "__main__":
    main()

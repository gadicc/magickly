"""Figure gd.styles: which reading fits each reader best.

Over the words heard clearly (GOP above −1.5), for each pair of readings
that differ on a word, which one has the lower CTC loss: the engine's
Regardie style against its Crowley style, and Crowley's print against
each. Equal losses (two spellings the recogniser cannot tell apart) are
ties. Regardie: counts only. Crowley: also every word, with the reading
that fits best and what was heard (`results/crowley-words.json`).

    python figure_styles.py [--work DIR]
"""

import argparse

import common

PAIRS = [("gd-regardie", "gd-crowley"),
         (common.PRINT, "gd-regardie"),
         (common.PRINT, "gd-crowley")]


def ipa_of(word, name):
    if name == common.PRINT:
        return word["print_ipa"]
    return word["readings"][name] and word["readings"][name]["ipa"]


def compare(words, a, b):
    """a's wins, b's wins and ties, over clear words where the two readings differ."""
    pairs = [(w["loss"][a], w["loss"][b]) for w in words
             if common.clear(w) and ipa_of(w, a) and ipa_of(w, b)
             and ipa_of(w, a) != ipa_of(w, b)]
    t = common.tally(pairs)
    return {a: t["a"], b: t["b"], "tie": t["tie"]}


def best(word):
    """The candidates with the lowest loss (several when tied)."""
    losses = {k: v for k, v in word["loss"].items() if v is not None}
    low = min(losses.values())
    return sorted(k for k, v in losses.items() if v == low)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    args = parser.parse_args()

    readers = {}
    for reader in ("regardie", "crowley"):
        words = [w for rec in common.load_aligned(args.work, reader).values()
                 for w in rec["words"]]
        readers[reader] = {
            "words": len(words),
            "clear": sum(1 for w in words if common.clear(w)),
            "pairs": [compare(words, a, b) for a, b in PAIRS],
        }
    common.write_result("gd-styles", {
        "figure": "gd.styles",
        "how": "per pair of readings: words where the first fits better, the second, and ties (equal CTC loss); clear words (GOP > −1.5) where the two readings differ",
        "readers": readers,
    })

    crowley = []
    for rec in common.load_aligned(args.work, "crowley").values():
        for w in rec["words"]:
            crowley.append({
                "key": w["key"], "dee": w["dee"], "print": w["print"],
                "gop": round(w["gop"], 3), "clear": common.clear(w),
                "heard": " ".join(w["heard"]),
                "readings": {name: ipa_of(w, name) for name in w["loss"]},
                "best": best(w),
            })
    common.write_result("crowley-words", {
        "what": "Crowley's cylinders (Keys 1 and 2, US public domain): every word aligned, its GOP, the phones the recogniser heard, and the candidate readings that fit best (lowest CTC loss; several when tied)",
        "words": crowley,
    })


if __name__ == "__main__":
    main()

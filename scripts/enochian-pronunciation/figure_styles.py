"""Figure gd.styles: which reading fits each reader best.

Over the words heard clearly (GOP above −1.5), for each pair of readings
the recogniser can tell apart on a word (their symbols differ: the
print's short ɑ and the rules' ɑː, or its stress mark, do not count),
which one has the lower CTC loss: the engine's Regardie style against its
Crowley style, and Crowley's print against each. Equal losses are
counted apart as ties. Regardie: counts only. Crowley: also every word,
with the reading that fits best and what was heard
(`<work>/crowley-words.json`, private).

    python figure_styles.py [--work DIR]
"""

import argparse
import json
from pathlib import Path

import common

PAIRS = [("gd-regardie", "gd-crowley"),
         (common.PRINT, "gd-regardie"),
         (common.PRINT, "gd-crowley")]


def ipa_of(word, name):
    if name == common.PRINT:
        return word["print_ipa"]
    return word["readings"][name] and word["readings"][name]["ipa"]


def compare(words, a, b):
    """a's wins, b's wins and ties, over clear words where the recogniser can tell a from b."""
    pairs = [(w["loss"][a], w["loss"][b]) for w in words
             if common.clear(w) and a in w["symbols"] and b in w["symbols"]
             and w["symbols"][a] != w["symbols"][b]]
    t = common.tally(pairs)
    return {a: t["a"], b: t["b"], "tie": t["tie"]}


def best(word):
    """The candidates with the lowest loss (several when tied, as readings the recogniser hears alike are)."""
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
            "pairs": {f"{a}/{b}": compare(words, a, b) for a, b in PAIRS},
        }
    common.write_result("gd-styles", {
        "figure": "gd.styles",
        "how": "per pair of readings: words where the first fits better, the second, and ties (equal CTC loss); clear words (GOP > −1.5) where the recogniser's symbols for the two readings differ",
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
    report = {
        "what": "Crowley's recordings (Keys 1 and 2, private analysis): every word aligned, its GOP, the phones the recogniser heard, and the candidate readings that fit best (lowest CTC loss; several when tied)",
        "words": crowley,
    }
    path = Path(args.work) / "crowley-words.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {path} (private)")


if __name__ == "__main__":
    main()

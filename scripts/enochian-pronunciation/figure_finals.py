"""Figure gd.finals: does a reader give a final consonant its vowel?

Two measures, over the words heard clearly, counted by the word's last
letter:

1. The final alone. Each word ending in a consonant whose ending the GD
   rules decide (not Z, X or G, which have rules of their own) is scored
   twice in the reader's own style, the two readings differing only at
   the end: voiced (the letter as the engine says it before a consonant,
   with its Hebrew name's vowel: D "dɑː", Q "kwoʊ") and bare (the letter
   as the engine says it at the end with no vowel: D "d", Q "k"). Counted
   voiced : bare, and ties. The stems come from the engine's trace and
   the two endings from its tables (`pnpm enochian:pronounce --json
   --tables`).
2. The styles by last letter (the spike's measure, kept for comparison):
   the Regardie style against the Crowley style on the words ending in
   that letter where the two readings differ anywhere.

    python figure_finals.py [--work DIR]
"""

import argparse
import collections

import common

FINAL_RULES = {"gd.final-vowel", "gd.final-vowel-crowley",
               "gd.final-bare", "gd.final-bare-crowley"}
STYLE_OF = {"regardie": "gd-regardie", "crowley": "gd-crowley"}


def endings(reading, tables):
    """The reading with its final voiced and bare, or None when the rules decide it otherwise."""
    trace = reading["trace"]
    last = max(step["at"] for step in trace if "at" in step)
    final = [s for s in trace if s.get("at") == last]
    if not any(s["rule"] in FINAL_RULES for s in final):
        return None
    letter = next(s for s in final if s["kind"] == "letters")
    stem = common.trace_ipa([s for s in trace if s.get("at") != last])
    c = letter["letters"].lower()
    voiced = stem + tables["gdConsonants"][c] + tables["gdHebrew"][c]
    return c, voiced, stem + letter["sound"]


def count(rows):
    """{letter: {a, b, tie}} from (letter, loss a, loss b) rows, letters sorted."""
    by = collections.defaultdict(list)
    for letter, a, b in rows:
        by[letter].append((a, b))
    return {letter: common.tally(by[letter]) for letter in sorted(by)}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    args = parser.parse_args()
    tables = common.engine_tables()

    readers = {}
    for reader, style in STYLE_OF.items():
        alone, styles = [], []
        for name, rec in common.load_aligned(args.work, reader).items():
            score = common.Scorer(args.work, name)
            for w in rec["words"]:
                if not common.clear(w):
                    continue
                reading = w["readings"][style]
                ends = reading and endings(reading, tables)
                if ends:
                    letter, voiced, bare = ends
                    alone.append((letter, score(w, voiced), score(w, bare)))
                r, c = (w["readings"][s] for s in ("gd-regardie", "gd-crowley"))
                if r and c and r["ipa"] != c["ipa"]:
                    styles.append((w["dee"][-1].lower(),
                                   w["loss"]["gd-regardie"], w["loss"]["gd-crowley"]))
        final = count(alone)
        readers[reader] = {
            "style": style,
            "final alone (voiced : bare)": {
                k: {"voiced": v["a"], "bare": v["b"], "tie": v["tie"]}
                for k, v in final.items()},
            "final alone, all letters": {
                "voiced": sum(v["a"] for v in final.values()),
                "bare": sum(v["b"] for v in final.values()),
                "tie": sum(v["tie"] for v in final.values())},
            "styles by last letter (gd-regardie : gd-crowley)": {
                k: {"gd-regardie": v["a"], "gd-crowley": v["b"], "tie": v["tie"]}
                for k, v in count(styles).items()},
        }
    common.write_result("gd-finals", {
        "figure": "gd.finals",
        "how": "clear words (GOP > −1.5) by last letter; 'final alone': the reader's own style with the final voiced against bare, nothing else changed; 'styles by last letter': the two styles where their readings of the word differ",
        "readers": readers,
    })


if __name__ == "__main__":
    main()

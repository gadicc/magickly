"""Figure gd.finals: does a reader give a final consonant its vowel, and how is X said?

Over the words heard clearly (GOP above −1.5), in the reader's own style:

1. The final alone. Each word ending in a consonant whose ending the GD
   rules decide (not Z, X or G, which have rules of their own) is scored
   twice, the two readings differing only at the end: voiced (the letter
   as the engine says it before a consonant, with its Hebrew name's
   vowel: D "dɑː", Q "kwoʊ") and bare (the letter as the engine says it
   at the end with no vowel: D "d", Q "k"). Counted voiced : bare by the
   last letter, and ties. The stems come from the engine's trace and the
   two endings from its tables (`pnpm enochian:pronounce --json --tables`).
2. X before a consonant or at the end, where the styles part: each such
   X is scored as the Regardie style says it ("ɛks") and as the Crowley
   style does ("ts", with "ɑː" before a consonant), the rest of the word
   unchanged. Both sounds come from the two styles' traces. Counted ex :
   tz, with the number of distinct words.

    python figure_finals.py [--work DIR]
"""

import argparse
import collections

import common

FINAL_RULES = {"gd.final-vowel", "gd.final-vowel-crowley",
               "gd.final-bare", "gd.final-bare-crowley"}
STYLE_OF = {"regardie": "gd-regardie", "crowley": "gd-crowley"}


def at(trace, i):
    return [s for s in trace if s.get("at") == i]


def endings(reading, tables):
    """The reading's pieces with the final voiced and bare, or None when the rules decide it otherwise."""
    trace = reading["trace"]
    last = max(step["at"] for step in trace if "at" in step)
    if not any(s["rule"] in FINAL_RULES for s in at(trace, last)):
        return None
    letter = next(s for s in at(trace, last) if s["kind"] == "letters")
    stem = common.trace_pieces([s for s in trace if s.get("at") != last])
    c = letter["letters"].lower()
    voiced = stem + [tables["gdConsonants"][c], tables["gdHebrew"][c]]
    return c, voiced, stem + [letter["sound"]]


def x_variants(word, style):
    """For each X the styles say differently: the reader's own reading with it said ex, and tz."""
    readings = word["readings"]
    if not all(readings[s] for s in common.GD_STYLES):
        return []
    ex_trace = readings["gd-regardie"]["trace"]
    tz_trace = readings["gd-crowley"]["trace"]
    own = readings[style]["trace"]
    out = []
    for step in ex_trace:
        if step["rule"] != "gd.x-ex":
            continue
        i = step["at"]
        before = common.trace_pieces([s for s in own if s.get("at", -1) < i])
        after = common.trace_pieces([s for s in own if s.get("at", -1) > i])
        out.append((before + common.trace_pieces(at(ex_trace, i)) + after,
                    before + common.trace_pieces(at(tz_trace, i)) + after))
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    args = parser.parse_args()
    tables = common.engine_tables()

    readers = {}
    for reader, style in STYLE_OF.items():
        finals = collections.defaultdict(list)
        xs, x_words = [], set()
        for name, rec in common.load_aligned(args.work, reader).items():
            score = common.Scorer(args.work, name)
            for w in rec["words"]:
                reading = w["readings"][style]
                if not (common.clear(w) and reading):
                    continue
                ends = endings(reading, tables)
                if ends:
                    letter, voiced, bare = ends
                    finals[letter].append((score(w, voiced), score(w, bare)))
                for ex, tz in x_variants(w, style):
                    xs.append((score(w, ex), score(w, tz)))
                    x_words.add(w["dee"])
        tallies = {k: common.tally(finals[k]) for k in sorted(finals)}
        tallies["all"] = common.tally([p for pairs in finals.values() for p in pairs])
        x = common.tally(xs)
        readers[reader] = {
            "style": style,
            "final": {k: {"voiced": v["a"], "bare": v["b"], "tie": v["tie"]}
                      for k, v in tallies.items()},
            "x": {"ex": x["a"], "tz": x["b"], "tie": x["tie"], "words": len(x_words)},
        }
    common.write_result("gd-finals", {
        "figure": "gd.finals",
        "how": "clear words (GOP > −1.5) in the reader's own style; 'final': by last letter, the final voiced against bare, nothing else changed ('all': every letter); 'x': each X before a consonant or at the end said ex against tz, and how many distinct words had one",
        "readers": readers,
    })


if __name__ == "__main__":
    main()

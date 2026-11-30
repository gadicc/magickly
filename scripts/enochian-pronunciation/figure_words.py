"""The words each figure rests on, for the site's figure test.

Writes `src/app/enochian/pronunciation/data/figureWords.json`: per set,
Dee's words (distinct, sorted), never what anyone was heard to say
(decision A). `agreement.test.ts` hashes the engine's readings of each
set, so a rule change that alters them fails until the figure is measured
again.

- regardie-clear, crowley-clear: words heard clearly (GOP above −1.5);
- stress: words whose stress could be measured (`figure_stress.py`);
- crowley-print: Dee's words in the pairs `figure_crowley_print.py` reads.

    python figure_words.py [--work DIR]
"""

import argparse
import json

import common
import figure_crowley_print
import figure_stress

OUT = common.REPO / "src" / "app" / "enochian" / "pronunciation" / "data" / "figureWords.json"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    args = parser.parse_args()

    aligned = common.load_aligned(args.work)

    def words(reader, keep):
        return sorted({w["dee"] for rec in aligned.values() if rec["reader"] == reader
                       for w in rec["words"] if keep(w)})

    stress = sorted(set(words("regardie", figure_stress.measurable))
                    | set(words("crowley", figure_stress.measurable)))
    print_pairs = figure_crowley_print.pairs(common.engine_keys())
    sets = {
        "regardie-clear": words("regardie", common.clear),
        "crowley-clear": words("crowley", common.clear),
        "stress": stress,
        "crowley-print": sorted({row["dee"] for row in print_pairs.values()}),
    }
    lines = [f"{json.dumps(name)}: {json.dumps(ws, ensure_ascii=False)}" for name, ws in sets.items()]
    OUT.write_text("{\n" + ",\n".join(lines) + "\n}\n")
    print(f"wrote {OUT.relative_to(common.REPO)}: "
          + ", ".join(f"{k} {len(v)}" for k, v in sets.items()))


if __name__ == "__main__":
    main()

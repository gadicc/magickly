"""Figure gd.final-e: how a reader says a word's final E.

For each word heard clearly that ends in E, the last vowel the recogniser
heard in it: the diphthong "ay" (eɪ, or aɪ, which it often hears for a
drawn-out eɪ), a plain "eh" (ɛ, e, eː, æ: Westcott's value) or something
else. Two selections of the words:

- printed: Crowley's printed form ends in E, whether Dee's word does or
  Crowley wrote out a vowel he added after the last consonant. This is
  the published figure: it asks how the readers say a written final E,
  which the rules give as eɪ.
- engine: the reader's own style ends in eɪ (Dee's final E, or the vowel
  the rules add after B, H, M, P, R), for comparison.

    python figure_final_e.py [--work DIR]
"""

import argparse
import collections
import re

import common

VOWELS = {"a", "aː", "ɑː", "ʌ", "ə", "ɐ", "e", "eː", "eɪ", "ɛ", "ɪ", "i", "iː",
          "aɪ", "oː", "oʊ", "ɔ", "o", "ʊ", "u", "uː", "ɚ", "æ", "ʉ", "ɔː", "aʊ"}
AY = {"eɪ", "aɪ"}
EH = {"ɛ", "e", "eː", "æ"}
STYLE_OF = {"regardie": "gd-regardie", "crowley": "gd-crowley"}


def printed(word, reader):
    return re.sub(r"[^a-z]", "", word["print"].lower()).endswith("e")


def engine(word, reader):
    reading = word["readings"][STYLE_OF[reader]]
    return bool(reading) and reading["trace"][-1].get("sound") == "eɪ"


def last_vowel(word):
    """ay, eh or other, by the last vowel heard; None when none was heard."""
    vowels = [p for p in word["heard"] if p in VOWELS]
    if not vowels:
        return None
    return "ay" if vowels[-1] in AY else "eh" if vowels[-1] in EH else "other"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    args = parser.parse_args()

    readers = {}
    for reader in ("regardie", "crowley"):
        words = [w for rec in common.load_aligned(args.work, reader).values()
                 for w in rec["words"] if common.clear(w)]
        readers[reader] = {}
        for name, select in (("printed", printed), ("engine", engine)):
            heard = collections.Counter(
                v for w in words if select(w, reader) and (v := last_vowel(w)))
            readers[reader][name] = {"words": sum(heard.values()),
                                     **{k: heard[k] for k in ("ay", "eh", "other")}}
    common.write_result("gd-final-e", {
        "figure": "gd.final-e",
        "how": "clear words (GOP > −1.5) ending in E, by the last vowel heard: ay (eɪ or aɪ), eh (ɛ, e, eː, æ) or other; 'printed': Crowley's printed form ends in E (the published figure); 'engine': the reader's style ends in eɪ",
        "readers": readers,
    })


if __name__ == "__main__":
    main()

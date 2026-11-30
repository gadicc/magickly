"""Suggest where a Key starts in one of Regardie's tracks.

Each of his Keys opens with a short English introduction ending in the
word "Enochian"; this finds the last "k-(y)ə-n" the recogniser hears in
the first seconds and suggests the moment after it. Nine of the offsets
in `recordings.json` are its suggestion; Keys 1 and 4 start later than
it suggests (14.6 s against 8.12, 11.3 s against 9.18), set by hand in
the spike. Crowley's two were set by hand.

    python findstart.py NAME [--within SECONDS] [--work DIR]
"""

import argparse

import common

CHI = {"j", "i", "iː", "ə"}
AN = {"ə", "n"}
NASAL = {"n", "m"}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("name")
    parser.add_argument("--within", type=float, default=30.0)
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    args = parser.parse_args()

    emissions, vocab = common.load_emissions(args.work, args.name)
    tokens = common.Tokens(vocab)
    heard, previous = [], None
    for t, k in enumerate(emissions[:int(args.within / common.FRAME)].argmax(1)):
        if k != previous and k != tokens.blank:
            heard.append((t * common.FRAME, tokens.inverse[int(k)]))
        previous = k
    found = None
    for i in range(len(heard) - 3):
        p = [s for _, s in heard[i:i + 4]]
        if p[0] == "k" and ((p[1] in CHI and p[2] in AN)
                            or (p[1] in {"j", "i"} and p[2] == "ə" and p[3] in NASAL)):
            found = heard[i + 3 if p[3] in NASAL else i + 2][0] + 0.06
    print(f"{found:.2f}" if found is not None else "not found")


if __name__ == "__main__":
    main()

"""Shared pieces of the measuring scripts (plan 111, D4).

Every reading a script scores comes from the site's own engine through
`pnpm enochian:pronounce` (I4); this module only asks for them, turns IPA
into the recogniser's tokens and scores a reading against a stretch of a
recording. Nothing here knows a pronunciation rule.
"""

import hashlib
import json
import re
import subprocess
from pathlib import Path

import numpy as np
import torch

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
RECORDINGS = HERE / "recordings.json"
RESULTS = HERE / "results"
DEFAULT_WORK = REPO / ".private" / "enochian-pronunciation"

FRAME = 0.02  # seconds per emission frame (320 samples at 16 kHz)
CLEAR_GOP = -1.5  # a word is "heard clearly" above this goodness of pronunciation
GD_STYLES = ("gd-regardie", "gd-crowley")
PRINT = "print"  # Crowley's printed form, as a candidate reading


# --- inputs -----------------------------------------------------------------


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def load_config():
    """`recordings.json`: the model and each recording, with their hashes."""
    return json.loads(RECORDINGS.read_text())


def recordings(config, names=None):
    """The recordings asked for by name (or by reader: "regardie"), else all."""
    out = config["recordings"]
    if names:
        out = [r for r in out if r["name"] in names or r["reader"] in names]
    return out


def find_audio(recording, audio_dirs, unchecked=False):
    """The local copy of a recording, checked against its SHA-256.

    A copy that differs (another rip of the same CD) is refused unless
    `unchecked`: its figures may then differ from the published ones."""
    for directory in audio_dirs:
        path = Path(directory) / recording["file"]
        if path.exists():
            if sha256(path) != recording["sha256"]:
                if not unchecked:
                    raise SystemExit(f"{path}: SHA-256 differs from recordings.json"
                                     " (--unchecked to use it anyway)")
                print(f"{path}: not the copy measured; figures may differ")
            return path
    raise SystemExit(
        f"{recording['name']}: {recording['file']!r} not found in {audio_dirs}"
    )


def decode_audio(path):
    """Mono 16 kHz float samples, decoded by ffmpeg."""
    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", str(path), "-map", "0:a",
         "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
        capture_output=True, check=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32)


def engine(*args):
    """`pnpm enochian:pronounce --json` with the arguments, parsed."""
    out = subprocess.run(
        ["node", "--import", "tsx", str(HERE / "pronounce.ts"), "--json", *args],
        cwd=REPO, capture_output=True, check=True, text=True,
    ).stdout
    return json.loads(out)


def engine_keys():
    """Every Key row with the engine's readings in all four styles."""
    return engine("--keys")


def engine_tables():
    """The engine's GD consonant sounds and letter-name vowels."""
    return engine("--tables")


def spoken_rows(rows, key):
    """A Key's rows in the order Crowley's print gives them, as the readers say them.

    A row whose form is printed with the row before (`joined`) or left out
    (`absent`) has no sound of its own, so it is not aligned."""
    return [
        r for r in rows
        if r["key"] == key and r["print"]
        and r["marker"] not in ("absent", "joined")
    ]


def check_vocab(path):
    """The model's vocabulary, checked against `recordings.json`."""
    if sha256(path) != load_config()["model"]["vocab_sha256"]:
        raise SystemExit(f"{path}: SHA-256 differs from the model's vocab.json")
    return json.loads(Path(path).read_text())


def load_emissions(work, name):
    """A recording's emissions (`emit.py`) and the vocabulary beside them."""
    emissions = np.load(Path(work) / "em" / f"{name}.npy")
    return emissions, check_vocab(Path(work) / "em" / f"{name}.vocab.json")


def load_aligned(work, reader=None):
    """The aligned words of each recording (`align.py`), by recording name."""
    out = {}
    for path in sorted((Path(work) / "aligned").glob("*.json")):
        data = json.loads(path.read_text())
        if reader is None or data["reader"] == reader:
            out[data["name"]] = data
    return out


def write_result(name, data):
    RESULTS.mkdir(exist_ok=True)
    path = RESULTS / f"{name}.json"
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {path.relative_to(REPO)}")


# --- Crowley's print as IPA -------------------------------------------------

# The print's letters as plain sounds: the alignment target, and the
# "print" candidate. This reads Crowley's own spelling (he wrote the added
# vowels out), so it is not a rule set.
PRINT_VOWELS = {"a": "ɑ", "e": "ɛ", "i": "i", "o": "oʊ", "u": "u"}
PRINT_CONSONANTS = {
    "b": "b", "c": "k", "d": "d", "f": "f", "g": "ɡ", "h": "h", "j": "dʒ",
    "k": "k", "l": "l", "m": "m", "n": "n", "p": "p", "q": "k", "r": "r",
    "s": "s", "t": "t", "v": "v", "z": "z", "x": "ks", "y": "j",
}


def print_pieces(form):
    """Crowley's printed form, one IPA piece a letter (tokenised apart: `Tokens`)."""
    return [PRINT_VOWELS.get(ch) or PRINT_CONSONANTS.get(ch, "")
            for ch in re.sub(r"[^a-z]", "", form.lower())]


def print_ipa(form):
    """Crowley's printed form as IPA, each vowel its own syllable, for showing.

    Stress goes on the second-to-last vowel; the recogniser ignores it."""
    syllables, current = [], ""
    for ch in re.sub(r"[^a-z]", "", form.lower()):
        if ch in PRINT_VOWELS:
            syllables.append(current + PRINT_VOWELS[ch])
            current = ""
        else:
            current += PRINT_CONSONANTS.get(ch, "")
    if current:
        if syllables:
            syllables[-1] += current
        else:
            syllables.append(current)
    if len(syllables) >= 2:
        at = -2 if len(syllables) > 2 else 0
        syllables[at] = "ˈ" + syllables[at]
    return "".join(syllables)


# --- readings from the engine's trace ---------------------------------------


def trace_pieces(trace):
    """A GD reading as its trace's sounds in order, one piece a step (the engine joins them)."""
    return [step["sound"] for step in trace if step.get("sound")]


# --- tokens and scores ------------------------------------------------------

# The recogniser writes long vowels with ː and the script ɡ; stress marks
# it does not know.
NORMALISE = [("ˈ", ""), ("ˌ", ""), (".", ""), ("ɑ", "ɑː"), ("ːː", "ː"),
             ("g", "ɡ")]


class Tokens:
    """IPA to the recogniser's token ids.

    A reading comes as pieces, one a sound of the trace or a letter of the
    print, and each piece is tokenised on its own, longest symbol first.
    The recogniser's inventory spans many languages ("uo", "ui", "th" are
    single tokens), so matching across the pieces would read O-QUO's
    u and o, or T and H, as one sound."""

    def __init__(self, vocab):
        self.vocab = vocab
        self.inverse = {v: k for k, v in vocab.items()}
        self.blank = vocab["<pad>"]
        self.symbols = sorted(
            (t for t in vocab if not t.startswith("<")), key=len, reverse=True
        )

    def __call__(self, pieces):
        out = []
        for ipa in pieces:
            for a, b in NORMALISE:
                ipa = ipa.replace(a, b)
            i = 0
            while i < len(ipa):
                for symbol in self.symbols:
                    if ipa.startswith(symbol, i):
                        out.append(self.vocab[symbol])
                        i += len(symbol)
                        break
                else:
                    i += 1  # a symbol the recogniser lacks: skipped
        return out

    def symbols_of(self, pieces):
        """The reading as the recogniser's symbols: two readings it cannot tell apart are equal."""
        return [self.inverse[t] for t in self(pieces)]


def window(emissions, word):
    """A word's scoring window (`align.py` sets it): its frames, extended to the next word."""
    return emissions[word["window"][0]:word["window"][1]]


def ctc_loss(frames, token_ids, blank):
    """CTC loss of a token sequence over the frames: lower fits better."""
    if not token_ids:
        return None
    log_probs = torch.from_numpy(np.ascontiguousarray(frames)).float()[:, None, :]
    return float(torch.nn.functional.ctc_loss(
        log_probs, torch.tensor([token_ids]), torch.tensor([log_probs.shape[0]]),
        torch.tensor([len(token_ids)]), blank=blank, reduction="sum",
        zero_infinity=True,
    ))


class Scorer:
    """Scores readings of a recording's words against its emissions."""

    def __init__(self, work, name):
        self.emissions, vocab = load_emissions(work, name)
        self.tokens = Tokens(vocab)

    def __call__(self, word, pieces):
        return ctc_loss(window(self.emissions, word), self.tokens(pieces),
                        self.tokens.blank)


def clear(word):
    return word["gop"] > CLEAR_GOP


def percent(part, whole):
    """A whole-number percentage, half rounded up, as the figures quote it."""
    return int(100 * part / whole + 0.5) if whole else None


def tally(pairs):
    """Wins of each of two readings, and ties, from (loss a, loss b) pairs."""
    a = sum(1 for x, y in pairs if x < y)
    b = sum(1 for x, y in pairs if y < x)
    return {"a": a, "b": b, "tie": len(pairs) - a - b}

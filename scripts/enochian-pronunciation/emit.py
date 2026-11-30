"""Step 1: the recogniser's emissions for each recording.

For every 20 ms frame of a recording, the log-probability of each of the
model's phoneme tokens (wav2vec2 CTC), saved as `<work>/em/<name>.npy` with
the model's vocabulary beside it. The slow step (about 20 s a Key on 24
CPU cores); everything later reads these files, so it runs once.

    python emit.py --model DIR --audio-dir DIR [--audio-dir DIR] [--work DIR]
                   [--unchecked] [NAME ...]

The audio, the model and its vocabulary are checked against
`recordings.json` first.
"""

import argparse
import shutil
from pathlib import Path

import numpy as np
import torch
from transformers import Wav2Vec2ForCTC

import common

RATE = 16000
SAMPLES_PER_FRAME = 320
WINDOW = 20 * RATE  # the model reads 20 s at a time
HOP = 18 * RATE  # with 2 s of overlap
EDGE = 50  # frames (1 s) dropped from the start of every window after the first


def emissions(model, samples):
    """Log-probabilities per frame over the whole recording, windows stitched."""
    samples = (samples - samples.mean()) / (samples.std() + 1e-7)
    windows = []
    with torch.inference_mode():
        for start in range(0, len(samples), HOP):
            segment = torch.from_numpy(samples[start:start + WINDOW].copy())[None]
            logits = model(segment).logits[0]
            windows.append((start, torch.log_softmax(logits, -1).numpy()))
            if start + WINDOW >= len(samples):
                break
    # Keep the first window whole; from each later one drop its first second
    # (the model's view of it is cut short), and stop each window where the
    # next one's kept frames begin.
    frames = []
    for i, (start, log_probs) in enumerate(windows):
        first = start // SAMPLES_PER_FRAME
        if i + 1 < len(windows):
            next_first = windows[i + 1][0] // SAMPLES_PER_FRAME
            log_probs = log_probs[:next_first - first + EDGE]
        frames.append(log_probs if i == 0 else log_probs[EDGE:])
    return np.concatenate(frames)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--model", required=True, help="the model's directory")
    parser.add_argument("--audio-dir", action="append", required=True)
    parser.add_argument("--work", default=common.DEFAULT_WORK)
    parser.add_argument("--unchecked", action="store_true",
                        help="use a copy whose SHA-256 differs from recordings.json")
    parser.add_argument("names", nargs="*", help="recordings or readers (default all)")
    args = parser.parse_args()

    config = common.load_config()
    model_dir = Path(args.model)
    if common.sha256(model_dir / config["model"]["file"]) != config["model"]["sha256"]:
        raise SystemExit("the model's SHA-256 differs from recordings.json")
    model = Wav2Vec2ForCTC.from_pretrained(model_dir).eval()
    common.check_vocab(model_dir / "vocab.json")

    out = Path(args.work) / "em"
    out.mkdir(parents=True, exist_ok=True)
    for recording in common.recordings(config, args.names):
        audio = common.find_audio(recording, args.audio_dir, args.unchecked)
        result = emissions(model, common.decode_audio(audio).copy())
        np.save(out / f"{recording['name']}.npy", result)
        # The vocabulary as the model gives it, byte for byte, so the
        # scripts that read the emissions can check it too.
        shutil.copyfile(model_dir / "vocab.json", out / f"{recording['name']}.vocab.json")
        print(f"{recording['name']}: {result.shape[0]} frames")


if __name__ == "__main__":
    main()

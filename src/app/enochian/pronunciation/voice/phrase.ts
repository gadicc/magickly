import "server-only";
import type { Run } from "@/app/enochian/translate/speak/run";
import { pronounce } from "../pronounce";
import type { StyleId } from "../rules";
import { renderInput, startsLikeMp3 } from "./render";
import { type Voice, voiceInput } from "./voices";

/**
 * The translator's speaker on the server (plan 116, §3 and §5): a run of
 * words rendered in one call a part, a phoneme tag a word, and the parts'
 * MP3s joined into one. Its own module, so `voices.ts` and the clips'
 * keys don't change: nothing here is stored or keyed.
 */

/**
 * What the voice is sent for a run (I1): each word's tag, from the
 * engine's reading of its letters in the style (as `voiceInput` makes a
 * clip's), joined by the run's marks. Nothing else from the request
 * reaches the voice: the words are A–Z and the marks one of three
 * (`parseRun`).
 */
export function phraseInput(style: StyleId, run: Run): string {
  let input = "";
  run.words.forEach((word, at) => {
    const reading = pronounce(word, style);
    if (!reading) throw new Error("phrase: a word has no reading");
    input += (at ? run.marks[at - 1] : "") + voiceInput(reading.ipa);
  });
  return input;
}

/** Renders a run (one part) in a voice, once, with no retry. */
export function renderPhrase(
  voice: Voice,
  style: StyleId,
  run: Run,
  signal: AbortSignal,
): Promise<Uint8Array> {
  return renderInput(voice, phraseInput(style, run), signal);
}

/**
 * The bytes an answer may take (§3): at least `min`, at most `base` plus
 * `perChar` a character of the part's input.
 */
const ANSWER_BYTES = { min: 1024, base: 4096, perChar: 400 };

/**
 * Whether a part's answer is an MP3 of a plausible size for its input of
 * `chars` characters: an ID3 tag or a frame's sync bits first, at least
 * 1 KB, and at most 4 KB plus 400 bytes a character. By characters, not
 * words, so a run of long words isn't refused (the spike's answers were
 * about 125 to 150 bytes a character, tags and the Info frame included).
 */
export function isMp3(bytes: Uint8Array, chars: number): boolean {
  const size = bytes.byteLength;
  return (
    size >= ANSWER_BYTES.min &&
    size <= ANSWER_BYTES.base + ANSWER_BYTES.perChar * chars &&
    startsLikeMp3(bytes)
  );
}

/**
 * A run cut into parts of at most `max` words (§5): whole sentences (a
 * `. ` ends one), packed greedily; a sentence longer than `max` is cut at
 * its commas, its clauses packed the same way; a clause longer than `max`
 * every `max` words. A run of `max` words or fewer is one part.
 */
export function partsOf(run: Run, max: number): Run[] {
  type Range = [start: number, end: number];
  const pieces = ([start, end]: Range, marks: readonly string[]): Range[] => {
    if (end - start <= max) return [[start, end]];
    const [mark, ...finer] = marks;
    const cut: Range[] = [];
    let from = start;
    for (let at = start; at < end - 1; at++)
      if (mark === undefined ? at - from + 1 === max : run.marks[at] === mark) {
        cut.push([from, at + 1]);
        from = at + 1;
      }
    cut.push([from, end]);
    if (mark === undefined) return cut;
    // Pack the smaller pieces back together while they fit.
    const packed: Range[] = [];
    for (const one of cut.flatMap((range) => pieces(range, finer))) {
      const last = packed.at(-1);
      if (last && one[1] - last[0] <= max) last[1] = one[1];
      else packed.push(one);
    }
    return packed;
  };
  return pieces([0, run.words.length], [". ", ", "]).map(([start, end]) => ({
    words: run.words.slice(start, end),
    marks: run.marks.slice(start, end - 1),
  }));
}

/** Layer III's bitrates in kbps by index: MPEG-1's, then MPEG-2 and 2.5's. */
const KBPS = {
  mpeg1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  mpeg2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES = [44_100, 48_000, 32_000];

/** One MPEG audio frame: where it is, how long, and its format. */
interface Frame {
  at: number;
  length: number;
  /** Version, layer, bitrate, sampling rate and channel mode, as bits. */
  format: number;
  /** Where an Info, Xing or VBRI header would start, from `at`. */
  info: number;
}

/** The Layer III frame at `at`, or undefined when there is none. */
function frameAt(bytes: Uint8Array, at: number): Frame | undefined {
  if (at + 4 > bytes.length) return undefined;
  const [a, b, c, d] = bytes.subarray(at, at + 4);
  if (a !== 0xff || (b & 0xe0) !== 0xe0) return undefined;
  const version = (b >> 3) & 3; // 3: MPEG-1, 2: MPEG-2, 0: MPEG-2.5
  const bitrate = c >> 4;
  const rate = (c >> 2) & 3;
  const layer3 = ((b >> 1) & 3) === 1;
  if (version === 1 || !layer3 || rate === 3 || bitrate % 15 === 0)
    return undefined;
  const mpeg1 = version === 3;
  const kbps = (mpeg1 ? KBPS.mpeg1 : KBPS.mpeg2)[bitrate];
  const hz = RATES[rate] / (mpeg1 ? 1 : version === 2 ? 2 : 4);
  const length =
    Math.floor(((mpeg1 ? 144_000 : 72_000) * kbps) / hz) + ((c >> 1) & 1);
  const mono = d >> 6 === 3;
  const sideInfo = mpeg1 ? (mono ? 17 : 32) : mono ? 9 : 17;
  const crc = b & 1 ? 0 : 2;
  return {
    at,
    length,
    format: ((b & 0x1e) << 16) | ((c & 0xfc) << 8) | (d & 0xc0),
    info: 4 + crc + sideInfo,
  };
}

const ascii = (bytes: Uint8Array, at: number, text: string) =>
  at >= 0 && [...text].every((one, i) => bytes[at + i] === one.charCodeAt(0));

/**
 * An MP3's audio frames, past its ID3v2 tag at the start, an Info, Xing
 * or VBRI frame first, and ID3v1 or APE tags at its end; undefined when
 * anything else is found between them, when there is nothing between
 * them, or when the ID3 tag's size runs past the end.
 */
export function mp3Frames(bytes: Uint8Array): Frame[] | undefined {
  let start = 0;
  let end = bytes.length;
  if (ascii(bytes, 0, "ID3") && end >= 10) {
    // Syncsafe: seven bits a byte.
    const size = [6, 7, 8, 9].reduce(
      (sum, at) => sum * 128 + (bytes[at] & 0x7f),
      0,
    );
    start = 10 + size + (bytes[5] & 0x10 ? 10 : 0);
    if (start > end) return undefined;
  }
  if (ascii(bytes, end - 128, "TAG")) end -= 128;
  if (ascii(bytes, end - 32, "APETAGEX")) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + end - 32);
    const size = view.getUint32(12, true);
    end -= size + (view.getUint32(20, true) & 0x8000_0000 ? 32 : 0);
  }
  if (start >= end) return undefined;
  const frames: Frame[] = [];
  for (let at = start; at < end; ) {
    const frame = frameAt(bytes, at);
    if (!frame || at + frame.length > end) return undefined;
    frames.push(frame);
    at += frame.length;
  }
  const first = frames[0];
  if (
    first &&
    (ascii(bytes, first.at + first.info, "Xing") ||
      ascii(bytes, first.at + first.info, "Info") ||
      ascii(bytes, first.at + 36, "VBRI"))
  )
    frames.shift();
  return frames;
}

/**
 * Joins parts' MP3s into one stream (§5): each part's audio frames, in
 * order, without the tags and Info frames that describe a part alone.
 * Undefined, a refusal, when a part isn't frames throughout or has none
 * (only its tags or Info frame, say), or when any frame's bitrate,
 * sampling rate or channel mode differs from the first's.
 */
export function joinMp3(parts: readonly Uint8Array[]): Uint8Array | undefined {
  const pieces: Uint8Array[] = [];
  let format: number | undefined;
  for (const part of parts) {
    const frames = mp3Frames(part);
    if (!frames?.length) return undefined;
    for (const frame of frames) {
      format ??= frame.format;
      if (frame.format !== format) return undefined;
      pieces.push(part.subarray(frame.at, frame.at + frame.length));
    }
  }
  if (!pieces.length) return undefined;
  const joined = new Uint8Array(pieces.reduce((n, one) => n + one.length, 0));
  let at = 0;
  for (const piece of pieces) {
    joined.set(piece, at);
    at += piece.length;
  }
  return joined;
}

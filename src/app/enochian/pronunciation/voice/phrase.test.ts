import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  type Mark,
  PART_WORDS,
  parseRun,
  type Run,
  runText,
} from "@/app/enochian/translate/speak/run";
import { pronounce } from "../pronounce";
import { STYLES } from "../rules";
import { VOICES, voiceInput } from "./voices";

vi.mock("server-only", () => ({}));
const generateSpeech = vi.fn();
vi.mock("ai", () => ({
  gateway: { speech: (id: string) => ({ speechModel: id }) },
  generateSpeech,
}));
const { isMp3, joinMp3, mp3Frames, partsOf, phraseInput, renderPhrase } =
  await import("./phrase");

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const at64 = fixture("silent-64k.mp3");
const at32 = fixture("silent-32k.mp3");

const run = (text: string) => parseRun(text) as Run;
const tag = (word: string, style = STYLES[0]) =>
  voiceInput((pronounce(word, style) as { ipa: string }).ipa);

describe("what the voice is sent (I1)", () => {
  it("is the words' tags joined by the run's marks", () => {
    expect(phraseInput("gd-regardie", run("zir IAD, GOHO. Madriax"))).toBe(
      `${tag("ZIR")} ${tag("IAD")}, ${tag("GOHO")}. ${tag("MADRIAX")}`,
    );
  });

  it("is tags and marks alone, in every style", () => {
    const shape =
      /^<phoneme alphabet="ipa" ph="[^"<>&]+">x<\/phoneme>((, |\. | )<phoneme alphabet="ipa" ph="[^"<>&]+">x<\/phoneme>)*$/;
    for (const style of STYLES) {
      const input = phraseInput(style, run("ZIR COMSELH, FETHARZI. QWXJ"));
      expect(input, style).toMatch(shape);
      expect(input).not.toContain("ZIR");
    }
  });

  it("goes to the voice once, through the Gateway", async () => {
    const mp3 = new Uint8Array(4096);
    generateSpeech.mockResolvedValueOnce({ audio: { uint8Array: mp3 } });
    const signal = new AbortController().signal;
    const one = run("ZIR IAD");
    expect(await renderPhrase(VOICES[0], "dee-1580s", one, signal)).toBe(mp3);
    expect(generateSpeech).toHaveBeenCalledWith({
      model: { speechModel: VOICES[0].model },
      text: phraseInput("dee-1580s", one),
      voice: VOICES[0].voice,
      outputFormat: VOICES[0].format,
      maxRetries: 0,
      abortSignal: signal,
    });
  });
});

describe("a run's parts (§5)", () => {
  /** A run of sentences (and clauses) of the given lengths. */
  const made = (sentences: number[][]) => {
    const words: string[] = [];
    const marks: Mark[] = [];
    sentences.forEach((clauses, s) =>
      clauses.forEach((size, c) => {
        for (let i = 0; i < size; i++) {
          if (words.length) marks.push(i ? " " : c ? ", " : s ? ". " : " ");
          words.push("ZIR");
        }
      }),
    );
    return { words, marks };
  };
  const sizes = (one: Run, max = PART_WORDS) =>
    partsOf(one, max).map((part) => part.words.length);

  it("is the run itself when it fits", () => {
    const one = made([[30], [30]]);
    expect(partsOf(one, PART_WORDS)).toEqual([one]);
  });

  it("packs whole sentences greedily", () => {
    expect(sizes(made([[30], [20], [20], [50], [5]]))).toEqual([50, 20, 55]);
  });

  it("cuts a long sentence at its commas, then every 60 words", () => {
    // The long sentence's clauses pack to 40 and 40; the first joins the
    // short sentence before it.
    expect(sizes(made([[10], [40, 30, 10]]))).toEqual([50, 40]);
    expect(sizes(made([[130]]))).toEqual([60, 60, 10]);
    expect(sizes(made([[5, 70]]))).toEqual([5, 60, 10]);
  });

  it("keeps every word and mark, in order", () => {
    const one = made([[25, 20], [50], [61], [3, 3]]);
    const parts = partsOf(one, PART_WORDS);
    let at = 0;
    const marks: Mark[] = [];
    for (const part of parts) {
      expect(part.marks).toHaveLength(part.words.length - 1);
      expect(part.words.length).toBeLessThanOrEqual(PART_WORDS);
      if (at) marks.push(one.marks[at - 1]);
      marks.push(...part.marks);
      at += part.words.length;
    }
    expect(runText({ words: parts.flatMap((p) => p.words), marks })).toBe(
      runText(one),
    );
  });
});

describe("an answer's size and joining parts (§3, §5)", () => {
  it("takes 1 KB to 4 KB plus 400 bytes a character, starting as an MP3", () => {
    const bytes = (size: number) => {
      const out = new Uint8Array(size);
      out.set([0xff, 0xfb]);
      return out;
    };
    expect(isMp3(bytes(6 * 1024), 50)).toBe(true);
    expect(isMp3(bytes(1024), 1)).toBe(true);
    expect(isMp3(bytes(1023), 50)).toBe(false);
    expect(isMp3(bytes(4096 + 400 * 50), 50)).toBe(true);
    expect(isMp3(bytes(4096 + 400 * 50 + 1), 50)).toBe(false);
    expect(isMp3(new Uint8Array(6 * 1024), 50)).toBe(false);
  });

  it("takes a real run of long words, which a size by words refused", () => {
    // Sixty words of 24 letters, at the spike's 150 bytes a character.
    const one = run(Array(60).fill("A".repeat(24)).join(" "));
    const chars = phraseInput("dee-modern", one).length;
    const out = new Uint8Array(150 * chars);
    out.set([0xff, 0xfb]);
    expect(out.length).toBeGreaterThan(60 * 12 * 1024);
    expect(isMp3(out, chars)).toBe(true);
  });

  it("leaves one stream of frames, with no tag or Info frame past its start", () => {
    const one = mp3Frames(at64);
    if (!one) throw new Error("the fixture's frames don't parse");
    const joined = joinMp3([at64, at64, at64]);
    if (!joined) throw new Error("not joined");
    expect(joined[0]).toBe(0xff);
    const frames = mp3Frames(joined);
    expect(frames).toHaveLength(3 * one.length);
    expect(joined.length).toBe(
      3 * one.reduce((sum, frame) => sum + frame.length, 0),
    );
    const text = new TextDecoder("latin1").decode(joined);
    // LAME's own name stays: it fills silent frames' spare bits.
    for (const word of ["ID3", "Info", "Xing", "TAG"])
      expect(text.includes(word), word).toBe(false);
  });

  it("finds the fixture's frames between its tags, past its Info frame", () => {
    const frames = mp3Frames(at64);
    if (!frames) throw new Error("the fixture's frames don't parse");
    // 0.25 s is 10 frames of 1,152 samples, and the encoder's delay.
    expect(frames.length).toBeGreaterThanOrEqual(10);
    expect(frames.length).toBeLessThan(15);
    const text = new TextDecoder("latin1").decode(at64);
    expect(text.startsWith("ID3")).toBe(true);
    expect(text.indexOf("Info")).toBeGreaterThan(0);
    expect(text.indexOf("Info")).toBeLessThan(frames[0].at);
    const last = frames.at(-1) as { at: number; length: number };
    expect(text.lastIndexOf("TAG")).toBe(last.at + last.length);
    expect(at64.length - (last.at + last.length)).toBe(128);
  });

  it("refuses a part of another bitrate, or that isn't frames", () => {
    expect(mp3Frames(at32)).toBeDefined();
    expect(joinMp3([at64, at32])).toBeUndefined();
    expect(
      joinMp3([at64, at64.subarray(0, at64.length - 200)]),
    ).toBeUndefined();
    expect(joinMp3([at64, new Uint8Array(2048)])).toBeUndefined();
    expect(joinMp3([])).toBeUndefined();
  });

  it("refuses a part with no frames: only an ID3 tag, or one whose size runs past the end", () => {
    const id3 = (size: number[], body = 0) => {
      const out = new Uint8Array(10 + body);
      out.set([0x49, 0x44, 0x33, 4, 0, 0, ...size]);
      return out;
    };
    const tagOnly = id3([0, 0, 0, 20], 20);
    expect(mp3Frames(tagOnly)).toBeUndefined();
    expect(joinMp3([at64, tagOnly])).toBeUndefined();
    const oversize = id3([0x7f, 0x7f, 0x7f, 0x7f], 64);
    expect(mp3Frames(oversize)).toBeUndefined();
    expect(joinMp3([at64, oversize])).toBeUndefined();
    // Read as syncsafe, seven bits a byte: a stray top bit is ignored.
    const frames = mp3Frames(at64);
    if (!frames) throw new Error("the fixture's frames don't parse");
    const audio = at64.subarray(frames[0].at, frames.at(-1)?.at);
    const stray = id3([0x80, 0x80, 0x80, 0x80 | 6], 6 + audio.length);
    stray.set(audio, 16);
    expect(mp3Frames(stray)).toHaveLength(frames.length - 1);
    // The fixture's own tag and Info frame, with its audio frames cut off.
    const header = at64.subarray(0, frames[0].at);
    expect(mp3Frames(header)).toEqual([]);
    expect(joinMp3([at64, header])).toBeUndefined();
  });
});

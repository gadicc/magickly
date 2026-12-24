import { describe, expect, it } from "vitest";
import {
  detectRitualEditorDialect,
  parseRitualEditorSource,
  printRitualEditorSource,
  readRitualEditorDocument,
} from "./ritualEditorFormat";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { parseRitualPug } from "./ritualPug";
import { detectRitualSourceDialect } from "./ritualSource";

const settings = createEnglishParticipantSettings({
  title: "Soror",
  preset: "she",
});
const v1 =
  "//- magickli-ritual-pug 1\nnote#Note000000000001 Frater Stolistes\n";
const v2 = `//- magickli-ritual-pug 2\ndeclareParticipant#Declare000000001(role="stolistes", locale="en", settings=${JSON.stringify(settings)})/\nnote#Note000000000001 Soror Stolistes#Person0000000001\n`;

describe("versioned ritual editor boundary", () => {
  it("selects only explicit supported headers while retaining legacy entrypoints", () => {
    expect(detectRitualEditorDialect(v1)).toBe("pug");
    expect(detectRitualEditorDialect(v2)).toBe("pug-v2");
    expect(detectRitualEditorDialect(v2.replaceAll("\n", "\r"))).toBe("pug-v2");
    expect(detectRitualEditorDialect("ritual 1\n")).toBe("ritual-text");
    expect(detectRitualEditorDialect(v2.replace("pug 2", "pug 3"))).toBeNull();
    expect(detectRitualEditorDialect("note text")).toBeNull();
    expect(detectRitualEditorDialect("\uFEFF" + v2)).toBeNull();
    expect(() => parseRitualEditorSource("\uFEFF" + v2, "pug-v2")).toThrow();
    expect(
      parseRitualEditorSource("//- magickli-ritual-pug 2", "pug-v2"),
    ).toEqual({ format: "magickli-ritual", version: 2, nodes: [] });
    expect(detectRitualSourceDialect(v2)).toBeNull();
    expect(() => parseRitualPug(v2)).toThrow();
  });

  it("keeps v1 natural prose literal and v2 references explicit in their document version", () => {
    const old = parseRitualEditorSource(v1, "pug");
    expect(old).toEqual(parseRitualPug(v1));
    expect(JSON.stringify(old)).toContain('"text":"Frater Stolistes"');
    const current = parseRitualEditorSource(v2, "pug-v2");
    expect(current.version).toBe(2);
    expect(JSON.stringify(current)).toContain('"form":"address"');
    expect(
      parseRitualEditorSource(printRitualEditorSource(current), "pug-v2"),
    ).toEqual(current);
    expect(
      parseRitualEditorSource(printRitualEditorSource(old), "pug"),
    ).toEqual(old);
  });

  it("refuses mismatched versions and dialects without trying another parser", () => {
    expect(() => parseRitualEditorSource(v2, "pug")).toThrow();
    expect(() => parseRitualEditorSource(v1, "pug-v2")).toThrow();
    expect(() => parseRitualEditorSource(v2, "unknown" as never)).toThrow();
    expect(() =>
      printRitualEditorSource(parseRitualEditorSource(v2, "pug-v2"), "pug"),
    ).toThrow();
    expect(() =>
      printRitualEditorSource(
        parseRitualEditorSource(v2, "pug-v2"),
        "ritual-text",
      ),
    ).toThrow();
    expect(() =>
      printRitualEditorSource(parseRitualEditorSource(v1, "pug"), "pug-v2"),
    ).toThrow();
    // Even a v2 document made entirely of v1-legal nodes has a different contract.
    const ordinaryV2 = JSON.stringify({
      ...parseRitualEditorSource(v1, "pug"),
      version: 2,
    });
    expect(readRitualEditorDocument(ordinaryV2, 1)).toBeNull();
    expect(readRitualEditorDocument(ordinaryV2, 2)?.version).toBe(2);
    expect(
      readRitualEditorDocument(
        JSON.stringify(parseRitualEditorSource(v1, "pug")),
        2,
      ),
    ).toBeNull();
  });

  it("owns mutable editor copies and validates edits before projecting them", () => {
    const first = parseRitualEditorSource(v2, "pug-v2");
    const saved = JSON.stringify(first);
    const restored = readRitualEditorDocument(saved, 2)!;
    expect(restored).toEqual(first);
    expect(Object.isFrozen(restored.nodes)).toBe(false);
    restored.nodes.pop();
    expect(JSON.stringify(first)).toBe(saved);
    expect(() => printRitualEditorSource(restored)).not.toThrow();
    first.nodes.shift();
    expect(() => printRitualEditorSource(first)).toThrow(/Invalid version-2/);
  });

  it("never guesses a missing version and rejects ambiguous v2 JSON", () => {
    for (const source of [
      null,
      "{",
      "{}",
      '{"format":"magickli-ritual","nodes":[]}',
    ]) {
      expect(readRitualEditorDocument(source, 1)).toBeNull();
      expect(readRitualEditorDocument(source, 2)).toBeNull();
    }
    const source = JSON.stringify(parseRitualEditorSource(v2, "pug-v2"));
    expect(
      readRitualEditorDocument(
        source.replace('"version":2', '"version":1,"version":2'),
        2,
      ),
    ).toBeNull();
    expect(readRitualEditorDocument(source, undefined as never)).toBeNull();
  });
});

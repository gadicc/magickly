import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  compilePublicReadFixture,
  publicReadId,
} from "../../tests/fixtures/public-ritual-reading";
import { decodePublicV2, publicReadingGeneration } from "./publicReadingV2";
import { RITUAL_V2_LIMITS } from "./semanticV2";

vi.mock("server-only", () => ({}));
const hash = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

describe("exact public profile-2 bytes", () => {
  it("accepts the real writer's output without normalization or prepared-state exposure", () => {
    const { compiled } = compilePublicReadFixture();
    expect(
      decodePublicV2(compiled.contentJson, compiled.contentSha256),
    ).toEqual({
      contentJson: compiled.contentJson,
      contentSha256: compiled.contentSha256,
    });
  });
  it("rejects a byte change even when the changed JSON remains valid", () => {
    const { compiled } = compilePublicReadFixture();
    expect(
      decodePublicV2(`${compiled.contentJson}\n`, compiled.contentSha256),
    ).toBeNull();
    const changed = `${compiled.contentJson}\n`;
    expect(decodePublicV2(changed, hash(changed))?.contentJson).toBe(changed);
  });
  it("rejects original duplicate keys that JSON normalization would hide", () => {
    const { compiled } = compilePublicReadFixture();
    const raw = compiled.contentJson.replace(
      '"version":2',
      '"version":1,"version":2',
    );
    expect(JSON.parse(raw).version).toBe(2);
    expect(decodePublicV2(raw, hash(raw))).toBeNull();
  });
  it.each([null, undefined, 2, {}, []])(
    "contains an untrusted raw value %j",
    (raw) => {
      expect(decodePublicV2(raw, "a".repeat(64))).toBeNull();
    },
  );
  it.each([null, "", "A".repeat(64), "a".repeat(63), " a".repeat(32), 2])(
    "rejects invalid digest spelling %j",
    (digest) => {
      const { compiled } = compilePublicReadFixture();
      expect(decodePublicV2(compiled.contentJson, digest)).toBeNull();
    },
  );
  it("rejects literal lone surrogates even with the replacement-byte digest", () => {
    const { compiled } = compilePublicReadFixture();
    const raw = compiled.contentJson.replace("Stolistes", "Stol\uD800istes");
    expect(decodePublicV2(raw, hash(raw))).toBeNull();
  });
  it("rejects escaped decoded lone surrogates", () => {
    const { compiled } = compilePublicReadFixture();
    const raw = compiled.contentJson.replace("Stolistes", "Stol\\ud800istes");
    expect(decodePublicV2(raw, hash(raw))).toBeNull();
  });
  it("accepts valid JSON at each byte boundary and rejects exactly one byte more", () => {
    const { compiled } = compilePublicReadFixture();
    // Escape non-ASCII UTF-16 units, retaining the real writer's decoded content.
    const asciiBase = compiled.contentJson.replace(
      /[^\x00-\x7F]/g,
      (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
    const limit = RITUAL_V2_LIMITS.sourceBytes;
    const ascii = asciiBase + " ".repeat(limit - asciiBase.length);
    expect(Buffer.byteLength(ascii, "utf8")).toBe(limit);
    expect(decodePublicV2(ascii, hash(ascii))?.contentJson).toBe(ascii);
    expect(decodePublicV2(ascii + " ", hash(ascii + " "))).toBeNull();

    // A free prose value can grow without changing participant fallback parity.
    const multibyteBase = asciiBase.replace(
      "Literal quotation:",
      "Literal quotation:é",
    );
    expect(multibyteBase).not.toBe(asciiBase);
    const multibyte =
      multibyteBase +
      " ".repeat(limit - Buffer.byteLength(multibyteBase, "utf8"));
    expect(multibyte.length).toBeLessThan(limit);
    expect(Buffer.byteLength(multibyte, "utf8")).toBe(limit);
    expect(decodePublicV2(multibyte, hash(multibyte))?.contentJson).toBe(
      multibyte,
    );
    const oversized = multibyte + " ";
    expect(oversized.length).toBe(limit);
    expect(Buffer.byteLength(oversized, "utf8")).toBe(limit + 1);
    expect(decodePublicV2(oversized, hash(oversized))).toBeNull();
  });
  it.each(['{"children":[]}', '{"version":3,"children":[]}', "{invalid"])(
    "rejects bytes outside profile 2: %s",
    (raw) => {
      expect(decodePublicV2(raw, hash(raw))).toBeNull();
    },
  );
});

describe("opaque public generation", () => {
  const identity = {
    ritualId: publicReadId(1),
    artifactId: publicReadId(1001),
    contentSha256: "a".repeat(64),
  };
  it("pins the domain-tagged JSON-array encoding and hides pointer IDs", () => {
    const generation = publicReadingGeneration(identity);
    expect(generation).toBe(
      hash(
        JSON.stringify([
          "magickli/public-reading-generation",
          1,
          "profile2",
          identity.ritualId,
          "artifact",
          identity.artifactId,
          identity.contentSha256,
        ]),
      ),
    );
    expect(generation).toMatch(/^[a-f0-9]{64}$/);
    expect(generation).not.toContain(identity.artifactId);
  });
  it("is stable for the same canonical selected identity", () => {
    expect(publicReadingGeneration({ ...identity })).toBe(
      publicReadingGeneration(identity),
    );
  });
  it.each([
    { artifactId: publicReadId(1002) },
    { ritualId: publicReadId(2) },
    { contentSha256: "b".repeat(64) },
  ])("separates changed identity %j", (changed) => {
    expect(publicReadingGeneration({ ...identity, ...changed })).not.toBe(
      publicReadingGeneration(identity),
    );
  });
});

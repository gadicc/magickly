import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clipKey, clipPath, keyText } from "./key";
import { VOICES, voiceInput } from "./voices";

const [george] = VOICES;

describe("a clip's key (plan 113, I3)", () => {
  it("is the same from Web Crypto as from node's hash, and pinned", async () => {
    const key = await clipKey(george, "ˈte.lok");
    expect(key).toBe(
      createHash("sha256").update(keyText(george, "ˈte.lok")).digest("hex"),
    );
    // A change here re-keys every stored clip: make it on purpose.
    expect(key).toBe(
      "8d54198625d2609262c6a308f8390112a5453f508827ffed5c6be029d9b7333c",
    );
  });

  it("covers what is sent, whatever its fields' order, and not the name", async () => {
    const key = await clipKey(george, "ˈte.lok");
    const reordered = Object.fromEntries(Object.entries(george).reverse());
    expect(await clipKey(reordered as typeof george, "ˈte.lok")).toBe(key);
    expect(await clipKey({ ...george, name: "G." }, "ˈte.lok")).toBe(key);
    for (const changed of [
      { ...george, adapter: 2 },
      { ...george, format: "mp3_44100_128" },
      { ...george, settings: { stability: 0.5 } },
    ])
      expect(await clipKey(changed, "ˈte.lok")).not.toBe(key);
    expect(await clipKey(george, "ˈte.lox")).not.toBe(key);
    expect(clipPath(george, "dee-modern", "TELOCH", key)).toBe(
      `/api/enochian/say/george/dee-modern/TELOCH/${key}`,
    );
  });
});

describe("the adapter (plan 113, D1)", () => {
  it("takes the IPA alone: the script ɡ, no syllable points, a fixed fallback", () => {
    expect(voiceInput("ˈɡe.ɡo")).toBe(voiceInput("ˈge.go"));
    expect(voiceInput("ˈge.go")).toBe(
      '<phoneme alphabet="ipa" ph="ˈɡeɡo">x</phoneme>',
    );
  });
});

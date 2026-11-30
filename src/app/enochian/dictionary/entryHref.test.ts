// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { DEFAULT_SAY, entryHref } from "./entryHref";
import { wordLink } from "./urlState";

describe("a dictionary entry's address (plan 112, decision 1)", () => {
  it("is relative, so a page can be prerendered with it", () => {
    expect(entryHref("LAIDROM")).toBe("/enochian/dictionary?w=LAIDROM");
    expect(entryHref("G-RSAM")).toBe("/enochian/dictionary?w=G-RSAM");
  });

  it("writes the style, but not the default", () => {
    expect(entryHref("TELOCH", "dee-modern")).toBe(
      "/enochian/dictionary?w=TELOCH&say=dee-modern",
    );
    expect(entryHref("TELOCH", DEFAULT_SAY)).toBe(
      "/enochian/dictionary?w=TELOCH",
    );
  });

  it("is written as the dictionary writes its own URL", () => {
    expect(entryHref("GO (LE)")).toBe("/enochian/dictionary?w=GO+%28LE%29");
    const url = new URL("/enochian/dictionary", "https://example.test");
    url.searchParams.set("w", "GO (LE)");
    expect(entryHref("GO (LE)")).toBe(url.pathname + url.search);
  });

  it("is the shared link's path", () => {
    for (const say of [undefined, "gd-crowley", "dee-1580s"] as const)
      expect(wordLink("GO (LE)", say)).toBe(
        window.location.origin + entryHref("GO (LE)", say),
      );
  });
});

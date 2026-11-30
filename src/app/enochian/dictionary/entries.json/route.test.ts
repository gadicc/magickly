import dictionary from "magick-data/enochian/dictionary";
import { describe, expect, it, vi } from "vitest";
import { tabletNameLinks } from "../../tablets/nameLinks";
import { buildAttested } from "../attested";
import type { ServedEntries } from "../entries";
import { dynamic, GET } from "./route";

// The names' links are worked out on the server; the test reads them.
vi.mock("server-only", () => ({}));

describe("/enochian/dictionary/entries.json (plan 112, decision 2)", () => {
  it("is built once, as a static file", () => {
    expect(dynamic).toBe("force-static");
  });

  it("serves every headword as the dictionary has it, witnessed where the Keys' witnesses read it", async () => {
    const served: ServedEntries = await GET().json();
    const attested = buildAttested();
    expect(Object.keys(served)).toEqual(Object.keys(dictionary));
    let witnessed = 0;
    for (const [word, { witnessed: flag, ...entry }] of Object.entries(
      served,
    )) {
      expect(entry, word).toEqual(dictionary[word]);
      expect(flag, word).toBe(word in attested ? true : undefined);
      if (flag) witnessed += 1;
    }
    expect(witnessed).toBe(535);
    expect(served.IDOIGO?.witnessed).toBe(true);
  });

  it("has every headword the tablets link", async () => {
    const served: ServedEntries = await GET().json();
    const linked = new Set(
      Object.values(tabletNameLinks()).flatMap((names) =>
        Object.values(names).flatMap((link) =>
          typeof link === "string" ? [link] : Object.values(link),
        ),
      ),
    );
    expect(linked.size).toBe(176);
    for (const word of linked) expect(served[word], word).toBeTruthy();
  });
});

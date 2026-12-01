import keys from "magick-data/enochian/keys";
import { describe, expect, it } from "vitest";
import { keyName, keyPage, keyPages } from "./enochianKeys";

describe("the Keys' pages (plan 115, D1)", () => {
  it("names each Key, and Key 19 by what it is", () => {
    expect(keyName(1)).toBe("The First Key");
    expect(keyName(18)).toBe("The Eighteenth Key");
    expect(keyName(19)).toBe("The Call of the Thirty Aethyrs");
    expect(keyPage(1)?.title).toBe("The First Enochian Key");
    expect(keyPage(19)?.title).toBe("The Enochian Call of the Thirty Aethyrs");
    expect(keyPage(0)).toBeNull();
    expect(keyPage(20)).toBeNull();
  });

  it("describes every Key in a snippet's length, from when it was received", () => {
    expect(keyPages().map((page) => page.path)).toEqual(
      keys.map((key) => `/enochian/keys/${key.key}`),
    );
    for (const [i, page] of keyPages().entries()) {
      expect(
        page.description.startsWith(`${keys[i].received!.text} It opens `),
        page.path,
      ).toBe(true);
      // Bing reports a description under 110 characters as too short.
      expect(page.description.length, page.path).toBeGreaterThanOrEqual(110);
      expect(page.description.length, page.path).toBeLessThanOrEqual(160);
    }
    expect(keyPage(1)?.description).toBe(
      "Received through Edward Kelley in Cracow on Friday 13 and Saturday 14 April 1584, read backwards. It opens OL SONF VORSG GOHO, “I Raign over you saith…”",
    );
  });
});

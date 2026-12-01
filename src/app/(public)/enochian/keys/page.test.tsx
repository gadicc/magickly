import keys from "magick-data/enochian/keys";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { keyName } from "@/seo/enochianKeys";
import KeysPage from "./page";

/** The page as the server renders it. */
const html = renderToString(<KeysPage />);

/** The text of each heading of a level, tags and comments dropped. */
const headings = (level: number) =>
  [
    ...html.matchAll(new RegExp(`<h${level}\\b[^>]*>(.*?)</h${level}>`, "g")),
  ].map(([, inner]) =>
    inner
      .replace(/<style\b[^>]*>.*?<\/style>/g, "")
      .replace(/<[^>]+>/g, "")
      .replace(/&#x27;/g, "'"),
  );

describe("/enochian/keys, as the server renders it", () => {
  it("lists the Keys, then the text about them under its headings", () => {
    // Under the app bar's h1, each part of the text is an h2: no level is
    // skipped, and the list has none.
    expect(headings(2)).toEqual([
      "The Enochian Keys",
      "Reading the Keys",
      "Related",
    ]);
    expect(headings(1)).toEqual([]);
    for (const level of [3, 4, 5, 6]) expect(headings(level)).toEqual([]);
    // Each Key by its name, linked to its page, with when it was received.
    for (const key of keys) {
      expect(html).toContain(`href="/enochian/keys/${key.key}"`);
      expect(html).toContain(keyName(key.key));
      expect(html).toContain(key.received!.text.replace(/'/g, "&#x27;"));
    }
    // Crowley's forms, where a Key opens with them, are in italics.
    expect(html).toContain("<i>bajihie</i>");
    // The text comes after the list.
    expect(html.indexOf("The Call of the Thirty Aethyrs")).toBeLessThan(
      html.indexOf('id="keys-text"'),
    );
    expect(html).toMatch(/<section[^>]*aria-labelledby="keys-text"/);
  });

  it("links the dictionary, the tablets, the Oration and the Enochian hub", () => {
    const hrefs = [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map(
      ([, href]) => href,
    );
    for (const href of [
      "/enochian/dictionary",
      "/enochian/tablets",
      "/enochian/oration",
      "/enochian",
    ])
      expect(hrefs).toContain(href);
  });
});

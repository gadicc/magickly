import keys from "magick-data/enochian/keys";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { keyView } from "../../../../enochian/keys/keyEntries";
import KeyPage, { generateMetadata, generateStaticParams } from "./page";

/** The page for `n`, as the server renders it. */
const html = async (n: string) =>
  renderToString(await KeyPage({ params: Promise.resolve({ n }) } as never));

const metadata = (n: string) =>
  generateMetadata({ params: Promise.resolve({ n }) } as never);

/** Next's 404, which `notFound()` throws. */
const NOT_FOUND = /NEXT_HTTP_ERROR_FALLBACK;404/;

describe("/enochian/keys/[n] (plan 115)", () => {
  it("has a page for each of the nineteen Keys, and no other", async () => {
    expect(generateStaticParams()).toEqual(
      keys.map((key) => ({ n: String(key.key) })),
    );
    for (const n of ["0", "20", "01", "x"]) {
      await expect(html(n), n).rejects.toThrow(NOT_FOUND);
      await expect(metadata(n), n).rejects.toThrow(NOT_FOUND);
    }
  });

  it("gives each Key one h1, its received line, its notes and its canonical URL", async () => {
    for (const key of keys) {
      const page = await html(String(key.key));
      expect(page.match(/<h1\b/g), `Key ${key.key}`).toHaveLength(1);
      expect(page).toContain('id="key-about"');
      expect(page).toContain(`href="/enochian/keys"`);
      // Its received line cites its page of Casaubon's scan.
      expect(page).toMatch(/archive\.org\/details\/truefaithfulrela00deej/);
      const meta = await metadata(String(key.key));
      expect(meta.alternates?.canonical).toBe(`/enochian/keys/${key.key}`);
    }
    const first = await html("1");
    expect(first).toMatch(/<h1[^>]*>The First Key<\/h1>/);
    expect(first).toContain('rel="next"');
    expect(first).not.toContain('rel="prev"');
    const last = await html("19");
    expect(last).toMatch(/<h1[^>]*>The Call of the Thirty Aethyrs<\/h1>/);
    expect(last).not.toContain('rel="next"');
  });

  it("sends its own Key only, within a budget", () => {
    const sizes = keys.map((key) => JSON.stringify(keyView(key)).length);
    // Measured on 1 December 2026, as JSON, with the differences: Key
    // 19, with its thirty Aethyrs' changes, 32.2 KB; the largest other,
    // Key 14, 12.5 KB, of which its differences are 0.7 KB.
    expect(Math.max(...sizes.slice(0, 18))).toBeLessThan(14_000);
    expect(sizes[18]).toBeLessThan(36_000);
    for (const key of keys) {
      const view = keyView(key);
      expect(view.pageKey.key).toBe(key.key);
      expect(Object.keys(view)).not.toContain("keys");
    }
  });
});

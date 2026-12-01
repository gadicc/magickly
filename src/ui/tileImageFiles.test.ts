import { describe, expect, it } from "vitest";
import { PRECACHE_EXCLUDE } from "../../next.config";
import { TILE_IMAGE_ASSET, tileImageFile } from "./tileImageFiles";

describe("tile image files", () => {
  it("are named by drawing, scheme, width and density", () => {
    expect(tileImageFile("oration", "dark", "wide", 2)).toBe(
      "oration-dark-wide@2x.webp",
    );
  });

  it("are left out of the service worker's precache, and nothing else is", () => {
    expect(PRECACHE_EXCLUDE).toContain(TILE_IMAGE_ASSET);
    const precached = (name: string) => !TILE_IMAGE_ASSET.test(name);
    expect(
      precached("/static/media/oration-light-narrow@1x.1a2b3c4d.webp"),
    ).toBe(false);
    expect(precached("static/media/tablets-dark-medium@2x.0f9e8d7c.webp")).toBe(
      false,
    );
    // The site's other images, and its code, are precached as before.
    expect(precached("/static/media/enochianFirstKey.1a2b3c4d.png")).toBe(true);
    expect(precached("/static/media/open-source.1a2b3c4d.webp")).toBe(true);
    expect(precached("static/chunks/app/page-1a2b3c4d.js")).toBe(true);
  });
});

import { readFileSync, statSync } from "node:fs";
import sharp from "sharp";
import { expect, it } from "vitest";
import { offices } from "../../src/app/gd/officers/offices";
import {
  groupPortrait,
  hallViews,
  portrait,
} from "../../src/app/gd/officers/stills";
import { fingerprint, recordPath } from "./fingerprint";

it("ships the current models and framing (run node --import tsx scripts/neophyte-stills/capture.mjs)", async () => {
  const current = fingerprint();
  expect(current).toEqual(JSON.parse(readFileSync(recordPath, "utf8")));
  const portraits = [groupPortrait, ...offices.map((o) => portrait(o.role))];
  const images = [...portraits, ...hallViews.map((v) => v.path)];
  expect(new Set(Object.values(current.art)).size).toBe(images.length);
  let size = 0;
  for (const path of images) {
    const file = "public" + path;
    const [width, height] = portraits.includes(path)
      ? [1056, 1224]
      : [1600, 1000];
    expect(await sharp(file).metadata(), path).toMatchObject({
      width,
      height,
      format: "webp",
    });
    size += statSync(file).size;
  }
  expect(size).toBeLessThan(1100 * 1024);
});

import { readFileSync, statSync } from "node:fs";
import sharp from "sharp";
import { expect, it } from "vitest";
import { offices } from "../../src/app/gd/officers/offices";
import {
  groupPortrait,
  hallViews,
  portrait,
} from "../../src/app/gd/officers/stills";
import { GD_HALLS } from "../../src/render/contracts/gdHall";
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

it("has a distinct clear sharing still for each 3D visit", async () => {
  const { tours } = fingerprint();
  expect(Object.keys(tours)).toEqual(
    GD_HALLS.map((h) => h.slug + ".webp").sort(),
  );
  expect(new Set(Object.values(tours)).size).toBe(GD_HALLS.length);
  for (const file of Object.keys(tours))
    expect(await sharp("assets/hall-cards/" + file).metadata()).toMatchObject({
      width: 512,
      height: 640,
      format: "webp",
    });
});

it("ships one small opaque amber preview for each later hall", async () => {
  const { amber } = fingerprint();
  const files = GD_HALLS.filter((h) => h.slug !== "neophyte").map(
    (h) => h.slug + ".webp",
  );
  expect(Object.keys(amber)).toEqual(files.sort());
  let bytes = 0;
  for (const file of files) {
    const path = "public/hall-art/amber/" + file;
    expect(await sharp(path).metadata(), file).toMatchObject({
      width: 320,
      height: 400,
      format: "webp",
      hasAlpha: false,
    });
    bytes += statSync(path).size;
  }
  expect(bytes).toBeLessThan(150 * 1024);
});

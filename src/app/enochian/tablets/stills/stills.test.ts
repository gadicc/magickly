// @vitest-environment node
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { tablet3DRatio } from "@/ui/view3d/view3dBox";
import { stillBox, stillFingerprint, stillInputs } from "./fingerprint";
import {
  STILL_CAPTURE,
  STILL_SHOTS,
  STILLS,
  STILLS_DIR,
  stillName,
} from "./stills";

/** All the stills together, at most (plan 104's size ceiling). */
const CEILING = 1_000_000;

const RECAPTURE =
  "run the tablet-stills shot: /usr/local/bin/magickli-docs-capture <worktree> tablet-stills (scripts/docs-screenshots/README.md)";

const dir = path.join(import.meta.dirname);

describe("the 3D view's stills (plan 104)", () => {
  it("are the shots there should be, each once", () => {
    const keys = STILLS.map((still) => `${still.tablet}:${still.theme}`);
    const shots = STILL_SHOTS.map((shot) => `${shot.tablet}:${shot.theme}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(shots).toContain(key);
    // None yet, or all of them: the page and the route build either way.
    if (STILLS.length) expect([...keys].sort()).toEqual([...shots].sort());
  });

  it("are pictures of the view as it is now, or fail until captured again", () => {
    for (const still of STILLS)
      expect(
        stillFingerprint(still.tablet, still.theme),
        `${still.file}: ${RECAPTURE}`,
      ).toBe(still.fingerprint);
  });

  it("are the files recorded, at the capture's size, with no others", async () => {
    let total = 0;
    for (const still of STILLS) {
      expect(still.file).toBe(stillName(still.tablet, still.theme));
      expect(still.path).toBe(
        `/enochian/tablets/${still.tablet}/${still.file}`,
      );
      const bytes = readFileSync(path.join(dir, still.file));
      expect(bytes.length, still.file).toBe(still.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(
        still.sha256,
      );
      const { format, width, height } = await sharp(bytes).metadata();
      expect({ format, width, height }, still.file).toEqual({
        format: "webp",
        width: still.width,
        height: still.height,
      });
      const box = stillBox(still.tablet);
      expect(still.width).toBe(box.width * STILL_CAPTURE.density);
      expect(
        Math.abs(still.height - box.height * STILL_CAPTURE.density),
      ).toBeLessThan(1);
      total += bytes.length;
    }
    expect(total).toBeLessThanOrEqual(CEILING);
    const files = readdirSync(dir).filter((file) => file.endsWith(".webp"));
    expect(files.sort()).toEqual(STILLS.map((still) => still.file).sort());
    expect(path.relative(process.cwd(), dir)).toBe(STILLS_DIR);
  });

  it("are read by the file route from STILLS_DIR, spelled out for the tracer", () => {
    // The route names the folder as a literal so webpack's file tracer
    // can follow it; an imported constant traced the whole repository.
    const route = readFileSync(
      path.join(dir, "../[tablet]/[file]/route.ts"),
      "utf8",
    );
    // The arguments of `readFile(path.join(…))`, up to its two closers.
    const read = route.match(/readFile\(\s*path\.join\(([\s\S]*?)\)\s*,?\s*\)/);
    expect(
      read?.[1]
        .replace(/\/\*[^*]*\*\//g, "")
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean),
    ).toEqual(["process.cwd()", `"${STILLS_DIR}"`, "name"]);
  });

  it("fingerprint what decides the picture, and not what does not", () => {
    // Per tablet and theme.
    expect(stillFingerprint("fire", "light")).toBe(
      stillFingerprint("fire", "light"),
    );
    expect(stillFingerprint("fire", "light")).not.toBe(
      stillFingerprint("fire", "dark"),
    );
    expect(stillFingerprint("fire", "light")).not.toBe(
      stillFingerprint("water", "light"),
    );
    const fire = stillInputs("fire", "light");
    // The camera the page's fit gives in the capture's box, from home.
    expect(fire.camera.fov).toBe(30);
    expect(fire.camera.target[1]).toBe(0);
    expect(fire.box).toEqual({
      ratio: tablet3DRatio(false),
      background: "#f3f1ec",
      radius: 8,
      page: "#fff",
    });
    expect(fire.renderer).toMatchObject({
      options: { antialias: true, alpha: true },
      sheetTexture: { anisotropy: 8 },
      markBias: -0.75,
    });
    expect(fire.start).toEqual({
      mirrorReversed: false,
      enochian: false,
      highlights: "none",
    });
    expect(stillInputs("fire", "dark").look.ground).toBe("#4a5262");
  });

  it("stay out of the 3D chunks, and their fingerprint out of every bundle", () => {
    const sources = (root: string): string[] =>
      readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(root, entry.name);
        if (entry.isDirectory()) return sources(file);
        return /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)
          ? [file]
          : [];
      });
    const src = path.join(process.cwd(), "src");
    for (const file of sources(src)) {
      const text = readFileSync(file, "utf8");
      const name = path.relative(src, file);
      // Only this directory's test and the capture read the fingerprint.
      if (!name.startsWith("app/enochian/tablets/stills/"))
        expect(text, name).not.toMatch(/from "[^"]*stills\/fingerprint"/);
      // The 3D view's modules know nothing of the stills.
      if (/^(three|app\/enochian\/tablets\/three)\//.test(name))
        expect(text, name).not.toMatch(/from "[^"]*stills\//);
    }
  });
});

/**
 * Counts the 3D code's lines as plans 101 to 110 have, against Gadi's
 * ceiling (2,650 after plan 107). Counted by hand at review; no test or
 * build enforces it. The rule: `.ts`, `.tsx` and `.mts` files tracked
 * for the VR gateway under `src/app/vr/_three/`,
 * for officers under `src/app/gd/officers/_three/`,
 * for the hall under `src/app/gd/halls/_three/` plus `scenePlan.ts`,
 * and for shared code and tablets under `src/three/`, `src/app/enochian/tablets/three/` and
 * `scripts/tablet3d/`, no tests (`.test.`) and nothing generated
 * (`generated` in the name); a line counts unless it is blank, starts
 * with `//`, or is inside a block comment that starts its line (a JSX
 * comment counts as code).
 *
 *   node scripts/three-probes/count-lines.mjs [rev]
 *
 * With a revision (`main`, a SHA) it counts that commit's files instead
 * of the working tree's.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const FOLDERS = [
  "src/three",
  "src/app/vr/_three",
  "src/app/gd/halls/_three",
  "src/app/gd/officers/_three",
  "src/app/gd/halls/scenePlan.ts",
  "src/app/enochian/tablets/three",
  "scripts/tablet3d",
];
const rev = process.argv[2];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const files = (
  rev
    ? git("ls-tree", "-r", "--name-only", rev, "--", ...FOLDERS)
    : git("ls-files", "--", ...FOLDERS)
)
  .split("\n")
  .filter(
    (file) =>
      /\.(ts|tsx|mts)$/.test(file) &&
      !file.includes(".test.") &&
      !file.includes("generated"),
  );

/** A file's counted lines. */
export function counted(source) {
  let inBlock = false;
  let lines = 0;
  for (const line of source.split("\n")) {
    let text = line.trim();
    if (inBlock) {
      if (!text.includes("*/")) continue;
      inBlock = false;
      text = text.slice(text.indexOf("*/") + 2).trim();
    }
    if (text.startsWith("/*")) {
      if (!text.includes("*/")) {
        inBlock = true;
        continue;
      }
      text = text.slice(text.indexOf("*/") + 2).trim();
    }
    if (text === "" || text.startsWith("//")) continue;
    lines += 1;
  }
  return lines;
}

let total = 0,
  hall = 0,
  gateway = 0,
  officers = 0;
for (const file of files) {
  const lines = counted(
    rev ? git("show", `${rev}:${file}`) : readFileSync(file, "utf8"),
  );
  if (file.startsWith("src/app/gd/halls/")) hall += lines;
  else if (file.startsWith("src/app/gd/officers/")) officers += lines;
  else if (file.startsWith("src/app/vr/")) gateway += lines;
  else total += lines;
  console.log(`${String(lines).padStart(5)} ${file}`);
}
console.log(
  `${String(total).padStart(5)} shared and tablet lines (ceiling 2,650)`,
);
console.log(officers, "officer lines (ceiling 475)");
console.log(hall, "hall lines (ceiling 2,688)");
console.log(gateway, "VR gateway lines");

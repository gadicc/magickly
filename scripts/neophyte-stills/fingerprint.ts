import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { hallPreset } from "magick-components/gd/hall/presets";
import { REVISION } from "three";
import { offices } from "../../src/app/gd/officers/offices";
import { stillRoot } from "../../src/app/gd/officers/stills";
import { GD_HALLS } from "../../src/render/contracts/gdHall";

export const recordPath = "scripts/neophyte-stills/stills.json";

// Keep Chromium out of CI. A model, texture or camera edit needs a fresh
// render. Check the committed bytes, since encoders differ across machines.
export function fingerprint() {
  const sources = createHash("sha256").update(
    JSON.stringify([
      REVISION,
      GD_HALLS.map(({ slug, preset }) => [slug, hallPreset(preset)!.hall]),
      offices.map((o) => [o.role, o.seated]),
    ]),
  );
  const files = [
    "scripts/neophyte-stills/capture.mjs",
    "scripts/neophyte-stills/scene.mjs",
    "scripts/neophyte-stills/amber.mjs",
    ...readdirSync("public/hall-panels")
      .filter((f) => f.endsWith(".webp"))
      .sort()
      .map((f) => "public/hall-panels/" + f),
    "src/app/gd/halls/scenePlan.ts",
    ...[
      "model.ts",
      "furnishings.ts",
      "panels.generated.ts",
      "figure.ts",
      "room.ts",
      "dress.ts",
      "altar.ts",
      "vestments.json",
    ].map((f) => "src/app/gd/halls/_three/" + f),
    ...["actor.ts", "lights.ts"].map((f) => "src/app/gd/officers/_three/" + f),
    ...readdirSync("public/hall-art")
      .filter((f) => f.endsWith(".svg"))
      .sort()
      .map((f) => "public/hall-art/" + f),
  ];
  for (const file of files) sources.update(file).update(readFileSync(file));
  const hashes = (root: string) =>
    Object.fromEntries(
      readdirSync(root)
        .filter((f) => f.endsWith(".webp"))
        .sort()
        .map((f) => [
          f,
          createHash("sha256")
            .update(readFileSync(root + f))
            .digest("hex"),
        ]),
    );
  return {
    sources: sources.digest("hex"),
    art: hashes("public" + stillRoot + "/"),
    tours: hashes("assets/hall-cards/"),
    amber: hashes("public/hall-art/amber/"),
  };
}

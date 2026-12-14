/** Rebuild the lazy 3D textures with node --import tsx scripts/hallLamens.mts. */
import { writeFileSync } from "node:fs";
import { dress } from "../src/app/gd/halls/_three/dress";
import { wornLamen } from "./wornLamen";

for (const kind of dress.keys()) {
  writeFileSync("public/hall-art/" + kind + ".svg", wornLamen(kind) + "\n");
}

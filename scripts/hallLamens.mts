/** Rebuild the lazy 3D textures with node --import tsx scripts/hallLamens.mts. */
import { writeFileSync } from "node:fs";
import { Lamen } from "magick-components/gd/Lamen";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { dress } from "../src/app/gd/halls/_three/dress";

for (const kind of dress.keys()) {
  const badge = createElement(Lamen, {
    officer: kind,
    width: 256,
    height: 256,
  });
  writeFileSync(
    "public/hall-art/" + kind + ".svg",
    renderToStaticMarkup(badge) + "\n",
  );
}

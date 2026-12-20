import tablets, { tabletVersion } from "magick-data/enochian/tablets";
import sharp from "sharp";
import { pyramidSides } from "@/app/enochian/tablets/pyramidSides";
import { MARKS_SHEET } from "@/app/enochian/tablets/three/marksSheet.generated";
import { tabletModel } from "@/app/enochian/tablets/three/model";
import { pyramidGeometry } from "@/app/enochian/tablets/three/pyramidGeometry";
import { marksSheetSvg } from "@/app/enochian/tablets/three/tabletObject";

/** Bake the dedicated viewer's UVs and colours in the triangle order of
 * reliefTemplate. Repeated faces share a record. No rules in the headset. */
export function fieldPaint(tablet: (typeof tablets)[keyof typeof tablets]) {
  const view = tabletVersion(tablet, "gd")!;
  const model = tabletModel(view, pyramidSides(view), MARKS_SHEET);
  const g = pyramidGeometry(model, MARKS_SHEET);
  const faces = new Map<string, number>();
  const indices: number[] = [];
  const take = (a: Float32Array, i: number, n: number) =>
    Array.from(a.subarray(i * n, i * n + n), (x) => Math.round(x * 1e6) / 1e6);
  for (let i = 0; i < g.index.length; i += 6) {
    const v = g.index[i];
    const data = JSON.stringify({
      color: take(g.colours, v, 3),
      markInk: take(g.inks, v, 3),
      markOutline: take(g.outlines, v, 3),
      markCell: take(g.cells, v, 4),
      markUv: Array.from(g.index.subarray(i, i + 6), (j) =>
        take(g.uvs, j, 2),
      ).flat(),
    });
    if (!faces.has(data)) faces.set(data, faces.size);
    indices.push(faces.get(data)!);
  }
  return JSON.stringify({
    faces: Array.from(faces.keys(), (s) => JSON.parse(s)),
    indices,
  });
}

/** One lossless coverage sheet per script for every field. */
export async function fieldAssets() {
  const files = new Map<string, Buffer>();
  for (const [id, tablet] of Object.entries(tablets))
    files.set("tablet-" + id + ".json", Buffer.from(fieldPaint(tablet)));
  for (const latin of [true, false]) {
    const image = await sharp(Buffer.from(marksSheetSvg(!latin)), {
      density: 360,
    })
      .webp({ lossless: true })
      .toBuffer();
    for (const letter of ["x", "A"]) {
      const i = MARKS_SHEET.letters[letter];
      const cell = MARKS_SHEET.cell * 5;
      const alpha = await sharp(image)
        .extract({
          left: (i % MARKS_SHEET.columns) * cell,
          top: Math.floor(i / MARKS_SHEET.columns) * cell,
          width: cell,
          height: cell,
        })
        .extractChannel(0)
        .raw()
        .toBuffer();
      const glyph = await sharp({
        create: { width: cell, height: cell, channels: 3, background: "white" },
      })
        .joinChannel(alpha, { raw: { width: cell, height: cell, channels: 1 } })
        .webp({ lossless: true })
        .toBuffer();
      files.set(letter + (latin ? "-latin" : "") + ".webp", glyph);
    }
    files.set((latin ? "latin" : "enochian") + ".webp", image);
  }
  return files;
}

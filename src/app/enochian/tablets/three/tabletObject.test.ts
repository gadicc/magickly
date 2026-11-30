// @vitest-environment jsdom
import enochianTablets, { tabletVersion } from "magick-data/enochian/tablets";
import {
  type BufferAttribute,
  type BufferGeometry,
  Color,
  type DataTexture,
  DirectionalLight,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  NoColorSpace,
  Ray,
  ShaderLib,
  type Texture,
  Vector3,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pyramidSides } from "../pyramidSides";
import {
  CONTACT_SHADOW,
  CREASE,
  FILL_LIGHT,
  GRAIN,
  KEY_LIGHT,
  PLINTH,
} from "./look";
import { MARKS_SHEET, MARKS_SHEET_MAX_CELL_PX } from "./marksSheet.generated";
import { tabletModel } from "./model";
import { PYRAMID_HEIGHT, pyramidGeometry } from "./pyramidGeometry";
import {
  rasteriseSheet,
  sheetCellPixels,
  sheetTexture,
  tabletObject,
  VALLEYS,
} from "./tabletObject";

const fire = tabletVersion(enochianTablets.fire, "gd");
if (!fire) throw new Error("no Fire tablet in the Golden Dawn's version");
const model = tabletModel(fire, pyramidSides(fire), MARKS_SHEET);

function build() {
  const texture = sheetTexture(document.createElement("canvas"), 4);
  const tablet = tabletObject(model, MARKS_SHEET, texture);
  const [pyramids, plinth, shadow, key, , fill] = tablet.object.children as [
    Mesh<BufferGeometry, MeshStandardMaterial>,
    Mesh<BufferGeometry, MeshStandardMaterial>,
    Mesh<BufferGeometry, MeshBasicMaterial>,
    DirectionalLight,
    unknown,
    DirectionalLight,
  ];
  return { tablet, pyramids, plinth, shadow, key, fill, texture };
}

/** The plinth's half width and half depth: the tablet and its margin. */
const HALF = [model.columns / 2 + 0.15, model.rows / 2 + 0.15] as const;

/**
 * The material's shader as three hands it over, patched: the standard
 * material's, `ShaderLib.physical`'s text, so that a three upgrade that
 * moves an anchor fails here.
 */
function compiled(
  material: MeshStandardMaterial,
  {
    vertexShader,
    fragmentShader,
  }: { vertexShader: string; fragmentShader: string } = ShaderLib.physical,
) {
  const shader = {
    uniforms: {},
    vertexShader,
    fragmentShader,
  } as unknown as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  return shader;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the tablet's object (plans 101 and 102)", () => {
  it("is a mesh each for the pyramids, the plinth and its shadow, with two lights", () => {
    const { tablet, pyramids, key, fill } = build();
    expect(tablet.object.children).toHaveLength(7);
    expect(key).toBeInstanceOf(DirectionalLight);
    expect(fill).toBeInstanceOf(DirectionalLight);
    expect(tablet.object.children[4]).toBe(key.target);
    expect(tablet.object.children[6]).toBe(fill.target);
    const arrays = pyramidGeometry(model, MARKS_SHEET);
    const { attributes, index } = pyramids.geometry;
    expect(attributes.position.array).toStrictEqual(arrays.positions);
    expect(attributes.color.array).toStrictEqual(arrays.colours);
    expect(attributes.markUv.array).toStrictEqual(arrays.uvs);
    expect(attributes.markCell.itemSize).toBe(4);
    expect(attributes.markInk.array).toStrictEqual(arrays.inks);
    expect(attributes.markOutline.array).toStrictEqual(arrays.outlines);
    expect(index?.array).toStrictEqual(arrays.index);
    // 0 at a side's foot, 1 at its top edge and on the top.
    expect(attributes.markValley.array).toStrictEqual(arrays.valleys);
  });

  it("stands on a plinth, its top under the bases, chamfered, facing out", () => {
    const { plinth } = build();
    expect(plinth.position.y).toBeLessThan(0);
    expect(plinth.position.y).toBeGreaterThan(-0.01);
    const position = plinth.geometry.attributes.position;
    const normal = plinth.geometry.attributes.normal;
    // A top and four sides of two quads each, and no bottom.
    expect(position.count).toBe(9 * 6);
    plinth.geometry.computeBoundingBox();
    const box = plinth.geometry.boundingBox;
    expect(box?.max.x).toBeCloseTo(HALF[0]);
    expect(box?.min.z).toBeCloseTo(-HALF[1]);
    expect(box?.max.y).toBe(0);
    expect(box?.min.y).toBeCloseTo(-PLINTH.depth);
    expect(PLINTH).toEqual({ depth: 0.3, chamfer: 0.06 });
    const centre = new Vector3(0, -PLINTH.depth / 2, 0);
    for (let at = 0; at < position.count; at += 1) {
      const point = new Vector3().fromBufferAttribute(position, at);
      const out = new Vector3().fromBufferAttribute(normal, at);
      // Outward from the slab's middle, as its faces are wound.
      expect(out.dot(point.clone().sub(centre))).toBeGreaterThan(0);
      expect(out.y).toBeGreaterThanOrEqual(-1e-6);
      // The top is inset by the chamfer, which drops as far as it runs.
      if (point.y === 0) {
        expect(Math.abs(point.x)).toBeCloseTo(HALF[0] - PLINTH.chamfer);
        expect(Math.abs(point.z)).toBeCloseTo(HALF[1] - PLINTH.chamfer);
      } else {
        // The outline's corners, at the chamfer's foot or the slab's.
        expect(Math.abs(point.x)).toBeCloseTo(HALF[0]);
        expect(Math.abs(point.z)).toBeCloseTo(HALF[1]);
        const below = [PLINTH.chamfer, PLINTH.depth].map((y) =>
          Math.abs(point.y + y),
        );
        expect(Math.min(...below)).toBeLessThan(1e-6);
      }
    }
  });

  it("casts a soft shadow under the plinth, transparent, writing no depth", () => {
    const { shadow } = build();
    const { opacity, spread } = CONTACT_SHADOW;
    expect(CONTACT_SHADOW).toEqual({ opacity: 0.35, spread: 0.6 });
    // Below the plinth, which hides the part under it by depth.
    expect(shadow.position.y).toBeLessThan(-PLINTH.depth);
    expect(shadow.material.depthTest).toBe(true);
    expect(shadow.material.transparent).toBe(true);
    expect(shadow.material.depthWrite).toBe(false);
    expect(shadow.material.opacity).toBe(opacity);
    shadow.geometry.computeBoundingBox();
    expect(shadow.geometry.boundingBox?.max.x).toBeCloseTo(HALF[0] + spread);
    expect(shadow.geometry.boundingBox?.max.y).toBeCloseTo(0);
    // Darkest under the plinth, nothing at the plane's edge.
    const map = shadow.material.map as DataTexture;
    const { data, width, height } = map.image;
    const alpha = (i: number, j: number) => data?.[(j * width + i) * 4 + 3];
    expect(alpha(width / 2, height / 2)).toBe(255);
    expect(alpha(0, height / 2)).toBe(0);
    expect(alpha(width - 1, height - 1)).toBe(0);
  });

  it("is satin, lit by a key and a fill fixed to it", () => {
    const { tablet, pyramids, key, fill } = build();
    expect(pyramids.material.roughness).toBeCloseTo(0.45);
    expect(pyramids.material.metalness).toBeCloseTo(0.05);
    expect(pyramids.material.vertexColors).toBe(true);
    expect(KEY_LIGHT).toEqual({ elevation: 34, azimuth: -60, intensity: 3 });
    expect(FILL_LIGHT).toEqual({ elevation: 30, azimuth: 120, intensity: 0.5 });
    for (const [light, chosen] of [
      [key, KEY_LIGHT],
      [fill, FILL_LIGHT],
    ] as const) {
      // Children of the tablet, so that they turn with it.
      expect(light.parent).toBe(tablet.object);
      expect(light.target.parent).toBe(tablet.object);
      const towards = light.position.clone().normalize();
      const degrees = (radians: number) => (radians * 180) / Math.PI;
      expect(degrees(Math.asin(towards.y))).toBeCloseTo(chosen.elevation);
      expect(degrees(Math.atan2(towards.x, towards.z))).toBeCloseTo(
        chosen.azimuth,
      );
      expect(light.intensity).toBe(chosen.intensity);
      expect(light.castShadow).toBe(false);
    }
    // The key from the front left (−x, +z), the fill from the back right.
    expect(key.position.x).toBeLessThan(0);
    expect(key.position.z).toBeGreaterThan(0);
    expect(fill.position.x).toBeGreaterThan(0);
    expect(fill.position.z).toBeLessThan(0);
  });

  it("samples its sheet as coverage, mipmapped and sharpened", () => {
    const { pyramids } = build();
    const shader = compiled(pyramids.material);
    const sheet = (shader.uniforms.markSheet as { value: Texture }).value;
    expect(sheet.colorSpace).toBe(NoColorSpace);
    expect(sheet.flipY).toBe(false);
    expect(sheet.anisotropy).toBe(4);
    expect(shader.uniforms.markBias.value).toBeLessThanOrEqual(-0.5);
    expect(shader.uniforms.markBias.value).toBeGreaterThanOrEqual(-1);
    for (const name of ["markUv", "markCell", "markInk", "markOutline"])
      expect(shader.vertexShader).toContain(
        `attribute ${name === "markCell" ? "vec4" : name === "markUv" ? "vec2" : "vec3"} ${name};`,
      );
    expect(shader.vertexShader).toContain("vMarkUv = markUv");
    expect(shader.fragmentShader).not.toContain("attribute");
    expect(shader.fragmentShader).toContain("uniform sampler2D markSheet");
    // Sampled first, then masked by the cell, outside any branch.
    const main = shader.fragmentShader.slice(
      shader.fragmentShader.indexOf("void main"),
    );
    expect(main.indexOf("texture(markSheet")).toBeLessThan(
      main.indexOf("step(0.0, box.x)"),
    );
    expect(main).not.toMatch(/\bif\s*\(/);
    expect(pyramids.material.customProgramCacheKey()).toBe("tablet3d-marks-v4");
    // Each anchor kept, once, after the patch's own lines.
    for (const anchor of ["#include <common>", "#include <begin_vertex>"])
      expect(shader.vertexShader.split(anchor)).toHaveLength(2);
    for (const anchor of [
      "#include <common>",
      "#include <color_fragment>",
      "#include <roughnessmap_fragment>",
      "#include <normal_fragment_maps>",
      "#include <colorspace_fragment>",
    ])
      expect(shader.fragmentShader.split(anchor)).toHaveLength(2);
    expect(main.indexOf("#include <color_fragment>")).toBeLessThan(
      main.indexOf("texture(markSheet"),
    );
  });

  it("grains the card off the marks, and creases each side under its top (plan 102)", () => {
    const { pyramids } = build();
    const shader = compiled(pyramids.material);
    expect(GRAIN).toEqual({
      scale: 10,
      roughness: 0.45,
      normal: 0.004,
      albedo: 0.035,
    });
    expect(CREASE).toEqual({ width: 0.22, strength: 0.08 });
    expect(shader.uniforms.grain.value).toEqual([
      GRAIN.scale,
      GRAIN.roughness,
      GRAIN.normal,
      GRAIN.albedo,
    ]);
    expect(shader.uniforms.crease.value).toEqual([
      CREASE.width,
      CREASE.strength,
    ]);
    const { vertexShader, fragmentShader } = shader;
    // In the object's space, so that it does not swim as the view turns.
    expect(vertexShader).toContain("vObjectPosition = position");
    expect(vertexShader).toContain("vObjectNormal = normal");
    const main = fragmentShader.slice(fragmentShader.indexOf("void main"));
    const after = (anchor: string, text: string) => {
      const at = main.indexOf(anchor);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(main.indexOf(text)).toBeGreaterThan(at);
    };
    // Each in the step it changes: the colour, the roughness, the normal,
    // and the crease after tone mapping, where white is not clipped.
    after("#include <color_fragment>", "float grainH");
    after("#include <roughnessmap_fragment>", "roughnessFactor = clamp(");
    after("#include <normal_fragment_maps>", "normal = normalize(");
    after(
      "#include <tonemapping_fragment>",
      "gl_FragColor.rgb *= 1.0 - creaseDark",
    );
    // Neither on a mark's ink or outline (invariant 6).
    expect(main).toContain(
      "float unmarked = 1.0 - clamp(cover.r + cover.g, 0.0, 1.0);",
    );
    for (const use of [
      "grain.w * grainH * unmarked",
      "grain.y * grainH * unmarked",
      "slope * unmarked",
    ])
      expect(main).toContain(use);
    expect(main).toMatch(/float creaseDark = [^;]*\* unmarked;/);
    // Only on the sides, whose normals lean: not on the flat tops.
    expect(main).toContain("step(vObjectNormal.y, 0.99)");
  });

  it("names an anchor the shader lacks or repeats", () => {
    const { pyramids } = build();
    const { vertexShader, fragmentShader } = ShaderLib.physical;
    expect(() =>
      compiled(pyramids.material, {
        vertexShader,
        fragmentShader: fragmentShader.replace("#include <color_fragment>", ""),
      }),
    ).toThrow("tablet3d: the shader has 0 #include <color_fragment>");
    expect(() =>
      compiled(pyramids.material, {
        vertexShader: `${vertexShader}\n#include <begin_vertex>`,
        fragmentShader,
      }),
    ).toThrow("tablet3d: the shader has 2 #include <begin_vertex>");
  });

  it("darkens its valleys, and takes a ground without rebuilding", () => {
    const { tablet, pyramids, plinth } = build();
    const shader = compiled(pyramids.material);
    expect(shader.uniforms.markValleys.value).toBe(VALLEYS);
    expect(VALLEYS).toBe(0.35);
    // No lines along the ridges (Gadi, 27 November 2026): the one
    // derivative's width is the grain's fade.
    expect(shader.fragmentShader.match(/fwidth\([^)]*\)/g)).toEqual([
      "fwidth(vObjectPosition)",
    ]);
    tablet.setGround("#ff0000");
    expect(plinth.material.color.equals(new Color("#ff0000"))).toBe(true);
  });

  it("tints each pyramid in place, and says when anything changed", () => {
    const { tablet, pyramids } = build();
    const shader = compiled(pyramids.material);
    expect(shader.vertexShader).toContain("attribute vec4 markTint;");
    expect(shader.fragmentShader).toContain(
      "mix(diffuseColor.rgb, vMarkTint.rgb, vMarkTint.a)",
    );
    const attribute = pyramids.geometry.attributes.markTint as BufferAttribute;
    const tints = new Float32Array(model.pyramids.length * 4);
    tints.set([1, 0, 1, 0.5], 3 * 4);
    const version = attribute.version;
    expect(tablet.setTints(tints)).toBe(true);
    expect(attribute.version).toBe(version + 1);
    // Every vertex of pyramid 3, and no other, carries its tint.
    const squares = pyramidGeometry(model, MARKS_SHEET).squares;
    squares.forEach((square, vertex) =>
      expect([...attribute.array.slice(vertex * 4, vertex * 4 + 4)]).toEqual(
        square === 3 ? [1, 0, 1, 0.5] : [0, 0, 0, 0],
      ),
    );
    // The same again changes nothing, and is not drawn.
    expect(tablet.setTints(tints.slice())).toBe(false);
    expect(attribute.version).toBe(version + 1);
  });

  it("gives the corners of the tablet and its plinth to fit a camera to", () => {
    const { tablet } = build();
    expect(tablet.bounds).toHaveLength(8);
    const xs = tablet.bounds.map(([x]) => x);
    const ys = tablet.bounds.map(([, y]) => y);
    expect(Math.max(...xs)).toBeCloseTo(HALF[0]);
    expect(Math.max(...ys)).toBe(PYRAMID_HEIGHT);
    expect(Math.min(...ys)).toBe(-PLINTH.depth);
  });

  it("picks the square a ray meets, wherever the tablet is placed", () => {
    const { tablet } = build();
    // Row 3, square 5's centre, from straight above.
    const centre = new Vector3(
      4.5 - model.columns / 2,
      0,
      3.5 - model.rows / 2,
    );
    const down = new Ray(centre.clone().setY(5), new Vector3(0, -1, 0));
    expect(tablet.pick(down)).toEqual({
      row: 3,
      column: 4,
      index: model.squares[3 * model.columns + 4],
    });
    // Stood up in the East, as it might be in a temple: the same square.
    tablet.object.rotation.set(Math.PI / 2, 0, 0);
    tablet.object.position.set(0, 2, -10);
    tablet.object.updateMatrixWorld();
    const placed = down.clone().applyMatrix4(tablet.object.matrixWorld);
    expect(tablet.pick(placed)?.row).toBe(3);
    expect(tablet.pick(placed)?.column).toBe(4);
    expect(
      tablet.pick(new Ray(new Vector3(100, 5, 0), new Vector3(0, -1, 0))),
    ).toBeNull();
  });

  it("picks nothing on the plinth", () => {
    const { tablet } = build();
    // Its margin, from above, and its chamfer and side, from low down.
    const margin = new Vector3(HALF[0] - 0.05, 5, 0);
    expect(tablet.pick(new Ray(margin, new Vector3(0, -1, 0)))).toBeNull();
    for (const y of [-0.03, -0.2]) {
      const towards = new Vector3(-1, y - 0.5, 0).normalize();
      const from = new Vector3(HALF[0] + 0.01, y, 0).addScaledVector(
        towards,
        -10,
      );
      expect(tablet.pick(new Ray(from, towards))).toBeNull();
    }
  });

  it("releases its geometry and materials, and leaves the shared sheet", () => {
    const { tablet, pyramids, plinth, shadow, texture } = build();
    expect(
      (compiled(pyramids.material).uniforms.markSheet as { value: Texture })
        .value,
    ).toBe(texture);
    const spies = [
      pyramids.geometry,
      pyramids.material,
      plinth.geometry,
      plinth.material,
      shadow.geometry,
      shadow.material,
      shadow.material.map as Texture,
    ].map((each) => vi.spyOn(each, "dispose"));
    const sheet = vi.spyOn(texture, "dispose");
    tablet.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalled();
    expect(sheet).not.toHaveBeenCalled();
  });
});

describe("the mark sheet's raster", () => {
  it("is 128 px a cell, more at higher densities, to the sheet's limit", () => {
    expect(sheetCellPixels(1)).toBe(128);
    expect(sheetCellPixels(1.5)).toBe(140);
    expect(sheetCellPixels(2)).toBe(MARKS_SHEET_MAX_CELL_PX);
    expect(sheetCellPixels(3)).toBe(MARKS_SHEET_MAX_CELL_PX);
  });

  /**
   * An image that loads, or fails to, and a 2D context to draw it in. Its
   * decode() always rejects, as some WebKit's does for an SVG.
   */
  function stubImage(loads: boolean) {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const urls = { made: [] as Blob[], revoked: [] as string[] };
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      urls.made.push(blob as Blob);
      return "blob:sheet";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
      urls.revoked.push(url);
    });
    vi.stubGlobal(
      "Image",
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        decode = () => Promise.reject(new Error("EncodingError"));
        #src = "";
        get src() {
          return this.#src;
        }
        set src(url: string) {
          this.#src = url;
          queueMicrotask(() => (loads ? this.onload : this.onerror)?.());
        }
      },
    );
    return { drawImage, urls };
  }

  it("draws the SVG over the whole canvas, a cell's pixels a cell, by its load", async () => {
    const { drawImage, urls } = stubImage(true);
    const canvas = await rasteriseSheet("<svg/>", MARKS_SHEET, 128);
    expect(canvas.width).toBe(MARKS_SHEET.columns * 128);
    expect(canvas.height).toBe(MARKS_SHEET.rows * 128);
    expect(drawImage).toHaveBeenCalledWith(
      expect.objectContaining({ src: "blob:sheet" }),
      0,
      0,
      canvas.width,
      canvas.height,
    );
    expect(urls.made[0].type).toBe("image/svg+xml");
    expect(urls.revoked).toEqual(["blob:sheet"]);
  });

  it("lets its URL go when the SVG does not load", async () => {
    const { urls } = stubImage(false);
    await expect(rasteriseSheet("<svg/>", MARKS_SHEET, 128)).rejects.toThrow(
      "The mark sheet did not load",
    );
    expect(urls.revoked).toEqual(["blob:sheet"]);
  });

  it("fails without a 2D canvas", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    await expect(rasteriseSheet("<svg/>", MARKS_SHEET, 128)).rejects.toThrow(
      "No 2D canvas",
    );
  });
});

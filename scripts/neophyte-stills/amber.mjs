import { PerspectiveCamera } from "three";

// Camera positions in metres. Look past the nearest officer or pillar.
const north = [-1.56, 2.06, 3.18, 0, 1.12, -1, 52];
const south = [1.5, 1.84, 3.2, 0, 1.1, -0.74, 50];
const west = [0, 1.62, 3.46, 0, 1.22, 0, 59];
const views = {
  neophyte: north,
  "zelator-1": north,
  "zelator-2": [2.9, 1.87, 2.38, 0.4, 0.97, -1, 56],
  "theoricus-1": south,
  "theoricus-2": north,
  "practicus-1": west,
  "practicus-2": west,
  "practicus-3": north,
  "philosophus-1": south,
  "philosophus-2": south,
  "philosophus-3": west,
  "philosophus-4": south,
  "portal-1": north,
  "portal-2": south,
};
// Two pairs of path halls share a plan. Look down towards their
// different trumps and letters in the unmasked social card.
const tourViews = {
  "practicus-2": [-1.36, 2.64, 1.97, 0.32, 0.88, -0.54, 54],
  "philosophus-2": [-1.5, 2.42, 2.2, 0.78, 0.88, -0.8, 56],
  "portal-1": [-0.82, 2.04, 2.46, 0.4, 1.18, -0.84, 54],
};
export function portalCamera(slug, tour = false) {
  if (!Object.hasOwn(views, slug))
    throw Error("Choose an amber camera for " + slug);
  const [x, y, z, tx, ty, tz, fov] = (tour && tourViews[slug]) || views[slug];
  const camera = new PerspectiveCamera(fov, 0.8, 0.03, 30);
  camera.position.set(x, y, z);
  camera.lookAt(tx, ty, tz);
  return camera;
}

// Bake the approved Amber Light study. The second pass spreads the glow
// past object edges. Darken the floor so the checks don't dominate.
const width = 320,
  height = 400;
function soften(source, radius, dx, dy) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.filter = "blur(" + radius + "px)";
  ctx.drawImage(source, -dx, -dy, width + dx * 2, height + dy * 2);
  return ctx;
}
function luminance(data, j) {
  return (data[j] * 0.29 + data[j + 1] * 0.56 + data[j + 2] * 0.15) / 255;
}
export function amber(source) {
  const ctx = soften(source, 3.3, 5, 6);
  const pixels = ctx.getImageData(0, 0, width, height);
  const data = pixels.data;
  const halo = soften(source, 19, 12, 15).getImageData(
    0,
    0,
    width,
    height,
  ).data;
  const shadow = [10, 6, 15],
    gold = [156, 97, 44];
  let seed = 183;
  for (let y = 0, j = 0; y < height; y++) {
    const z = (2 * y) / height - 1;
    const floor = Math.min(1, Math.max(0, (y / height - 0.54) / 0.37));
    for (let x = 0; x < width; x++, j += 4) {
      const a = (2 * x) / width - 1;
      const radius = Math.min(1, Math.sqrt(a * a * 0.76 + z * z * 1.1));
      const light =
        luminance(data, j) ** 1.55 * 0.76 + luminance(halo, j) ** 1.8 * 0.7;
      const edge = 1 - 0.66 * radius * radius;
      seed = (seed * 16807) % 2147483647;
      const grain = (seed / 2147483647 - 0.5) * 4;
      for (let ch = 0; ch < 3; ch++) {
        data[j + ch] =
          shadow[ch] +
          (gold[ch] * light + data[j + ch] * 0.065) *
            edge *
            (1 - 0.87 * floor) +
          grain;
      }
      data[j + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return ctx.canvas.toDataURL("image/webp", 0.94).split(",")[1];
}

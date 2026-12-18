import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import { black, dress, gold, ivory, red } from "./dress";
import art from "./vestments.json";

// Centre the seated profile (−246 to +423 mm) on its station.
export const seatOffset = 0.09;
// Z.1, p. 85 gives the Past Hierophant a smaller jewel. Both sizes are illustrative.
export const lamenSize = (role: string) =>
  role === "pastHierophant" ? 0.075 : 0.135;

interface Surface {
  name: string;
  fabric: string;
  rings: number[][];
  pair?: boolean;
  sides?: number;
  stripes?: string[];
}

// One continuous set of indexed triangles per figure. Each art profile
// is a stack of horizontal elliptical cross sections drawn in mm, bottom
// to top, facing +Z. The profile can bend, flare, fold and change colour.
// Duplicate the ring at a change of fabric for a crisp boundary.
export function figure(
  role: string,
  seated: boolean,
  mark?: (name: string, start: number) => void,
) {
  const plain = [black, ivory, ivory, ivory, red, "rest"] as const;
  const [robe, collar, trim, stripe, shoes, hands, ...pieces] =
    dress.get(role) ?? plain;
  const mitre = pieces.some((p) => p === "mitre");
  const staff = mitre || role === "secondAdept" ? red : robe;
  const palette: Record<string, string> = {
    shoes,
    gown: pieces.some((piece) => piece === "portal") ? ivory : black,
    robe,
    collar,
    trim,
    nemyss: role === "chiefAdept" || role === "portal-hegemon" ? collar : robe,
    stripe,
    cross: mitre ? red : ivory,
    staff: role === "thirdAdept" ? collar : staff,
    blue: "#16429a",
    light: "#fff2a0",
    red,
    black,
    ivory,
    gold,
    skin: "#b77b51",
    wood: "#5b2e20",
  };
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  function sew(surface: Surface, drop: number, side = 1) {
    const { fabric, rings, pair, sides = 16, stripes } = surface;
    if (pair && side === 1) sew(surface, drop, -1);
    mark?.(surface.name, positions.length / 3);
    let previous = "";
    for (let j = 1; j < rings.length; j++) {
      const tone = stripes?.[(j - 1) % stripes.length] ?? fabric;
      const color = new Color(palette[tone] ?? tone);
      if (tone === "light") color.multiplyScalar(4);
      function ring([y, w, d, x = 0, z = 0, fold = 0]: number[]) {
        for (let i = 0; i < sides; i++) {
          const a = (i * 2 * Math.PI) / sides;
          const drape = fold * Math.cos(10 * a + y * 0.00065);
          positions.push(
            (side * x + (w + drape) * Math.sin(a)) / 1000,
            (y - drop) / 1000,
            (z + (d + drape) * Math.cos(a)) / 1000,
          );
          colors.push(color.r, color.g, color.b);
        }
      }
      if (previous !== tone) ring(rings[j - 1]);
      const start = positions.length / 3 - sides;
      ring(rings[j]);
      for (let i = 0; i < sides; i++) {
        const a = start + i,
          b = start + ((i + 1) % sides);
        indices.push(a, b, a + sides, b, b + sides, a + sides);
      }
      previous = tone;
    }
  }
  for (const surface of seated ? art.seated : art.standing) sew(surface, 0);
  const drop = seated ? 400 : 0;
  for (const piece of ["body", ...pieces] as const)
    for (const surface of art[piece]) sew(surface, drop);
  for (const hand of hands === "rest" ? art.rest : art.grip)
    sew(hand, drop, -1);
  for (const hand of hands === "both" ? art.grip : art.rest) sew(hand, drop);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  if (seated) geometry.translate(0, 0, -seatOffset);
  geometry.computeVertexNormals();
  return geometry;
}

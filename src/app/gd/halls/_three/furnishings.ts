import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Vector3,
} from "three";

// Trial extents in metres, facing +Z. The fan lies open on the altar.
export const footprints: Record<string, [number, number]> = {
  shewbread: [0.86, 0.86],
  candlestick: [0.76, 0.76],
  lantern: [0.096, 0.096],
  censer: [0.094, 0.094],
  chalice: [0.09, 0.09],
  candle: [0.09, 0.09],
  gong: [0.96, 0.4],
  brazier: [0.52, 0.52],
  fan: [0.18, 0.12],
  throne: [0.68, 0.68],
};

type Point = [number, number, number];
const tau = Math.PI * 2,
  { sin, cos } = Math;
const gold = 0xe4ac52,
  rim = 0xffda86,
  bronze = 0x955022,
  wood = 0x50241c,
  ruby = 0xb01527,
  dark = 0x30242a,
  ivory = 0xfff4da,
  light = 0xffcf65,
  ember = 0xff6c21;
const radial = (angle: number, r: number, y: number): Point => [
  r * sin(angle),
  y,
  -r * cos(angle),
];

// Our hall/art drawings in the round. All parts of one kind share one
// indexed mesh, including the luminous glass and flames. Local units mm.
export function furnishing(kind: string): BufferGeometry {
  const xyz: number[] = [],
    colours: number[] = [],
    indices: number[] = [];
  const dye = new Color();
  function vertex(x: number, y: number, z: number, tone: number) {
    xyz.push(x / 1000, y / 1000, z / 1000);
    dye.setHex(tone);
    if (tone === light || tone === ember) dye.multiplyScalar(4);
    colours.push(dye.r, dye.g, dye.b);
    return xyz.length / 3 - 1;
  }

  function join(a: number, b: number, n: number, lower = 1, upper = 1) {
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      if (lower) indices.push(a + i, a + k, upper ? b + i : b);
      if (upper) indices.push(lower ? a + k : a, b + k, b + i);
    }
  }

  // Bend a tube into a candlestick arm or the lantern's carrying ring.
  function arc(angle: number, y: number, r: number, w: number, full = false) {
    const steps = full ? 20 : 12;
    for (let j = 0; j <= steps; j++) {
      const t = ((tau * j) / steps) * (full ? 1 : 0.25);
      const base = xyz.length / 3;
      for (let i = 0; i < 8; i++) {
        const a = (tau * i) / 8,
          d = r + w * cos(a),
          side = w * sin(a);
        const [x, h, z] = radial(angle, d * sin(t), y - d * cos(t));
        vertex(x - side * cos(angle), h, z - side * sin(angle), gold);
      }
      if (j) join(base - 8, base, 8);
    }
  }

  // Each band is a colour and a profile of (height, radius) pairs.
  // Restart on the previous ring for sharp edges at a change of finish.
  function turn(x: number, z: number, n: number, ...bands: number[][]) {
    let y = bands[0][1],
      r = 0;
    let previous = 0;
    function ring(tone: number) {
      const base = xyz.length / 3;
      for (let i = 0; i < (r ? n : 1); i++) {
        const a = (tau * i) / n,
          dx = r * sin(a),
          dz = r * cos(a);
        if (kind === "gong") vertex(dx, 450 - dz, y, tone);
        else vertex(x + dx, y, z + dz, tone);
      }
      return base;
    }
    for (const [tone, ...profile] of bands) {
      let first = ring(tone === ember && previous === light ? light : tone);
      previous = tone;
      for (let j = 0; j < profile.length; j += 2) {
        if (y === profile[j] && r === profile[j + 1]) continue;
        const prev = r;
        y = profile[j];
        r = profile[j + 1];
        const next = ring(tone);
        join(first, next, n, prev, r);
        first = next;
      }
    }
  }

  const right = new Vector3(1, 0, 0),
    up = new Vector3(0, 1, 0);
  const block = new BoxGeometry(),
    v = new Vector3();
  function bar(a: Point, b: Point, w: number, tone: number, d = w) {
    const x = b[0] - a[0],
      y = b[1] - a[1],
      z = b[2] - a[2];
    const length = Math.hypot(x, y, z),
      yaw = Math.atan2(x, z),
      pitch = Math.atan2(-y, Math.hypot(x, z));
    const base = xyz.length / 3,
      p = block.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      v.set(v.x * w, v.y * d, v.z * length)
        .applyAxisAngle(right, pitch)
        .applyAxisAngle(up, yaw);
      vertex(a[0] + x / 2 + v.x, a[1] + y / 2 + v.y, a[2] + z / 2 + v.z, tone);
    }
    for (const index of block.index!.array) indices.push(base + index);
  }

  function star(
    n: number,
    step: number,
    r: number,
    y: number,
    w: number,
    c: number,
  ) {
    const at = (i: number) => radial((tau * i) / n, r, y);
    for (let i = 0; i < n; i++) bar(at(i), at(i + step), w, c, 3);
  }

  if (kind === "shewbread" || kind === "candlestick") {
    // A foot and turned column under each of the two diagrams.
    turn(
      0,
      0,
      32,
      [bronze, 0, 196, 12, 196],
      [rim, 20, 185],
      [gold, 30, 180, 42, 142, 53, 135, 68, 92, 95, 63],
      [rim, 111, 69, 120, 63],
      [gold, 148, 49, 608, 42],
      [bronze, 620, 54, 638, 54],
      [gold, 656, 44, 680, 68, 714, 68],
    );
    if (kind === "shewbread") {
      // TableOfShewbread: twelve places, four interlaced triangles,
      // a pentagram at the centre and the four roundels.
      turn(
        0,
        0,
        48,
        [wood, 714, 0, 714, 76, 763, 136, 811, 315, 831, 418],
        [gold, 842, 430, 855, 430],
        [wood, 855, 422, 883, 422],
        [rim, 883, 430, 900, 430, 900, 402],
        [ivory, 900, 238],
        [gold, 900, 231],
        [dark, 900, 0],
      );
      star(12, 4, 230, 901, 5, gold);
      star(5, 2, 104, 902, 6, rim);
      for (let i = 0; i < 12; i++) {
        const [x, , z] = radial((tau * i) / 12, 316, 0);
        turn(
          x,
          z,
          16,
          [bronze, 900, 55, 908, 76],
          [rim, 912, 76, 912, 66],
          [gold, 908, 0],
          [0xaa4f1b, 909, 43, 919, 60, 934, 61],
          [0xe4903e, 947, 50, 955, 34, 955, 0],
        );
        for (const offset of [-12, 12])
          bar(
            [x + offset - 9, 955, z - 22],
            [x + offset + 9, 955, z + 22],
            5,
            0xffd992,
            4,
          );
        if (i % 3 === 0)
          turn(
            x * 0.54,
            z * 0.54,
            24,
            [gold, 900, 58, 906, 58, 906, 49],
            [ivory, 906, 0],
          );
      }
    } else {
      // SevenBranchedCandlestick (Equinox 1909). The seven arms curl
      // up around the smaller central light. Viewed from above, the
      // heptagram follows the star in the drawing.
      turn(
        0,
        0,
        24,
        [gold, 714, 68, 745, 63, 770, 41, 995, 24],
        [bronze, 1012, 34, 1032, 22],
        [gold, 1070, 26],
      );
      for (let i = 0; i < 7; i++) {
        const angle = (tau * i) / 7;
        arc(angle, 1024, 284, 16);
        const [x, , z] = radial(angle, 284, 1024);
        turn(
          x,
          z,
          16,
          [bronze, 1012, 21, 1028, 31],
          [rim, 1040, 32],
          [gold, 1050, 24, 1070, 34],
        );
      }
      star(7, 3, 284, 1058, 13, rim);
      for (let i = 0; i <= 7; i++) {
        const [x, , z] = radial((tau * i) / 7, i === 7 ? 0 : 284, 0);
        const r = i === 7 ? 39 : 82;
        turn(
          x,
          z,
          16,
          [bronze, 1070, 24, 1099, r],
          [rim, 1108, r, 1108, r - 7],
          [gold, 1094, 20, 1094, 0],
          [ember, 1102, 17],
          [light, 1122, 21, 1141, 20],
          [ember, 1170, 13, 1204, 0],
        );
      }
    }
  } else if (kind === "lantern") {
    turn(
      0,
      0,
      8,
      [bronze, 0, 46, 7, 46],
      [rim, 10, 46],
      [gold, 19, 38, 25, 38],
      [light, 119, 38],
      [gold, 126, 38, 128, 47],
      [rim, 134, 47],
      [bronze, 154, 12],
      [gold, 158, 10, 158, 0],
    );
    for (let i = 0; i < 8; i++) {
      const at = (h: number) => radial((tau * i) / 8, 38, h);
      bar(at(24), at(121), 5, bronze);
    }
    arc(tau / 4, 168, 12, 2, true);
  } else if (kind === "chalice") {
    turn(
      0,
      0,
      24,
      [bronze, 0, 43, 5, 43],
      [gold, 9, 38, 15, 22, 21, 11, 29, 7],
      [bronze, 34, 11, 40, 7],
      [gold, 55, 8, 60, 16, 67, 16, 72, 8, 84, 9, 94, 21, 108, 31, 131, 39],
      [bronze, 133, 41, 145, 41],
      [gold, 146, 40, 161, 43],
      [rim, 164, 43, 164, 39],
      [bronze, 147, 34, 118, 27, 96, 0],
    );
    for (let i = 0; i < 12; i++) {
      const [x, , z] = radial((i * tau) / 12, 39, 0);
      turn(x, z, 4, [ruby, 133, 0, 139, 5, 145, 0]);
    }
  } else if (kind === "censer") {
    const silver = 0xc5c8d3;
    turn(
      0,
      0,
      24,
      [silver, 0, 33, 6, 33, 11, 28, 19, 9],
      [bronze, 24, 14, 31, 10],
      [silver, 36, 11, 45, 30, 55, 38, 67, 43, 76, 43],
      [gold, 77, 46, 87, 46],
      [silver, 87, 40, 99, 39, 113, 30, 122, 18, 125, 5],
      [bronze, 131, 4, 136, 7, 142, 5, 144, 0],
    );
    for (let i = 0; i < 16; i++) {
      const high = i % 2,
        h = high ? 111 : 98;
      const [x, , z] = radial((i * tau) / 16, high ? 28 : 36, 0);
      turn(x, z, 12, [ember, h - 6, 0, h - 2, 4.3, h + 2, 4.3, h + 5, 0]);
    }
  } else if (kind === "candle") {
    turn(
      0,
      0,
      16,
      [bronze, 0, 44, 8, 44],
      [rim, 12, 44],
      [gold, 24, 25, 38, 25, 38, 18],
      [ivory, 182, 18, 184, 9, 181, 2],
      [dark, 195, 2],
      [light, 203, 10, 217, 10],
      [ember, 245, 0],
    );
  } else if (kind === "gong") {
    turn(
      0,
      0,
      48,
      [bronze, -30, 290, 4, 290],
      [rim, 10, 283],
      [gold, 12, 262],
      [bronze, 11, 202],
      [dark, 12, 193],
      [gold, 14, 179, 17, 88],
      [bronze, 26, 83],
      [rim, 55, 62, 72, 28, 75, 0],
    );
    bar([-475, 900, 0], [475, 900, 0], 52, wood);
    for (const s of [-1, 1]) {
      const x = s * 383;
      bar([x, 26, -196], [x, 26, 196], 70, wood, 52);
      bar([x, 50, 0], [x, 946, 0], 56, wood);
      bar([x, 940, 0], [x, 960, 0], 64, gold);
      bar([s * 92, 714, 0], [s * 120, 897, 0], 12, bronze);
    }
  } else if (kind === "brazier") {
    for (let i = 0; i < 3; i++) {
      const angle = (tau * i) / 3;
      bar(radial(angle, 205, 4), radial(angle, 155, 221), 29, dark);
    }
    turn(
      0,
      0,
      32,
      [bronze, 156, 72, 173, 120, 208, 180, 277, 237, 316, 247],
      [gold, 322, 255, 339, 255, 339, 239],
      [dark, 304, 226, 304, 0],
    );
    for (const x of [-116, 0, 116]) {
      const first = xyz.length;
      turn(
        x,
        0,
        16,
        [light, 303, 43, 362, 66],
        [ember, 423, 45, 467, 27, x ? 511 : 577, 0],
      );
      for (let i = first; i < xyz.length; i += 3) {
        const h = xyz[i + 1] - 0.303;
        xyz[i] += h * 0.18 * sin(28 * h + x);
      }
    }
  } else if (kind === "fan") {
    const rib = (i: number, r: number, y: number): Point => {
      const [x, , z] = radial(((i - 6) * tau) / 36, r, y);
      return [x, y, z + 46];
    };
    for (let i = 0; i <= 12; i++) {
      bar([0, 3, 46], rib(i, 98, 3), i === 0 || i === 12 ? 6 : 3, bronze, 5);
      if (i === 12) break;
      const first = vertex(...rib(i, 30, 4), 0xffc300);
      vertex(...rib(i + 1, 30, 4), 0xffc300);
      vertex(...rib(i, 96, 4), 0xffde30);
      vertex(...rib(i + 1, 96, 4), 0xffde30);
      vertex(...rib(i + 0.5, 101, 8), 0xfff698);
      indices.push(
        first,
        first + 1,
        first + 4,
        first,
        first + 4,
        first + 2,
        first + 1,
        first + 3,
        first + 4,
      );
    }
    turn(0, 46, 12, [gold, 0, 9, 7, 9, 10, 5, 10, 0]);
  } else if (kind === "throne") {
    for (const x of [-290, 290]) {
      for (const z of [-285, 285]) {
        const h = z < 0 ? 1370 : 665;
        bar([x, 0, z], [x, h, z], 70, wood);
        turn(
          x,
          z,
          12,
          [bronze, h - 10, 43, h + 12, 39],
          [gold, h + 26, 21, h + 48, 27, h + 70, 0],
        );
      }
      bar([x, 630, -292], [x, 630, 292], 74, wood, 60);
    }
    bar([0, 344, 0], [0, 405, 0], 616, wood, 610);
    bar([0, 405, 0], [0, 464, 0], 558, ruby, 546);
    bar([0, 406, -286], [0, 1310, -286], 552, wood, 62);
    bar([0, 451, -252], [0, 1250, -252], 504, gold, 14);
    bar([0, 455, -239], [0, 1220, -239], 459, ruby, 39);
  } else throw Error("Unknown furnishing: " + kind);
  const g = new BufferGeometry();
  g.name = kind;
  g.setAttribute("position", new Float32BufferAttribute(xyz, 3));
  g.setAttribute("color", new Float32BufferAttribute(colours, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

import { BufferGeometry, Color, Float32BufferAttribute } from "three";

const tau = Math.PI * 2;
const { sin, cos, pow, abs } = Math;
type Ring = [height: number, radius: number, colour?: string];
type Sample = (
  u: number,
  v: number,
) => [number, number, number, string, number?];

// Local millimetres, upright at the altar surface. Each object is one
// indexed mesh even with the individual petals, grains and metal bands.
export function altarArt(kind: string) {
  const xyz: number[] = [],
    colours: number[] = [],
    indices: number[] = [];
  const dye = new Color();
  function patch(cols: number, rows: number, point: Sample) {
    const first = xyz.length / 3;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const [x, y, z, color, light = 1] = point(i / cols, j / rows);
        xyz.push(x / 1000, y / 1000, z / 1000);
        dye.set(color).multiplyScalar(light);
        colours.push(dye.r, dye.g, dye.b);
        if (i < cols && j < rows) {
          const a = first + j * (cols + 1) + i,
            b = a + cols + 1;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
  }
  const gold = "#da9942",
    rim = "#ffe094",
    dark = "#7f411c";
  function turn(rings: Ring[], flutes = 0) {
    patch(48, rings.length - 1, (u, v) => {
      const [h, r, color = gold] = rings[Math.round(v * (rings.length - 1))];
      const a = tau * u,
        fold = flutes ? cos(flutes * a) : 0;
      const radius = r * (1 + 0.025 * fold);
      return [radius * sin(a), h, radius * cos(a), color, 1 + 0.14 * fold];
    });
  }
  if (kind === "rose") {
    // Match roseArt in the plan. The stem lies across the eastern edge
    // with the flower to the left, slightly upturned.
    const green = "#487632";
    const stem = (v: number) => [
      -63 + 180 * v,
      2.5 + 5.1 * (1 - v) ** 3,
      4 * sin(tau * v),
    ];
    patch(10, 24, (u, v) => {
      const [x, y, z] = stem(v);
      const r = 2.4 + 2.5 * (1 - v) ** 12;
      return [x, y + r * cos(tau * u), z + r * sin(tau * u), green];
    });
    for (const side of [1, -1]) {
      const start = side === 1 ? 0.34 : 0.68;
      const [x, y, z] = stem(start);
      patch(6, 12, (u, v) => {
        const t = 2 * u - 1,
          arch = sin(Math.PI * v),
          w = 10 * t * arch;
        return [
          x + 24 * v + w,
          y + 5 * arch + 3 * abs(t) * arch + v * 2,
          z + side * (28 * v - w),
          abs(t) < 0.1 ? "#8ba84c" : green,
          0.8 + 0.2 * t,
        ];
      });
      const [a, b, c] = stem(start + 0.16);
      patch(7, 1, (u, v) => [
        a + 3 * v + 3 * (1 - v) * cos(tau * u),
        b + 2 * (1 - v) * sin(tau * u),
        c + side * 9 * v,
        green,
      ]);
    }
    // Overlapping cupped petals, curling out at the scalloped lip.
    for (let i = 0; i < 24; i++) {
      const leaf = i < 5,
        size = leaf ? 1 : (24 - i) / 19;
      patch(12, 7, (u, v) => {
        const t = 2 * u - 1,
          tip = 1 - t * t,
          a =
            i * 2.4 +
            t * (0.25 + v * 0.61) * (0.95 + 0.4 * (1 - size)) +
            v * 0.38;
        const r = leaf
          ? v * (13 + 9 * tip)
          : (4 + 29 * size) * pow(v, 0.68) * (1 - 0.27 * t * t) + 2 * v ** 6;
        const y = leaf
          ? 1 + v * (7 + 10 * tip)
          : 2 +
            v * (47 - 22 * size + 5 * tip) +
            v ** 5 * (1.5 * sin(a * 5) - 3 * tip);
        const x = r * sin(a);
        return [
          -63 + 0.6 * x - 0.8 * y,
          7.6 + 0.8 * x + 0.6 * y,
          r * cos(a),
          leaf
            ? "#396130"
            : v > 0.9
              ? "#ff4c51"
              : v > 0.56
                ? "#cb1238"
                : "#7a0926",
          0.57 + 0.43 * tip,
        ];
      });
    }
  } else if (kind === "bread") {
    turn([
      [0, 0],
      [0, 26, dark],
      [3, 27],
      [7, 42],
      [10, 42, rim],
      [10, 39, rim],
      [5, 31],
      [5, 0],
    ]);
    // Scored crust. Offset the cuts slightly so they follow the loaf.
    patch(64, 32, (u, v) => {
      const a = tau * u,
        r = 34 * sin(Math.PI * v),
        x = r * sin(a),
        z = r * cos(a);
      const cut =
        v > 0.59 ? Math.exp(-pow((abs(x + 0.21 * z) - 9) / 1.9, 2)) : 0;
      const grain = sin(2 * x + z) * cos(1.7 * z);
      return [
        x,
        19 - 14 * cos(Math.PI * v) - 3 * cut + 0.47 * grain,
        z * 0.91,
        cut > 0.37 ? "#ffe2a5" : v > 0.64 ? "#bd6225" : "#e99b4d",
        1 + grain * 0.19,
      ];
    });
  } else if (kind === "salt") {
    turn(
      [
        [0, 0],
        [0, 15],
        [3, 17, rim],
        [6, 12, dark],
        [9, 20],
        [16, 30],
        [27, 34],
        [29, 34, rim],
        [30, 32, rim],
        [27, 30, dark],
        [15, 23],
        [14, 0],
      ],
      12,
    );
    turn([
      [22, 0, "#dfd6c3"],
      [26, 30, "#dfd6c3"],
      [35, 0, "#fffdf3"],
    ]);
    for (let i = 0; i < 144; i++) {
      const a = 2.4 * i + 0.095 * sin(i * 43),
        r = 28 * Math.sqrt(i / 144) + 1.3 * sin(i * 19);
      patch(4, 1, (u, v) => {
        const d = (1 - v) * (2.9 + 0.9 * sin(i)),
          b = a + tau * u;
        return [
          r * sin(a) + d * sin(b),
          34.8 - 0.3 * r + v * (1.5 + sin(i)),
          r * cos(a) + d * cos(b),
          "#fffdf5",
          0.88 + 0.12 * sin(3 * i),
        ];
      });
    }
  } else if (kind === "cup") {
    turn([
      [0, 0],
      [0, 37, dark],
      [3, 39],
      [6, 38, rim],
      [10, 23],
      [14, 13],
      [20, 7, dark],
      [50, 6],
      [53, 12, rim],
      [59, 14],
      [65, 12],
      [68, 7, dark],
      [76, 8],
      [81, 17],
      [84, 18, rim],
      [88, 21],
      [96, 27],
      [114, 34],
      [142, 37],
      [147, 39, rim],
      [151, 39],
      [151, 36, rim],
      [143, 35, dark],
      [124, 31],
      [122, 0],
    ]);
    turn([
      [140, 0, "#4d101d"],
      [143, 35, "#77152c"],
      [142, 30, "#4d101d"],
      [142, 0, "#661326"],
    ]);
  } else if (kind === "lamp" || kind === "whiteLamp") {
    const ruby = kind === "whiteLamp" ? "#fff8e0" : "#aa0e27";
    turn(
      [
        [0, 0],
        [0, 30, dark],
        [3, 34],
        [6, 34, rim],
        [9, 28],
        [14, 14, dark],
        [21, 13],
        [24, 22, rim],
        [27, 24],
        [30, 25, ruby],
        [41, 37, ruby],
        [51, 40, kind === "whiteLamp" ? "#ffffff" : "#d61c30"],
        [52, 41, dark],
        [54, 41, rim],
        [58, 41, gold],
        [60, 41, rim],
        [62, 40, ruby],
        [73, 35, ruby],
        [82, 28, ruby],
        [85, 25, dark],
      ],
      12,
    );
    turn([
      [82, 27],
      [84, 30, rim],
      [88, 30],
      [90, 25, dark],
      [91, 16, dark],
      [96, 18],
      [98, 19, rim],
      [101, 18],
      [104, 7, dark],
      [105, 6, "#130900"],
      [112, 4, "#42221d"],
      [112, 0, dark],
    ]);
  } else if (kind === "flame") {
    turn([
      [0, 0],
      [4, 9],
      [14, 12],
      [26, 10],
      [39, 6],
      [56, 0],
    ]);
  } else throw Error("Unknown altar art: " + kind);
  const g = new BufferGeometry();
  g.name = kind;
  g.setAttribute("position", new Float32BufferAttribute(xyz, 3));
  if (kind !== "flame")
    g.setAttribute("color", new Float32BufferAttribute(colours, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
} from "three";
import { paint, ramp, randomSource } from "./art";

// The outer sky is at infinity for practical purposes. Paint the two arcs
// around the globe on the same inside-out sphere as the other studies.
export function saturn() {
  const rand = randomSource();
  return paint(3072, 1024, (c) => {
    c.fillStyle = ramp(
      c.createLinearGradient(0, 238, 0, 564),
      "#050412 #16152e #50345c #dfa587 #211426",
    );
    c.fillRect(0, 0, 3072, 1024);
    for (let i = 0; i < 4500; i++) {
      c.fillStyle = "rgba(255,241,218," + rand() + ")";
      const d = 0.48 + rand() ** 8 * 1.55;
      const y = Math.acos(rand()) * 326;
      c.fillRect(
        rand() * 3072,
        y,
        (d * 1.5) / Math.max(0.1, Math.sin(y / 326)),
        d,
      );
    }
    c.translate(2239, 396);
    c.scale(1.54, 0.95);
    c.rotate(-0.37);
    const rings = Array.from({ length: 76 }, () => rand());
    function arc(start: number) {
      rings.forEach((v, i) => {
        const r = 51 + i * 0.6;
        if (i > 46 && i < 52) return;
        c.strokeStyle =
          "rgba(255,219,170," +
          ((i < 12 || i > 71 ? 0.29 : 0.7) * v + 0.17) +
          ")";
        c.lineWidth = 0.72;
        c.beginPath();
        c.ellipse(0, 0, r, r * 0.33, 0, start, start + Math.PI);
        c.stroke();
      });
    }
    arc(Math.PI);
    c.save();
    c.beginPath();
    c.arc(0, 0, 41, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = ramp(
      c.createLinearGradient(0, -42, 0, 41),
      "#ffdfa1 #c58757 #532f38 #271628 #341f38",
    );
    c.fillRect(-42, -42, 84, 84);
    for (let i = 0; i < 55; i++) {
      c.fillStyle = "rgba(255,222,155," + rand() * 0.13 + ")";
      c.fillRect(-42, -41 + rand() * 48, 84, rand() * 1.8);
    }
    c.restore();
    arc(0);
  });
}

const tau = Math.PI * 2;
type Point = [number, number, number];

// One opaque batch. Bake each facet's colour at construction so the
// standalone headset needs no lights, shadow maps or transparent sorting.
export function cavern() {
  const rand = randomSource(),
    time = { value: 0 };
  const positions: number[] = [],
    colours: number[] = [];
  function prism(
    x: number,
    y: number,
    z: number,
    r: number,
    height: number,
    gem?: number,
  ) {
    const phase = rand() * tau,
      dx = gem ? (rand() - 0.5) * height : 0,
      dz = gem ? (rand() - 0.5) * height : 0;
    const tint = new Color(gem ?? (rand() < 0.5 ? 0x332641 : 0x191d37));
    if (!gem)
      tint.lerp(new Color(0x97608d), Math.min(0.55, Math.hypot(x, z) * 0.008));
    const end: Point = [x + dx, y + height + (gem ? r * 2 : 0), z + dz];
    function corner(i: number, top: number): Point {
      const angle = phase + (i * tau) / 6;
      return [
        x + dx * top + r * Math.sin(angle),
        y + top * height,
        z + dz * top + r * Math.cos(angle),
      ];
    }
    for (let i = 0; i < 6; i++) {
      const a = corner(i, 0),
        b = corner(i + 1, 0),
        c = corner(i, 1),
        d = corner(i + 1, 1);
      const shade = 0.2 + rand() * (gem ? 1.35 : 0.66);
      function vertex(p: Point, gain: number) {
        positions.push(...p);
        colours.push(
          tint.r * gain,
          tint.g * gain,
          tint.b * gain,
          gem ? phase + 1 : 0,
        );
      }
      for (const p of [a, b, c, c, b, d])
        vertex(p, shade * (p === a || p === b ? 0.24 : 1));
      for (const p of [c, d, end]) vertex(p, gem ? shade * 1.8 : 1);
    }
  }
  // Overlapping hexagonal columns form stepped terraces and the vault.
  // Keep the entire six-metre platform and the approach to the apex clear.
  for (let row = -14; row <= 8; row++) {
    for (let col = -10; col <= 10; col++) {
      const x = col * 3.4 + (row % 2) * 1.7,
        z = row * 3;
      const radius = Math.hypot(x, z);
      const rim = Math.abs(x) > 12 - Math.min(0, z) * 0.32 || z > 11;
      const terrace = rim
        ? Math.min(24, (radius - 11) * 0.82) + rand() * 7
        : -7 + rand() * 4 + Math.max(0, -z - 19) * 0.5;
      // Include the corners of the rotated 20 m pyramid and the platform.
      const y =
        Math.hypot(x - 6, z + 26) < 16.3 ? -3.6 : radius < 6 ? -0.45 : terrace;
      prism(x, -24, z, 2.14, 24 + y);
      if (radius < 24 && (z > -9 || Math.abs(x) > 12))
        prism(x, 27, z, 2.14, -10 - rand() * 6);
    }
  }
  function cluster(x: number, y: number, z: number, h: number, color: number) {
    prism(x, -12, z, h * 0.55, 12 + y);
    for (let i = 0; i < 11; i++) {
      prism(
        x + (rand() - 0.5) * h * 0.53,
        y - 0.3,
        z + (rand() - 0.5) * h * 0.53,
        h * (0.04 + rand() * 0.067),
        h * (0.33 + rand() * 0.7),
        color,
      );
    }
  }
  for (const s of [-1, 1]) {
    cluster(s * 5.6, -1.15, -6.3, 3.55, s < 0 ? 0x65c0be : 0xb18adc);
    cluster(s * 10, 0, -9, 4, 0x8657c4);
    cluster(s * 16, -2, -17, 5.6, 0xf1a763);
    cluster(s * 6, -1, 6, 4, 0x67b8ae);
    cluster(s * 11, 1, 3, 5, 0xc397ff);
    cluster(s * 2.7, 0, 8, 4, 0xc48a57);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("tint", new Float32BufferAttribute(colours, 4));
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { time },
    vertexShader: `attribute vec4 tint;
      uniform float time;
      varying vec3 lit;
      void main(){
        lit=tint.rgb;
        if(tint.w>0.) lit*=.82+.18*sin(tint.w+position.y*1.45-time*.73);
        else {
          float height=abs(position.y-2.);
          lit+=vec3(.028,.016,.092)*max(0.,1.-height*.07);
          lit+=vec3(.15,.052,.024)*smoothstep(15.,38.,-position.z);
        }
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `varying vec3 lit;
      void main(){
        gl_FragColor=vec4(lit,1.);
        #include <colorspace_fragment>
      }`,
  });
  const plane = new Mesh(geometry, material);
  return {
    plane,
    time,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

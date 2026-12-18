import {
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
} from "three";

type Paint = CanvasRenderingContext2D;
const gold = "#7d380f #f0a449 #fff1af #e79532 #98430e #572006 #f9bc55";
const tau = Math.PI * 2;

function ramp(g: CanvasGradient, colours: string) {
  const stops = colours.split(" ");
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  return g;
}

function paint(w: number, h: number, draw: (c: Paint) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas unavailable");
  draw(c);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

// Unlit finishes keep their colours over passthrough without lighting the hall.
// A portal owns only these objects, never the preview attached to its root.
function assembly() {
  const root = new Group();
  const resources = new Set<BufferGeometry | MeshBasicMaterial | Texture>();
  function add(
    shape: BufferGeometry,
    finish: string | Texture,
    x = 0,
    y = 0,
    z = 0,
  ) {
    const mat = new MeshBasicMaterial({ side: DoubleSide, toneMapped: false });
    if (finish instanceof Texture) {
      mat.map = finish;
      resources.add(finish);
    } else mat.color.set(finish);
    resources.add(mat);
    resources.add(shape);
    const mesh = new Mesh(shape, mat);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  }
  function dispose() {
    root.removeFromParent();
    for (const resource of resources) resource.dispose();
    resources.clear();
  }
  return { root, add, dispose, resources };
}

function lintel(c: Paint) {
  c.fillStyle = ramp(
    c.createLinearGradient(0, 0, 0, 128),
    "#201020 #0a0612 #35202a",
  );
  c.fillRect(0, 0, 1024, 128);
  c.fillStyle = ramp(c.createLinearGradient(0, 0, 0, 26), gold);
  c.fillRect(0, 0, 1024, 26);
  c.fillStyle = ramp(c.createLinearGradient(0, 114, 0, 128), gold);
  c.fillRect(0, 114, 1024, 14);
  for (let i = 16; i < 1024; i += 32) {
    if (Math.abs(i - 512) < 212) continue;
    c.fillStyle = ramp(c.createLinearGradient(i, 0, i + 8, 0), gold);
    c.fillRect(i, 26, 8, 88);
  }
  c.translate(512, 69);
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    c.fillStyle = ramp(c.createLinearGradient(0, -22, 0, 34), gold);
    c.fill(new Path2D("M0 -22H196Q155 40 0 38Z"));
    c.strokeStyle = "#773918";
    for (let i = 0; i < 14; i++) {
      const x = i * 10;
      c.stroke(new Path2D(`M${x} -11l38 ${49 - i * i * 0.22}`));
    }
    c.restore();
  }
  const ring = ramp(c.createLinearGradient(0, -48, 0, 48), gold);
  const ruby = ramp(
    c.createRadialGradient(-12, -18, 2, 0, 0, 44),
    "#ffb89d #ed2735 #970314 #390513",
  );
  for (const r of [49, 41]) {
    c.fillStyle = r === 49 ? ring : ruby;
    c.beginPath();
    c.arc(0, 0, r, 0, tau);
    c.fill();
  }
}

// The folds have real depth. Shading baked along the pleats follows them
// through the pinch at the tie, even with no lights in the scene.
function drape() {
  const cloth = new PlaneGeometry(1, 2, 64, 24);
  const p = cloth.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5,
      y = p.getY(i);
    const width = 0.12 + 0.115 * Math.abs(y) ** 1.35;
    p.setXYZ(
      i,
      0.918 + (u - 0.5) * width,
      y,
      0.101 + 0.01 * Math.sin(4 * tau * u),
    );
  }
  return cloth;
}

function velvet(c: Paint) {
  for (let i = 0; i < 128; i += 32) {
    c.fillStyle = ramp(
      c.createLinearGradient(i, 0, i + 32, 0),
      "#730417 #fd203d #b10820 #610014 #260012 #420013 #730417",
    );
    c.fillRect(i, 0, 32, 1024);
  }
  c.fillStyle = ramp(
    c.createLinearGradient(0, 0, 0, 1024),
    "#160010aa #16001000 #16001070 #16001000 #16001066",
  );
  c.fillRect(0, 0, 128, 1024);
  for (let i = 0; i < 2; i++) {
    c.strokeStyle = ramp(c.createLinearGradient(0, 0, 128, 0), gold);
    c.lineWidth = 10;
    c.stroke(new Path2D("M-7 468Q49 518 132 518"));
    c.translate(0, 14);
  }
}

// Never put the real layout behind a blur. These shadows suggest a room
// from every angle without disclosing anything as visitors browse.
function shadowRoom(warm: boolean) {
  return paint(320, 400, (c) => {
    c.fillStyle = ramp(
      c.createLinearGradient(0, 0, 0, 400),
      "#070510 #120e19 #09050b",
    );
    c.fillRect(0, 0, 320, 400);
    c.fillStyle = "#ffffff0d";
    for (let i = 0; i < 10; i++) {
      const step = (row: number) => 13 * 1.28 ** row;
      const y = step(i),
        h = step(i + 1) - y;
      for (let j = -12 + (i % 2); j < 12; j += 2) {
        c.beginPath();
        c.moveTo(160 + j * y, 256 + y);
        c.lineTo(160 + (j + 1) * y, 256 + y);
        c.lineTo(160 + (j + 1) * (y + h), 256 + y + h);
        c.lineTo(160 + j * (y + h), 256 + y + h);
        c.fill();
      }
    }
    c.globalCompositeOperation = "lighter";
    for (const x of [75, 246]) {
      c.save();
      c.translate(x, x === 75 ? 228 : 190);
      c.scale(1, 1.5);
      const tint = warm ? "#ff8a21" : "#6b97ff";
      c.fillStyle = ramp(
        c.createRadialGradient(0, 0, 0, 0, 0, 92),
        tint + "ad " + tint + "39 " + tint + "11 " + tint + "00",
      );
      c.fillRect(-92, -92, 184, 184);
      c.restore();
    }
    c.globalCompositeOperation = "source-over";
    c.filter = "blur(9px)";
    c.fillStyle = "#0b0713d9";
    c.fillRect(45, 235, 52, 78);
    c.fillRect(213, 200, 56, 90);
  });
}

/** A 1.6 × 2 m opening in the XY plane. Only Neophyte has a live view. */
export function portal(
  neophyte: boolean,
  warm: boolean,
  invalidate?: () => void,
) {
  const { root, add, dispose, resources } = assembly();
  const trim = paint(8, 64, (c) => {
    c.fillStyle = ramp(c.createLinearGradient(0, 0, 0, 64), gold);
    c.fillRect(0, 0, 8, 64);
  });
  const crown = add(
    new BoxGeometry(2.08, 0.27, 0.2),
    paint(1024, 128, lintel),
    0,
    1.135,
  );
  // Keep the winged disc on the face only.
  const uv = crown.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) if (i < 16 || i >= 20) uv.setX(i, 0);
  add(new BoxGeometry(2, 0.04, 0.2), trim, 0, -1.02);
  if (!neophyte)
    add(new PlaneGeometry(1.61, 2.01), shadowRoom(warm), 0, 0, -0.02);
  const cloth = neophyte ? paint(128, 1024, velvet) : null;
  const sheen = (tints: string) => {
    const map = paint(128, 4, (c) => {
      c.fillStyle = ramp(c.createLinearGradient(32, 0, 96, 0), tints);
      c.fillRect(0, 0, 128, 4);
    });
    map.wrapS = RepeatWrapping;
    map.offset.x = 0.5;
    return map;
  };
  const metal = sheen(gold);

  for (const side of [-1, 1]) {
    const x = side * 0.9;

    add(new BoxGeometry(0.2, 2, 0.14), cloth ? "#24000c" : "#261726", x);
    if (cloth) {
      add(drape(), cloth).scale.x = side;
      for (const offset of [-0.022, 0.022]) {
        const h = offset + 0.26;
        add(
          new CylinderGeometry(0.007, 0.007, h),
          metal,
          x + offset,
          -h / 2,
          0.13,
        );
        add(
          new CylinderGeometry(0.012, 0.024, 0.1),
          metal,
          x + offset,
          -h - 0.05,
          0.13,
        );
        add(new SphereGeometry(0.023, 12, 8), metal, x + offset, -h, 0.13);
      }
      continue;
    }
    const dark = side < 0;
    const shaft = add(
      new CylinderGeometry(0.096, 0.096, 1.385, 32),
      dark ? "#180e1a" : "#fff2d6",
      x,
      -0.107,
      0.105,
    );
    const file = dark ? "black" : "white";
    // Each portal has very small shafts. Bake a shaded band from the
    // same drawing as the hall, at about 1/10 the original pixel count.
    const image = new Image();
    image.onload = () => {
      if (!resources.has(shaft.material)) return;
      const map = paint(192, 596, (c) => {
        c.drawImage(image, 0, 0, 192, 596);
        c.fillStyle = ramp(
          c.createLinearGradient(0, 0, 192, 0),
          "#180308cc #c0732500 #fff3b311 #411e0022 #130006aa",
        );
        c.fillRect(0, 0, 192, 596);
      });
      map.wrapS = RepeatWrapping;
      map.repeat.x = 2;
      resources.add(map);
      shaft.material.map = map;
      shaft.material.color.set("#ffebc1");
      shaft.material.needsUpdate = true;
      invalidate?.();
    };
    image.src = "/hall-art/" + file + ".svg";

    shaft.rotation.y = Math.PI / 2;
    add(new BoxGeometry(0.23, 0.19, 0.23), "#1e131b", x, -0.905, 0.1);
    add(new BoxGeometry(0.234, 0.022, 0.237), trim, x, -0.975, 0.1);
    for (const y of [-0.8, 0.6, 0.66]) {
      add(new CylinderGeometry(0.112, 0.112, 0.04, 32), metal, x, y, 0.105);
    }
    add(
      new CylinderGeometry(0.092, 0.092, 0.04),
      dark ? "#241520" : "#ffeecc",
      x,
      0.63,
      0.105,
    );
    add(
      new CylinderGeometry(0.008, 0.11, 0.21, 24),
      sheen("#550014 #fb132d #a60311 #540214"),
      x,
      0.78,
      0.105,
    );
    add(new SphereGeometry(0.035, 12, 8), "#fff1cb", x, 0.933, 0.105).scale.y =
      1.7;
  }
  return { root, dispose };
}

function stars(c: Paint) {
  c.fillStyle = ramp(
    c.createLinearGradient(0, 360, 0, 512),
    "#0b0616 #160b29 #25144c #342263 #7553e2",
  );
  c.fillRect(0, 0, 2048, 512);
  c.fillStyle = "#bc93ff";
  c.fillRect(0, 511, 2048, 1);
  let seed = 19;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  c.fillStyle = "#e2e2ff";
  c.shadowColor = "#8b80ff";
  c.shadowBlur = 5;
  for (let i = 0; i < 520; i++) {
    const r = random() ** 6 * 0.77 + 0.27;
    c.beginPath();
    c.arc(random() * 2048, random() * 470, r, 0, tau);
    c.fill();
  }
}

/** A station-independent backdrop, omitted in passthrough. */
export function stage() {
  const { root, add, dispose } = assembly();
  // Leave room beneath the sill and the lower row of carousel controls.
  root.position.y = -0.3;
  add(
    new SphereGeometry(14, 64, 24, 0, tau, 0, Math.PI / 2),
    paint(2048, 512, stars),
  );
  const ground = paint(1024, 1024, (c) => {
    c.fillStyle = ramp(
      c.createRadialGradient(512, 512, 0, 512, 512, 512),
      "#100a16 #251b2e #100c16 #090515",
    );
    c.fillRect(0, 0, 1024, 1024);
    c.fillStyle = "#ffffff09";
    for (let i = 0; i < 1024; i += 32) {
      c.fillRect(i, 0, 1, 1024);
      c.fillRect(0, i, 1024, 1);
    }
    // The carousel sits 3.6 metres from centre on this 30 m floor.
    c.translate(512, 512 - (3.6 * 1024) / 30);
    c.scale(1024 / 30, 1024 / 30);
    for (const x of [-2.1, 0, 2.1]) {
      c.fillStyle = ramp(
        c.createRadialGradient(x, 0, 0, x, 0, 1.2),
        "#ffc585c4 #ed784136 #e047240d #dc422000",
      );
      c.fillRect(x - 1.2, -1.2, 2.4, 2.4);
    }
  });
  ground.anisotropy = 4;
  add(new PlaneGeometry(30, 30), ground).rotation.x = -Math.PI / 2;
  return { root, dispose };
}

import {
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  InstancedMesh,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
} from "three";
import { black, dress, ivory, red } from "./dress";
import { type Room, shaftDiameter } from "./room";

const gold = "#c49a52",
  wood = "#492824";
const tau = Math.PI * 2;
function paint(size: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  draw(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Original pennants in the colours and proportions of the hall's banner art. */
function pennant(east: boolean) {
  return paint(512, (c) => {
    c.translate(256, 230);
    c.fillStyle = east ? ivory : black;
    c.strokeStyle = gold;
    c.lineWidth = 12;
    c.beginPath();
    c.moveTo(-250, -224);
    c.lineTo(250, -224);
    c.lineTo(250, 148);
    c.lineTo(0, 274);
    c.lineTo(-250, 148);
    c.closePath();
    c.fill();
    c.stroke();
    const triangle = (color: string, d: number) => {
      c.strokeStyle = color;
      c.lineWidth = 20;
      c.beginPath();
      c.moveTo(0, -141 * d);
      c.lineTo(139 * d, 91 * d);
      c.lineTo(-139 * d, 91 * d);
      c.closePath();
      c.stroke();
    };
    if (east) {
      c.fillStyle = "#ffce3a";
      c.fillRect(-46, -158, 92, 347);
      c.fillRect(-148, -85, 296, 87);
      c.translate(0, -18);
      triangle("#184aab", -1);
      triangle(red, 1);
      c.fillStyle = ivory;
      c.fillRect(-46, -24, 92, 26);
      c.fillRect(-16, -24, 32, 75);
    } else {
      triangle(ivory, 1);
      c.fillStyle = red;
      c.fillRect(-14, -37, 28, 110);
      c.fillRect(-42, -10, 84, 26);
    }
  });
}

/** One scene in metres. Static parts with like geometry and finish share
 * a draw call. The room itself has no lights or camera tied to the viewer. */
export function furnish(hall: Room, invalidate: () => void) {
  const root = new Group(),
    shell = new Group();
  root.add(shell);
  const geometries = new Set<BufferGeometry>(),
    materials = new Set<Material>(),
    textures = new Set<Texture>();
  const box = new BoxGeometry(),
    round = new CylinderGeometry(0.5, 0.5, 1, 32),
    taper = new CylinderGeometry(0.26, 0.5, 1, 24),
    cap = new CylinderGeometry(0.07, 0.5, 1, 3),
    ball = new SphereGeometry(0.5, 16, 12),
    plane = new PlaneGeometry();
  const batches = new Map<
    string,
    { shape: BufferGeometry; color: string; poses: Object3D[] }
  >();
  const add = (
    shape: BufferGeometry,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    ry = 0,
    rz = 0,
  ) => {
    const key = shape.uuid + color;
    let batch = batches.get(key);
    if (!batch) {
      batch = { shape, color, poses: [] };
      batches.set(key, batch);
    }
    const pose = new Object3D();
    pose.position.set(x, y, z);
    pose.rotation.set(0, ry, rz);
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    batch.poses.push(pose);
  };
  const panel = <T extends Material>(
    parent: Group,
    mat: T,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    ry = 0,
    rx = 0,
  ) => {
    const mesh = new Mesh(plane, mat);
    geometries.add(plane);
    materials.add(mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, 1);
    mesh.rotation.set(rx, ry, 0);
    parent.add(mesh);
    return mesh;
  };
  // Paint the base colour until the local art is ready. A retired model
  // must never schedule a frame or attach a late texture.
  const loader = new TextureLoader();
  const illustrate = (
    mesh: Mesh<BufferGeometry, MeshStandardMaterial>,
    name: string,
    shaft = false,
  ) => {
    mesh.name = name;
    mesh.visible = shaft;
    const map = loader.load("/hall-art/" + name + ".svg", () => {
      if (!textures.has(map)) return;
      mesh.visible = true;
      mesh.material.color.set("white");
      mesh.material.map = map;
      mesh.material.needsUpdate = true;
      invalidate();
    });
    textures.add(map);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    if (shaft) {
      map.wrapS = RepeatWrapping;
      map.repeat.x = 2;
    }
  };
  const { edge, east, middle, door } = hall;
  const checker = paint(1024, (c) => {
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 16; j++) {
        const dark = (i + j) % 2 === 0;
        const grad = c.createLinearGradient(
          i * 64,
          j * 64,
          (i + 1) * 64,
          (j + 1) * 64,
        );
        grad.addColorStop(0, dark ? "#39363c" : "#f7edda");
        grad.addColorStop(1, dark ? "#1c1b21" : "#d6cbb6");
        c.fillStyle = grad;
        c.fillRect(i * 64, j * 64, 64, 64);
        c.strokeStyle = "#776857";
        c.lineWidth = 0.6;
        c.strokeRect(i * 64, j * 64, 64, 64);
      }
  });
  textures.add(checker);
  const floor = panel(
    root,
    new MeshStandardMaterial({ map: checker }),
    0,
    0,
    0,
    2 * edge,
    2 * edge,
    0,
    -Math.PI / 2,
  );
  add(box, wood, 0, -0.08, 0, 2 * edge, 0.15, 2 * edge);
  const depth = -east - edge;
  if (depth > 0) {
    add(box, wood, 0, 0, east + depth / 2, 2 * edge, 0.3, depth);
    add(box, gold, 0, 0.112, -edge, 2 * edge, 0.025, 0.014);
    add(
      box,
      "#81242c",
      0,
      0.151,
      east + depth / 2,
      edge * 1.86,
      0.002,
      depth * 0.94,
    );
  }
  add(box, wood, middle, -0.08, edge + 0.75, 2.3, 0.16, 1.5);
  // Only inside faces are visible. The elevated camera sees a cutaway.
  const velvet = paint(512, (c) => {
    for (let i = 0; i < 512; i++) {
      const a = Math.sin((i * tau) / 32) * 13 + Math.sin((i * tau) / 16) * 4;
      c.fillStyle = "rgb(" + (65 + a) + "," + (51 + a) + "," + (73 + a) + ")";
      c.fillRect(i, 0, 1, 512);
    }
    c.fillStyle = "#966d39";
    for (const y of [21, 31, 469, 478]) c.fillRect(0, y, 512, 4);
  });
  textures.add(velvet);
  const curtain = new MeshStandardMaterial({ map: velvet });
  const span = edge - east;
  panel(shell, curtain, 0, 1.6, east, 2 * edge, 3.2);
  for (const sign of [-1, 1])
    panel(
      shell,
      curtain,
      sign * edge,
      1.6,
      east + span / 2,
      span,
      3.2,
      (-sign * Math.PI) / 2,
    );
  for (const [a, b] of [
    [-edge, door.left],
    [door.right, edge],
  ])
    if (b > a)
      panel(shell, curtain, (a + b) / 2, 1.6, edge, b - a, 3.2, Math.PI);
  const wall = new MeshStandardMaterial({ color: "#393035", side: DoubleSide });
  panel(shell, wall, middle, 2.7, edge, door.right - door.left, 1, Math.PI);
  panel(shell, wall, middle, 1.6, edge + 1.5, 2.3, 3.2, Math.PI);
  const lining = new MeshStandardMaterial({ color: "#393035" });
  for (const side of [-1, 1]) {
    panel(
      shell,
      wall,
      middle + side * 1.15,
      1.6,
      edge + 0.75,
      1.5,
      3.2,
      Math.PI / 2,
    );
    panel(
      shell,
      lining,
      middle + (side * ((door.right - door.left) / 2 + 1.15)) / 2,
      1.6,
      edge,
      1.15 - (door.right - door.left) / 2,
      3.2,
    );
  }
  panel(
    shell,
    new MeshStandardMaterial({ color: "#524552" }),
    0,
    3.2,
    (east + edge + 1.5) / 2,
    2 * edge + 2.3,
    span + 1.5,
    0,
    Math.PI / 2,
  );
  for (const x of [door.left, door.right])
    add(box, wood, x, 1.1, edge, 0.09, 2.2, 0.14);
  add(box, gold, middle, 2.2, edge, door.right - door.left + 0.1, 0.07, 0.16);

  const shade = paint(128, (c) => {
    const g = c.createRadialGradient(64, 64, 5, 64, 64, 64);
    g.addColorStop(0, "#000c");
    g.addColorStop(0.55, "#0006");
    g.addColorStop(1, "#0000");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  textures.add(shade);
  const shadow = new MeshBasicMaterial({
    map: shade,
    transparent: true,
    depthWrite: false,
  });
  const lights: PointLight[] = [];
  const lamp = (x: number, y: number, z: number) => {
    add(ball, "#ffbf55", x, y, z, 0.055, 0.115, 0.055);
    const light = new PointLight("#ffac52", 1, 3.6);
    light.position.set(x, y + 0.08, z);
    lights.push(light);
    if (lights.length <= 3) root.add(light);
  };
  for (const p of hall.parts) {
    const { x, y, z, w, d, kind, type } = p;
    if (type !== "platform")
      panel(root, shadow, x, y + 0.004, z, w * 2.25, d * 2.25, 0, -Math.PI / 2);
    switch (type) {
      case "platform":
        add(box, wood, x, y + 0.075, z, w, 0.15, d);
        add(box, gold, x, y + 0.124, z, w + 0.006, 0.012, d + 0.006);
        break;
      case "altar":
        add(box, black, x, y + w, z, w, w * 2, d);
        for (const h of [0.02, w, 2 * w - 0.015])
          add(box, "#6e5b46", x, y + h, z, w + 0.005, 0.009, d + 0.005);
        break;
      case "pillar": {
        const dark = kind === "black",
          color = dark ? black : ivory;
        add(box, black, x, y + 0.23, z, w, 0.46, d);
        const shaft = new Mesh(round, new MeshStandardMaterial({ color }));
        shaft.position.set(x, y + 1.21, z);
        shaft.scale.set(shaftDiameter, 1.54, shaftDiameter);
        shaft.rotation.y = Math.PI / 2;
        materials.add(shaft.material);
        root.add(shaft);
        illustrate(shaft, dark ? "black" : "white", true);
        for (const h of [0.47, 0.52, 1.91, 1.96])
          add(round, color, x, y + h, z, 0.37, 0.045, 0.37);
        add(cap, red, x, y + 2.09, z, 0.43, 0.24, 0.43, dark ? 0 : Math.PI);
        if (p.glow) lamp(x, y + 2.27, z);
        break;
      }
      case "banner": {
        const east = kind === "east";
        add(round, wood, x, y + 0.04, z, 0.26, 0.08, 0.26);
        add(round, gold, x, y + 1, z, 0.035, 2, 0.035);
        add(round, gold, x, y + 1.85, z, 0.03, 0.77, 0.03, 0, Math.PI / 2);
        add(ball, gold, x, y + 2, z, 0.078, 0.078, 0.078);
        const map = pennant(east);
        textures.add(map);
        panel(
          root,
          new MeshStandardMaterial({ map, side: DoubleSide, alphaTest: 0.5 }),
          x,
          y + 1.46,
          z + (east ? 0.034 : -0.034),
          w,
          0.76,
          east ? 0 : Math.PI,
        );
        break;
      }
      case "officer": {
        const [robe, collar] = dress.get(kind) ?? [black, gold];
        const yaw = z < -edge ? 0 : Math.atan2(-x, -z);
        const sin = Math.sin(yaw),
          cos = Math.cos(yaw);
        add(taper, robe, x, y + 0.7, z, 0.5, 1.36, 0.5);
        for (const side of [-1, 1]) {
          const armX = x + 0.185 * side * cos,
            armZ = z - 0.185 * side * sin;
          add(taper, robe, armX, y + 1.1, armZ, 0.164, 0.56, 0.19, yaw);
          add(round, gold, armX, y + 0.84, armZ, 0.17, 0.023, 0.19, yaw);
          const cx = x + 0.065 * side * cos + 0.14 * sin;
          const cz = z - 0.065 * side * sin + 0.14 * cos;
          const trim = (color: string, width: number, depth: number) =>
            add(
              box,
              color,
              cx,
              y + 1.35,
              cz,
              width,
              0.255,
              depth,
              yaw,
              -side * 0.55,
            );
          trim(gold, 0.054, 0.057);
          trim(collar, 0.044, 0.06);
        }
        add(round, gold, x, y + 0.05, z, 0.504, 0.018, 0.504);
        add(ball, robe, x, y + 1.34, z, 0.51, 0.31, 0.34, yaw);
        add(ball, "#b78763", x, y + 1.57, z, 0.2, 0.28, 0.225, yaw);
        add(round, collar, x, y + 1.45, z, 0.25, 0.032, 0.25);
        if (dress.has(kind)) {
          const badge = new MeshStandardMaterial({ alphaTest: 0.45 });
          const bx = x + 0.18 * sin,
            bz = z + 0.18 * cos;
          const disc = panel(root, badge, bx, y + 1.23, bz, 0.15, 0.15, yaw);
          illustrate(disc, kind);
        }
        break;
      }
      case "item":
        if (kind === "cross") {
          add(box, red, x, y + 0.01, z, 0.024, 0.015, 0.12);
          add(box, red, x, y + 0.01, z - 0.02, w, 0.015, 0.025);
        } else if (kind === "triangle") {
          for (let i = 0; i < 3; i++) {
            const a = (i * tau) / 3;
            add(
              box,
              ivory,
              x + Math.sin(a) * 0.046,
              y + 0.01,
              z + Math.cos(a) * 0.046,
              w,
              0.012,
              0.014,
              a,
            );
          }
        } else if (kind === "cup") {
          add(round, gold, x, y + 0.01, z, w, 0.02, w);
          add(round, gold, x, y + 0.055, z, 0.016, 0.09, 0.016);
          add(taper, gold, x, y + 0.121, z, w, 0.083, w, 0, Math.PI);
          add(round, "#691e27", x, y + 0.163, z, w * 0.91, 0.002, w * 0.91);
        } else if (kind === "lamp") {
          add(round, gold, x, y + 0.02, z, w, 0.04, w);
          add(ball, red, x, y + 0.064, z, w, 0.085, w);
          lamp(x, y + 0.14, z);
        } else if (kind === "rose") {
          for (let i = 0; i < 6; i++)
            add(
              ball,
              red,
              x + 0.019 * Math.sin(i),
              y + 0.025,
              z + 0.019 * Math.cos(i),
              0.04,
              0.05,
              0.04,
            );
        } else {
          add(round, gold, x, y + 0.009, z, w, 0.015, w);
          add(
            ball,
            kind === "bread" ? "#c27e45" : ivory,
            x,
            y + 0.023,
            z,
            w * 0.9,
            0.036,
            w * 0.9,
          );
        }
    }
  }
  for (const { shape, color, poses } of batches.values()) {
    const mat = new MeshStandardMaterial({
      color,
      roughness: color === gold ? 0.34 : 0.74,
      metalness: color === gold ? 0.4 : 0,
    });
    if (color === "#ffbf55") {
      mat.emissive.set(color);
      mat.emissiveIntensity = 3;
    }
    const mesh = new InstancedMesh(shape, mat, poses.length);
    poses.forEach((pose, i) => mesh.setMatrixAt(i, pose.matrix));
    geometries.add(shape);
    materials.add(mat);
    root.add(mesh);
  }
  const sky = new HemisphereLight("#fff4e6", "#b2a2a0");
  const sun = new DirectionalLight("#ffebcc");
  sun.position.set(-3, 7, 4);
  root.add(sky, sun);
  return {
    root,
    shell,
    floor,
    lighting(study: boolean) {
      sky.intensity = study ? 2.1 : 0.68;
      sun.intensity = study ? 1.8 : 0.38;
      for (const l of lights) l.intensity = study ? 0.28 : 1.35;
    },
    dispose() {
      root.removeFromParent();
      for (const child of root.children)
        if (child instanceof InstancedMesh) child.dispose();
      for (const resource of [...geometries, ...materials, ...textures])
        resource.dispose();
      textures.clear();
    },
  };
}

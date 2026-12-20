import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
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
  Points,
  PointsMaterial,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
} from "three";
import type { TabletSettings } from "../tabletSettings";
import { altarArt } from "./altar";
import { black, dress, ivory, red } from "./dress";
import { figure, lamenSize, seatOffset } from "./figure";
import { footprints, furnishing } from "./furnishings";
import { panels } from "./panels.generated";
import { type Room, shaftDiameter } from "./room";
import { tablets } from "./tablets";

const gold = "#c49a52",
  wood = "#492824";
const tau = Math.PI * 2;
function paint(
  size: number,
  draw: (c: CanvasRenderingContext2D) => void,
  height = size,
) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  draw(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** One scene in metres. Static parts with like geometry and finish share
 * a draw call. The room itself has no lights or camera tied to the viewer. */
export function furnish(
  hall: Room,
  invalidate: () => void,
  settings?: TabletSettings,
  enter?: (name: string) => void,
) {
  const boards = settings && tablets(settings, invalidate, hall, enter);
  const root = new Group(),
    shell = new Group();
  root.add(shell);
  const geometries = new Set<BufferGeometry>(),
    materials = new Set<Material>(),
    textures = new Set<Texture>();
  const box = new BoxGeometry(),
    round = new CylinderGeometry(0.5, 0.5, 1, 32),
    cap = new CylinderGeometry(0.07, 0.5, 1, 3),
    veil = "#b20c15",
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
    const url = Object.hasOwn(panels, name)
      ? "/hall-panels/" + name + ".webp"
      : "/hall-art/" + name + ".svg";
    const map = loader.load(url, () => {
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
        const x = i * 64,
          z = j * 64;
        const grad = c.createLinearGradient(x, z, x + 64, z + 64);
        grad.addColorStop(0, dark ? "#39363c" : "#f7edda");
        grad.addColorStop(1, dark ? "#1c1b21" : "#d6cbb6");
        c.fillStyle = grad;
        c.fillRect(x, z, 64, 64);
        c.strokeStyle = "#776857";
        c.lineWidth = 0.6;
        c.strokeRect(x, z, 64, 64);
      }
  });
  textures.add(checker);
  const side = 2 * edge,
    quarter = Math.PI / 2;
  const tiles = new MeshStandardMaterial({ map: checker });
  const floor = panel(root, tiles, 0, 0, 0, side, side, 0, -quarter);
  add(box, wood, 0, -0.08, 0, side, 0.15, side);
  const depth = -east - edge;
  if (depth > 0) {
    const centre = east + depth / 2;
    add(box, wood, 0, 0, centre, side, 0.3, depth);
    add(box, gold, 0, 0.112, -edge, side, 0.025, 0.014);
    add(box, "#81242c", 0, 0.151, centre, edge * 1.86, 0.002, depth * 0.94);
  }
  if (door) add(box, wood, middle, -0.08, edge + 0.75, 2.3, 0.16, 1.5);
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
  const span = edge - east,
    centre = east + span / 2;
  panel(shell, curtain, 0, 1.6, east, side, 3.2);
  for (const sign of [-1, 1])
    panel(shell, curtain, sign * edge, 1.6, centre, span, 3.2, -sign * quarter);
  if (!door) panel(shell, curtain, 0, 1.6, edge, side, 3.2, Math.PI);
  else {
    for (const [a, b] of [
      [-edge, door.left],
      [door.right, edge],
    ])
      if (b > a)
        panel(shell, curtain, (a + b) / 2, 1.6, edge, b - a, 3.2, Math.PI);
    const wall = new MeshStandardMaterial({
      color: "#393035",
      side: DoubleSide,
    });
    const width = door.right - door.left;
    panel(shell, wall, middle, 2.7, edge, width, 1, Math.PI);
    panel(shell, wall, middle, 1.6, edge + 1.5, 2.3, 3.2, Math.PI);
    const lining = new MeshStandardMaterial({ color: "#393035" });
    const strip = (2.3 - width) / 2;
    for (const sign of [-1, 1]) {
      const end = middle + sign * 1.15;
      panel(shell, wall, end, 1.6, edge + 0.75, 1.5, 3.2, quarter);
      panel(shell, lining, end - (sign * strip) / 2, 1.6, edge, strip, 3.2);
    }
    for (const x of [door.left, door.right])
      add(box, wood, x, 1.1, edge, 0.09, 2.2, 0.14);
    add(box, gold, middle, 2.2, edge, door.right - door.left + 0.1, 0.07, 0.16);
  }
  const ceiling = new MeshStandardMaterial({ color: "#524552" });
  const depthToWest = hall.west - east;
  panel(
    shell,
    ceiling,
    0,
    3.2,
    east + depthToWest / 2,
    side + 2.3,
    depthToWest,
    0,
    quarter,
  );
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
  const figures = new Map<string, BufferGeometry>();
  const lights: PointLight[] = [];
  const motion: ((time: number) => void)[] = [];
  const smoke: Points[] = [];
  const shades: Mesh[] = [];
  // A few pale wisps rise through the pierced lid. One draw per censer.
  function incense(x: number, y: number, z: number) {
    const texture = paint(48, (c) => {
      const fade = c.createRadialGradient(24, 24, 0, 24, 24, 24);
      fade.addColorStop(0, "#fff");
      fade.addColorStop(1, "#fff0");
      c.fillStyle = fade;
      c.fillRect(0, 0, 48, 48);
    });
    const g = new BufferGeometry(),
      points = new Float32BufferAttribute(new Float32Array(60), 3);
    g.setAttribute("position", points);
    const mat = new PointsMaterial({
      map: texture,
      size: 0.043,
      transparent: true,
      opacity: 0.085,
      depthWrite: false,
    });
    const mist = new Points(g, mat);
    mist.position.set(x, y + 0.114, z);
    mist.frustumCulled = false;
    geometries.add(g);
    materials.add(mat);
    textures.add(texture);
    smoke.push(mist);
    root.add(mist);
    motion.push((t) => {
      for (let i = 0; i < points.count; i++) {
        const a = (t * 0.29 + i / points.count) % 1;
        points.setXYZ(
          i,
          (0.01 + 0.034 * a) * Math.sin(a * 9 - t * 1.7),
          a * 0.41,
          0.018 * Math.sin(t * 2 - a * 12),
        );
      }
      points.needsUpdate = true;
      mat.opacity = 0.08 + 0.018 * Math.sin(t * 2);
    });
  }
  const objects = new Map<string, BufferGeometry>();
  const detail = (kind: string, x: number, y: number, z: number) => {
    const shape =
      objects.get(kind) ??
      (Object.hasOwn(footprints, kind) ? furnishing(kind) : altarArt(kind));
    objects.set(kind, shape);
    add(shape, kind === "flame" ? "#ffbf55" : "white", x, y, z, 1, 1, 1);
  };
  // Scale zero for shaded or already modelled flames.
  const lamp = (x: number, y: number, z: number, scale = 0) => {
    if (scale) {
      const shape = objects.get("flame") ?? altarArt("flame");
      objects.set("flame", shape);
      add(shape, "#ffbf55", x, y - 0.028 * scale, z, scale, scale, scale);
    }
    const light = new PointLight("#ffac52", 1, 3.6);
    light.position.set(x, y + 0.08, z);
    lights.push(light);
    if (lights.length <= 3) root.add(light);
  };
  for (const p of hall.parts) {
    const { x, y, z, w, d, kind, type, yaw } = p;
    const spread = type === "item" ? 1.24 : p.seated ? 1.3 : 2.25;
    if (
      type !== "platform" &&
      p.mount !== "front" &&
      p.mount !== "wall" &&
      p.mount !== "flat" &&
      type !== "veil" &&
      !(p.mount === "top" && p.art)
    )
      shades.push(
        panel(
          root,
          shadow,
          x,
          y + 0.004,
          z,
          w * spread,
          d * spread,
          0,
          -quarter,
        ),
      );

    if (p.mount === "stand" || p.mount === "wall") {
      const width = Math.max(w, d),
        h = width / (p.art ? panels[p.art] : 2.5);
      const cy = y + p.height! - h / 2;
      if (p.mount === "stand") {
        add(round, wood, x, y + 0.025, z, 0.28, 0.05, 0.28);
        add(round, gold, x, y + 0.67, z, 0.036, 1.34, 0.036);
      }
      add(box, wood, x, cy, z, width + 0.064, h + 0.064, 0.066, yaw);
      add(box, gold, x, cy, z, width + 0.026, h + 0.026, 0.07, yaw);
      add(box, ivory, x, cy, z, width, h, 0.074, yaw);
      const mat = new MeshStandardMaterial({ alphaTest: 0.4 });
      const face = panel(
        root,
        mat,
        x + 0.039 * Math.sin(yaw),
        cy,
        z + 0.039 * Math.cos(yaw),
        width,
        h,
        yaw,
      );
      if (type === "tablet" && p.art && boards) boards.mount(face, p.art, p);
      else if (p.art) illustrate(face, p.art);
      else {
        // Markers stay labels, including a user's own text. No HTML or external URLs.
        mat.map = paint(
          640,
          (c) => {
            c.fillStyle = wood;
            c.font = "bold 56px serif";
            c.textAlign = "center";
            c.textBaseline = "middle";
            const lines = [""];
            for (const word of kind.split(/\s+/)) {
              const line = (lines.at(-1) + " " + word).trim();
              if (
                lines.length < 3 &&
                c.measureText(line).width > 592 &&
                lines.at(-1)
              )
                lines.push(word);
              else lines[lines.length - 1] = line;
            }
            lines.forEach((line, i) =>
              c.fillText(
                line,
                320,
                128 + 66 * (i - (lines.length - 1) / 2),
                592,
              ),
            );
          },
          256,
        );
        textures.add(mat.map);
      }
      continue;
    }
    let surface = y;
    let inset: number | undefined;
    if (type === "shewbread") {
      detail(type, x, y, z);
      surface += 0.9;
      inset = 0.506;
    } else if (p.mount === "plinth") {
      inset = 0.24;
      add(round, wood, x, y + 0.04, z, w, 0.08, d);
      add(round, wood, x, y + 0.46, z, 0.085, 0.84, 0.085);
      for (const dy of [0.12, 0.79])
        add(round, gold, x, y + dy, z, 0.113, 0.038, 0.113);
      add(round, wood, x, y + 0.86, z, w, 0.055, d);
      add(round, gold, x, y + 0.89, z, w, 0.012, d);
      surface += 0.896;
    }
    if (p.art && type !== "officer") {
      if (p.mount === "front") {
        add(box, ivory, x, y, z + 0.007, w + 0.04, d + 0.04, 0.008);
        const mat = new MeshStandardMaterial({ alphaTest: 0.4 });
        illustrate(panel(root, mat, x, y, z + 0.012, w, d), p.art);
        continue;
      }
      if (p.mount === "flat")
        add(box, ivory, x, y + 0.004, z, w + 0.04, 0.008, d + 0.04);
      const mat = new MeshStandardMaterial({ alphaTest: 0.4 });
      const face = panel(
        root,
        mat,
        x,
        surface +
          (p.mount === "flat" ? 0.011 : kind === "cross" ? 0.005 : 0.002),
        z,
        inset ?? w,
        inset ?? d,
        0,
        -quarter,
      );
      illustrate(face, p.art);
      continue;
    }
    switch (type) {
      case "veil": {
        const folds = paint(256, (c) => {
          for (let i = 0; i < 256; i++) {
            const a = Math.round(170 + 36 * Math.sin((i * tau) / 8));
            c.fillStyle = "rgb(" + a + "," + (a - 16) + "," + (a + 30) + ")";
            c.fillRect(i, 0, 1, 256);
          }
          c.fillStyle = gold;
          for (const i of [4, 9, 246, 251]) c.fillRect(0, i, 256, 2);
        });
        textures.add(folds);
        const silk = new MeshStandardMaterial({
          map: folds,
          transparent: true,
          opacity: 0.48,
          side: DoubleSide,
          depthWrite: false,
        });
        panel(root, silk, x, y + 1.275, z, w, 2.55);
        add(box, gold, x, y + 2.56, z, w, 0.04, 0.04);
        break;
      }
      case "candlestick":
      case "throne":
        detail(type, x, y, z);
        if (type === "candlestick") lamp(x, y + 1.15, z);
        break;
      case "platform":
        add(box, wood, x, y + 0.075, z, w, 0.15, d);
        add(box, gold, x, y + 0.124, z, w + 0.006, 0.012, d + 0.006);
        break;
      case "altar":
        add(box, kind === "white" ? ivory : black, x, y + w, z, w, w * 2, d);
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
        const rim = 1.96,
          thickness = 0.045,
          seat = rim + thickness / 2;
        for (const h of [0.47, 0.52, 1.91, rim])
          add(round, color, x, y + h, z, 0.37, thickness, 0.37);
        // The Neophyte triangle contains the light. Later plans show
        // the unshaded lamp above the same scarlet capital (plan 119).
        add(
          cap,
          p.glow ? veil : red,
          x,
          y + (seat + 2.21) / 2,
          z,
          0.35,
          2.21 - seat,
          0.35,
          dark ? 0 : Math.PI,
        );
        // Fine bronze seams follow the three actual ridges of the shade.
        // Seen head on, the near point splits the red face in two.
        const foot = 0.35 * cap.parameters.radiusBottom,
          tip = 0.35 * cap.parameters.radiusTop;
        for (let i = 0; i < 3; i++) {
          const a = (dark ? 0 : Math.PI) + (i * tau) / 3,
            r = (foot + tip) / 2;
          add(
            round,
            "#673413",
            x + Math.sin(a) * r,
            y + (seat + 2.21) / 2,
            z + Math.cos(a) * r,
            0.007,
            Math.hypot(foot - tip, 2.21 - seat),
            0.007,
            a - quarter,
            Math.atan2(foot - tip, 2.21 - seat),
          );
        }
        if (p.glow) lamp(x, y + 2.01, z);
        else lamp(x, y + 2.27, z, 2.1);
        break;
      }
      case "banner": {
        const east = kind === "east";
        add(round, wood, x, y + 0.04, z, 0.26, 0.08, 0.26);
        add(round, gold, x, y + 1, z, 0.035, 2, 0.035);
        add(round, gold, x, y + 1.85, z, 0.03, 0.77, 0.03, 0, Math.PI / 2);
        add(ball, gold, x, y + 2, z, 0.078, 0.078, 0.078);
        const silk = new MeshStandardMaterial({
          side: DoubleSide,
          alphaTest: 0.5,
        });
        const face = z + 0.034 * Math.cos(yaw);
        const facing = yaw;
        const cloth = panel(root, silk, x, y + 1.46, face, w, 0.76, facing);
        illustrate(cloth, east ? "east" : "west");
        if (settings) {
          cloth.geometry = new PlaneGeometry(1, 1, 10, 6);
          geometries.add(cloth.geometry);
          const vertices = cloth.geometry.attributes.position;
          motion.push((t) => {
            for (let i = 0; i < vertices.count; i++) {
              const drop = 0.5 - vertices.getY(i);
              // Keep the two triangles spanning the pole clear even at the
              // trough of the wave. Let the free edges travel the full arc.
              const amplitude =
                Math.abs(vertices.getX(i)) < 0.11 ? 0.012 : 0.023;
              vertices.setZ(
                i,
                t
                  ? drop *
                      amplitude *
                      Math.sin(t * 1.34 + vertices.getX(i) * 7 - drop * 2 + x)
                  : 0,
              );
            }
            vertices.needsUpdate = true;
            cloth.geometry.computeVertexNormals();
          });
        }
        break;
      }
      case "officer": {
        const seated = !!p.seated;
        const costume = p.art === "portal-hegemon" ? p.art : kind;
        const key = JSON.stringify([dress.has(costume) ? costume : "", seated]);
        const shape = figures.get(key) ?? figure(costume, seated);
        figures.set(key, shape);
        add(shape, "white", x, y, z, 1, 1, 1, yaw);
        if (dress.has(kind)) {
          const badge = new MeshStandardMaterial({ alphaTest: 0.45 });
          const reach = 0.16 - (seated ? seatOffset : 0);
          const bx = x + reach * Math.sin(yaw),
            bz = z + reach * Math.cos(yaw);
          const by = y + (seated ? 0.82 : 1.22);
          const size = lamenSize(kind);
          const disc = panel(root, badge, bx, by, bz, size, size, yaw);
          illustrate(disc, p.art ?? kind);
        }
        break;
      }
      case "item":
        if (kind === "cross") {
          add(box, red, x, y + 0.01, z, 0.24 * w, 0.015, 1.2 * w);
          add(box, red, x, y + 0.01, z - 0.2 * w, w, 0.015, 0.25 * w);
        } else if (kind === "triangle") {
          for (let i = 0; i < 3; i++) {
            const a = (i * tau) / 3;
            add(
              box,
              ivory,
              x + Math.sin(a) * ((0.046 * w) / 0.16),
              y + 0.01,
              z + Math.cos(a) * ((0.046 * w) / 0.16),
              w,
              0.012,
              0.014,
              a,
            );
          }
        } else {
          detail(kind, x, surface, z);
          if (kind === "lamp" || kind === "whiteLamp")
            lamp(x, surface + 0.14, z, 1);
          if (kind === "censer" && settings) incense(x, surface, z);
          if (kind === "lantern") lamp(x, surface + 0.086, z, 1);
          if (kind === "candle" || kind === "brazier")
            lamp(x, surface + (kind === "candle" ? 0.22 : 0.42), z);
        }
    }
  }
  for (const { shape, color, poses } of batches.values()) {
    const mat = new MeshStandardMaterial({
      color,
      flatShading: shape === cap,
      vertexColors: shape.hasAttribute("color"),
      roughness: color === gold ? 0.34 : 0.74,
      metalness: color === gold ? 0.4 : 0,
    });
    if (
      shape.name === "cup" ||
      shape.name.endsWith("Lamp") ||
      shape.name === "lamp" ||
      Object.hasOwn(footprints, shape.name)
    ) {
      mat.metalness = 0.27;
      mat.roughness = 0.38;
    }
    if (shape.name === "rose") mat.side = DoubleSide;
    if (shape === cap && color === veil) {
      mat.emissive.set("#d72d0b");
      motion.push((t) => {
        mat.emissiveIntensity = t ? 0.78 + 0.08 * Math.sin(t * 7) : 0.45;
      });
    }
    if (color === "#ffbf55") {
      mat.emissive.set(color);
      mat.emissiveIntensity = 3;
    }
    const mesh = new InstancedMesh(shape, mat, poses.length);
    poses.forEach((pose, i) => mesh.setMatrixAt(i, pose.matrix));
    if (settings && shape.name === "flame")
      motion.push((t) => {
        poses.forEach((pose, i) => {
          const base = pose.scale.x;
          pose.scale.y =
            base *
            (t
              ? 1 + 0.09 * Math.sin(t * 8 + i) + 0.05 * Math.sin(t * 13 + i * 2)
              : 1);
          pose.rotation.z = t ? 0.095 * Math.sin(t * 6 + i) : 0;
          pose.updateMatrix();
          mesh.setMatrixAt(i, pose.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      });
    geometries.add(shape);
    materials.add(mat);
    root.add(mesh);
  }
  const sky = new HemisphereLight("#fff4e6", "#b2a2a0");
  const sun = new DirectionalLight("#ffebcc");
  sun.position.set(-3, 7, 4);
  root.add(sky, sun);
  boards?.buttons();
  // Stretch existing soft contact shadows away from a nearby flame.
  // No extra shadow-map passes per point light (six faces apiece).
  const active = lights.slice(0, 3);
  for (const shade of shades) {
    const { x, y, z } = shade.position;
    const light = active.find((l) => {
      const r = Math.hypot(x - l.position.x, z - l.position.z);
      return r > 0.05 && r < 2.7 && y < l.position.y;
    });
    if (!light || !settings) continue;
    const { x: dx, z: dz } = shade.position.clone().sub(light.position);
    const angle = Math.atan2(dz, dx);
    const width = shade.scale.x;
    motion.push((t) => {
      const stretch = t ? 0.26 + 0.025 * Math.sin(t * 5 + angle) : 0;
      shade.rotation.z = t ? -angle : 0;
      shade.scale.x = width * (1 + stretch);
      shade.position.set(
        x + width * stretch * 0.4 * Math.cos(angle),
        y,
        z + width * stretch * 0.4 * Math.sin(angle),
      );
    });
  }
  let ceremonial = false,
    time = 0,
    elapsed = 0;
  return {
    boards,
    root,
    shell,
    floor,
    tick(dt: number) {
      if (!ceremonial || !settings || !motion.length) return false;
      elapsed += dt;
      if (elapsed >= 1 / 24) {
        time += elapsed;
        elapsed = 0;
        for (const animate of motion) animate(time);
        active.forEach((l, i) => {
          l.intensity =
            1.35 +
            0.075 * Math.sin(time * 7 + i) +
            0.045 * Math.sin(time * 13 - i);
        });
        invalidate();
      }
      return true;
    },
    lighting(study: boolean) {
      ceremonial =
        !study &&
        !!settings &&
        !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      for (const p of smoke) p.visible = ceremonial;
      for (const animate of motion) animate(ceremonial ? 0.01 : 0);
      sky.intensity = study ? 2.1 : 0.68;
      sun.intensity = study ? 1.8 : 0.38;
      for (const l of lights) l.intensity = study ? 0.28 : 1.35;
    },
    dispose() {
      boards?.dispose();
      root.removeFromParent();
      for (const child of root.children)
        if (child instanceof InstancedMesh) child.dispose();
      for (const resource of [...geometries, ...materials, ...textures])
        resource.dispose();
      textures.clear();
    },
  };
}

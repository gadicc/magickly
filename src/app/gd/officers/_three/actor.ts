import {
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  TextureLoader,
} from "three";
import { figure, lamenSize, seatOffset } from "../../halls/_three/figure";
import { lamen, type Office } from "../offices";

export type Exercise = "walk" | "sit";
const { smoothstep, lerp } = MathUtils;
const pi = Math.PI;
const stride = 0.31;
const stepTime = 0.48;
const turnSteps = 6;
const legSteps = 4;
const halfway = legSteps + turnSteps;
export const walkCentre = ((legSteps - 1) * stride) / 2;
export const duration = { walk: halfway * 2 * stepTime, sit: 4.8 };

// A footprint is an absolute position and heading, fixed throughout
// stance. Each foot swings to the next print on alternate beats.
// End each leg with both feet together before turning in small steps.
function print(beat: number, side: number) {
  const back = beat >= halfway;
  const n = back ? beat - halfway : beat;
  const distance = Math.min(legSteps - 1, n) * stride;
  const yaw = (back ? pi : 0) + pi * smoothstep(n, legSteps, halfway - 1);
  return {
    yaw,
    x: side * 0.086 * Math.cos(yaw),
    z:
      (back ? 2 * walkCentre - distance : distance) -
      side * 0.086 * Math.sin(yaw),
  };
}
function foot(time: number, side: number) {
  const beat = Math.floor(time);
  const swing = (beat % 2 ? 1 : -1) === side;
  const from = print(Math.max(0, beat - (swing ? 1 : 0)), side);
  if (!swing) return { ...from, y: 0 };
  const to = print(beat + 1, side),
    t = smoothstep(time - beat, 0, 1);
  return {
    x: lerp(from.x, to.x, t),
    y: 0.075 * Math.sin(pi * t),
    z: lerp(from.z, to.z, t),
    yaw: lerp(from.yaw, to.yaw, t),
  };
}

export function pose(exercise: Exercise, seconds: number) {
  const time = Math.min(seconds, duration[exercise]);
  const sit = exercise === "sit";
  const bend = sit
    ? smoothstep(time, 0.25, 1.95) - smoothstep(time, 2.85, 4.55)
    : 0;
  const beats = time / stepTime;
  const feet = sit
    ? [-1, 1].map((side) => ({ x: side * 0.086, y: 0, z: 0, yaw: 0 }))
    : [foot(beats, -1), foot(beats, 1)];
  const [left, right] = feet;
  const yaw = (left.yaw + right.yaw) / 2;
  const shift = 0.32 * (left.y - right.y);
  const z = sit ? -0.32 * bend : (left.z + right.z) / 2 - shift * Math.sin(yaw);
  const x = (left.x + right.x) / 2 + shift * Math.cos(yaw);
  const y = sit ? -0.4 * bend : 0.21 * (left.y + right.y);
  const turning = (beats % halfway) - legSteps;
  const lead = sit
    ? 0
    : 0.28 * Math.sin(pi * smoothstep(turning, -0.5, turnSteps - 0.5));
  return { feet, x, y, z, yaw, bend, lead };
}

/** One static draw until an exercise is requested. Pose the same indexed
 * profiles used by the hall from their rest coordinates on every frame.
 * The legs are inside the robe. The hem follows the ankles, pleats shorten
 * across the lap, the head leads a turn and each hand keeps its equipment. */
export function actor(officer: Office, invalidate: () => void) {
  const { role, seated } = officer;
  const names: string[] = [];
  const body = figure(role, seated, (name, start) => {
    names[start] = name;
  });
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.76,
  });
  const root = new Group(),
    torso = new Group();
  root.add(torso);
  const mesh = new Mesh(body, material);
  torso.add(mesh);
  const size = lamenSize(role);
  const badge = new Mesh(
    new PlaneGeometry(size, size),
    new MeshStandardMaterial({ alphaTest: 0.45 }),
  );
  const offset = seated ? seatOffset : 0;
  badge.position.set(0, seated ? 0.82 : 1.22, 0.16 - offset);
  badge.visible = false;
  let dead = false;
  const texture = new TextureLoader().load(lamen(officer), () => {
    if (dead) return;
    badge.visible = true;
    invalidate();
  });
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  badge.material.map = texture;
  torso.add(badge);
  const pos = body.getAttribute("position");
  const rest = pos.array.slice();
  let part = "";
  const head = new Set([
    "carved face",
    "nose",
    "eyelids",
    "brows",
    "mouth",
    "nemyss back",
    "nemyss lappets",
    "headcloth",
  ]);
  const hands = new Set([
    "hands",
    "thumbs",
    "curled finger",
    "cuff binding",
    "wand",
    "wing",
    "ribbon",
    "orb",
    "light",
    "frame",
  ]);
  const pieces = Array.from(
    { length: pos.count },
    (_, i) => (part = names[i] ?? part),
  );
  let chair: Mesh | undefined;
  function animate(exercise: Exercise, seconds: number) {
    if (exercise === "sit" && !chair) {
      let start = 0,
        end = 0;
      const seat = figure(role, true, (name, i) => {
        if (!start && name === "seat") start = i;
        if (!end && name === "tunic") end = i;
      });
      seat.setIndex(
        Array.from(seat.index!.array).filter((i) => i >= start && i < end),
      );
      chair = new Mesh(seat, material);
      chair.position.z = seatOffset - 0.32;
      root.add(chair);
    }
    if (chair) chair.visible = exercise === "sit";
    const { feet, x, y, z, yaw, bend, lead } = pose(exercise, seconds);
    torso.position.set(x, y, z);
    torso.rotation.y = yaw;
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    const local = feet.map((f, i) => {
      const a = f.yaw - yaw;
      return {
        x: (f.x - x) * cos - (f.z - z) * sin,
        z: (f.z - z) * cos + (f.x - x) * sin,
        y: f.y - y,
        c: Math.cos(a),
        s: Math.sin(a),
        ankle: i ? 0.086 : -0.086,
      };
    });
    const sway = (local[1].z - local[0].z) * 0.19;
    for (let i = 0; i < pos.count; i++) {
      const u = rest[i * 3],
        v = rest[i * 3 + 1],
        w = rest[i * 3 + 2];
      const f = local[u < 0 ? 0 : 1];
      const name = pieces[i];
      if (name === "shoes") {
        pos.setXYZ(
          i,
          f.x + (u - f.ankle) * f.c + w * f.s,
          v + f.y,
          f.z + w * f.c - (u - f.ankle) * f.s,
        );
      } else if (name === "skirt" || name === "edging") {
        const hem = 1 - smoothstep(v, 0.08, 0.78);
        const side = smoothstep(u, -0.16, 0.16);
        const leg = lerp(local[0].z, local[1].z, side);
        const lift = lerp(local[0].y, local[1].y, side);
        const lap = bend * (1 - smoothstep(v, 0.4, 0.99));
        const drop = lap * 0.4;
        pos.setXYZ(
          i,
          u,
          v + drop + (lift - 0.4 * bend) * hem,
          w + hem * (leg - 0.32 * bend) + 0.32 * lap,
        );
      } else if (head.has(name)) {
        const a = lead * smoothstep(v, 1.33, 1.5);
        pos.setXYZ(
          i,
          u * Math.cos(a) + w * Math.sin(a),
          v,
          w * Math.cos(a) - u * Math.sin(a),
        );
      } else {
        const arm =
          name === "sleeves"
            ? 1 - smoothstep(v, 1.04, 1.39)
            : Number(hands.has(name));
        pos.setXYZ(i, u, v, w - Math.sign(u) * arm * sway);
      }
    }
    pos.needsUpdate = true;
    body.computeVertexNormals();
    body.computeBoundingSphere();
  }
  return {
    root,
    animate,
    reset() {
      if (chair) chair.visible = false;
      torso.position.set(0, 0, 0);
      torso.rotation.y = 0;
      pos.array.set(rest);
      pos.needsUpdate = true;
      body.computeVertexNormals();
      body.computeBoundingSphere();
    },
    dispose() {
      dead = true;
      root.removeFromParent();
      body.dispose();
      chair?.geometry.dispose();
      material.dispose();
      texture.dispose();
      badge.geometry.dispose();
      badge.material.dispose();
    },
  };
}

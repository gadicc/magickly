import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  TextureLoader,
  Vector3,
} from "three";
import { paint, ramp } from "./art";

// The positions are one-based as in the study guide. See plan 119.
export const squareX = {
  tablet: "tablet-fire",
  row: 5,
  column: 12,
  letter: "x",
} as const;
export const squareA = {
  tablet: "tablet-water",
  row: 5,
  column: 4,
  letter: "A",
} as const;
export const studies = [squareX, squareA];
export type Study = (typeof studies)[number];

export const fieldPath = "/hall-art/fields/";
export function glyph(
  study: Study,
  latin: boolean,
  invalidate: () => void,
  failed: () => void,
) {
  const map = new TextureLoader().load(
    fieldPath + study.letter + (latin ? "-latin" : "") + ".webp",
    invalidate,
    undefined,
    failed,
  );
  map.anisotropy = 8;
  return map;
}

/** Only the inner letter on a nearby summit is a doorway. Test the
 * visitor's head, not the moving tip of a controller. */
type Point = { x: number; z: number };
export function nearLetter(peak: Point, hit: Point, visitor: Point) {
  return (
    Math.hypot(peak.x - hit.x, peak.z - hit.z) < 0.72 &&
    Math.hypot(peak.x - visitor.x, peak.z - visitor.z) < 2.4
  );
}

export function beacon(
  study: Study,
  peak: Point,
  height: number,
  latin: boolean,
  invalidate: () => void,
  failed: () => void,
) {
  const map = paint(384, 384, (c) => {
    c.translate(192, 192);
    c.fillStyle = ramp(
      c.createRadialGradient(0, 0, 0, 0, 0, 271),
      "#271734 #241638 #4e2530 #ffbd56",
    );
    c.fillRect(-192, -192, 384, 384);
    c.shadowColor = "#ffac31";
    c.shadowBlur = 15;
    c.strokeStyle = "#ffe698";
    for (const r of [162, 171]) {
      c.lineWidth = r === 162 ? 4 : 2;
      c.beginPath();
      c.arc(0, 0, r, 0, 2 * Math.PI);
      c.stroke();
    }
    for (let i = 0; i < 32; i++) {
      c.rotate(Math.PI / 16);
      c.fillStyle = "#fff5c3";
      c.fillRect(-1, 174, 2, i % 4 ? 5 : 12);
    }
  });
  const base = new Mesh(
    new PlaneGeometry(1.73, 1.73),
    new MeshBasicMaterial({ map }),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.set(peak.x, height + 0.006, peak.z);
  const letter = new Mesh(
    new PlaneGeometry(1.45, 1.45),
    new MeshBasicMaterial({
      map: glyph(study, latin, invalidate, failed),
      transparent: true,
      depthWrite: false,
    }),
  );
  letter.position.z = 0.006;
  base.add(letter);
  // At the entrance a summit projects to a fraction of a pixel. Float
  // one small light above it until the letter itself is within reach.
  const light = new Points(
    new BufferGeometry().setAttribute(
      "position",
      new Float32BufferAttribute([0, 0, 0], 3),
    ),
    new PointsMaterial({
      transparent: true,
      depthWrite: false,
      size: 3.1,
      map: paint(128, 128, (c) => {
        c.fillStyle = ramp(
          c.createRadialGradient(64, 64, 2, 64, 64, 62),
          "#ffffff #ffe399 #ffaf3577 #ff7a1511 #ffac1400",
        );
        c.fillRect(0, 0, 128, 128);
        c.fillStyle = "#fff3bd";
        c.beginPath();
        c.moveTo(64, 6);
        c.lineTo(72, 56);
        c.lineTo(109, 64);
        c.lineTo(72, 72);
        c.lineTo(64, 122);
        c.lineTo(56, 72);
        c.lineTo(19, 64);
        c.lineTo(56, 56);
        c.fill();
      }),
    }),
  );
  const star = new Vector3(peak.x, height + 1.8, peak.z);
  light.position.z = 1.794;
  base.add(light);
  let t = 0;
  return {
    study,
    peak,
    base,
    light,
    star,
    tick(dt: number, hover: boolean, visitor: Point) {
      t += dt;
      const wave = Math.sin(t * (hover ? 4 : 2));
      const distance = Math.hypot(visitor.x - peak.x, visitor.z - peak.z);
      light.visible = distance > 3;
      light.material.opacity =
        Math.min(1, Math.max(0, (distance - 3) / 3)) * (0.86 + 0.14 * wave);
      letter.scale.setScalar(hover ? 1.12 + wave * 0.065 : 1);
      letter.material.color
        .set(hover ? "#ffffff" : "#ffd066")
        .multiplyScalar(1 + 0.36 * wave);
      base.material.color.setScalar(hover ? 1.7 : 1 + wave * 0.24);
    },
    dispose() {
      for (const m of [base, letter, light]) {
        m.geometry.dispose();
        m.material.map?.dispose();
        m.material.dispose();
      }
    },
  };
}

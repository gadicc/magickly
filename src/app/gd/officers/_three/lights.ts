import { DirectionalLight, HemisphereLight } from "three";
export function portraitLights() {
  const sky = new HemisphereLight(0xfff6e7, 0xdec9cc, 1.9);
  const key = new DirectionalLight(0xffedd3, 2.3);
  key.position.set(-2, 4, 3);
  const rim = new DirectionalLight(0xffe1ba, 2.9);
  rim.position.set(2, 3, -2);
  return [sky, key, rim] as const;
}

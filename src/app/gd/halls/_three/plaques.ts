import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Ray,
  Raycaster,
  SRGBColorSpace,
  Vector3,
} from "three";

/** A hit also carries the distance to the surface for the controller beam. */
export type Hit = {
  point: Vector3;
  select: () => void;
  floor?: boolean;
  target?: string;
  button?: Button;
};
type Button = Mesh<PlaneGeometry, MeshBasicMaterial>;

/** Text stays at high contrast on the same brass plaques over either background. */
export function controls(rtl: boolean) {
  const actions = new Map<Button, (() => void) | null>();
  const caster = new Raycaster();
  function button(
    parent: Group,
    text: string | HTMLCanvasElement,
    select: (() => void) | null,
    x: number,
    y: number,
    w: number,
    h: number,
    z = 0,
    overlay = false,
  ) {
    const geometry = new PlaneGeometry(w, h);
    const material = new MeshBasicMaterial({
      transparent: true,
      toneMapped: false,
      depthTest: !overlay,
      depthWrite: false,
    });
    if (typeof text !== "string") {
      material.map = new CanvasTexture(text);
      material.map.colorSpace = SRGBColorSpace;
    } else if (text) {
      const canvas = document.createElement("canvas");
      canvas.height = 128;
      canvas.width = Math.round((128 * w) / h);
      const c = canvas.getContext("2d")!;
      const gold = c.createLinearGradient(0, 0, 0, 128);
      ["#99511c", "#ffe8a0", "#d48432", "#ffe3a1", "#874310"].forEach((s, i) =>
        gold.addColorStop(i / 4, s),
      );
      c.fillStyle = "#160e19";
      c.strokeStyle = gold;
      c.lineWidth = 5;
      c.beginPath();
      c.roundRect(5, 6, canvas.width - 10, 116, 23);
      c.fill();
      c.stroke();
      c.direction = rtl ? "rtl" : "ltr";
      c.fillStyle = "#fff0c4";
      c.font = "500 66px Roboto, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(text, canvas.width / 2, 67, canvas.width - 48);
      material.map = new CanvasTexture(canvas);
      material.map.colorSpace = SRGBColorSpace;
      material.map.anisotropy = 4;
    } else material.visible = false;
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = overlay ? 50 : 10;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    actions.set(mesh, select);
    return mesh;
  }
  function clear() {
    for (const mesh of actions.keys()) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
    actions.clear();
  }
  function pick(ray: Ray): Hit | undefined {
    caster.ray.copy(ray);
    const hit = caster.intersectObjects([...actions.keys()], false)[0];
    if (hit) {
      const button = hit.object as Button;
      const select = actions.get(button);
      if (select) return { point: hit.point, select, button };
    }
  }
  return {
    button,
    pick,
    clear,
    highlight(active: Button[]) {
      for (const mesh of actions.keys()) {
        if (!actions.get(mesh)) continue;
        const on = active.some((b) => actions.get(b) === actions.get(mesh));
        mesh.material.color.setScalar(on ? 2.4 : 1);
        if (mesh.material.map) mesh.scale.setScalar(on ? 1.05 : 1);
      }
    },
  };
}

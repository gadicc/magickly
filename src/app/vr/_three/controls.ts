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
  button?: Button;
};
type Button = Mesh<PlaneGeometry, MeshBasicMaterial>;

/** Text stays at high contrast on the same brass plaques over either background. */
export function controls(rtl: boolean) {
  const actions = new Map<Button, () => void>();
  const caster = new Raycaster();
  function button(
    parent: Group,
    text: string,
    select: () => void,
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
    if (text) {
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
      return { point: hit.point, select: actions.get(button)!, button };
    }
  }
  return {
    button,
    pick,
    clear,
    highlight(active: Button[]) {
      for (const mesh of actions.keys()) {
        const on = active.some((b) => actions.get(b) === actions.get(mesh));
        mesh.material.color.setScalar(on ? 2.4 : 1);
        if (mesh.material.map) mesh.scale.setScalar(on ? 1.05 : 1);
      }
    },
  };
}

/** A pair of gathered fabric panels close across the view during a room swap. */
export function veil() {
  const root = new Group();
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const c = canvas.getContext("2d")!;
  for (let x = 0; x < 512; x++) {
    const wave = x * 0.12 + Math.sin(x * 0.037) * 0.9;
    const red = 38 + 23 * Math.sin(wave) + 21 * Math.sin(wave * 2 + 0.4);
    c.fillStyle = `rgb(${red + 16},3,23)`;
    c.fillRect(x, 0, 1, 256);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const material = new MeshBasicMaterial({
    map,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const geometry = new PlaneGeometry(4, 5);
  const panels = [-1, 1].map(() => {
    const cloth = new Mesh(geometry, material);
    cloth.renderOrder = 100;
    root.add(cloth);
    return cloth;
  });
  root.visible = false;
  return {
    root,
    show(progress: number, fade: boolean) {
      root.visible = progress > 0;
      material.opacity = fade ? progress : Math.min(1, progress * 4);
      panels.forEach((p, i) =>
        p.position.set(
          (i ? 1 : -1) * (1.99 + (fade ? 0 : 2.4 * (1 - progress))),
          0,
          -1,
        ),
      );
    },
    dispose() {
      geometry.dispose();
      map.dispose();
      material.dispose();
    },
  };
}

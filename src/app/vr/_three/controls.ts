import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";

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
  // Cover the change of projection for a moment without bringing
  // temple scenery into a pyramid.
  const shade = new Mesh(
    geometry,
    new MeshBasicMaterial({
      color: "#121120",
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  shade.position.z = -0.6;
  shade.renderOrder = 100;
  root.add(shade);
  const panels = [-1, 1].map(() => {
    const cloth = new Mesh(geometry, material);
    cloth.renderOrder = 100;
    root.add(cloth);
    return cloth;
  });
  root.visible = false;
  return {
    root,
    show(progress: number, fade: boolean, crossing: boolean) {
      root.visible = progress > 0;
      shade.visible = crossing;
      shade.material.opacity = progress;
      for (const panel of panels) panel.visible = !crossing;
      if (crossing) return;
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
      shade.material.dispose();
      geometry.dispose();
      map.dispose();
      material.dispose();
    },
  };
}

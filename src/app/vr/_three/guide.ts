import { bindings } from "@/app/gd/halls/_three/visit";
import type { GatewayOptions } from "../options";

export function diagnostic(session: XRSession) {
  const held = new Map<XRInputSource, number>();
  const presses: string[] = [];
  let last = "—",
    visibility = String(session.visibilityState);
  function changed() {
    if (session.visibilityState !== "visible")
      visibility = String(session.visibilityState);
  }
  session.addEventListener("visibilitychange", changed);
  return {
    read() {
      const rows: string[] = [];
      for (const source of session.inputSources) {
        const pad = source.gamepad;
        const down =
          pad?.buttons.reduce(
            (mask, b, i) => (b?.pressed ? mask | (1 << i) : mask),
            0,
          ) ?? 0;
        const edge = down & ~(held.get(source) ?? down);
        if (edge) {
          presses.push(source.handedness + " · " + Math.floor(Math.log2(edge)));
          if (presses.length > 4) presses.shift();
          last = presses.join(" → ");
        }
        held.set(source, down);
        rows.push(
          [
            source.handedness,
            source.profiles[0],
            pad?.mapping || "—",
            pad?.buttons.length ?? 0,
          ].join(" · "),
        );
      }
      return [rows.slice(0, 2).join("\n"), last, visibility].join("\n");
    },
    dispose() {
      session.removeEventListener("visibilitychange", changed);
    },
  };
}

type Guide = GatewayOptions["guide"];
export function guideCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = 1760;
  canvas.height = 660;
  return canvas;
}

export function drawGuide(
  canvas: HTMLCanvasElement,
  labels: Guide,
  rtl: boolean,
  portals: boolean,
  reading?: string,
) {
  const c = canvas.getContext("2d")!;
  c.save();
  c.scale(2, 2);
  c.fillStyle = "#180f23";
  c.beginPath();
  c.roundRect(0, 0, 880, 330, 20);
  c.fill();
  c.font = "18px sans-serif";
  c.textAlign = "center";
  c.fillStyle = "#f7d799";
  c.direction = rtl ? "rtl" : "ltr";
  if (reading) {
    const rows = reading.split("\n");
    const visibility = rows.pop(),
      last = rows.pop();
    c.fillText(labels.test, 440, 49, 810);
    c.direction = "ltr";
    c.fillStyle = "#fff";
    rows.forEach((s, i) =>
      c.fillText(s + " " + labels.buttons, 440, 110 + i * 39, 810),
    );
    c.direction = rtl ? "rtl" : "ltr";
    c.fillText(labels.last + " · " + last, 440, 217, 790);
    c.fillText(labels.visibility + " · " + visibility, 440, 255, 790);
  } else
    for (const hand of ["left", "right"] as const) {
      const right = hand === "right";
      c.save();
      if (right) {
        c.translate(880, 0);
        c.scale(-1, 1);
      }
      c.fillStyle = "#c5c3ce";
      c.fill(
        new Path2D(
          "M53 88Q52 65 74 60L110 65Q137 67 146 106L146 145Q142 190 111 260Q101 273 75 259Q62 240 65 185Q40 163 42 113Z",
        ),
      );
      c.fillStyle = "#56505a";
      c.fill(
        new Path2D(
          "M67 70Q70 49 104 55L115 69ZM133 158Q144 158 143 169L128 205L122 204Z",
        ),
      );
      for (const [x, y, r, color] of [
        [92, 114, 54, "#eee"],
        [92, 114, 49, "#292633"],
        [72, 98, 19, "#b98530"],
        [72, 98, 16, "#18151d"],
        [117, 105, 11, "#111"],
        [107, 132, 11, "#111"],
        [78, 140, 7, "#111"],
      ] as const) {
        c.fillStyle = color;
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fill();
      }
      c.strokeStyle = "#ffd184";
      c.lineWidth = 2;
      c.stroke(
        new Path2D(
          "M92 56L135 33H193M73 98L96 82H151L168 123H193M135 181L158 211H193",
        ),
      );
      c.restore();
      const stick = portals
        ? labels.browse
        : hand === bindings.move
          ? labels.move
          : labels.turn(Math.round((bindings.snap * 180) / Math.PI));
      c.fillStyle = "#f7d799";
      c.textAlign = "center";
      c.font = "12px sans-serif";
      c.fillText(right ? "B" : "Y", right ? 763 : 117, 109);
      c.fillText(right ? "A" : "X", right ? 773 : 107, 136);
      c.textAlign = right ? "right" : "left";
      const x = right ? 677 : 203;
      [
        [labels[bindings.select], portals ? labels.choose : labels.teleport],
        [labels[hand], stick],
        [labels[bindings.menu], portals ? labels.centre : labels.toggle],
      ].forEach(([key, value], i) => {
        c.fillStyle = "#eec583";
        c.font = "17px sans-serif";
        c.fillText(key, x, 31 + 89 * i, 223);
        c.fillStyle = "#fff";
        c.font = "20px sans-serif";
        c.fillText(value, x, 57 + 89 * i, 223);
      });
    }
  c.fillStyle = "#ddd0c6";
  c.textAlign = "center";
  c.font = "16px sans-serif";
  c.fillText(labels.note, 440, 304, 810);
  c.restore();
}

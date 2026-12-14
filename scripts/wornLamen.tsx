import { Lamen } from "magick-components/gd/Lamen";
import { renderToStaticMarkup } from "react-dom/server";

// Regardie III, Z.1, pp. 83–85, 90, 96 and Diagram 25, p. 113.
// https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n105/mode/1up
// See plan 118. The small role icons deliberately encode extra information
// in their rim. A worn cross has its own border, independent of the collar.
const redOnGreen = ["#d5222e", "#08763e"] as const;
const crosses = new Map<string, readonly [string, string]>([
  ["hierophant", redOnGreen],
  ["pastHierophant", redOnGreen],
  ["imperator", redOnGreen],
  ["praemonstrator", ["#1747ae", "#ff932c"]],
  ["cancellarius", ["#ffe039", "#732990"]],
  ["hegemon", ["black", "white"]],
]);

export function wornLamen(role: string) {
  const colours = crosses.get(role);
  if (!colours)
    return renderToStaticMarkup(
      <Lamen officer={role} width={256} height={256} />,
    );
  const [charge, field] = colours;
  // Six equal squares, with a circle centred on the crossing for Tiphareth.
  return renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="256"
      height="256"
      viewBox="-50 -50 100 100"
      fill={charge}
    >
      <circle r={49} stroke="black" />
      <circle r={41} fill={field} />
      {role !== "hegemon" && (
        <circle cy={-8} r={21} fill="none" stroke={charge} strokeWidth={3} />
      )}
      <path d="M-8 -32H8V-16H24V0H8V32H-8V0H-24V-16H-8Z" />
    </svg>,
  );
}

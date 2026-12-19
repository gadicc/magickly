/** The two readings of the Serpent on the Hermetic Tree. */
export type TreeSerpent = "regardie" | "zigmund";

export interface TreeOverlays {
  /** The Serpent of Wisdom. Omit it for a plain Tree. */
  serpent?: TreeSerpent;
  /** The descending Flaming Sword, independent of the serpent. */
  sword?: boolean;
}

/*
 * Original curves in TreeFigure's units. Each M resumes the visible strand
 * after it goes behind a band. Keeping those gaps in the drawing itself
 * works in a bare exported SVG, with no mask ids, hooks or DOM measurements.
 *
 * Read from tail to head against the plate on p. 123 and its text on p. 122:
 * https://archive.org/details/IsraelRegardie-thegoldenDawn-vol1-1937/page/n114
 * https://archive.org/details/IsraelRegardie-thegoldenDawn-vol1-1937/page/n113
 * Compared with Frater Zigmund's study after the seventh edition:
 * https://fraterzigmund.com/2024/01/17/the-serpent-on-the-tree-of-life/
 * The connection immediately above Tiferet is partly hidden in both.
 */
function coils(zigmund: boolean) {
  // Over Tav and Resh in the plate, under both in Zigmund.
  const tail = zigmund
    ? "M15 505 Q14 498 9.5 498 M-9.5 489 C-45 476 -65 444 -52 408 M-41 393 Q-31 379 -9.5 378"
    : "M15 505 C13 490 -51 490 -56 435 C-60 400 -38 380 -9.5 378";
  // Behind Samekh, around Tsadi inside Qof, over (or behind) Peh.
  const tsadi =
    "M9.5 378 Q31 379 40.5 393 M48.6 411 C51 446 90 421 72 391 " +
    (zigmund
      ? "Q65 381 63 373 M-25 354 L-61 345 "
      : "C60 368 70 361 9.5 357 M-9.5 356 Q-31 354 -61 345 ");
  // Behind Ayin and back over it, around Tiferet, then around Lamed
  // and Yod. The outer turns stay inside Mem and Kaf.
  const middle =
    "M-75 331 C-84 320 -64 312 -36 331 C-4 360 56 345 45 284.5 " +
    "M36 267 L32 263 M15 254 L9.5 253 M-9.5 253 L-14 255 M-31 264 L-35 268 " +
    "M-46 283.5 C-60 307 -102 327 -98 295 Q-96 283 -83 274 Q-66 256 -39 250 " +
    "M-19 246 L-9.5 245 M9.5 245 L19.5 246 M39 251 Q45 254 49 259 " +
    "M60 276 C69 295 75 318 92 311 Q104 304 92 286 C53 246 71 245 55.5 223 ";
  // Under Heh, Gimel and Zayin. Wrap Zayin, return behind Gimel.
  const zayin =
    "M40 211 Q27 205 9.5 205 M-9.5 205 H-43 " +
    "M-67 203 C-82 200 -101 191 -98 173 Q-94 133 -9.5 155 ";
  // Turn around Heh inside Vav. The plate crosses Dalet in front.
  // Zigmund reverses both passes at Heh and puts Dalet in front.
  const heh = zigmund
    ? "M9.5 163 C53 183 84 216 97 184 Q100 170 92 159 M77 146 Q56 132 17 116 M-16 96 Q-56 79 -58 65 "
    : "M9.5 163 Q29 173 53 187 M70.5 196 Q101 201 97 170 C90 134 -49 95 -58 65 ";
  // Over Bet, behind Keter. Tongue towards Aleph or head across it.
  const crown =
    "Q-69 16 0 16 " +
    (zigmund ? "C43 16 73 36 65 65 Q61 81 47 85" : "C32 16 60 18 60 42");
  return [tail, tsadi, middle, zayin, heh, crown].join(" ");
}

/** Path letters sit in the clear part of each band between the coils. */
export const serpentLetters: Readonly<
  Record<string, readonly [number, number]>
> = {
  "1_2": [47, 69],
  "1_3": [-67, 81],
  "1_6": [0, 181],
  "2_3": [-44, 106],
  "2_6": [73, 172],
  "2_4": [111, 171],
  "3_6": [-72, 174],
  "3_5": [-111, 171],
  "4_5": [-45, 235],
  "4_6": [49, 271],
  "4_7": [111, 296],
  "5_6": [-52, 269],
  "5_8": [-111, 296],
  "6_7": [61, 334],
  "6_9": [0, 364],
  "6_8": [-58, 333],
  "7_8": [-42, 363],
  "7_9": [58, 394],
  "7_10": [40, 485],
  "8_9": [-64, 391],
  "8_10": [-40, 485],
  "9_10": [0, 474],
};

export function TreeSnake({
  serpent,
  ink,
}: {
  serpent: TreeSerpent;
  ink?: boolean;
}) {
  if (serpent !== "regardie" && serpent !== "zigmund") {
    throw new Error(
      `Unknown serpent ${JSON.stringify(serpent)}; expected regardie or zigmund`,
    );
  }
  const zigmund = serpent === "zigmund";
  const d = coils(zigmund);
  const outline = ink ? "#281e1b" : "#0c2822";
  const body = ink ? "#282423" : "#176151";
  const scales = ink ? "#ffd87b" : "#bade89";
  return (
    <g
      data-serpent={serpent}
      pointerEvents="none"
      fill="none"
      strokeLinejoin="round"
    >
      <path d={d} stroke={outline} strokeWidth={10} />
      <path d={d} stroke={body} strokeWidth={7.7} />
      <path
        d={d}
        stroke={scales}
        opacity={0.74}
        strokeDasharray=".3 6"
        strokeLinecap="round"
        strokeWidth={3}
      />
      <path
        d="M10 504 Q9 509 5 511 Q20 511 20 504"
        fill={body}
        stroke={outline}
        strokeWidth={1.2}
      />
      <g
        transform={zigmund ? "translate(47 85) rotate(72)" : "translate(60 42)"}
      >
        <path d="M0 13V20L-3 24M0 20L3 24" stroke="#ac261d" strokeWidth={1.4} />
        <path
          d="M-4-9 C-4-5-9-4-8 1 Q-8 6-4 11 Q-2 14 0 14 Q2 14 4 11 Q8 6 8 1 C9-4 4-5 4-9"
          fill={body}
          stroke={outline}
          strokeWidth={1.5}
        />
        <path d="M0-8 L3 0 0 6 -3 0Z" fill={scales} />
        {[-5, 5].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy={2} rx={1.9} ry={2.4} fill="#ffdd7c" />
            <ellipse cx={x} cy={2} rx={0.8} ry={1.4} fill="#1b1c17" />
          </g>
        ))}
      </g>
    </g>
  );
}

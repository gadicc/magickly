"use client";
/**
 * The 3D view's keys on a keyboard (plan 110, Gadi's option 1c): a slice
 * of an English keyboard, Esc, the number row, the three letter rows,
 * Page Up and Page Down and the arrows, with the keys the view uses in
 * their group's colour and the rest faint for orientation. Each group's
 * name sits in its colour over the faint keys beside it, with a thin
 * bracket where it names more than one key, and a small word inside the
 * caps that need a direction. Decorative to screen readers: the dialog's
 * table says the same in text. Left to right in every language, since
 * the keys are where they sit; only the words are translated.
 *
 * The direction words follow `orbit.ts`'s `PLACES` (plan 109): Q is the
 * "left" step, turning the viewer left, and E the "right"; R and Page Up
 * are its "down" step, which raises the view (the camera goes up and
 * looks more steeply down), so their caps say "up"; F and Page Down say
 * "down". `KeysDialog.test.tsx` holds every cap to that table.
 */
import { useUiLanguage } from "@/i18n/LocaleProvider";
import styles from "./keysDialog.module.css";

/** The key groups, each with its colour (`--keys-<group>`). */
export type KeyGroup = "move" | "turn" | "tilt" | "zoom" | "misc";

/** A key's size, the gap between keys and their step, in the drawing's units. */
const K = 34;
const S = K + 4;
/** The number row's top, leaving room above it for the group labels. */
const TOP = 58;
/** Page Up and Page Down are wider. */
const WIDE = K + 8;

const LABELS = {
  move: /*i18n*/ {
    id: "Move",
    comment:
      "A group's label on the drawing of a keyboard in the 3D view's keys dialog: these keys move the viewer across the tablet",
  },
  turn: /*i18n*/ "Turn",
  tilt: /*i18n*/ {
    id: "Tilt",
    comment:
      "A group's label on the drawing of a keyboard in the 3D view's keys dialog: these keys tilt the view up and down",
  },
  zoom: /*i18n*/ "Zoom",
  start: /*i18n*/ {
    id: "Start",
    comment:
      "A label on the drawing of a keyboard in the 3D view's keys dialog, over the 0 key, which brings the view back to where it started",
  },
  leave: /*i18n*/ {
    id: "Leave full screen",
    comment:
      "A label beside the Esc key on the drawing of a keyboard in the 3D view's keys dialog",
  },
};

/** The small words inside the caps; the zoom's and the tilt's too. */
const WORDS = {
  left: /*i18n*/ {
    id: "left",
    comment:
      "A small word inside a key cap on the drawing of a keyboard (the Q key): it turns the view to the left",
  },
  right: /*i18n*/ {
    id: "right",
    comment:
      "A small word inside a key cap on the drawing of a keyboard (the E key): it turns the view to the right",
  },
  up: /*i18n*/ {
    id: "up",
    comment:
      "A small word inside a key cap on the drawing of a keyboard (R and Page Up): it tilts the view up",
  },
  down: /*i18n*/ {
    id: "down",
    comment:
      "A small word inside a key cap on the drawing of a keyboard (F and Page Down): it tilts the view down",
  },
  in: /*i18n*/ {
    id: "in",
    comment:
      "A small word inside a key cap on the drawing of a keyboard (the + key): it zooms in",
  },
  out: /*i18n*/ {
    id: "out",
    comment:
      "A small word inside a key cap on the drawing of a keyboard (the − key): it zooms out",
  },
};

/** The number row, ` to +: the keys of − and + in the places of - and =. */
const NUMBERS = [
  "`",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "0",
  "−",
  "+",
];
const ROWS = [
  { keys: "QWERTYUIOP", offset: 0.5 },
  { keys: "ASDFGHJKL", offset: 0.75 },
  { keys: "ZXCVBNM", offset: 1.25 },
];
/** The keys the view uses, by their character, with group and word. */
const USED: Record<
  string,
  { group: KeyGroup; key: string; word?: keyof typeof WORDS }
> = {
  W: { group: "move", key: "KeyW" },
  A: { group: "move", key: "KeyA" },
  S: { group: "move", key: "KeyS" },
  D: { group: "move", key: "KeyD" },
  Q: { group: "turn", key: "KeyQ", word: "left" },
  E: { group: "turn", key: "KeyE", word: "right" },
  R: { group: "tilt", key: "KeyR", word: "up" },
  F: { group: "tilt", key: "KeyF", word: "down" },
  "0": { group: "misc", key: "0" },
  "−": { group: "zoom", key: "−", word: "out" },
  "+": { group: "zoom", key: "+", word: "in" },
};

/** A group's colour, from the theme by `keysDialog.module.css`. */
const colour = (group: KeyGroup) => `var(--keys-${group})`;

/**
 * One key: faint, or in its group's colour with its `key` (a `code`, or
 * the character typed for the zoom keys and 0) as `data-key`.
 */
function Cap({
  x,
  y,
  label,
  used,
  word,
  width = K,
}: {
  x: number;
  y: number;
  label: string;
  used?: { group: KeyGroup; key: string };
  word?: string;
  width?: number;
}) {
  if (!used)
    return (
      <g>
        <rect
          x={x}
          y={y}
          width={width}
          height={K}
          rx={5}
          className={styles.ghost}
        />
        <text
          x={x + width / 2}
          y={y + K / 2 + 4}
          textAnchor="middle"
          fontSize={11}
          className={styles.ghostText}
        >
          {label}
        </text>
      </g>
    );
  return (
    <g data-key={used.key} data-group={used.group}>
      <rect
        x={x}
        y={y}
        width={width}
        height={K}
        rx={5}
        fill="var(--keys-cap)"
        stroke={colour(used.group)}
        strokeWidth={2}
      />
      <rect
        x={x}
        y={y}
        width={width}
        height={K}
        rx={5}
        style={{ fill: colour(used.group), fillOpacity: "var(--keys-tint)" }}
      />
      <text
        x={x + width / 2}
        y={y + K / 2 + (word ? 0 : 5)}
        textAnchor="middle"
        fontSize={label.length > 3 ? 10 : 14}
        fontWeight={500}
        fill="currentColor"
      >
        {label}
      </text>
      {word && (
        <text
          x={x + width / 2}
          y={y + K - 5}
          textAnchor="middle"
          fontSize={8.5}
          fill="currentColor"
          fillOpacity={0.75}
        >
          {word}
        </text>
      )}
    </g>
  );
}

/** A group's name over the faint keys, haloed in the dialog's colour. */
function Label({
  x,
  y,
  group,
  anchor = "middle",
  children,
}: {
  x: number;
  y: number;
  group: KeyGroup;
  anchor?: "middle" | "start";
  children: string;
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontSize={14}
      fontWeight={500}
      fill={colour(group)}
      stroke="var(--keys-halo)"
      strokeWidth={4}
      strokeLinejoin="round"
      paintOrder="stroke"
      data-label={group}
    >
      {children}
    </text>
  );
}

/** A thin bracket joining a group's keys to its name. */
const Bracket = ({ d, group }: { d: string; group: KeyGroup }) => (
  <path d={d} fill="none" stroke={colour(group)} strokeWidth={1.5} />
);

export default function KeysDrawing() {
  const { t } = useUiLanguage();
  const word = (name?: keyof typeof WORDS) => name && t(WORDS[name].id);
  const qy = TOP + S;
  const ay = TOP + 2 * S;
  // Turn: a bracket over Q to E.
  const qx = S * 0.5 + K / 2;
  const ex = S * 2.5 + K / 2;
  // Tilt: a bracket to the right of R and F.
  const rx = S * 3.5 + K;
  const fx = S * 3.75 + K;
  const bx = fx + 7;
  // Move: a bracket under A to D.
  const amx = S * 0.75 + K / 2;
  const dmx = S * 2.75 + K / 2;
  const my = ay + K + 6;
  // Page Up and Page Down, then the arrows below them.
  const px = 13 * S + 18;
  const ax = 13 * S + 4;
  const ary = TOP + 2 * S + 18;
  const width = ax + 3 * S;
  const height = ary + 2 * S;
  return (
    <svg
      className={styles.keyboard}
      viewBox={`-2 -2 ${width + 4} ${height + 4}`}
      direction="ltr"
      aria-hidden="true"
      focusable="false"
    >
      <Cap x={0} y={0} label="Esc" used={{ group: "misc", key: "Escape" }} />
      {NUMBERS.map((label, i) => (
        <Cap
          key={label}
          x={i * S}
          y={TOP}
          label={label}
          used={USED[label]}
          word={word(USED[label]?.word)}
        />
      ))}
      {ROWS.map(({ keys, offset }, row) =>
        [...keys].map((label, i) => (
          <Cap
            key={label}
            x={S * offset + i * S}
            y={qy + row * S}
            label={label}
            used={USED[label]}
            word={word(USED[label]?.word)}
          />
        )),
      )}
      <Cap
        x={px}
        y={TOP}
        label="PgUp"
        used={{ group: "tilt", key: "PageUp" }}
        word={word("up")}
        width={WIDE}
      />
      <Cap
        x={px}
        y={TOP + S}
        label="PgDn"
        used={{ group: "tilt", key: "PageDown" }}
        word={word("down")}
        width={WIDE}
      />
      {(
        [
          ["↑", "ArrowUp", ax + S, ary],
          ["←", "ArrowLeft", ax, ary + S],
          ["↓", "ArrowDown", ax + S, ary + S],
          ["→", "ArrowRight", ax + 2 * S, ary + S],
        ] as const
      ).map(([label, key, x, y]) => (
        <Cap
          key={key}
          x={x}
          y={y}
          label={label}
          used={{ group: "move", key }}
        />
      ))}
      <Label x={K + 8} y={22} group="misc" anchor="start">
        {t(LABELS.leave.id)}
      </Label>
      <Label x={(23 * S + K) / 2} y={TOP - 8} group="zoom">
        {t(LABELS.zoom)}
      </Label>
      <Label x={10 * S + K / 2} y={TOP - 8} group="misc">
        {t(LABELS.start.id)}
      </Label>
      <Bracket
        d={`M${qx} ${qy - 1} V${qy - 6} H${ex} V${qy - 1}`}
        group="turn"
      />
      <Label x={(qx + ex) / 2} y={qy - 11} group="turn">
        {t(LABELS.turn)}
      </Label>
      <Bracket
        d={`M${rx + 1} ${qy + K / 2} H${bx} V${ay + K / 2} H${fx + 1}`}
        group="tilt"
      />
      <Label x={bx + 5} y={(qy + ay + K) / 2 + 5} group="tilt" anchor="start">
        {t(LABELS.tilt.id)}
      </Label>
      <Bracket
        d={`M${amx} ${ay + K + 1} V${my} H${dmx} V${ay + K + 1}`}
        group="move"
      />
      <Label x={(amx + dmx) / 2} y={my + 16} group="move">
        {t(LABELS.move.id)}
      </Label>
      <Label x={px + WIDE / 2} y={TOP - 8} group="tilt">
        {t(LABELS.tilt.id)}
      </Label>
      <Label x={ax + S + K / 2} y={ary - 6} group="move">
        {t(LABELS.move.id)}
      </Label>
    </svg>
  );
}

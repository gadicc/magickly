import { svgCoordinate } from "../../../svgCoordinate.ts";
import { GD_HALL_FONT_STACKS } from "../fonts.ts";
import { BOARD_NAMES } from "../vocabulary.ts";
import { original } from "./shared.ts";

export const provenance = original(
  "The Garden of Eden and the Fall. Original compositions from the " +
    "ceremonies and grade lecture compared in plan 118. The figures, " +
    "colours and positions in the 600 × 900 drawings are our own.",
);

const ink = "#1b233a",
  paper = "#fff1ce",
  gold = "#edbe61",
  sun = "#ffdf80",
  skin = "#dd955f",
  hair = "#442a30";
const sides = [-1, 1];
const rays = (n: number) => Array.from({ length: n }, (_, i) => (i * 360) / n);

function Star({ x, y }: { x: number; y: number }) {
  return (
    <path
      transform={`translate(${x} ${y})`}
      d="M0-10 2-3 9-3 4 1 6 9 0 4 -6 9 -4 1 -9-3 -2-3Z"
      fill={sun}
    />
  );
}

function Face({ long = false }: { long?: boolean }) {
  return (
    <g stroke={ink} strokeWidth={2.5} strokeLinejoin="round">
      <path
        fill={hair}
        d={
          long
            ? "M-23 59Q-10 42-21 20Q-39-24-1-25Q28-25 25 8T31 53Q-4 76-23 59Z"
            : "M-19 11Q-34-8-16-20Q0-33 16-19Q32-16 20 12Z"
        }
      />
      <path fill={skin} d="M-18-6Q-3-6 1-16Q9-6 18-6L15 12Q0 33-15 12Z" />
      <path fill="none" strokeLinecap="round" d="M-11 3l6 2M11 3 5 5M-3 13h6" />
    </g>
  );
}
function Heaven() {
  return (
    <g transform="translate(300 127)">
      <circle r="97" fill="#304870" stroke={gold} strokeWidth="3" />
      {rays(12).map((a) => (
        <g key={a} transform={`rotate(${a * 0.5 - 82.5})`}>
          <Star x={0} y={-83} />
        </g>
      ))}
      {sides.map((s) => (
        <g key={s} transform={`scale(${s} 1)`}>
          <path
            fill="#78b9c3"
            stroke={ink}
            strokeWidth="4"
            d="M22 38Q63 4 139 6T254-58Q240 100 30 111Z"
          />
          {[0, 1, 2, 3, 4].map((i) => (
            <path
              key={i}
              fill={i % 2 ? gold : paper}
              stroke={ink}
              strokeWidth="2"
              d={`M42 ${50 + i * 13}Q${194 - i * 12} ${31 + i * 25} ${249 - i * 10} ${-43 + i * 31}Q${237 - i * 12} ${47 + i * 21} 42 ${60 + i * 13}Z`}
            />
          ))}
        </g>
      ))}
      <g transform="translate(0 -28) scale(1.22)">
        <Face long />
      </g>
      <path
        fill={paper}
        stroke={ink}
        strokeWidth="3"
        d="M-23-4Q-55 44-70 111Q0 143 70 111Q55 44 23-4Z"
      />
      <g transform="translate(0 49)">
        {rays(18).map((a) => (
          <path
            key={a}
            fill={gold}
            transform={`rotate(${a})`}
            d="M-8-33 0-61 8-33Z"
          />
        ))}
        <circle r="38" fill={gold} stroke={ink} strokeWidth="3" />
        <circle r="30" fill={sun} stroke={ink} strokeWidth="2" />
      </g>
      <path
        fill={paper}
        stroke={ink}
        strokeWidth="4"
        d="M-100 79Q0 158 100 79Q0 216-100 79Z"
      />
    </g>
  );
}

function Person({ eve, fallen }: { eve: boolean; fallen: boolean }) {
  const pose = fallen
    ? eve
      ? "translate(348 603) rotate(-42)"
      : "translate(254 442) rotate(41)"
    : eve
      ? "translate(300 541)"
      : "translate(300 340)";
  const cloth = eve ? "#4d98a1" : "#ece0c1";
  return (
    <g transform={pose} stroke={ink} strokeWidth="3" strokeLinejoin="round">
      <Face long={eve} />
      {sides.map((s) => (
        <g key={s} transform={`scale(${s} 1)`}>
          <path
            d={
              fallen
                ? "M18 34 Q48 55 64 94L98 115 88 126 52 106 14 66Z"
                : eve
                  ? "M22 34 86 20 142-41 155-41 99 39 14 64Z"
                  : "M18 30 148 24 158 34 17 56Z"
            }
            fill={skin}
          />
          <path
            d={
              fallen
                ? "M10 22 49 44 31 80 6 53Z"
                : eve
                  ? "M17 23 74 14 76 63 14 66Z"
                  : "M12 23 68 18 63 70 16 60Z"
            }
            fill={cloth}
          />
        </g>
      ))}
      <path
        fill={cloth}
        d="M-24 23 -33 53 -21 81 -52 154Q-12 171 50 154L19 81 32 49 24 23 0 34Z"
      />
      <path
        fill="none"
        stroke={eve ? "#27566e" : "#a98254"}
        strokeWidth="4"
        d="M-15 95-33 150M0 95-8 154M15 97 23 152"
      />
      <path fill={gold} d="M-25 76H24V88H-25Z" />
      <circle cy="49" r="12" fill={eve ? "#dde2ff" : sun} />
    </g>
  );
}

function Columns({ fallen }: { fallen: boolean }) {
  return (
    <>
      {sides.map((s) => (
        <g
          key={s}
          transform={`translate(${300 + s * 150} 380) rotate(${fallen ? s * 23 : 0})`}
        >
          <path
            fill={s === 1 ? paper : ink}
            stroke={gold}
            strokeWidth="4"
            d="M-24-93H24V104H-24Z"
          />
          <path d="M-13-92V100M13-92V100" stroke="#ad8545" strokeWidth="3" />
          {[-103, 104].map((h) => (
            <g
              key={h}
              transform={`translate(0 ${h})`}
              fill={gold}
              stroke={ink}
              strokeWidth="3"
            >
              <rect x="-36" y="-10" width="72" height="19" rx="4" />
              <rect x="-31" y="-4" width="62" height="7" rx="2" />
            </g>
          ))}
          {[-10, 64].map((h, i) => (
            <circle
              key={h}
              cy={h}
              r="19"
              stroke={gold}
              strokeWidth="4"
              fill={
                s === 1
                  ? i
                    ? "#318866"
                    : "#518fd0"
                  : i
                    ? "#f49934"
                    : "#d7392e"
              }
            />
          ))}
        </g>
      ))}
    </>
  );
}

function Tree() {
  return (
    <>
      <path d="M300 235V662M150 370H450" stroke="#7de1ec" strokeWidth="29" />
      <path d="M300 235V662M150 370H450" stroke={paper} strokeWidth="4" />
      {sides.map((s) => (
        <g key={s} transform={`translate(300 0) scale(${s} 1)`}>
          <path
            d="M0 692Q200 657 197 450M13 695Q128 697 201 613M197 450Q241 354 190 280"
            fill="none"
            stroke={gold}
            strokeWidth="6"
          />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <g
              key={i}
              transform={`translate(${svgCoordinate(197 - i * i * 3.4)} ${415 + i * 50}) rotate(${12 * i})`}
            >
              <path
                fill="#59b792"
                stroke={ink}
                strokeWidth="2"
                d="M0 0Q-8-29 32-41Q32-11 0 0M0 0Q-44 3-42-31Q-4-25 0 0"
              />
              <circle r="11" fill="#e85837" stroke={gold} strokeWidth="3" />
            </g>
          ))}
        </g>
      ))}
    </>
  );
}

// Each neck ends in a separate profile. The extra head in Daath is
// explicit in the grade lecture (Regardie I, p. 76, see plan 118).
function Dragon({ fallen }: { fallen: boolean }) {
  const heads = fallen
    ? [
        [80, 366],
        [93, 493],
        [107, 613],
        [260, 718],
        [493, 613],
        [507, 493],
        [520, 366],
        [300, 330],
      ]
    : Array.from({ length: 7 }, (_, i) => [
        83 + 71 * i,
        svgCoordinate(744 + 18 * Math.cos((i * Math.PI) / 3)),
      ]);
  return (
    <>
      <ellipse
        cx="300"
        cy="782"
        rx="199"
        ry="26"
        fill={ink}
        stroke="#d74632"
        strokeWidth="20"
      />
      <ellipse
        cx="300"
        cy="780"
        rx="184"
        ry="18"
        fill="none"
        stroke={gold}
        strokeWidth="4"
      />
      {heads.map(([x, y], i) => {
        const side = x > 300 ? -1 : 1;
        const curve =
          i === 7
            ? "M300 330 C369 438 248 547 300 791"
            : `M${x} ${y} C${x - side * 93} ${y + 62} ${x + side * 72} 743 ${svgCoordinate(300 + (x - 300) * 0.65)} 791`;
        return (
          <g key={x}>
            <g fill="none">
              <path d={curve} stroke={ink} strokeWidth="29" />
              <path d={curve} stroke="#b22f26" strokeWidth="23" />
              <path
                d={curve}
                stroke="#f28a42"
                strokeWidth="5"
                strokeDasharray="6 8"
              />
            </g>
            <g
              transform={`translate(${x} ${y}) scale(${side * (fallen ? 1.15 : 0.88)} ${fallen ? 1.15 : 0.88})`}
              stroke={ink}
              strokeWidth="2"
              strokeLinejoin="round"
            >
              <path fill={paper} d="M-15-11 -37-37 -5-21 4-8Z" />
              {i % 2 === 1 && i < 7 && (
                <path fill={paper} d="M-8-13 -24-56 5-15Z" />
              )}
              <path
                fill="#e44930"
                d="M-20 12Q-33-18-13-22L10-19 19-8 37-6 33 6 13 3 31 15 9 14 -3 8Z"
              />
              <path fill={paper} d="M24 4l3 8 3-8Z" />
              <circle cy="-9" r="5.5" fill={sun} />
              <circle cy="-9" r="1.8" />
              {fallen && (
                <path
                  fill={gold}
                  d="M-17-21 -20-35 -10-28 -4-40 5-27 16-35 11-20Z"
                />
              )}
            </g>
          </g>
        );
      })}
    </>
  );
}

export function Eden({ kind }: { kind: "gardenOfEden" | "theFall" }) {
  const fallen = kind === "theFall";
  const field = fallen ? "#412038" : "#11444c";
  return (
    <g strokeLinejoin="round">
      <rect width="600" height="900" fill={ink} />
      <rect
        x="12"
        y="12"
        width="576"
        height="876"
        fill={field}
        stroke={gold}
        strokeWidth="5"
      />
      <rect
        x="23"
        y="23"
        width="554"
        height="854"
        fill="none"
        stroke={gold}
        strokeWidth="2"
      />
      <g fill="none" stroke={gold} opacity=".55">
        {rays(9).map((a) => (
          <path key={a} d={`M300 106 L${svgCoordinate(a * 1.56 + 50)} 24`} />
        ))}
        {[205, 217, 229].map((r) => (
          <circle key={r} cx="300" cy="310" r={r} />
        ))}
      </g>
      <Heaven />
      {fallen ? (
        <g fill={sun}>
          <path d="M77 251H141L179 241 170 254 220 242 208 258 264 244 235 267 184 276 193 263 144 276 150 263H77Z M77 230H86V284H77Z M50 251H77V263H50Z" />
          <path d="M338 257L387 239 378 254 430 241 421 254 544 254 438 266 392 278 401 262 351 275Z" />
          <rect
            x="250"
            y="235"
            width="100"
            height="49"
            rx="14"
            stroke={gold}
            strokeWidth="2"
            fill={ink}
          />
          <text
            x="300"
            y="273"
            textAnchor="middle"
            fontSize="41"
            fontFamily={GD_HALL_FONT_STACKS.hebrew}
            fontWeight={700}
          >
            יהוה
          </text>
        </g>
      ) : (
        <Tree />
      )}
      <Columns fallen={fallen} />
      <Person eve={false} fallen={fallen} />
      <Person eve fallen={fallen} />
      <circle
        cx="300"
        cy="700"
        r="21"
        fill={gold}
        stroke={ink}
        strokeWidth="3"
      />
      <Dragon fallen={fallen} />
      <rect x="24" y="816" width="552" height="60" fill={ink} />
      <path d="M23 816H577" stroke={gold} strokeWidth="3" />
      <Star x={70} y={847} />
      <Star x={530} y={847} />
      <text
        fontSize="38"
        x="300"
        y="859"
        textAnchor="middle"
        fontFamily={GD_HALL_FONT_STACKS.serif}
        fontStyle="italic"
        fill={paper}
      >
        {BOARD_NAMES.get(kind)}
      </text>
    </g>
  );
}

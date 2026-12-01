/**
 * The artwork of the `/enochian` hub's six tiles, drawn from the site's own
 * data and components. The page never renders these: they are drawn once
 * by `scripts/enochian-tiles/render.mts` into the images under `img/`, in
 * each colour scheme a tile follows, because the live drawings would have
 * cost the page about 190 KB gzipped (the Oration and the dictionary's
 * data among them). Each fills the box it is given, 180 px high and 188,
 * 216 or 272 px wide (`TILE_IMAGE_WIDTHS`), keeping 14 px clear at either
 * side for the crop to a narrower tile; the tile's title bar covers its
 * bottom 48 px.
 *
 * The owner chose each design from mock-ups (1 December 2026): the
 * Oration, the Keys and the dictionary as variant B, the translator and
 * the tablets as variant A, and the letters on a green board.
 */
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import VolumeUpIcon from "@mui/icons-material/VolumeUp";
import { Box } from "@mui/material";
import Tablet from "magick-components/enochian/Tablet";
import dictionary from "magick-data/enochian/dictionary";
import { type EnochianKey, keyByNumber } from "magick-data/enochian/keys";
import letters from "magick-data/enochian/letters";
import type { ComponentType } from "react";
import { LABELS } from "@/app/enochian/dictionary/labels";
import { firstKnownMeaning } from "@/app/enochian/dictionary/search";
import { STYLE_WORDS } from "@/app/enochian/dictionary/styleWords";
import { pageKey } from "@/app/enochian/keys/keyPage";
import Oration from "@/app/enochian/oration/Oration";
import { pronounce } from "@/app/enochian/pronunciation/pronounce";
import { DARK_SELECTOR, THEME_COLOR } from "@/colorScheme";
import EnochianFont from "@/fonts/enochian";

const ENO = EnochianFont.style;

/** The respelling the dictionary shows first: the Golden Dawn's, as Regardie reads it. */
const respell = (word: string) =>
  pronounce(word, "gd-regardie") ?? { respelling: "", ipa: "" };

/** The First Key's spoken words, in order, with their places (`1.n`). */
function firstKeyWords() {
  return pageKey(keyByNumber(1) as EnochianKey)
    .words.map((word, i) => ({ ...word, place: `1.${i + 1}` }))
    .filter((word) => word.word && !word.unspoken)
    .map((word) => ({ ...word, word: word.word as string }));
}

/* ------------------------------------------------------------------ */
/* The Oration to God                                                  */
/* ------------------------------------------------------------------ */

/**
 * The Oration's page in miniature, in the site's colours: its title large,
 * then the page itself at a third of its size, the instructions and the
 * justified prayer too small to read. The version menu, the source line
 * and the notes' letters are hidden, and the page's rails never open.
 */
function OrationArt() {
  return (
    <Box
      sx={{
        height: "100%",
        bgcolor: "background.paper",
        color: "text.primary",
        containerType: "inline-size",
        p: "10px 16px 0",
        overflow: "hidden",
      }}
    >
      <Box
        sx={{
          fontSize: 15,
          fontWeight: 700,
          textAlign: "center",
          lineHeight: 1.15,
          mb: "6px",
        }}
      >
        The Oration to God
      </Box>
      <Box
        sx={{
          // Three times the box's width, shrunk to a third: the prayer at
          // about 5 px, justified as on its page.
          width: "300cqw",
          transform: "scale(0.3333)",
          transformOrigin: "0 0",
          "& .MuiFormControl-root, & [class*='source'], & sup": {
            display: "none",
          },
          // The instructions smaller than the prayer under them.
          "& [class*='heading']": { fontSize: "0.72em", fontWeight: 500 },
          // One column, whatever the page's own rails would do.
          "& [class*='layout']": {
            padding: "0 !important",
            gridTemplateColumns: "minmax(0, 1fr) !important",
            gridTemplateAreas:
              "'controls' 'heading' 'prayer' 'source' 'notes' !important",
          },
        }}
      >
        <Oration />
      </Box>
    </Box>
  );
}

/* ------------------------------------------------------------------ */
/* The Keys                                                            */
/* ------------------------------------------------------------------ */

/**
 * The First Key, a word a line: its place, the word in the script, and
 * beside it the word's respelling over its English.
 */
function KeysArt() {
  const rows = firstKeyWords()
    .slice(0, 6)
    .map((word) => ({ ...word, say: respell(word.word).respelling }));
  return (
    <Box
      sx={{
        height: "100%",
        bgcolor: "background.paper",
        color: "text.primary",
        p: "8px 14px 0",
        overflow: "hidden",
      }}
    >
      <Box
        sx={{
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: "0.08em",
          textAlign: "center",
          mb: "5px",
        }}
      >
        THE FIRST KEY
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "auto auto minmax(0, 1fr)",
          columnGap: "6px",
          rowGap: "4px",
          alignItems: "center",
        }}
      >
        {rows.map((word) => (
          <Box key={word.place} sx={{ display: "contents" }}>
            <Box component="span" sx={{ color: "text.secondary", fontSize: 8 }}>
              {word.place}
            </Box>
            <Box
              component="span"
              sx={{
                fontSize: 17,
                lineHeight: 1,
                textAlign: "end",
                color: "primary.main",
              }}
              style={ENO}
            >
              {word.word}
            </Box>
            <Box sx={{ minWidth: 0, lineHeight: "11px" }}>
              <Box sx={{ fontStyle: "italic", fontSize: 10 }}>{word.say}</Box>
              <Box
                sx={{
                  fontSize: 9,
                  color: "text.secondary",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {word.english}
              </Box>
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/* ------------------------------------------------------------------ */
/* Learn: the letters on a green board                                 */
/* ------------------------------------------------------------------ */

const BOARD = "#2f5a43";
const BOARD_EDGE = "#1f3f2e";

/** Oak, its grain across the rail, and the same grain down the stiles. */
const WOOD =
  "repeating-linear-gradient(90deg, rgba(0,0,0,.10) 0 1px, transparent 1px 7px, rgba(255,255,255,.06) 7px 8px, transparent 8px 13px), linear-gradient(180deg, #9a6a3c, #7b4f29 55%, #8d5f34)";
const WOOD_V =
  "repeating-linear-gradient(0deg, rgba(0,0,0,.10) 0 1px, transparent 1px 7px, rgba(255,255,255,.06) 7px 8px, transparent 8px 13px), linear-gradient(90deg, #9a6a3c, #7b4f29 55%, #8d5f34)";

/** The Latin letter under each, in a hand: Noto Serif Italic (the render's face). */
const HAND = "'Noto Serif', serif";

/**
 * The 21 letters in chalk, right to left as the script runs, each with its
 * Latin letter under it, on a green board in a wooden frame with a chalk
 * ledge, hung on a wall that follows the colour scheme.
 */
function LearnArt() {
  const all = Object.values(letters);
  const cols = 7;
  const cw = 100;
  const rh = 118;
  return (
    <Box
      sx={{
        height: "100%",
        position: "relative",
        overflow: "hidden",
        // The wall behind the board.
        background: "linear-gradient(180deg, #d9d2c3, #cfc6b4)",
        [DARK_SELECTOR]: {
          background: "linear-gradient(180deg, #3a3631, #2f2b27)",
        },
      }}
    >
      {/* The frame: wood all round, the board inside. */}
      <Box
        sx={{
          position: "absolute",
          top: 7,
          insetInline: 16,
          height: 114,
          p: "6px",
          background: WOOD,
          borderRadius: "2px",
          boxShadow:
            "0 2px 4px rgba(0,0,0,.45), inset 0 0 0 1px rgba(0,0,0,.25)",
          "&::before, &::after": {
            content: '""',
            position: "absolute",
            top: 0,
            bottom: 0,
            width: 6,
            background: WOOD_V,
          },
          "&::before": { left: 0 },
          "&::after": { right: 0 },
        }}
      >
        <Box
          sx={{
            position: "relative",
            height: "100%",
            borderRadius: "1px",
            background: `radial-gradient(ellipse at 30% 35%, rgba(255,255,255,.10), transparent 55%), radial-gradient(ellipse at 75% 70%, rgba(255,255,255,.07), transparent 50%), ${BOARD}`,
            boxShadow: `inset 0 0 10px ${BOARD_EDGE}, inset 0 1px 3px rgba(0,0,0,.6)`,
            overflow: "hidden",
          }}
        >
          <svg
            viewBox={`0 0 ${cols * cw} ${3 * rh + 10}`}
            width="100%"
            height="100%"
            preserveAspectRatio="xMidYMid meet"
            aria-hidden
          >
            <defs>
              <filter id="chalk" x="-10%" y="-10%" width="120%" height="120%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="1.1"
                  numOctaves="2"
                  seed="3"
                  result="noise"
                />
                <feColorMatrix
                  in="noise"
                  type="matrix"
                  values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  2.6 0 0 0 -0.75"
                  result="grain"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="noise"
                  scale="3"
                  result="rough"
                />
                <feComposite in="rough" in2="grain" operator="in" />
              </filter>
              <filter id="chalk-dust">
                <feGaussianBlur stdDeviation="14" />
              </filter>
            </defs>
            {/* Old chalk, half rubbed out. */}
            <g filter="url(#chalk-dust)" fill="#fff" opacity="0.08">
              <ellipse cx="180" cy="120" rx="160" ry="40" />
              <ellipse cx="520" cy="250" rx="180" ry="45" />
            </g>
            <g filter="url(#chalk)" fill="#f4f1e6">
              {all.map((letter, i) => {
                const col = cols - 1 - (i % cols); // right to left
                const row = Math.floor(i / cols);
                const x = col * cw + cw / 2;
                const y = row * rh + 10;
                return (
                  <g key={letter.id}>
                    <text
                      x={x}
                      y={y + 72}
                      fontSize="78"
                      textAnchor="middle"
                      style={{ fontFamily: ENO.fontFamily }}
                    >
                      {letter.enochian}
                    </text>
                    <text
                      x={x}
                      y={y + 106}
                      fontSize="26"
                      fontStyle="italic"
                      textAnchor="middle"
                      opacity="0.8"
                      style={{ fontFamily: HAND }}
                    >
                      {letter.english}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </Box>
      </Box>
      {/* The chalk ledge, a little wider than the frame, with chalk on it. */}
      <Box
        sx={{
          position: "absolute",
          top: 119,
          insetInline: 12,
          height: 9,
          background: WOOD,
          borderRadius: "1px 1px 3px 3px",
          boxShadow:
            "0 3px 3px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.25)",
        }}
      >
        <Box
          sx={{
            position: "absolute",
            top: -4,
            left: "22%",
            width: 22,
            height: 5,
            borderRadius: "2px",
            background: "linear-gradient(180deg, #ffffff, #e4e0d6)",
            boxShadow: "0 1px 1px rgba(0,0,0,.4)",
          }}
        />
        <Box
          sx={{
            position: "absolute",
            top: -4,
            left: "calc(22% + 30px)",
            width: 12,
            height: 5,
            borderRadius: "2px",
            transform: "rotate(-8deg)",
            background: "linear-gradient(180deg, #fff6c8, #e8dc9a)",
            boxShadow: "0 1px 1px rgba(0,0,0,.4)",
          }}
        />
        {/* Chalk dust on the ledge. */}
        <Box
          sx={{
            position: "absolute",
            top: 0,
            left: "40%",
            width: "35%",
            height: 3,
            background:
              "radial-gradient(ellipse, rgba(255,255,255,.45), transparent 70%)",
          }}
        />
      </Box>
    </Box>
  );
}

/* ------------------------------------------------------------------ */
/* The dictionary: a phone with the list and an entry's sheet          */
/* ------------------------------------------------------------------ */

/** The word whose entry is open on the phone. */
const OPEN_WORD = "IAD";

/** The pronunciation styles' chips the sheet shows, the first chosen. */
const STYLE_CHIPS = (["gd-regardie", "gd-crowley", "dee-modern"] as const).map(
  (style) => STYLE_WORDS[style].chip,
);

/**
 * The dictionary on a phone in the site's colours, drawn at the phone's
 * own size and shrunk to 0.3: the list with no query (the first headwords,
 * each with its first known meaning) behind a scrim, and in front an
 * entry's sheet with the word in the script, its pronunciation with the
 * speaker, and its meanings.
 */
function DictionaryArt() {
  const list = Object.entries(dictionary)
    .slice(0, 6)
    .map(([word, entry]) => ({
      word,
      meaning: firstKnownMeaning(entry).meaning,
    }));
  const open = dictionary[OPEN_WORD];
  const say = respell(OPEN_WORD);
  const c = {
    bg: "var(--mui-palette-background-default)",
    text: "var(--mui-palette-text-primary)",
    sub: "var(--mui-palette-text-secondary)",
    line: "var(--mui-palette-divider)",
    paper: "var(--mui-palette-background-paper)",
    accent: "var(--mui-palette-primary-main)",
  };
  const W = 360;
  const H = 700;
  return (
    <Box
      sx={{
        height: "100%",
        position: "relative",
        overflow: "hidden",
        bgcolor: "background.default",
        backgroundImage:
          "linear-gradient(160deg, rgba(25,118,210,.18), rgba(25,118,210,.04) 60%)",
      }}
    >
      <Box
        sx={{
          position: "absolute",
          top: 10,
          left: "50%",
          width: W + 24,
          height: H + 24,
          transform: "translateX(-50%) scale(0.3)",
          transformOrigin: "50% 0",
          borderRadius: "48px",
          bgcolor: "#16181b",
          p: "12px",
          boxShadow: "0 10px 40px rgba(0,0,0,.5), inset 0 0 0 3px #3a3d42",
        }}
      >
        <Box
          sx={{
            position: "relative",
            width: W,
            height: H,
            borderRadius: "36px",
            overflow: "hidden",
            bgcolor: c.bg,
            color: c.text,
            fontSize: 16,
          }}
        >
          {/* The app bar, under the status bar. */}
          <Box
            sx={{
              // The site's own app bar: blue in light, navy in dark.
              bgcolor: c.accent,
              color: "#fff",
              [DARK_SELECTOR]: { bgcolor: THEME_COLOR.dark },
              height: 104,
              pt: "36px",
              px: "18px",
            }}
          >
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "18px",
                fontSize: 21,
                fontWeight: 500,
              }}
            >
              <Box
                sx={{
                  width: 22,
                  height: 16,
                  borderBlock: "3px solid currentColor",
                  position: "relative",
                  "&::after": {
                    content: '""',
                    position: "absolute",
                    left: 0,
                    right: 0,
                    top: 3.5,
                    borderTop: "3px solid currentColor",
                  },
                }}
              />
              Enochian Dictionary
            </Box>
          </Box>
          {/* The search boxes. */}
          <Box sx={{ display: "flex", gap: "10px", p: "14px 14px 8px" }}>
            {[LABELS.latinPlaceholder, ""].map((hint) => (
              <Box
                key={hint}
                sx={{
                  flex: 1,
                  height: 44,
                  border: `1px solid ${c.line}`,
                  borderRadius: "4px",
                  px: "10px",
                  lineHeight: "44px",
                  color: c.sub,
                }}
              >
                {hint}
              </Box>
            ))}
          </Box>
          <Box
            sx={{
              display: "flex",
              justifyContent: "space-between",
              px: "16px",
              py: "10px",
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            <Box sx={{ color: c.accent, letterSpacing: ".06em" }}>
              {LABELS.allWords.toUpperCase()}
            </Box>
            <Box sx={{ color: c.sub }}>
              {Object.keys(dictionary).length.toLocaleString("en")}
            </Box>
          </Box>
          {list.map(({ word, meaning }) => (
            <Box
              key={word}
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                px: "16px",
                height: 62,
                borderBottom: `1px solid ${c.line}`,
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Box sx={{ fontWeight: 500, fontSize: 17 }}>{word}</Box>
                <Box sx={{ color: c.sub, fontSize: 14 }}>{meaning}</Box>
              </Box>
              <Box sx={{ fontSize: 24 }} style={ENO}>
                {word.replaceAll("-", "")}
              </Box>
            </Box>
          ))}
          {/* The scrim, and the entry's sheet over it. */}
          <Box
            sx={{ position: "absolute", inset: 0, bgcolor: "rgba(0,0,0,.45)" }}
          />
          <Box
            sx={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 150,
              bottom: 0,
              bgcolor: c.paper,
              borderRadius: "18px 18px 0 0",
              p: "12px 20px",
              boxShadow: "0 -6px 20px rgba(0,0,0,.35)",
              // MUI's elevated paper in the dark scheme.
              [DARK_SELECTOR]: {
                backgroundImage:
                  "linear-gradient(rgba(255,255,255,.09), rgba(255,255,255,.09))",
              },
            }}
          >
            <Box
              sx={{
                width: 40,
                height: 5,
                borderRadius: 3,
                bgcolor: c.line,
                mx: "auto",
                mb: "18px",
              }}
            />
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Box sx={{ fontSize: 40, fontWeight: 500 }}>{OPEN_WORD}</Box>
              <Box sx={{ fontSize: 56, lineHeight: 1 }} style={ENO}>
                {OPEN_WORD}
              </Box>
            </Box>
            <Box
              sx={{
                fontSize: 13,
                letterSpacing: ".08em",
                color: c.sub,
                mt: "14px",
                fontWeight: 500,
              }}
            >
              PRONUNCIATION
            </Box>
            <Box sx={{ display: "flex", gap: "8px", mt: "8px" }}>
              {STYLE_CHIPS.map((chip, i) => (
                <Box
                  key={chip}
                  sx={{
                    fontSize: 13,
                    px: "12px",
                    height: 32,
                    lineHeight: "32px",
                    borderRadius: "16px",
                    border: `1px solid ${i ? c.line : c.accent}`,
                    bgcolor: i ? "transparent" : c.accent,
                    color: i ? c.text : c.paper,
                    whiteSpace: "nowrap",
                  }}
                >
                  {chip}
                </Box>
              ))}
            </Box>
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                mt: "18px",
              }}
            >
              <Box sx={{ fontSize: 40 }}>{say.respelling}</Box>
              <Box sx={{ color: c.sub, fontSize: 18 }}>/{say.ipa}/</Box>
              <VolumeUpIcon sx={{ fontSize: 40, color: c.sub }} />
            </Box>
            <Box
              sx={{
                fontSize: 13,
                letterSpacing: ".08em",
                color: c.sub,
                mt: "22px",
                fontWeight: 500,
              }}
            >
              {LABELS.meanings.toUpperCase()}
            </Box>
            <Box sx={{ mt: "6px" }}>
              {open.meanings.map((one, i) => (
                <Box key={one.meaning}>
                  {i + 1}. {one.meaning}
                </Box>
              ))}
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

/* ------------------------------------------------------------------ */
/* The translator                                                      */
/* ------------------------------------------------------------------ */

/**
 * Two panes side by side, English and Enochian, with a swap button between
 * their names: the First Key's opening words, "I reign over you", typed in
 * English and given in the script with their transliteration. No speaker:
 * the translator has none yet (plan 116 is on hold).
 */
function TranslatorArt() {
  const words = firstKeyWords()
    .slice(0, 3)
    .map((word) => word.word);
  const enochian = words.join(" ");
  const pane = {
    flex: 1,
    minWidth: 0,
    border: 1,
    borderColor: "divider",
    borderRadius: "6px",
    bgcolor: "background.paper",
    p: "6px 7px",
    position: "relative" as const,
  };
  return (
    <Box
      sx={{
        height: "100%",
        bgcolor: "background.default",
        p: "8px 14px 0",
        overflow: "hidden",
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 10.5,
          fontWeight: 500,
          color: "primary.main",
          mb: "5px",
          px: "2px",
        }}
      >
        <span>English</span>
        <Box
          sx={{
            width: 20,
            height: 20,
            borderRadius: "50%",
            border: 1,
            borderColor: "divider",
            display: "grid",
            placeItems: "center",
            bgcolor: "background.paper",
          }}
        >
          <SwapHorizIcon sx={{ fontSize: 14 }} />
        </Box>
        <span>Enochian</span>
      </Box>
      <Box sx={{ display: "flex", gap: "5px", height: 94 }}>
        <Box sx={pane}>
          <Box sx={{ fontSize: 12.5, lineHeight: 1.25, color: "text.primary" }}>
            I reign over you
          </Box>
        </Box>
        <Box sx={{ ...pane, bgcolor: "action.hover" }}>
          <Box
            sx={{
              fontSize: 15,
              lineHeight: 1.2,
              color: "text.primary",
              textAlign: "end",
            }}
            style={ENO}
          >
            {enochian}
          </Box>
          <Box
            sx={{
              fontSize: 9.5,
              color: "text.secondary",
              textAlign: "end",
              mt: "2px",
            }}
          >
            {enochian.toLowerCase()}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

/* ------------------------------------------------------------------ */
/* The tablets                                                         */
/* ------------------------------------------------------------------ */

/** The four Watchtowers, fanned like cards from left to right. */
const FAN = [
  { tablet: "air", turn: -21, dx: -24 },
  { tablet: "water", turn: -7, dx: -8 },
  { tablet: "earth", turn: 7, dx: 8 },
  { tablet: "fire", turn: 21, dx: 24 },
] as const;

/**
 * The four Watchtowers fanned like cards on white paper, the Tablet of
 * Union laid over them at the bottom, on a transparent ground: the one
 * image serves both colour schemes.
 */
function TabletsArt() {
  return (
    <Box sx={{ height: "100%", position: "relative", overflow: "hidden" }}>
      {FAN.map(({ tablet, turn, dx }) => (
        <Box
          key={tablet}
          sx={{
            position: "absolute",
            left: "50%",
            top: 14,
            transform: `translateX(calc(-50% + ${dx}px)) rotate(${turn}deg)`,
            transformOrigin: "50% 160%",
            bgcolor: "#fff",
            p: "3px",
            borderRadius: "3px",
            boxShadow: "0 1px 4px rgba(0,0,0,.4)",
            lineHeight: 0,
          }}
        >
          <Tablet tablet={tablet} height={60} label={false} />
        </Box>
      ))}
      <Box
        sx={{
          position: "absolute",
          left: "50%",
          top: 78,
          transform: "translateX(-50%)",
          bgcolor: "#fff",
          p: "3px",
          borderRadius: "3px",
          boxShadow: "0 2px 6px rgba(0,0,0,.5)",
          lineHeight: 0,
        }}
      >
        <Tablet tablet="union" height={44} label={false} />
      </Box>
    </Box>
  );
}

/** A tile's drawing, and the colour schemes it is drawn in. */
export interface TileArtwork {
  /** The image files' prefix, and the key in `images.ts`. */
  name: string;
  Art: ComponentType;
  /** `light` alone for a drawing on a transparent ground. */
  schemes: readonly ("light" | "dark")[];
  /**
   * The lossy WebP's quality, 82 unless given: lower where the drawing is
   * busy enough to hide the loss (the tablets' small squares).
   */
  quality?: number;
}

/** Every tile's drawing, in the hub's order. */
export const TILE_ARTWORK: readonly TileArtwork[] = [
  { name: "oration", Art: OrationArt, schemes: ["light", "dark"] },
  { name: "keys", Art: KeysArt, schemes: ["light", "dark"] },
  { name: "learn", Art: LearnArt, schemes: ["light", "dark"] },
  { name: "dictionary", Art: DictionaryArt, schemes: ["light", "dark"] },
  { name: "translator", Art: TranslatorArt, schemes: ["light", "dark"] },
  { name: "tablets", Art: TabletsArt, schemes: ["light"], quality: 70 },
];

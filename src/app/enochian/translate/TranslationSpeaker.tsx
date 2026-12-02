"use client";

import StopIcon from "@mui/icons-material/Stop";
import VolumeUp from "@mui/icons-material/VolumeUp";
import { Button, IconButton, Menu, MenuItem } from "@mui/material";
import * as React from "react";
import { useSession } from "@/auth/client";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { CHAT_USER, READING_CLIENT } from "@/limits/policies";
import { isTurn, playBlob, stop, unlock, whenDone } from "../dictionary/player";
import { clipFailure } from "../dictionary/Speaker";
import { STYLE_WORDS } from "../dictionary/styleWords";
import { pronounce } from "../pronunciation/pronounce";
import type { StyleId } from "../pronunciation/rules";
import { clipKey, clipPath } from "../pronunciation/voice/key";
import { VOICES, type Voice } from "../pronunciation/voice/voices";
import { clock, LABELS } from "./labels";
import type { Language } from "./lookup";
import {
  MAX_WORDS,
  SPEAK_PATH,
  type SpeakBody,
  type SpeakRefusal,
  UNITS_HEADER,
} from "./speak/run";
import type { Spoken } from "./spoken";

/**
 * The translator's speaker (plan 116, §7): a button that voices a
 * result's Enochian in one render, and beside it the style it is read
 * in, a menu of the four. A single dictionary word plays the say route's
 * stored clip, free (§4). It plays on the dictionary's shared player and
 * says what it is and what a press uses, before and after (I4).
 */

const L = LABELS.speak;
const STYLE_IDS = Object.keys(STYLE_WORDS) as StyleId[];

/** Why a press didn't play: the say route's status, or the route's refusal. */
type Failure = { say: number } | SpeakRefusal | { state: "error" };

type State =
  /** `used`: the units the last press used, once it played. */
  | { kind: "idle"; used?: number }
  | { kind: "voicing" }
  | { kind: "playing"; units: number; style: StyleId }
  | { kind: "failed"; failure: Failure; at: number };

/** A sound, and the units it used (none for a copy or the say route). */
interface Sound {
  blob: Blob;
  units: number;
}

/** How many sounds the page keeps (§6). */
const COPIES = 10;
/** The page's copies, by voice, style and text: the last `COPIES`. */
const copies = new Map<string, Sound>();
/** Renders under way, so a second press joins one rather than paying twice. */
const pending = new Map<string, Promise<Sound>>();

/** Forgets the page's copies (for tests). */
export function forgetCopies() {
  copies.clear();
  pending.clear();
}

function keep(key: string, sound: Sound) {
  copies.delete(key);
  copies.set(key, sound);
  if (copies.size > COPIES) copies.delete(copies.keys().next().value ?? "");
}

const isFailure = (error: unknown): error is Failure =>
  typeof error === "object" &&
  error !== null &&
  ("say" in error || "state" in error);

/** Fetches a run's sound: the say route's clip for its key, or one render. */
async function fetchSound(
  voice: Voice,
  style: StyleId,
  spoken: Spoken,
): Promise<Sound> {
  const reading = spoken.key && pronounce(spoken.key, style);
  if (spoken.key && reading && globalThis.crypto?.subtle) {
    const key = await clipKey(voice, reading.ipa);
    const response = await fetch(clipPath(voice, style, spoken.key, key), {
      referrerPolicy: "origin",
    }).catch(() => undefined);
    if (!response?.ok) throw { say: response?.status ?? 0 };
    return { blob: await response.blob(), units: 0 };
  }
  const body: SpeakBody = { voice: voice.id, style, text: spoken.text };
  const response = await fetch(SPEAK_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok)
    throw await response.json().catch(() => ({ state: "error" }));
  const units = Number(response.headers.get(UNITS_HEADER));
  return {
    blob: await response.blob(),
    units: Number.isFinite(units) && units > 0 ? units : spoken.units,
  };
}

/** The sound for a press: the page's copy, a render under way, or a new one. */
function soundFor(voice: Voice, style: StyleId, spoken: Spoken) {
  const key = `${voice.id}|${style}|${spoken.text}`;
  const copy = copies.get(key);
  if (copy) return { units: 0, blob: copy.blob };
  let request = pending.get(key);
  if (!request) {
    request = fetchSound(voice, style, spoken)
      .then((sound) => {
        keep(key, sound);
        return sound;
      })
      .catch((error: unknown) => {
        throw isFailure(error) ? error : { state: "error" };
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return request;
}

export const SPEAKER_STYLES = {
  "& .tts-controls": { display: "inline-flex", alignItems: "center", gap: 0.5 },
  "& .tts-speaker": { minBlockSize: 24, minInlineSize: 24 },
  "& .tts-style": {
    minBlockSize: 24,
    minWidth: 0,
    paddingBlock: 0,
    paddingInline: "6px",
    textTransform: "none",
    fontSize: 13,
  },
  "@media (pointer: coarse)": {
    "& .tts-speaker, & .tts-style": { minBlockSize: 44, minInlineSize: 44 },
  },
  "& .tts-line": {
    flexBasis: "100%",
    margin: "2px 0 0",
    fontSize: 13,
    color: "text.secondary",
  },
} as const;

const MENU_ITEM = {
  flexDirection: "column",
  alignItems: "flex-start",
  whiteSpace: "normal",
  minBlockSize: 24,
  "@media (pointer: coarse)": { minBlockSize: 44 },
  "& .tts-label": { fontSize: 13, color: "text.secondary" },
} as const;

interface Props {
  spoken: Spoken;
  /** The result's language: names the button ("Hear your Enochian"). */
  language: Language;
  /** Held by the page, for both sections. */
  style: StyleId;
  onStyle: (style: StyleId) => void;
}

/**
 * The speaker's two controls and its line, as two children of the
 * heading's row, which places them. Keyed by the run: a new text stops
 * what plays and starts again.
 */
export default function TranslationSpeaker(props: Props) {
  return <Speaker key={props.spoken.text} {...props} />;
}

function Speaker({ spoken, language, style, onStyle }: Props) {
  const { t } = useUiLanguage();
  const session = useSession();
  // Unknown until the session settles: the cost is shown once it is.
  const signedIn = session.isPending ? undefined : Boolean(session.data);
  const voice = VOICES[0];
  const [state, setState] = React.useState<State>({ kind: "idle" });
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const menuId = React.useId();
  /** This speaker's latest press. */
  const own = React.useRef(0);
  // Unmounted (a new text or direction, or leaving): its sound stops.
  React.useEffect(
    () => () => {
      if (own.current && isTurn(own.current)) stop();
    },
    [],
  );

  const play = async (chosen: StyleId) => {
    const mine = unlock();
    own.current = mine;
    const found = soundFor(voice, chosen, spoken);
    let sound: Sound;
    if (found instanceof Promise) {
      setState({ kind: "voicing" });
      try {
        sound = await found;
      } catch (error) {
        if (isTurn(mine))
          setState({ kind: "failed", failure: error as Failure, at: mine });
        return;
      }
    } else sound = found;
    // Stopped, or another press took the player: kept, not played.
    if (!isTurn(mine)) {
      if (own.current === mine) setState({ kind: "idle", used: sound.units });
      return;
    }
    try {
      await playBlob(sound.blob);
    } catch {
      setState({ kind: "failed", failure: { state: "error" }, at: mine });
      return;
    }
    setState({ kind: "playing", units: sound.units, style: chosen });
    // Ended, stopped, or taken by another speaker; not by this one's next
    // press, which says its own state.
    whenDone(() => {
      if (own.current === mine) setState({ kind: "idle", used: sound.units });
    });
  };

  const busy = state.kind === "voicing" || state.kind === "playing";
  const press = () => {
    if (!busy) return play(style);
    stop();
    setState({
      kind: "idle",
      ...(state.kind === "playing" ? { used: state.units } : {}),
    });
  };
  const choose = (chosen: StyleId) => {
    setAnchor(null);
    onStyle(chosen);
    play(chosen);
  };

  const uses = spoken.key
    ? L.free
    : signedIn === undefined
      ? undefined
      : L.before(
          LABELS.reading.uses(
            spoken.units,
            signedIn,
            CHAT_USER.limit,
            READING_CLIENT.limit,
          ),
        );
  const line =
    state.kind === "voicing"
      ? L.voicing(spoken.words)
      : state.kind === "playing"
        ? L.playing(voice.name, t(STYLE_WORDS[state.style].label))
        : state.kind === "idle" && state.used !== undefined
          ? signedIn !== undefined &&
            LABELS.reading.used(state.used, signedIn, CHAT_USER.limit)
          : state.kind === "idle" && uses;
  const name = t(STYLE_WORDS[style].chip);
  return (
    <>
      <span className="tts-controls">
        <IconButton
          className="tts-speaker"
          size="small"
          color={busy ? "primary" : "default"}
          aria-label={busy ? L.stop : L.hear[language]}
          aria-busy={state.kind === "voicing"}
          onClick={press}
        >
          {busy ? <StopIcon /> : <VolumeUp />}
        </IconButton>
        <Button
          className="tts-style"
          size="small"
          aria-label={L.style(name)}
          aria-haspopup="menu"
          aria-expanded={Boolean(anchor)}
          aria-controls={anchor ? menuId : undefined}
          onClick={(event) => setAnchor(event.currentTarget)}
        >
          {name}
          <span aria-hidden>&nbsp;▾</span>
        </Button>
        <Menu
          id={menuId}
          anchorEl={anchor}
          open={Boolean(anchor)}
          onClose={() => setAnchor(null)}
          slotProps={{ list: { "aria-label": L.styles } }}
        >
          {STYLE_IDS.map((id) => (
            <MenuItem
              key={id}
              selected={id === style}
              sx={MENU_ITEM}
              onClick={() => choose(id)}
            >
              <span>{t(STYLE_WORDS[id].chip)}</span>
              <span className="tts-label">{t(STYLE_WORDS[id].label)}</span>
            </MenuItem>
          ))}
        </Menu>
      </span>
      <p className="tts-line">
        {line || null}
        {state.kind === "idle" &&
          spoken.cut &&
          `${line ? " " : ""}${L.cut(MAX_WORDS)}`}
        <span role="status">
          {/* A new node for each failure, so a repeated one is read again. */}
          <span key={state.kind === "failed" ? state.at : 0}>
            {state.kind === "failed" && failureText(state.failure, t)}
          </span>
        </span>
      </p>
    </>
  );
}

/** A failure in plain words (§7), the reset time in the reader's clock. */
function failureText(
  failure: Failure,
  t: ReturnType<typeof useUiLanguage>["t"],
): string {
  if ("say" in failure) return clipFailure(failure.say, t);
  const R = LABELS.reading.refusal;
  switch (failure.state) {
    case "off":
      return L.refusal.off;
    case "ceiling":
      return L.refusal.ceiling(clock(failure.resetAt));
    case "allowance": {
      const time = clock(failure.resetAt);
      const { units, left, limit } = failure;
      if (failure.scope === "user")
        return R.user(units, left, limit, time, L.what);
      if (failure.scope === "client")
        return R.client(units, left, limit, time, L.what);
      return R.anonymous(units, left, time, L.what);
    }
    case "unavailable":
      return L.refusal.unavailable;
    default:
      return L.refusal.other;
  }
}

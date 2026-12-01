"use client";

import { VolumeUp } from "@mui/icons-material";
import { Chip, CircularProgress, IconButton } from "@mui/material";
import * as React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { Reading } from "../pronunciation/pronounce";
import { clipKey, clipPath } from "../pronunciation/voice/key";
import { VOICES, type Voice } from "../pronunciation/voice/voices";

/** The one player every speaker shares, so a new word stops the last. */
let player: HTMLAudioElement | undefined;
/** The clip it holds, released when the next one replaces it. */
let held: string | undefined;
/** The latest tap: an earlier one whose clip arrives late is dropped. */
let turn = 0;

/** A failure: the route's status (0 for anything else), and its tap. */
type State = "idle" | "loading" | "playing" | { failed: number; at: number };

/**
 * A speaker beside a reading (plan 113, D5): the reading's IPA in a
 * synthetic voice, rendered on first play and stored (the say route). It
 * fetches the clip, to read a refusal, rather than pointing the player at
 * the URL. Absent without Web Crypto (an insecure context), which the key
 * needs.
 */
export default function Speaker({
  word,
  reading,
  voice,
  onVoice,
}: {
  word: string;
  reading: Reading;
  /** Held by the entry, so a new style keeps the reader's choice. */
  voice: Voice;
  onVoice: (voice: Voice) => void;
}) {
  const { t } = useUiLanguage();
  const [state, setState] = React.useState<State>("idle");
  /** This speaker's latest turn. */
  const own = React.useRef(0);
  const [able, setAble] = React.useState(false);
  React.useEffect(() => {
    setAble(Boolean(globalThis.crypto?.subtle));
    // Closed or replaced (a new style): its clip must not start or go on.
    return () => {
      if (own.current && own.current === turn) {
        turn++;
        player?.pause();
      }
    };
  }, []);
  if (!able) return null;

  const play = async () => {
    const mine = ++turn;
    own.current = mine;
    // Another speaker took the player: idle, unless this one tapped again.
    const stale = () => {
      if (mine === turn) return false;
      if (own.current === mine) setState("idle");
      return true;
    };
    const audio = (player ??= new Audio());
    // In the tap itself, so iOS lets this player sound later.
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    audio.play().catch(() => {});
    setState("loading");
    try {
      const key = await clipKey(voice, reading.ipa);
      const response = await fetch(clipPath(voice, reading.style, word, key), {
        referrerPolicy: "origin",
      });
      if (!response.ok) throw response.status;
      const blob = await response.blob();
      if (stale()) return;
      const url = URL.createObjectURL(blob);
      if (held) URL.revokeObjectURL(held);
      held = audio.src = url;
      await audio.play();
      setState("playing");
      const done = new AbortController();
      for (const type of ["ended", "pause", "emptied"])
        audio.addEventListener(
          type,
          () => {
            done.abort();
            setState("idle");
          },
          { signal: done.signal },
        );
    } catch (error) {
      if (!stale())
        setState({ failed: typeof error === "number" ? error : 0, at: mine });
    }
  };

  const failed = typeof state === "object" ? state.failed : undefined;
  const failure =
    failed === 429
      ? t(/*i18n*/ "Too many new clips today. Try again after midnight UTC.")
      : failed === 404
        ? t(/*i18n*/ "This page is out of date. Reload it to hear the word.")
        : failed === 403
          ? // Safari before 16.4 can't show it is this site asking.
            t(
              /*i18n*/ "This browser can play only words someone has already heard. A newer browser can hear this one.",
            )
          : failed !== undefined
            ? t(/*i18n*/ "The word could not be played. Try again later.")
            : "";
  return (
    <>
      <IconButton
        className="say-speaker"
        color={state === "playing" ? "primary" : "default"}
        aria-label={t(/*i18n*/ "Hear this reading")}
        aria-busy={state === "loading"}
        onClick={play}
      >
        {state === "loading" ? <CircularProgress size={20} /> : <VolumeUp />}
      </IconButton>
      <div className="say-voice">
        {t(/*i18n*/ "A synthetic voice, {voice}, reading the IPA", {
          voice: voice.name,
        })}
        {VOICES.length > 1 && (
          <span role="group" aria-label={t(/*i18n*/ "Voice")}>
            {VOICES.map((one) => (
              <Chip
                key={one.id}
                label={one.name}
                size="small"
                variant={one === voice ? "filled" : "outlined"}
                aria-pressed={one === voice}
                onClick={() => onVoice(one)}
              />
            ))}
          </span>
        )}
        <span role="status">
          {/* A new node for each failure, so a repeated one is read again. */}
          <span key={typeof state === "object" ? state.at : 0}>{failure}</span>
        </span>
      </div>
    </>
  );
}

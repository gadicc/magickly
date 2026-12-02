"use client";

import { VolumeUp } from "@mui/icons-material";
import { Chip, CircularProgress, IconButton } from "@mui/material";
import * as React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { Reading } from "../pronunciation/pronounce";
import { clipKey, clipPath } from "../pronunciation/voice/key";
import { VOICES, type Voice } from "../pronunciation/voice/voices";
import { isTurn, playBlob, stop, unlock, whenDone } from "./player";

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
      if (own.current && isTurn(own.current)) stop();
    };
  }, []);
  if (!able) return null;

  const play = async () => {
    // In the tap itself, so iOS lets the player sound later.
    const mine = unlock();
    own.current = mine;
    // Another speaker took the player: idle, unless this one tapped again.
    const stale = () => {
      if (isTurn(mine)) return false;
      if (own.current === mine) setState("idle");
      return true;
    };
    setState("loading");
    try {
      const key = await clipKey(voice, reading.ipa);
      const response = await fetch(clipPath(voice, reading.style, word, key), {
        referrerPolicy: "origin",
      });
      if (!response.ok) throw response.status;
      const blob = await response.blob();
      if (stale()) return;
      await playBlob(blob);
      setState("playing");
      whenDone(() => setState("idle"));
    } catch (error) {
      if (!stale())
        setState({ failed: typeof error === "number" ? error : 0, at: mine });
    }
  };

  const failure = typeof state === "object" ? clipFailure(state.failed, t) : "";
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

/**
 * The say route's refusal in plain words, by its status (0 for anything
 * else): the dictionary's speaker's, and the translator's for a single
 * dictionary word (plan 116, §4).
 */
export function clipFailure(
  failed: number,
  t: ReturnType<typeof useUiLanguage>["t"],
): string {
  return failed === 429
    ? t(/*i18n*/ "Too many new clips today. Try again after midnight UTC.")
    : failed === 404
      ? t(/*i18n*/ "This page is out of date. Reload it to hear the word.")
      : failed === 403
        ? // Safari before 16.4 can't show it is this site asking.
          t(
            /*i18n*/ "This browser can play only words someone has already heard. A newer browser can hear this one.",
          )
        : t(/*i18n*/ "The word could not be played. Try again later.");
}

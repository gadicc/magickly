"use client";

import * as React from "react";
import type { useUiLanguage } from "@/i18n/LocaleProvider";
import type { Reading } from "../pronunciation/pronounce";
import { clipKey, clipPath } from "../pronunciation/voice/key";
import type { Voice } from "../pronunciation/voice/voices";
import { isTurn, playBlob, stop, unlock, whenDone, whenTaken } from "./player";

/** A failure: the route's status (0 for anything else), and its tap. */
export type ClipState =
  | "idle"
  | "loading"
  | "playing"
  | { failed: number; at: number };

/**
 * A dictionary word's stored clip from the say route (plan 113, D2), in
 * `reading`'s style. It fetches rather than pointing the player at the
 * URL, to read a refusal: a failure throws the route's status, or 0.
 */
async function fetchClip(voice: Voice, reading: Reading, word: string) {
  const key = await clipKey(voice, reading.ipa);
  const response = await fetch(clipPath(voice, reading.style, word, key), {
    referrerPolicy: "origin",
  });
  if (!response.ok) throw response.status;
  return response.blob();
}

/**
 * Whether a clip can be asked for: Web Crypto, which its key needs, is
 * missing in an insecure context. False on the server and before hydration.
 */
export function useCanHear() {
  const [able, setAble] = React.useState(false);
  React.useEffect(() => setAble(Boolean(globalThis.crypto?.subtle)), []);
  return able;
}

/**
 * One speaker's press on the shared player (plan 113, D5): the dictionary's
 * speaker and the Keys' (plan 115). `play` unlocks the player in the tap,
 * fetches `word`'s clip and plays it, unless another press has taken the
 * player since; `halt` stops it. `able` is `useCanHear`'s. Unmounted (a
 * new style), a speaker's clip stops or never starts.
 */
export function useClip() {
  const [state, setState] = React.useState<ClipState>("idle");
  /** This speaker's latest turn. */
  const own = React.useRef(0);
  const able = useCanHear();
  React.useEffect(() => {
    return () => {
      if (own.current && isTurn(own.current)) stop();
    };
  }, []);

  const play = async (voice: Voice, reading: Reading, word: string) => {
    // In the tap itself, so iOS lets the player sound later.
    const mine = unlock();
    own.current = mine;
    // When another press takes the player, this one shows it is over, so
    // its button never offers to stop someone else's sound.
    whenTaken(mine, () => {
      if (own.current === mine) setState("idle");
    });
    // Another speaker took the player: idle, unless this one tapped again.
    const stale = () => {
      if (isTurn(mine)) return false;
      if (own.current === mine) setState("idle");
      return true;
    };
    setState("loading");
    try {
      const blob = await fetchClip(voice, reading, word);
      if (stale()) return;
      await playBlob(blob);
      setState("playing");
      whenDone(() => {
        if (own.current === mine) setState("idle");
      });
    } catch (error) {
      if (!stale())
        setState({ failed: typeof error === "number" ? error : 0, at: mine });
    }
  };

  // Stops only its own sound: the player may be another speaker's now.
  const halt = () => {
    if (isTurn(own.current)) stop();
    setState("idle");
  };

  return { able, state, play, halt };
}

/**
 * The say route's refusal in plain words, by its status (0 for anything
 * else): the dictionary's speaker's, the Keys', and the translator's for
 * a single dictionary word (plan 116, §4).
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

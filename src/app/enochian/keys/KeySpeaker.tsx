"use client";

import StopIcon from "@mui/icons-material/Stop";
import VolumeUp from "@mui/icons-material/VolumeUp";
import { CircularProgress, IconButton } from "@mui/material";
import * as React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { clipFailure, useCanHear, useClip } from "../dictionary/useClip";
import { pronounce } from "../pronunciation/pronounce";
import type { StyleId } from "../pronunciation/rules";
import { VOICES } from "../pronunciation/voice/voices";

/**
 * What a Key's page loads on the first choice of a pronunciation
 * (plan 115, D4): `pronounce` for the respellings, and the speakers
 * beside them in Both.
 */
export { pronounce };

/** A speaker's refusal, for the page's one status line: its status and tap. */
export interface KeyClipFailure {
  failed: number;
  at: number;
}

/**
 * A speaker after a word's respelling in the Both view's "Said" column:
 * the word's stored clip in the style chosen, from the say route, free
 * as the dictionary's, in the first voice. Only for a word that is its own
 * headword with a reading in the style, so what is heard is what the
 * respelling says. A press while it plays, or is on its way, stops it.
 * Absent without Web Crypto.
 */
export default function KeySpeaker({
  word,
  label,
  style,
  onFailed,
}: {
  /** The dictionary headword: the Keys' spelling (`lookupOf`). */
  word: string;
  /** The word as the row shows it, for the button's name. */
  label: string;
  style: StyleId;
  /** A refusal, or `undefined` on a new press, for the page's status line. */
  onFailed: (failure: KeyClipFailure | undefined) => void;
}) {
  const { t } = useUiLanguage();
  const { able, state, play, halt } = useClip();
  React.useEffect(() => {
    if (typeof state === "object") onFailed(state);
  }, [state, onFailed]);
  if (!able) return null;

  const busy = state === "loading" || state === "playing";
  const hear = () => {
    onFailed(undefined);
    const reading = pronounce(word, style);
    if (reading) play(VOICES[0], reading, word);
  };
  return (
    <IconButton
      className="key-speaker"
      size="small"
      color={state === "playing" ? "primary" : "default"}
      aria-label={
        busy ? t(/*i18n*/ "Stop") : t(/*i18n*/ "Hear {word}", { word: label })
      }
      aria-busy={state === "loading"}
      onClick={busy ? halt : hear}
    >
      {state === "loading" ? (
        <CircularProgress size={20} />
      ) : state === "playing" ? (
        <StopIcon fontSize="small" />
      ) : (
        <VolumeUp fontSize="small" />
      )}
    </IconButton>
  );
}

/**
 * Beside the pronunciation control while the speakers show: what they
 * play (plan 113, I4), and the page's one status line for a refusal.
 */
export function SpeakerNote({ failure }: { failure?: KeyClipFailure }) {
  const { t } = useUiLanguage();
  const able = useCanHear();
  if (!able) return null;
  return (
    <p className="key-say-note">
      {t(
        /*i18n*/ "The speakers play a synthetic voice, {voice}, reading the words in this style.",
        { voice: VOICES[0].name },
      )}{" "}
      <span role="status">
        {/* A new node for each failure, so a repeated one is read again. */}
        <span key={failure?.at ?? 0}>
          {failure ? clipFailure(failure.failed, t) : ""}
        </span>
      </span>
    </p>
  );
}

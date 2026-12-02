"use client";

import { VolumeUp } from "@mui/icons-material";
import { Chip, CircularProgress, IconButton } from "@mui/material";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { Reading } from "../pronunciation/pronounce";
import { VOICES, type Voice } from "../pronunciation/voice/voices";
import { clipFailure, useClip } from "./useClip";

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
  const { able, state, play } = useClip();
  if (!able) return null;

  const failure = typeof state === "object" ? clipFailure(state.failed, t) : "";
  return (
    <>
      <IconButton
        className="say-speaker"
        color={state === "playing" ? "primary" : "default"}
        aria-label={t(/*i18n*/ "Hear this reading")}
        aria-busy={state === "loading"}
        onClick={() => play(voice, reading, word)}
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

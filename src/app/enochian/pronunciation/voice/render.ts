import "server-only";
import { type Voice, voiceInput } from "./voices";

/**
 * Renders a reading's IPA in a voice (plan 113, D1), once, with no retry:
 * a call that fails may still have cost, and its reservation stays. Each
 * provider's environment is read here, on the path that renders.
 */
export function renderClip(
  voice: Voice,
  ipa: string,
  signal: AbortSignal,
): Promise<Uint8Array> {
  return renderInput(voice, voiceInput(ipa), signal);
}

/**
 * Renders what a voice is sent, as `voiceInput` makes it or the
 * translator's speaker joins it (`phrase.ts`), once, with no retry.
 */
export async function renderInput(
  voice: Voice,
  text: string,
  signal: AbortSignal,
): Promise<Uint8Array> {
  if (voice.provider === "azure") return azure(voice, text, signal);
  const { gateway, generateSpeech } = await import("ai");
  const { audio } = await generateSpeech({
    model: gateway.speech(voice.model),
    text,
    voice: voice.voice,
    outputFormat: voice.format,
    maxRetries: 0,
    abortSignal: signal,
  });
  return audio.uint8Array;
}

/** Azure Speech by its REST API (the Gateway has no Azure neural voices). */
async function azure(voice: Voice, text: string, signal: AbortSignal) {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION ?? "";
  if (!key || !/^[a-z0-9]+$/.test(region))
    throw new Error("Azure Speech is not configured");
  const response = await fetch(
    `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
    {
      method: "POST",
      signal,
      headers: {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": voice.format,
        "User-Agent": "magickli",
      },
      body: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US"><voice name="${voice.voice}">${text}</voice></speak>`,
    },
  );
  if (!response.ok) throw new Error(`Azure Speech answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** The fewest bytes a word's clip can be: about a fifth of a second at 48 kbps. */
const FLOOR = 1024;
/** The most: a long word is a second or two, about 16 KB at 64 kbps. */
const CEILING = 256 * 1024;

/**
 * Whether a render looks like a clip worth keeping for a year: an MP3
 * (an ID3 tag or a frame's sync bits) within the floor and the ceiling.
 */
export function playable(bytes: Uint8Array): boolean {
  if (bytes.byteLength < FLOOR || bytes.byteLength > CEILING) return false;
  return startsLikeMp3(bytes);
}

/** Whether bytes start as an MP3 does: an ID3 tag or a frame's sync bits. */
export function startsLikeMp3(bytes: Uint8Array): boolean {
  const id3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
  return id3 || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
}

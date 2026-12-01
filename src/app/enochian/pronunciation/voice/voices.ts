/**
 * The synthetic voices that read the engine's IPA aloud (plan 113, D1).
 * A voice is data: everything it is sent besides the IPA is here, and
 * all of it but the name is in a clip's key (`key.ts`), so changing any
 * of it re-keys that voice's clips. Client-safe: no secrets.
 */
export interface Voice {
  /** In the clip's URL and its storage key. */
  readonly id: string;
  /** The name the reader is told (I4). */
  readonly name: string;
  readonly provider: "elevenlabs" | "azure";
  /** The provider's id for the voice. */
  readonly voice: string;
  readonly model: string;
  /**
   * Settings beyond the voice's own defaults, none until there is a
   * verified way to send one: the Gateway ignores
   * `providerOptions.elevenlabs` (measured 1 December 2026), and a
   * setting in the key that is never sent would re-key nothing real.
   */
  readonly settings: Readonly<Record<string, never>>;
  readonly format: string;
  /** The version of `voiceInput` the voice is sent; raised when it changes. */
  readonly adapter: number;
}

/**
 * Only live voices. Azure's Andrew (`en-US-AndrewNeural`, format
 * `audio-24khz-48kbitrate-mono-mp3`; `render.ts` has his provider) is
 * added here once the owner puts `AZURE_SPEECH_KEY` and
 * `AZURE_SPEECH_REGION` in the deployment's environment.
 */
export const VOICES: readonly Voice[] = [
  {
    id: "george",
    name: "George",
    provider: "elevenlabs",
    voice: "JBFqnCBsd6RMkjVDRZzb",
    model: "elevenlabs/eleven-flash-v2",
    settings: {},
    // 64 kbps; passed to `generateSpeech` itself (verified with ffprobe).
    format: "mp3_44100_64",
    adapter: 1,
  },
];

/**
 * The phoneme tag's text, read only by a voice that ignores the tag.
 * Fixed, not the word: different words share an IPA string, and the key
 * covers what is sent only if the IPA alone decides it (I3).
 */
const FALLBACK = "x";

/**
 * What a voice is sent for an IPA reading (adapter version 1): the
 * phoneme tag, with the script `ɡ` the voices need for `g` and Dee's
 * syllable points dropped.
 */
export function voiceInput(ipa: string): string {
  const ph = ipa.replaceAll("g", "ɡ").replaceAll(".", "");
  return `<phoneme alphabet="ipa" ph="${ph}">${FALLBACK}</phoneme>`;
}

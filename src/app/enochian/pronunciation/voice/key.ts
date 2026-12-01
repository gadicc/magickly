import type { StyleId } from "../rules";
import type { Voice } from "./voices";

/** JSON with every object's keys sorted, so equal fields give equal bytes. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

/** What a clip's key hashes: the IPA and the voice, all of it but its name (I3). */
export function keyText(voice: Voice, ipa: string): string {
  const { name: _, ...sent } = voice;
  return canonical({ ipa, ...sent });
}

/**
 * A clip's key: SHA-256 of `keyText`, in hex. Web Crypto, so the page
 * and the server compute it alike (a page needs a secure context).
 */
export async function clipKey(voice: Voice, ipa: string): Promise<string> {
  const bytes = new TextEncoder().encode(keyText(voice, ipa));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The clip's URL (`app/api/enochian/say/…/route.ts`). */
export const clipPath = (
  voice: Voice,
  style: StyleId,
  word: string,
  key: string,
) =>
  `/api/enochian/say/${voice.id}/${style}/${encodeURIComponent(word)}/${key}`;

import dictionary from "magick-data/enochian/dictionary";
import { after } from "next/server";
import { pronounce } from "@/app/enochian/pronunciation/pronounce";
import { STYLES } from "@/app/enochian/pronunciation/rules";
import { clipKey } from "@/app/enochian/pronunciation/voice/key";
import {
  playable,
  renderClip,
} from "@/app/enochian/pronunciation/voice/render";
import {
  type ClipStorage,
  clipStorage,
} from "@/app/enochian/pronunciation/voice/storage";
import { VOICES } from "@/app/enochian/pronunciation/voice/voices";
import { isSameOrigin } from "@/lib/sameOrigin";
import {
  clientBucket,
  poolBucket,
  refusalHeaders,
  reserveTogether,
  usageDay,
} from "@/limits/counters";
import { SAY_CLIENT, SAY_POOL } from "@/limits/policies";
import { requestClientSubject } from "@/limits/request";

/**
 * A storage read (10 s, its retries included), a render (20 s) and the
 * store after the answer (10 s, which `after` runs inside the same limit)
 * come to 40 s, leaving 5 s for the reservation and the engine.
 */
export const maxDuration = 45;

const failed = (status: number, headers: HeadersInit = {}) =>
  new Response(null, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });

const clip = (body: BodyInit, byteSize?: number) =>
  new Response(body, {
    headers: {
      // Vercel's CDN keeps a function's answer only for its `s-maxage`
      // (see `kabbalah/angel/[slug]/[file]/route.ts`); a deploy empties it.
      "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
      "Content-Type": "audio/mpeg",
      "X-Content-Type-Options": "nosniff",
      ...(byteSize ? { "Content-Length": String(byteSize) } : {}),
    },
  });

/**
 * A dictionary word's reading in a synthetic voice (plan 113, D2): the
 * stored clip if there is one, otherwise, for the site's own pages, a
 * render counted against the day's limits, stored under the key the
 * server computes. Next answers HEAD with this too. Only a clip is
 * cacheable; every other answer is `no-store`.
 */
export async function GET(
  request: Request,
  {
    params,
  }: {
    params: Promise<{
      voice: string;
      style: string;
      word: string;
      key: string;
    }>;
  },
) {
  const { word, key, ...asked } = await params;
  // 1. The shape (I1), before any storage or database call.
  const voice = VOICES.find((one) => one.id === asked.voice);
  const style = STYLES.find((one) => one === asked.style);
  if (
    !voice ||
    !style ||
    !Object.hasOwn(dictionary, word) ||
    !/^[0-9a-f]{64}$/.test(key)
  )
    return failed(404);
  // 2. Stored: only server-rendered readings are, so serve it by its key
  // alone, even to a page running older rules than the server.
  let storage: ClipStorage;
  try {
    storage = clipStorage();
    const stored = await storage.get(voice.id, key);
    if (stored) return clip(stored.body, stored.byteSize);
  } catch (error) {
    console.error("say: storage read failed", error);
    return failed(503);
  }
  // 3. Not stored: a render, for the site's own pages only.
  if (!isSameOrigin(request)) return failed(403);
  const now = new Date();
  try {
    const reading = pronounce(word, style);
    if (!reading || (await clipKey(voice, reading.ipa)) !== key)
      return failed(404);
    const { db } = await import("@/db/neon");
    const reserved = await reserveTogether(
      db,
      [
        clientBucket(
          SAY_CLIENT,
          requestClientSubject(request, SAY_CLIENT, now),
        ),
        poolBucket(SAY_POOL),
      ],
      1,
      now,
    );
    if (!reserved.ok) return failed(429, refusalHeaders(usageDay(now).resetAt));
    // Not the request's signal: a render is billed whether or not the
    // reader waits for it, so it finishes and is stored for the next one.
    const bytes = await renderClip(
      voice,
      reading.ipa,
      AbortSignal.timeout(20_000),
    );
    if (!playable(bytes)) throw new Error("say: the render is not a clip");
    after(() =>
      storage.put(voice.id, key, bytes).catch((error) => {
        console.error("say: storage write failed", error);
      }),
    );
    return clip(new Uint8Array(bytes), bytes.byteLength);
  } catch (error) {
    console.error("say: no clip", error);
    return failed(503);
  }
}

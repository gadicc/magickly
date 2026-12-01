import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pronounce } from "@/app/enochian/pronunciation/pronounce";
import { clipKey } from "@/app/enochian/pronunciation/voice/key";
import { VOICES } from "@/app/enochian/pronunciation/voice/voices";
import { chatDailyUsage } from "@/db/schema/chatUsage";

vi.mock("server-only", () => ({}));
vi.mock("@/db/neon", () => ({
  get db() {
    return harness.db;
  },
}));
vi.mock("@/limits/request", () => ({
  requestClientSubject: () => "say-client:test",
}));
const stored: Promise<unknown>[] = [];
vi.mock("next/server", () => ({
  after: (work: () => Promise<unknown>) => stored.push(work()),
}));
const storage = { get: vi.fn(), put: vi.fn() };
const clipStorage = vi.fn(() => storage);
vi.mock("@/app/enochian/pronunciation/voice/storage", () => ({ clipStorage }));
const renderClip = vi.fn();
vi.mock("@/app/enochian/pronunciation/voice/render", async (actual) => ({
  ...(await actual<object>()),
  renderClip,
}));

const harness = await createMemoryPgliteHarness({ schema: { chatDailyUsage } });
afterAll(() => harness.client.close());
const counters = async () =>
  Object.fromEntries(
    (await harness.db.select().from(chatDailyUsage)).map((row) => [
      row.subject,
      row.submissions,
    ]),
  );
const { GET } = await import("./route");

const [george] = VOICES;
const ipa = pronounce("TELOCH", "dee-modern")?.ipa ?? "";
const key = await clipKey(george, ipa);
const mp3 = new Uint8Array(2048).fill(0xff, 0, 1).fill(0xfb, 1, 2);
const IMMUTABLE = "public, max-age=31536000, s-maxage=31536000, immutable";

const get = (
  path: Partial<Record<string, string>> = {},
  site = "same-origin",
) => {
  const params = {
    voice: "george",
    style: "dee-modern",
    word: "TELOCH",
    key,
    ...path,
  };
  return GET(
    new Request(
      `https://magick.ly/api/enochian/say/${Object.values(params).join("/")}`,
      {
        headers: { "sec-fetch-site": site },
      },
    ),
    { params: Promise.resolve(params) },
  );
};

beforeEach(async () => {
  vi.clearAllMocks();
  storage.get.mockResolvedValue(null);
  storage.put.mockResolvedValue(undefined);
  renderClip.mockResolvedValue(mp3);
  await harness.db.delete(chatDailyUsage);
});

describe("/api/enochian/say (plan 113, D2)", () => {
  it("answers a bad shape 404 before any storage or database call", async () => {
    for (const path of [
      { voice: "andrew" },
      { style: "gd-other" },
      { word: "HELLO" },
      { word: "__proto__" },
      { key: key.toUpperCase() },
    ]) {
      const response = await get(path);
      expect(response.status, JSON.stringify(path)).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(clipStorage).not.toHaveBeenCalled();
    expect(await counters()).toEqual({});
  });

  it("serves a stored clip to anyone, immutable and uncounted", async () => {
    storage.get.mockResolvedValue({ body: mp3, byteSize: mp3.byteLength });
    const response = await get({ key: "0".repeat(64) }, "cross-site");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(IMMUTABLE);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(storage.get).toHaveBeenCalledWith("george", "0".repeat(64));
    expect(renderClip).not.toHaveBeenCalled();
    expect(await counters()).toEqual({});
  });

  it("refuses a render from another site, and for a stale key", async () => {
    expect((await get({}, "cross-site")).status).toBe(403);
    const stale = await get({ key: "0".repeat(64) });
    expect(stale.status).toBe(404);
    expect(stale.headers.get("cache-control")).toBe("no-store");
    expect(renderClip).not.toHaveBeenCalled();
    expect(await counters()).toEqual({});
  });

  it("reserves, renders, stores and serves a new clip", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(IMMUTABLE);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(mp3);
    expect(renderClip).toHaveBeenCalledWith(
      george,
      ipa,
      expect.any(AbortSignal),
    );
    expect(storage.put).toHaveBeenCalledWith("george", key, mp3);
    await Promise.all(stored);
    expect(await counters()).toEqual({ "say-client:test": 1, say: 1 });
  });

  it("stores nothing from a failed render, and keeps it counted", async () => {
    renderClip.mockRejectedValueOnce(new Error("down"));
    renderClip.mockResolvedValueOnce(new Uint8Array(2048));
    for (const _ of [1, 2]) {
      const response = await get();
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(storage.put).not.toHaveBeenCalled();
    expect(await counters()).toEqual({ "say-client:test": 2, say: 2 });
  });

  it("still serves a clip it could not store", async () => {
    storage.put.mockRejectedValueOnce(new Error("full"));
    expect((await get()).status).toBe(200);
    await Promise.all(stored);
  });

  it("answers 503, uncached, when storage can't be read", async () => {
    storage.get.mockRejectedValueOnce(new Error("down"));
    const response = await get();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await counters()).toEqual({});
  });

  it.each([
    ["say-client:test", 100],
    ["say", 2000],
  ])("refuses past %s's limit, uncached", async (subject, submissions) => {
    await harness.db.insert(chatDailyUsage).values({
      subject,
      day: new Date().toISOString().slice(0, 10),
      submissions,
    });
    const response = await get();
    expect(response.status).toBe(429);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(renderClip).not.toHaveBeenCalled();
  });
});

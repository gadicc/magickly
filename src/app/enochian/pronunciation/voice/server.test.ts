import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClipStorageClient } from "./storage";
import { VOICES, voiceInput } from "./voices";

vi.mock("server-only", () => ({}));
const generateSpeech = vi.fn();
vi.mock("ai", () => ({
  gateway: { speech: (id: string) => ({ speechModel: id }) },
  generateSpeech,
}));
const { playable, renderClip } = await import("./render");
const { createClipStorage } = await import("./storage");

const [george] = VOICES;
const andrew = {
  ...george,
  id: "andrew",
  provider: "azure" as const,
  voice: "en-US-AndrewNeural",
  format: "audio-24khz-48kbitrate-mono-mp3",
};
const signal = new AbortController().signal;
const mp3 = new Uint8Array(2048)
  .fill(0x49, 0, 1)
  .fill(0x44, 1, 2)
  .fill(0x33, 2, 3);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("rendering a clip (plan 113, D1)", () => {
  it("sends George the adapter's tag through the Gateway, once", async () => {
    generateSpeech.mockResolvedValueOnce({ audio: { uint8Array: mp3 } });
    expect(await renderClip(george, "ˈte.lok", signal)).toBe(mp3);
    expect(generateSpeech).toHaveBeenCalledWith({
      model: { speechModel: "elevenlabs/eleven-flash-v2" },
      text: voiceInput("ˈte.lok"),
      voice: "JBFqnCBsd6RMkjVDRZzb",
      outputFormat: "mp3_44100_64",
      maxRetries: 0,
      abortSignal: signal,
    });
  });

  it("sends Andrew SSML with the same tag, and needs Azure's key and region", async () => {
    const fetch = vi.fn(async () => new Response(mp3));
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("AZURE_SPEECH_KEY", "");
    await expect(renderClip(andrew, "ˈte.lok", signal)).rejects.toThrow();
    vi.stubEnv("AZURE_SPEECH_KEY", "test-key");
    vi.stubEnv("AZURE_SPEECH_REGION", "eastus");
    expect(await renderClip(andrew, "ˈte.lok", signal)).toEqual(mp3);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://eastus.tts.speech.microsoft.com/cognitiveservices/v1",
    );
    expect(init.headers).toMatchObject({
      "Ocp-Apim-Subscription-Key": "test-key",
      "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
    });
    expect(init.body).toBe(
      `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US"><voice name="en-US-AndrewNeural">${voiceInput("ˈte.lok")}</voice></speak>`,
    );
    fetch.mockResolvedValueOnce(new Response("no", { status: 401 }));
    await expect(renderClip(andrew, "ˈte.lok", signal)).rejects.toThrow();
  });

  it("keeps only an MP3 of a plausible size", () => {
    expect(playable(mp3)).toBe(true);
    expect(
      playable(new Uint8Array(2048).fill(0xff, 0, 1).fill(0xfb, 1, 2)),
    ).toBe(true);
    expect(playable(mp3.slice(0, 100))).toBe(false);
    expect(playable(new Uint8Array(2048))).toBe(false);
  });
});

describe("the clips' storage (plan 113, D3)", () => {
  const env = {
    FILES_STORAGE_PROVIDER: "cloudflare-r2",
    FILES_S3_REGION: "auto",
    FILES_S3_FORCE_PATH_STYLE: "true",
    FILES_S3_ENDPOINT: `https://${"a".repeat(32)}.r2.cloudflarestorage.com`,
    FILES_S3_BUCKET: "magickli-test",
    FILES_S3_ACCESS_KEY_ID: "id",
    FILES_S3_SECRET_ACCESS_KEY: "secret",
  };
  const key = "a".repeat(64);

  it("reads and writes only pronunciation/<voice>/<key>.mp3", async () => {
    const sent: { input: Record<string, unknown> }[] = [];
    const client: ClipStorageClient = {
      send: async (command) => {
        sent.push(command as never);
        if (sent.length === 1)
          throw Object.assign(new Error(), { name: "NoSuchKey" });
        return sent.length === 3 ? { Body: mp3, ContentLength: 2048 } : {};
      },
    };
    const storage = createClipStorage(env, { client });
    expect(await storage.get("george", key)).toBeNull();
    await storage.put("george", key, mp3);
    expect(sent.map(({ input }) => input.Key)).toEqual([
      `pronunciation/george/${key}.mp3`,
      `pronunciation/george/${key}.mp3`,
    ]);
    expect(sent[1].input).toMatchObject({
      Bucket: "magickli-test",
      ContentType: "audio/mpeg",
    });
    const found = await storage.get("george", key);
    expect(found?.byteSize).toBe(2048);
    expect(
      new Uint8Array(await new Response(found?.body).arrayBuffer()),
    ).toEqual(mp3);
    await expect(storage.get("../x", key)).rejects.toThrow("Invalid clip key");
  });
});

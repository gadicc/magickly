// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  PRIVATE_RITUAL_REQUEST_MAX_BYTES,
  privateRitualJson,
  readPrivateRitualJson,
} from "./privateRitualJson";

vi.mock("server-only", () => ({}));
const encoder = new TextEncoder();
function streamed(chunks: readonly Uint8Array[], contentLength?: string) {
  return new Request("https://example.invalid/private", {
    method: "POST",
    headers:
      contentLength === undefined ? {} : { "content-length": contentLength },
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
    duplex: "half",
  } as RequestInit & { duplex: "half" });
}
describe("shared bounded private JSON transport policy", () => {
  it("accepts the exact byte limit even with UTF8 split between chunks", async () => {
    const value = "א".repeat(2047),
      bytes = encoder.encode(JSON.stringify(value));
    expect(bytes.byteLength).toBe(PRIVATE_RITUAL_REQUEST_MAX_BYTES);
    const request = streamed(
      Array.from(bytes, (byte) => new Uint8Array([byte])),
    );
    expect(await readPrivateRitualJson(request)).toBe(value);
    expect(request.body?.locked).toBe(false);
  });
  it.each([undefined, "2"])(
    "bounds actual UTF8 bytes despite absent or false length %s",
    async (length) => {
      const request = streamed(
        [encoder.encode(JSON.stringify("א".repeat(2048)))],
        length,
      );
      await expect(readPrivateRitualJson(request)).rejects.toThrow();
      expect(request.body?.locked).toBe(false);
    },
  );
  it.each(["4097", "Infinity", "-1", "+1", "4x"])(
    "refuses invalid declared length %s before locking the body",
    async (length) => {
      const request = streamed([encoder.encode("{}")], length);
      await expect(readPrivateRitualJson(request)).rejects.toThrow();
      expect(request.body?.locked).toBe(false);
    },
  );
  it("rejects malformed UTF8 and invalid JSON rather than repairing bytes", async () => {
    for (const bytes of [
      new Uint8Array([0x22, 0xc3, 0x28, 0x22]),
      encoder.encode('{"unterminated":'),
    ]) {
      const request = streamed([bytes]);
      await expect(readPrivateRitualJson(request)).rejects.toThrow();
      expect(request.body?.locked).toBe(false);
    }
    await expect(
      readPrivateRitualJson(
        new Request("https://example.invalid/private", { method: "POST" }),
      ),
    ).rejects.toThrow();
  });
  it("releases a reader after an underlying stream failure", async () => {
    const request = new Request("https://example.invalid/private", {
      method: "POST",
      body: new ReadableStream({
        pull(controller) {
          controller.error(new Error("synthetic stream failure"));
        },
      }),
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    await expect(readPrivateRitualJson(request)).rejects.toThrow(
      "synthetic stream failure",
    );
    expect(request.body?.locked).toBe(false);
  });
  it.each([200, 400, 503])(
    "preserves private headers for response %s",
    async (status) => {
      const reply = privateRitualJson({ synthetic: "value" }, status);
      expect(reply.status).toBe(status);
      expect(Object.fromEntries(reply.headers)).toEqual({
        "cache-control": "private, no-store, max-age=0",
        "content-type": "application/json",
        expires: "0",
        pragma: "no-cache",
        vary: "Cookie",
        "x-content-type-options": "nosniff",
      });
      expect(await reply.json()).toEqual({ synthetic: "value" });
    },
  );
});

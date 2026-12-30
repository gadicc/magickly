// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  discoveryEntry,
  discoveryPage,
  discoveryRequest,
} from "../../tests/fixtures/ceremonyDiscovery";
import { CEREMONY_DISCOVERY_RESPONSE_MAX_BYTES } from "./ceremonyDiscoveryContract";
import { createCeremonyDiscoveryHttpHandler } from "./ceremonyDiscoveryHttp";
import { readCeremonyDiscoveryPage } from "./ceremonyDiscoveryTransport";

vi.mock("server-only", () => ({}));
const trusted = { status: 200, sameOrigin: true, uncached: true };
const utf8 = new TextEncoder();
function request(
  body: string,
  method = "POST",
  contentType = "application/json",
) {
  return new Request("https://example.invalid/discovery", {
    method,
    headers: { "content-type": contentType },
    ...(method === "GET" ? {} : { body }),
  });
}
function noStore(response: Response) {
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("vary")).toBe("Cookie");
}

describe("bounded internal ceremony discovery transport", () => {
  it("round trips exact metadata with no-store headers and split UTF8 bytes", async () => {
    const input = discoveryRequest(),
      page = discoveryPage(input, [
        { ...discoveryEntry(), label: "טקס סינתטי" },
      ]);
    const discover = vi.fn(async () => page),
      handler = createCeremonyDiscoveryHttpHandler(discover);
    const response = await handler(
      request(JSON.stringify(input), "POST", "Application/JSON; charset=utf-8"),
    );
    expect(response.status).toBe(200);
    noStore(response);
    expect(discover).toHaveBeenCalledWith(input);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const split = new Response(
      new ReadableStream({
        start(controller) {
          for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
          controller.close();
        },
      }),
    );
    expect(await readCeremonyDiscoveryPage(split, input, trusted)).toEqual(
      page,
    );
  });
  it.each([
    ["GET", "application/json", "{}"],
    ["POST", "text/plain", "{}"],
    ["POST", "application/json", "{"],
    [
      "POST",
      "application/json",
      JSON.stringify({ ...discoveryRequest(), extra: true }),
    ],
    ["POST", "application/json", " ".repeat(4097)],
  ])(
    "rejects invalid request %s %s without calling the service",
    async (method, media, body) => {
      const discover = vi.fn(),
        response = await createCeremonyDiscoveryHttpHandler(discover)(
          request(body, method, media),
        );
      expect(response.status).toBe(400);
      noStore(response);
      expect(discover).not.toHaveBeenCalled();
    },
  );
  it("rejects duplicate request keys", async () => {
    const input = JSON.stringify(discoveryRequest()).replace(
        '"version":1',
        '"version":1,"version":1',
      ),
      discover = vi.fn();
    const response = await createCeremonyDiscoveryHttpHandler(discover)(
      request(input),
    );
    expect(response.status).toBe(400);
    expect(discover).not.toHaveBeenCalled();
    noStore(response);
  });
  it.each([
    async () => {
      throw Error("Synthetic private provider detail");
    },
    async () => ({ ...discoveryPage(), private: "Synthetic private value" }),
    async () => ({ ...discoveryPage(), ownerId: discoveryRequest().templeId }),
  ])(
    "refuses service failures and malformed pages atomically",
    async (discover) => {
      const response = await createCeremonyDiscoveryHttpHandler(discover)(
        request(JSON.stringify(discoveryRequest())),
      );
      expect(response.status).toBe(503);
      noStore(response);
      expect(await response.json()).toEqual({ error: "UNAVAILABLE" });
    },
  );
  it.each([{ status: 503 }, { sameOrigin: false }, { uncached: false }])(
    "refuses untrusted transport %j",
    async (delta) => {
      const input = discoveryRequest(),
        response = new Response(JSON.stringify(discoveryPage(input)));
      expect(
        await readCeremonyDiscoveryPage(response, input, {
          ...trusted,
          ...delta,
        }),
      ).toBeNull();
      expect(response.body?.locked).toBe(false);
    },
  );
  it.each(["-1", "1e3", String(CEREMONY_DISCOVERY_RESPONSE_MAX_BYTES + 1)])(
    "rejects advertised size %s and cancels the body",
    async (length) => {
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        cancel() {
          cancelled = true;
        },
      });
      expect(
        await readCeremonyDiscoveryPage(
          new Response(stream, { headers: { "content-length": length } }),
          discoveryRequest(),
          trusted,
        ),
      ).toBeNull();
      expect(cancelled).toBe(true);
      expect(stream.locked).toBe(false);
    },
  );
  it("counts actual bytes, cancels an overrun and retains no partial rows", async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new Uint8Array(CEREMONY_DISCOVERY_RESPONSE_MAX_BYTES + 1),
        );
      },
      cancel() {
        cancelled = true;
      },
    });
    expect(
      await readCeremonyDiscoveryPage(
        new Response(stream),
        discoveryRequest(),
        trusted,
      ),
    ).toBeNull();
    expect(cancelled).toBe(true);
    expect(stream.locked).toBe(false);
  });
  it("rejects malformed UTF8, duplicate reply keys and a malformed last entry", async () => {
    const input = discoveryRequest(),
      page = discoveryPage(input);
    const malformed = {
      ...page,
      ceremonies: [
        page.ceremonies[0],
        { ...page.ceremonies[0], ceremonyId: "bad" },
      ],
    };
    const bodies = [
      new Uint8Array([0xff]),
      utf8.encode(
        JSON.stringify(page).replace(
          '"kind":"available"',
          '"kind":"available","kind":"available"',
        ),
      ),
      utf8.encode(JSON.stringify(malformed)),
    ];
    for (const body of bodies)
      expect(
        await readCeremonyDiscoveryPage(new Response(body), input, trusted),
      ).toBeNull();
  });
  it("cancels an interrupted read and releases its owned lock", async () => {
    let cancelled = false;
    const controller = new AbortController(),
      stream = new ReadableStream<Uint8Array>({
        cancel() {
          cancelled = true;
        },
      });
    const pending = readCeremonyDiscoveryPage(
      new Response(stream),
      discoveryRequest(),
      trusted,
      controller.signal,
    );
    controller.abort();
    expect(await pending).toBeNull();
    expect(cancelled).toBe(true);
    expect(stream.locked).toBe(false);
  });
  it("rejects a missing body or an already cancelled read", async () => {
    expect(
      await readCeremonyDiscoveryPage(
        new Response(null),
        discoveryRequest(),
        trusted,
      ),
    ).toBeNull();
    const controller = new AbortController();
    controller.abort();
    expect(
      await readCeremonyDiscoveryPage(
        new Response(JSON.stringify(discoveryPage())),
        discoveryRequest(),
        trusted,
        controller.signal,
      ),
    ).toBeNull();
  });
  it("rejects corrupt chunks and failed network streams without leaving a lock", async () => {
    const streams = [
      new ReadableStream({
        start(controller) {
          controller.enqueue("not bytes");
          controller.close();
        },
      }),
      new ReadableStream({
        start(controller) {
          controller.error(Error("Synthetic network failure"));
        },
      }),
    ];
    for (const stream of streams) {
      expect(
        await readCeremonyDiscoveryPage(
          new Response(stream),
          discoveryRequest(),
          trusted,
        ),
      ).toBeNull();
      expect(stream.locked).toBe(false);
    }
  });
  it("contains a cancellation failure during an interrupted read", async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
        throw Error("Synthetic cancel failure");
      },
    });
    const controller = new AbortController(),
      pending = readCeremonyDiscoveryPage(
        new Response(stream),
        discoveryRequest(),
        trusted,
        controller.signal,
      );
    controller.abort();
    expect(await pending).toBeNull();
    expect(cancelled).toBe(true);
    expect(stream.locked).toBe(false);
  });
});

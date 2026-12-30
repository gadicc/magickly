// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { ceremonyContextId as id } from "../../tests/fixtures/ceremonyContext";
import { createCeremonyTempleHttpHandler } from "./ceremonyTempleHttp";
import { readCeremonyTemplePage } from "./ceremonyTempleTransport";
import { TEMPLE_CONTEXT_PICKER_MAX_BYTES } from "./templeContextContract";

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
    const input = directoryRequest(),
      page = directoryPage(input, [
        { ...directoryEntry(), name: "טקס סינתטי" },
      ]);
    const discover = vi.fn(async () => page),
      handler = createCeremonyTempleHttpHandler(discover);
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
    expect(await readCeremonyTemplePage(split, input, trusted)).toEqual(page);
  });
  it.each([
    ["GET", "application/json", "{}"],
    ["POST", "text/plain", "{}"],
    ["POST", "application/json", "{"],
    [
      "POST",
      "application/json",
      JSON.stringify({ ...directoryRequest(), extra: true }),
    ],
    ["POST", "application/json", " ".repeat(4097)],
  ])(
    "rejects invalid request %s %s without calling the service",
    async (method, media, body) => {
      const discover = vi.fn(),
        response = await createCeremonyTempleHttpHandler(discover)(
          request(body, method, media),
        );
      expect(response.status).toBe(400);
      noStore(response);
      expect(discover).not.toHaveBeenCalled();
    },
  );
  it("rejects duplicate request keys", async () => {
    const input = JSON.stringify(directoryRequest()).replace(
        '"version":1',
        '"version":1,"version":1',
      ),
      discover = vi.fn();
    const response = await createCeremonyTempleHttpHandler(discover)(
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
    async () => ({ ...directoryPage(), private: "Synthetic private value" }),
    async () => ({ ...directoryPage(), ownerId: id(999) }),
  ])(
    "refuses service failures and malformed pages atomically",
    async (discover) => {
      const response = await createCeremonyTempleHttpHandler(discover)(
        request(JSON.stringify(directoryRequest())),
      );
      expect(response.status).toBe(503);
      noStore(response);
      expect(await response.json()).toEqual({ error: "UNAVAILABLE" });
    },
  );
  it.each([{ status: 503 }, { sameOrigin: false }, { uncached: false }])(
    "refuses untrusted transport %j",
    async (delta) => {
      const input = directoryRequest(),
        response = new Response(JSON.stringify(directoryPage(input)));
      expect(
        await readCeremonyTemplePage(response, input, {
          ...trusted,
          ...delta,
        }),
      ).toBeNull();
      expect(response.body?.locked).toBe(false);
    },
  );
  it.each(["-1", "1e3", String(TEMPLE_CONTEXT_PICKER_MAX_BYTES + 1)])(
    "rejects advertised size %s and cancels the body",
    async (length) => {
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        cancel() {
          cancelled = true;
        },
      });
      expect(
        await readCeremonyTemplePage(
          new Response(stream, { headers: { "content-length": length } }),
          directoryRequest(),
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
        controller.enqueue(new Uint8Array(TEMPLE_CONTEXT_PICKER_MAX_BYTES + 1));
      },
      cancel() {
        cancelled = true;
      },
    });
    expect(
      await readCeremonyTemplePage(
        new Response(stream),
        directoryRequest(),
        trusted,
      ),
    ).toBeNull();
    expect(cancelled).toBe(true);
    expect(stream.locked).toBe(false);
  });
  it("rejects malformed UTF8, duplicate reply keys and a malformed last entry", async () => {
    const input = directoryRequest(),
      page = directoryPage(input);
    const malformed = {
      ...page,
      temples: [page.temples[0], { ...page.temples[0], templeId: "bad" }],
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
        await readCeremonyTemplePage(new Response(body), input, trusted),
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
    const pending = readCeremonyTemplePage(
      new Response(stream),
      directoryRequest(),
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
      await readCeremonyTemplePage(
        new Response(null),
        directoryRequest(),
        trusted,
      ),
    ).toBeNull();
    const controller = new AbortController();
    controller.abort();
    expect(
      await readCeremonyTemplePage(
        new Response(JSON.stringify(directoryPage())),
        directoryRequest(),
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
        await readCeremonyTemplePage(
          new Response(stream),
          directoryRequest(),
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
      pending = readCeremonyTemplePage(
        new Response(stream),
        directoryRequest(),
        trusted,
        controller.signal,
      );
    controller.abort();
    expect(await pending).toBeNull();
    expect(cancelled).toBe(true);
    expect(stream.locked).toBe(false);
  });
});

function directoryRequest() {
  return { version: 1 as const, requestId: id(1), expectedActorId: id(2) };
}
function directoryEntry() {
  return { templeId: id(3), name: "Synthetic temple" };
}
function directoryPage(
  input = directoryRequest(),
  temples = [directoryEntry()],
) {
  return {
    version: 1 as const,
    requestId: input.requestId,
    ownerId: input.expectedActorId,
    kind: "available" as const,
    temples,
  };
}

// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ceremonyContextFixture } from "../../tests/fixtures/ceremonyContext";
import { ceremonySchema } from "../../tests/fixtures/ceremonySchema";
import * as payloadModule from "../temples/ceremonyPayload";
import {
  createCeremonyPayload,
  serializeCeremonyPayload,
} from "../temples/ceremonyPayload";
import {
  CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES,
  ceremonyContextResponseMaxBytes,
} from "./ceremonyContextContract";
import {
  isAcceptedCeremonyContextResponse,
  parseCeremonyContextResponse,
  readCeremonyContextResponse,
} from "./ceremonyContextTransport";

const transport = { status: 200, sameOrigin: true, uncached: true },
  utf8 = new TextEncoder();
const sha = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function stream(body: Uint8Array<ArrayBuffer>[], headers: HeadersInit = {}) {
  const cancel = vi.fn();
  let index = 0;
  return {
    response: {
      headers: new Headers(headers),
      body: new ReadableStream<Uint8Array<ArrayBuffer>>({
        pull(c) {
          if (index < body.length) c.enqueue(body[index++]);
          else c.close();
        },
        cancel,
      }),
    },
    cancel,
  };
}
describe("ceremony context canonical transport", () => {
  it("accepts the independently hashed golden payload, without depending on Buffer", async () => {
    const { request, available, binding, source } = ceremonyContextFixture();
    vi.stubGlobal("Buffer", undefined);
    const reply = await parseCeremonyContextResponse(
      request,
      available,
      binding,
      transport,
    );
    expect(reply?.kind).toBe("available");
    expect(isAcceptedCeremonyContextResponse(reply)).toBe(true);
    expect(isAcceptedCeremonyContextResponse(structuredClone(reply))).toBe(
      false,
    );
    if (reply?.kind !== "available") throw Error("Expected available");
    expect(serializeCeremonyPayload(reply.payload)).toBe(source);
  });
  it.each([{ status: 401 }, { sameOrigin: false }, { uncached: false }])(
    "rejects untrusted transport %j without granting negative authority",
    async (change) => {
      const { request, scope, binding } = ceremonyContextFixture();
      expect(
        await parseCeremonyContextResponse(
          request,
          { ...scope, kind: "denied" },
          binding,
          { ...transport, ...change },
        ),
      ).toBeNull();
    },
  );
  it("requires explicit matching local content identity and a module-owned schema, even for denials", async () => {
    const { request, available, binding } = ceremonyContextFixture();
    expect(
      await parseCeremonyContextResponse(
        request,
        available,
        { ...binding, contentSha256: "c".repeat(64) },
        transport,
      ),
    ).toBeNull();
    expect(
      await parseCeremonyContextResponse(
        request,
        available,
        { ...binding, schema: structuredClone(binding.schema) },
        transport,
      ),
    ).toBeNull();
  });
  it("does not invoke a request getter", async () => {
    const { request, available, binding } = ceremonyContextFixture(),
      getter = vi.fn();
    Object.defineProperty(request, "pin", { get: getter, enumerable: true });
    expect(
      await parseCeremonyContextResponse(
        request,
        available,
        binding,
        transport,
      ),
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });
  it("checks the exact source hash before parsing private payload structure", async () => {
    const { request, available, binding } = ceremonyContextFixture();
    if (available.kind !== "available") throw Error("Fixture");
    const parser = vi.spyOn(payloadModule, "readCeremonyPayloadJson");
    expect(
      await parseCeremonyContextResponse(
        request,
        { ...available, source: available.source.replace("Soror", "Other") },
        binding,
        transport,
      ),
    ).toBeNull();
    expect(parser).not.toHaveBeenCalled();
  });
  it("checks source size before attempting its digest", async () => {
    const { request, available, binding } = ceremonyContextFixture();
    const digest = vi.spyOn(globalThis.crypto.subtle, "digest");
    expect(
      await parseCeremonyContextResponse(
        request,
        { ...available, source: "x".repeat(10000) },
        binding,
        transport,
      ),
    ).toBeNull();
    expect(digest).not.toHaveBeenCalled();
  });
  it("rejects noncanonical source even when an expected hash matches those exact alternate bytes", async () => {
    const { request, available, binding } = ceremonyContextFixture();
    if (available.kind !== "available") throw Error("Fixture");
    const source = " " + available.source,
      hash = sha(source),
      next = { ...request, expectedPayloadSha256: hash };
    expect(
      await parseCeremonyContextResponse(
        next,
        {
          ...available,
          source,
          payloadSha256: hash,
          authorization: { ...available.authorization, payloadSha256: hash },
        },
        binding,
        transport,
      ),
    ).toBeNull();
  });
  it("rejects source roles incompatible with the owned local schema", async () => {
    const { request, available, binding } = ceremonyContextFixture();
    expect(
      await parseCeremonyContextResponse(
        request,
        available,
        {
          ...binding,
          schema: ceremonySchema([
            { role: "other", title: true, grammar: true },
          ]),
        },
        transport,
      ),
    ).toBeNull();
  });
  it("accepts a nonce-free withdrawn tombstone without an authorization", async () => {
    const { request, withdrawn, binding } = ceremonyContextFixture();
    const reply = await parseCeremonyContextResponse(
      request,
      withdrawn,
      binding,
      transport,
    );
    expect(reply?.kind).toBe("withdrawn");
    expect(isAcceptedCeremonyContextResponse(reply)).toBe(true);
    expect(reply).not.toHaveProperty("authorization");
    expect(JSON.stringify(reply)).not.toContain("nonce");
  });
  it("decodes arbitrary UTF8 boundaries and discards borrowed backing-buffer ownership", async () => {
    const { request, available, binding } = ceremonyContextFixture();
    const bytes = utf8.encode(JSON.stringify(available)),
      backing = new Uint8Array(bytes.length + 10000);
    backing.set(bytes, 5000);
    const chunks = Array.from({ length: bytes.length }, (_, i) =>
        backing.subarray(5000 + i, 5001 + i),
      ),
      { response } = stream(chunks);
    const reply = await readCeremonyContextResponse(
      response,
      request,
      binding,
      transport,
    );
    expect(reply?.kind).toBe("available");
    backing.fill(0);
    expect(
      reply?.kind === "available" && reply.payload.roles[0].binding.kind,
    ).toBe("value");
  });
  it.each(["invalid", "9999999999999999999999999999999999999999999"])(
    "cancels an invalid/oversize declared length %s before reading",
    async (length) => {
      const { request, available, binding } = ceremonyContextFixture(),
        { response, cancel } = stream(
          [utf8.encode(JSON.stringify(available))],
          { "content-length": length },
        );
      expect(
        await readCeremonyContextResponse(
          response,
          request,
          binding,
          transport,
        ),
      ).toBeNull();
      expect(cancel).toHaveBeenCalledOnce();
    },
  );
  it("counts actual stream bytes and cancels on overflow", async () => {
    const { request, binding } = ceremonyContextFixture(),
      { response, cancel } = stream([
        new Uint8Array(ceremonyContextResponseMaxBytes(binding.schema) + 1),
      ]);
    expect(
      await readCeremonyContextResponse(response, request, binding, transport),
    ).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("cancels a waiting stream promptly on abort without accepting a late negative", async () => {
    const { request, binding } = ceremonyContextFixture(),
      cancel = vi.fn(),
      controller = new AbortController();
    const response = {
      headers: new Headers(),
      body: new ReadableStream<Uint8Array<ArrayBuffer>>({ cancel }),
    };
    const pending = readCeremonyContextResponse(
      response,
      request,
      binding,
      transport,
      controller.signal,
    );
    controller.abort();
    expect(await pending).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("cancels an untrusted response or invalid local schema before exposing its body", async () => {
    const { request, available, binding } = ceremonyContextFixture();
    for (const invalid of ["status", "schema"]) {
      const { response, cancel } = stream([
        utf8.encode(JSON.stringify(available)),
      ]);
      expect(
        await readCeremonyContextResponse(
          response,
          request,
          invalid === "schema"
            ? { ...binding, schema: structuredClone(binding.schema) }
            : binding,
          invalid === "status" ? { ...transport, status: 503 } : transport,
        ),
      ).toBeNull();
      expect(cancel).toHaveBeenCalledOnce();
    }
  });
  it("refuses duplicate JSON keys, malformed UTF8 and padded oversized negative replies", async () => {
    const { request, scope, binding, available } = ceremonyContextFixture();
    const texts = [
      JSON.stringify(available).replace(
        '"version":1,',
        '"version":1,"version":1,',
      ),
      JSON.stringify({ ...scope, kind: "denied" }) +
        " ".repeat(CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES),
    ];
    for (const bytes of [
      ...texts.map((t) => utf8.encode(t)),
      new Uint8Array([0xff]),
    ]) {
      const { response } = stream([bytes]);
      expect(
        await readCeremonyContextResponse(
          response,
          request,
          binding,
          transport,
        ),
      ).toBeNull();
    }
  });
  it("preserves a full2,000,001-character role inside a real bounded reader profile", async () => {
    const base = ceremonyContextFixture(),
      key = "x".repeat(2_000_001),
      schema = ceremonySchema([{ role: key, title: true, grammar: false }]),
      input = JSON.parse(base.source);
    input.roles = [
      {
        role: key,
        needs: { title: true, grammar: false },
        binding: { kind: "value", title: "Soror" },
      },
    ];
    const payload = createCeremonyPayload(input, schema);
    expect(payload).not.toBeNull();
    const source = serializeCeremonyPayload(payload!),
      hash = sha(source),
      request = { ...base.request, expectedPayloadSha256: hash };
    if (base.available.kind !== "available") throw Error("Fixture");
    const value = {
        ...base.available,
        source,
        payloadSha256: hash,
        authorization: { ...base.available.authorization, payloadSha256: hash },
      },
      bytes = utf8.encode(JSON.stringify(value));
    expect(bytes.byteLength).toBeGreaterThan(2_000_001);
    expect(bytes.byteLength).toBeLessThan(
      ceremonyContextResponseMaxBytes(schema),
    );
    const { response } = stream([bytes]),
      reply = await readCeremonyContextResponse(
        response,
        request,
        { ...base.binding, schema },
        transport,
      );
    expect(reply?.kind).toBe("available");
    if (reply?.kind !== "available") throw Error("Expected large available");
    expect(reply.payload.roles[0].role).toBe(key);
  });
  it("bounds all six maximally escaped/Unicode components at the real64-role reader limit", async () => {
    const base = ceremonyContextFixture(),
      schema = ceremonySchema(
        Array.from({ length: 64 }, (_, i) => ({
          role: `role${String(i).padStart(2, "0")}`,
          title: true,
          grammar: true,
        })),
      ),
      input = JSON.parse(base.source);
    input.roles = schema.roles.map(({ role }) => ({
      role,
      needs: { title: true, grammar: true },
      binding: {
        kind: "value",
        title: '"'.repeat(256),
        pronouns: {
          subject: "\\".repeat(256),
          object: '"'.repeat(256),
          possessiveDeterminer: "界".repeat(256),
          possessivePronoun: "界".repeat(256),
          reflexive: "界".repeat(256),
          verbAgreement: "plural-verb",
        },
      },
    }));
    const payload = createCeremonyPayload(input, schema);
    expect(payload).not.toBeNull();
    const source = serializeCeremonyPayload(payload!),
      hash = sha(source),
      request = { ...base.request, expectedPayloadSha256: hash };
    if (base.available.kind !== "available") throw Error("Fixture");
    const value = {
        ...base.available,
        source,
        payloadSha256: hash,
        authorization: { ...base.available.authorization, payloadSha256: hash },
      },
      bytes = utf8.encode(JSON.stringify(value));
    expect(bytes.byteLength).toBeGreaterThan(utf8.encode(source).byteLength);
    expect(bytes.byteLength).toBeLessThan(
      ceremonyContextResponseMaxBytes(schema),
    );
    const { response } = stream([bytes]),
      reply = await readCeremonyContextResponse(
        response,
        request,
        { ...base.binding, schema },
        transport,
      );
    expect(reply?.kind).toBe("available");
    if (reply?.kind !== "available") throw Error("Expected escaped available");
    expect(reply.payload.roles).toHaveLength(64);
    expect(serializeCeremonyPayload(reply.payload)).toBe(source);
  });
});

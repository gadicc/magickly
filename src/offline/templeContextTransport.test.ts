// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createRitualNodeId } from "../doc/ritualNodeIds";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "./lease";
import {
  type TempleContextRequest,
  templeContextProjectionMaxBytes,
  templeContextResponseMaxBytes,
} from "./templeContextContract";
import {
  parseTempleContextResponse,
  readTempleContextResponse,
  templeContextSha256,
} from "./templeContextTransport";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const request: TempleContextRequest = {
  version: 1,
  requestId: id(1),
  expectedActorId: id(2),
  templeId: id(3),
  ritualId: id(4),
  locale: "en",
  expectedContentSha256: "a".repeat(64),
};
const schema = readRitualParticipantBindingSchema(
  JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: {
      stolistes: createEnglishParticipantSettings({
        title: "Frater",
        preset: "he",
      }),
    },
    children: [
      {
        type: "person",
        referenceId: createRitualNodeId(),
        role: "stolistes",
        form: "title",
      },
    ],
  }),
)!;
const transport = { status: 200, sameOrigin: true, uncached: true };
const sha = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
function available() {
  const contextJson = JSON.stringify({
    version: 1,
    roles: [
      {
        role: "stolistes",
        needs: { title: true, grammar: false },
        binding: { kind: "holder", title: 'אחות 🌒 é " \\' },
      },
    ],
  });
  return {
    version: 1,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    templeId: request.templeId,
    ritualId: request.ritualId,
    locale: "en",
    contentSha256: request.expectedContentSha256,
    kind: "available",
    contextJson,
    authorization: {
      version: 1,
      leaseId: id(5),
      ownerId: request.expectedActorId,
      templeId: request.templeId,
      ritualId: request.ritualId,
      locale: "en",
      contentSha256: request.expectedContentSha256,
      contextIdentity: "b".repeat(64),
      withdrawalIdentity: "c".repeat(64),
      contextSha256: sha(contextJson),
      checkedAtMs: 100,
      respondedAtMs: 120,
      expiresAtMs: 100 + OFFLINE_AUTHORIZATION_WINDOW_MS,
    },
  };
}
describe("portable context transport and exact response ownership", () => {
  it.each(["שלום", "🌒", "é", '"\\', ""])(
    "hashes exact UTF8 with no Buffer dependency: %j",
    async (text) => {
      expect(await templeContextSha256(text)).toBe(sha(text));
    },
  );
  it("rejects a lone surrogate instead of hashing replacement characters", async () => {
    await expect(templeContextSha256("\ud800")).rejects.toThrow();
  });
  it("owns the complete authorization and projection", async () => {
    const input = available(),
      accepted = await parseTempleContextResponse(
        request,
        input,
        schema,
        transport,
      );
    expect(accepted?.kind).toBe("available");
    if (accepted?.kind !== "available") throw Error("Expected synthetic reply");
    expect(Object.isFrozen(accepted.authorization)).toBe(true);
    expect(Object.isFrozen(accepted.projection.roles[0].binding)).toBe(true);
    input.authorization.contextIdentity = "d".repeat(64);
    expect(accepted.authorization.contextIdentity).toBe("b".repeat(64));
  });
  it.each([
    (r: ReturnType<typeof available>) => ({ ...r, requestId: id(99) }),
    (r: ReturnType<typeof available>) => ({ ...r, ownerId: id(99) }),
    (r: ReturnType<typeof available>) => ({ ...r, templeId: id(99) }),
    (r: ReturnType<typeof available>) => ({ ...r, ritualId: id(99) }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      contentSha256: "d".repeat(64),
    }),
    (r: ReturnType<typeof available>) => ({ ...r, accountEpoch: id(99) }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      contextJson: r.contextJson + " ",
    }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      authorization: { ...r.authorization, version: 2 },
    }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      authorization: { ...r.authorization, templeId: id(99) },
    }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      authorization: { ...r.authorization, sourceEdit: true },
    }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      authorization: { ...r.authorization, contextIdentity: "lm1.secret" },
    }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      authorization: { ...r.authorization, withdrawalIdentity: "C".repeat(64) },
    }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      authorization: { ...r.authorization, respondedAtMs: 99 },
    }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      authorization: {
        ...r.authorization,
        respondedAtMs: r.authorization.expiresAtMs,
      },
    }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      authorization: {
        ...r.authorization,
        expiresAtMs: r.authorization.expiresAtMs + 1,
      },
    }),
    (r: ReturnType<typeof available>) => ({
      ...r,
      authorization: { ...r.authorization, checkedAtMs: -0 },
    }),
  ])("rejects mismatched/expanded/invalid reply %s", async (mutate) => {
    expect(
      await parseTempleContextResponse(
        request,
        mutate(available()),
        schema,
        transport,
      ),
    ).toBeNull();
  });
  it("rejects duplicate context keys even with a correct exact hash", async () => {
    const reply = available();
    reply.contextJson = reply.contextJson.replace(
      '"version":1',
      '"version":2,"version":1',
    );
    reply.authorization.contextSha256 = sha(reply.contextJson);
    expect(
      await parseTempleContextResponse(request, reply, schema, transport),
    ).toBeNull();
  });
  it.each([
    { ...transport, status: 403 },
    { ...transport, sameOrigin: false },
    { ...transport, uncached: false },
  ])("does not treat bad transport as a denial %j", async (bad) => {
    expect(
      await parseTempleContextResponse(request, available(), schema, bad),
    ).toBeNull();
  });
  it("binds every failure independently from content permission", async () => {
    const { authorization: _a, contextJson: _c, ...base } = available();
    for (const kind of [
      "denied",
      "content-changed",
      "authentication-required",
      "unavailable",
    ]) {
      expect(
        await parseTempleContextResponse(
          request,
          { ...base, kind },
          schema,
          transport,
        ),
      ).toEqual({ ...base, kind });
    }
    expect(
      await parseTempleContextResponse(
        request,
        { ...base, kind: "denied", purgeDownloads: true },
        schema,
        transport,
      ),
    ).toBeNull();
  });
  it("accepts only exact own metadata after null bootstrap, never a directory", async () => {
    const { authorization: _a, contextJson: _c, ...base } = available(),
      selection = {
        ...base,
        templeId: null,
        kind: "temple-selection-required",
        temples: [{ templeId: id(3), name: "שלום" }],
      },
      pending = { ...request, templeId: null };
    expect(
      (await parseTempleContextResponse(pending, selection, schema, transport))
        ?.kind,
    ).toBe("temple-selection-required");
    expect(
      await parseTempleContextResponse(request, selection, schema, transport),
    ).toBeNull();
    expect(
      await parseTempleContextResponse(
        pending,
        { ...selection, temples: [{ ...selection.temples[0], grade: 4 }] },
        schema,
        transport,
      ),
    ).toBeNull();
    expect(
      await parseTempleContextResponse(
        pending,
        { ...selection, temples: [...selection.temples, ...selection.temples] },
        schema,
        transport,
      ),
    ).toBeNull();
    expect(
      (
        await parseTempleContextResponse(
          pending,
          available(),
          schema,
          transport,
        )
      )?.templeId,
    ).toBe(request.templeId);
  });
  it("releases malformed, oversized and failed streams, and rejects duplicate envelope keys", async () => {
    const limit = templeContextResponseMaxBytes(schema);
    expect(limit).toBeGreaterThan(templeContextProjectionMaxBytes(schema));
    const json = JSON.stringify(available());
    for (const bytes of [
      new TextEncoder().encode(
        json.replace('"version":1', '"version":2,"version":1'),
      ),
      new Uint8Array([0xc3, 0x28]),
      new TextEncoder().encode(" ".repeat(limit + 1)),
    ]) {
      const response = new Response(bytes);
      expect(
        await readTempleContextResponse(response, request, schema, transport),
      ).toBeNull();
      expect(response.body?.locked).toBe(false);
    }
    const response = new Response(
      new ReadableStream({
        pull(controller) {
          controller.error(new Error("Synthetic"));
        },
      }),
    );
    expect(
      await readTempleContextResponse(response, request, schema, transport),
    ).toBeNull();
    expect(response.body?.locked).toBe(false);
  });
  it("streams split UTF8 and refuses a declared oversized length", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify(available()));
    const response = new Response(
      new ReadableStream({
        start(controller) {
          for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
          controller.close();
        },
      }),
    );
    expect(
      (await readTempleContextResponse(response, request, schema, transport))
        ?.kind,
    ).toBe("available");
    const large = new Response("{}", {
      headers: {
        "content-length": String(templeContextResponseMaxBytes(schema) + 1),
      },
    });
    expect(
      await readTempleContextResponse(large, request, schema, transport),
    ).toBeNull();
    expect(large.body?.locked).toBe(false);
  });
});

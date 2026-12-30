// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ceremonyContextFixture,
  ceremonyContextId as id,
} from "../../tests/fixtures/ceremonyContext";
import { ceremonySchema } from "../../tests/fixtures/ceremonySchema";
import { ceremonyContextResponseScope } from "../offline/ceremonyContextContract";
import { parseCeremonyContextResponse } from "../offline/ceremonyContextTransport";
import { OFFLINE_AUTHORIZATION_WINDOW_MS as WINDOW } from "../offline/lease";
import {
  type CeremonyPin,
  createCeremonyPayload,
  serializeCeremonyPayload,
} from "../temples/ceremonyPayload";
import { ceremonyContextLayer } from "./ceremonyContextLayers";
import {
  CEREMONY_CONTEXT_TERMINAL_CAPACITY,
  CeremonyContextMemory,
  type CeremonyContextReadingBinding,
  type PendingCeremonyContext,
} from "./ceremonyContextMemory";
import type { RitualParticipantBindingSchema } from "./ritualParticipantBindings";
import {
  createEnglishParticipantSettings,
  resolveEnglishParticipant,
} from "./ritualParticipants";

const transport = { status: 200, sameOrigin: true, uncached: true };
const hash = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const golden = ceremonyContextFixture();
type Publication = {
  pin: CeremonyPin;
  sha: string;
  source: string;
  schema: RitualParticipantBindingSchema;
};
const original: Publication = {
  pin: golden.pin,
  sha: golden.request.expectedPayloadSha256,
  source: golden.source,
  schema: golden.binding.schema,
};
const declared = createEnglishParticipantSettings({
  title: "Frater",
  preset: "he",
});
const custom = createEnglishParticipantSettings({
  title: "Soror",
  preset: "she",
});
function publication(
  schema = original.schema,
  options: { revision?: number; fallback?: boolean; titleOnly?: boolean } = {},
): Publication {
  const pin = { ...original.pin, revision: options.revision ?? 2 };
  const payload = createCeremonyPayload(
    {
      version: 1,
      pin,
      performanceInstantMs: 0,
      timeZone: "UTC",
      nonce: "e".repeat(64),
      roles: schema.roles.map((role) => ({
        role: role.role,
        needs: { title: role.title, grammar: role.grammar },
        binding: options.fallback
          ? { kind: "fallback" }
          : {
              kind: "value",
              ...(role.title ? { title: "Soror" } : {}),
              ...(role.grammar
                ? {
                    pronouns: options.titleOnly
                      ? null
                      : {
                          subject: "she",
                          object: "her",
                          possessiveDeterminer: "her",
                          possessivePronoun: "hers",
                          reflexive: "herself",
                          verbAgreement: "singular-verb",
                        },
                  }
                : {}),
            },
      })),
    },
    schema,
  );
  if (!payload) throw Error("Invalid synthetic publication");
  const source = serializeCeremonyPayload(payload);
  return { pin: payload.pin, sha: hash(source), source, schema };
}
function fixture(pub = original, now = 1000) {
  const memory = new CeremonyContextMemory();
  const binding: CeremonyContextReadingBinding = {
    ownerId: golden.request.expectedActorId,
    epoch: id(50),
    bundleId: id(51),
    ritualId: pub.pin.ritualId,
    manifestSha256: "6".repeat(64),
    contentSha256: pub.pin.contentSha256,
    schema: pub.schema,
  };
  memory.bind(binding, now);
  memory.select(pub.pin, pub.sha, now);
  return { memory, binding };
}
function begin(memory: CeremonyContextMemory, now = 1000, force = true) {
  const pending = memory.begin(now, force);
  if (!pending) throw Error("Expected owned pending check");
  return pending;
}
async function available(
  pending: PendingCeremonyContext,
  pub = original,
  remaining = 500,
  alternateSchema?: RitualParticipantBindingSchema,
) {
  const scope = ceremonyContextResponseScope(pending.request);
  const result = await parseCeremonyContextResponse(
    pending.request,
    {
      ...scope,
      kind: "available",
      source: pub.source,
      authorization: {
        version: 1,
        leaseId: id(60 + remaining),
        ownerId: scope.ownerId,
        pin: scope.pin,
        payloadSha256: scope.payloadSha256,
        checkedAtMs: 100,
        respondedAtMs: 100 + WINDOW - remaining,
        expiresAtMs: 100 + WINDOW,
      },
    },
    alternateSchema
      ? { ...pending.binding, schema: alternateSchema }
      : pending.binding,
    transport,
  );
  if (result?.kind !== "available")
    throw Error("Expected actual marked available response");
  return result;
}
async function negative(
  pending: PendingCeremonyContext,
  kind:
    | "withdrawn"
    | "denied"
    | "authentication-required"
    | "temporarily-unavailable",
) {
  const scope = ceremonyContextResponseScope(pending.request);
  const result = await parseCeremonyContextResponse(
    pending.request,
    {
      ...scope,
      kind,
      ...(kind === "withdrawn"
        ? {
            tombstoneJson: JSON.stringify({
              version: 1,
              kind: "withdrawn",
              pin: scope.pin,
              payloadSha256: scope.payloadSha256,
            }),
          }
        : {}),
    },
    pending.binding,
    transport,
  );
  if (!result) throw Error("Expected actual marked negative response");
  return result;
}
async function activate(
  memory: CeremonyContextMemory,
  pub = original,
  now = 1000,
  remaining = 500,
) {
  const pending = begin(memory, now),
    reply = await available(pending, pub, remaining);
  const change = memory.accept(pending.request.requestId, reply, now + 1);
  return { pending, reply, change };
}
function openView(memory: CeremonyContextMemory, now: number) {
  const view = memory.view(now);
  if (!("roles" in view)) throw Error("Expected open view");
  return view;
}

describe("view-local ceremony context", () => {
  it("adopts independent golden bytes and owns frozen transport inputs", async () => {
    const { memory, binding } = fixture();
    const { pending, reply, change } = await activate(memory);
    expect(hash(original.source)).toBe(original.sha);
    expect(pending.binding.schema).toBe(binding.schema);
    expect(pending.binding.contentSha256).toBe(binding.contentSha256);
    expect(Object.isFrozen(pending)).toBe(true);
    expect(Object.isFrozen(pending.request)).toBe(true);
    expect(Object.isFrozen(pending.binding)).toBe(true);
    expect(change).toEqual({ baselineChanged: true, refreshContent: false });
    expect(openView(memory, 1001).roles).toBe(reply.payload.roles);
    expect(openView(memory, 1001)).toMatchObject({
      status: "active",
      checking: false,
      hasCandidate: false,
      nextDeadlineMs: 1500,
    });
    expect(memory.layer(1001)).not.toBeNull();
  });
  it("owns scalar binding/selection inputs and preserves unchanged selections and pending work", () => {
    const { memory, binding } = fixture();
    const pin = { ...original.pin };
    // Start a genuinely new selection, rather than the fixture's same-key no-op.
    memory.detach(1000);
    memory.select(pin, original.sha, 1000);
    const pending = begin(memory);
    pin.ceremonyId = id(100);
    binding.ownerId = id(101);
    memory.select(original.pin, original.sha, 1001);
    expect(pending.abort.signal.aborted).toBe(false);
    expect(pending.request.expectedActorId).toBe(
      golden.request.expectedActorId,
    );
    expect(pending.request.pin.ceremonyId).toBe(original.pin.ceremonyId);
    expect(memory.begin(1001, true)).toBeNull();
    expect(openView(memory, 1001).checking).toBe(true);
    expect(openView(memory, 1001).selected?.pin.ceremonyId).toBe(
      original.pin.ceremonyId,
    );
    memory.finish(pending.request.requestId, 1002);
    const next = begin(memory, 1003);
    expect(next.request.expectedActorId).toBe(golden.request.expectedActorId);
    expect(next.request.pin.ceremonyId).toBe(original.pin.ceremonyId);
  });
  it("renews the latest deadline without changing the baseline or retained role/layer references", async () => {
    const { memory } = fixture();
    await activate(memory);
    const before = openView(memory, 1001),
      layer = memory.layer(1001);
    const pending = begin(memory, 1050),
      reply = await available(pending, original, 2000);
    expect(memory.accept(pending.request.requestId, reply, 1051)).toEqual({
      baselineChanged: false,
      refreshContent: false,
    });
    expect(openView(memory, 1051).baselineKey).toBe(before.baselineKey);
    expect(openView(memory, 1051).roles).toBe(before.roles);
    expect(memory.layer(1051)).toBe(layer);
    expect(openView(memory, 3049).status).toBe("active");
    expect(memory.check(3050)).toEqual({
      baselineChanged: true,
      refreshContent: false,
    });
    expect(memory.layer(3050)).toBeNull();
    expect(openView(memory, 3050).status).toBe("expired");
  });
  it.each([
    { method: "layer" as const, loss: "expiry", now: 1500 },
    { method: "view" as const, loss: "expiry", now: 1500 },
    { method: "begin" as const, loss: "expiry", now: 1500 },
    { method: "layer" as const, loss: "rollback", now: 999 },
    { method: "view" as const, loss: "rollback", now: 999 },
    { method: "begin" as const, loss: "rollback", now: 999 },
  ])(
    "reports silent $method $loss at the next change-returning operation",
    async ({ method, now }) => {
      const { memory } = fixture();
      await activate(memory);
      expect(memory.check(1001).baselineChanged).toBe(false);
      memory[method](now);
      expect(memory.check(now)).toEqual({
        baselineChanged: true,
        refreshContent: false,
      });
      expect(memory.check(now)).toEqual({
        baselineChanged: false,
        refreshContent: false,
      });
    },
  );
  it("destroys reported private identity on clear while preserving only a pending change flag", async () => {
    const { memory, binding } = fixture();
    await activate(memory);
    memory.clear();
    expect(JSON.stringify(memory)).not.toContain(original.pin.ceremonyId);
    expect(memory.bind(binding, 1010).baselineChanged).toBe(true);
    expect(memory.check(1010).baselineChanged).toBe(false);
  });
  it("uses the newest renewal deadline even if it is shorter", async () => {
    const { memory } = fixture();
    await activate(memory, original, 1000, 5000);
    const pending = begin(memory, 1100),
      reply = await available(pending, original, 100);
    memory.accept(pending.request.requestId, reply, 1101);
    expect(openView(memory, 1101).nextDeadlineMs).toBe(1200);
    expect(memory.layer(1200)).toBeNull();
  });
  it("requires adoption after expiry and checks expiry again at adoption", async () => {
    const { memory } = fixture();
    await activate(memory);
    expect(memory.layer(1500)).toBeNull();
    const p = begin(memory, 1600),
      r = await available(p);
    memory.accept(p.request.requestId, r, 1601);
    expect(openView(memory, 1601)).toMatchObject({
      status: "candidate",
      roles: null,
      hasCandidate: true,
      baselineKey: "none",
    });
    expect(memory.layer(1601)).toBeNull();
    expect(memory.adopt(1602).baselineChanged).toBe(true);
    expect(memory.layer(1602)).not.toBeNull();
    expect(memory.adopt(2100).baselineChanged).toBe(true);
    expect(memory.layer(2100)).toBeNull();
  });
  it.each(["denied", "authentication-required"] as const)(
    "drops only ceremony values on %s and offers renewal for explicit adoption",
    async (kind) => {
      const { memory } = fixture();
      await activate(memory);
      const p = begin(memory, 1010);
      memory.accept(p.request.requestId, await negative(p, kind), 1011);
      expect(memory.layer(1011)).toBeNull();
      expect(openView(memory, 1011).status).toBe(
        kind === "denied" ? "denied" : "auth-required",
      );
      const renewal = begin(memory, 1020);
      memory.accept(renewal.request.requestId, await available(renewal), 1021);
      expect(openView(memory, 1021).hasCandidate).toBe(true);
      expect(memory.layer(1021)).toBeNull();
      memory.adopt(1022);
      expect(memory.layer(1022)).not.toBeNull();
    },
  );
  it.each([null, "temporarily-unavailable"] as const)(
    "keeps independent values and consumes the throttle on %s",
    async (kind) => {
      const { memory } = fixture();
      await activate(memory);
      const layer = memory.layer(1001),
        p = begin(memory, 1010);
      memory.accept(
        p.request.requestId,
        kind ? await negative(p, kind) : null,
        1011,
      );
      expect(memory.layer(1011)).toBe(layer);
      expect(memory.begin(1012)).toBeNull();
      expect(memory.begin(1012, true)).not.toBeNull();
    },
  );
  it("matching finish throttles thrown checks and stale finish cannot clear a newer pending", async () => {
    const { memory } = fixture();
    const a = begin(memory),
      old = await available(a);
    const pub = publication();
    memory.select(pub.pin, pub.sha, 1001);
    expect(a.abort.signal.aborted).toBe(true);
    const b = begin(memory, 1002);
    memory.accept(a.request.requestId, old, 1003);
    memory.finish(a.request.requestId, 1004);
    expect(openView(memory, 1004).checking).toBe(true);
    expect(b.abort.signal.aborted).toBe(false);
    memory.finish(b.request.requestId, 1005);
    expect(b.abort.signal.aborted).toBe(true);
    expect(memory.begin(1006)).toBeNull();
    expect(memory.begin(61005)).not.toBeNull();
  });
  it.each([
    "owner",
    "templeId",
    "ceremonyId",
    "revision",
    "ritualId",
    "contentSha256",
    "payloadSha256",
  ] as const)(
    "rejects a genuinely marked foreign %s denial without dropping the current copy",
    async (field) => {
      const { memory } = fixture();
      await activate(memory);
      const before = memory.layer(1001),
        p = begin(memory, 1010);
      const pin = {
        ...p.request.pin,
        ...(field === "templeId" ||
        field === "ceremonyId" ||
        field === "ritualId"
          ? { [field]: id(900) }
          : {}),
        ...(field === "revision"
          ? { revision: p.request.pin.revision + 1 }
          : {}),
        ...(field === "contentSha256" ? { contentSha256: "8".repeat(64) } : {}),
      };
      const foreign = {
        ...p,
        request: {
          ...p.request,
          pin,
          ...(field === "owner" ? { expectedActorId: id(901) } : {}),
          ...(field === "payloadSha256"
            ? { expectedPayloadSha256: "9".repeat(64) }
            : {}),
        },
        binding: { ...p.binding, contentSha256: pin.contentSha256 },
      };
      const reply = await negative(foreign, "denied");
      memory.accept(p.request.requestId, reply, 1011);
      expect(memory.layer(1011)).toBe(before);
      expect(openView(memory, 1011).status).toBe("active");
    },
  );
  it("ignores a valid reply for an externally aborted request and matching finish releases its busy state", async () => {
    const { memory } = fixture();
    const p = begin(memory),
      reply = await available(p);
    p.abort.abort();
    memory.accept(p.request.requestId, reply, 1001);
    expect(memory.layer(1001)).toBeNull();
    memory.finish(p.request.requestId, 1002);
    expect(openView(memory, 1002).checking).toBe(false);
    expect(memory.begin(1003)).toBeNull();
    expect(memory.begin(1003, true)).not.toBeNull();
  });
  it("closed snapshots hide every identity/value and only a protected bind reopens retained copies", async () => {
    const { memory, binding } = fixture();
    await activate(memory);
    const pending = begin(memory, 1010);
    memory.close();
    expect(pending.abort.signal.aborted).toBe(true);
    expect(memory.view(1011)).toEqual({ enabled: true, status: "active" });
    expect(memory.layer(1011)).toBeNull();
    expect(memory.begin(1011, true)).toBeNull();
    memory.select(publication().pin, publication().sha, 1011);
    memory.adopt(1011);
    expect(memory.view(1011)).toEqual({ enabled: true, status: "active" });
    memory.bind(binding, 1012);
    expect(memory.layer(1012)).not.toBeNull();
    memory.close();
    expect(memory.view(1500)).toEqual({ enabled: true, status: "expired" });
    memory.bind(binding, 1501);
    expect(memory.layer(1501)).toBeNull();
  });
  it.each([NaN, Infinity, -1, -0, 1000.5, 999])(
    "drops copies and aborts pending on invalid/rolled-back time %s",
    async (now) => {
      const { memory } = fixture();
      await activate(memory);
      const p = begin(memory, 1010);
      expect(memory.layer(now)).toBeNull();
      expect(p.abort.signal.aborted).toBe(true);
      expect(memory.view(now).status).toBe("clock-rollback");
    },
  );
  it("rejects expired-in-transit grants, unsafe deadline sums and unmarked response clones", async () => {
    const { memory } = fixture();
    const p = begin(memory),
      reply = await available(p, original, 10);
    memory.accept(p.request.requestId, reply, 1010);
    expect(memory.layer(1010)).toBeNull();
    const q = begin(memory, 1011),
      clone = structuredClone(await available(q));
    memory.accept(q.request.requestId, clone, 1012);
    expect(memory.layer(1012)).toBeNull();
    const near = Number.MAX_SAFE_INTEGER - 10,
      f = fixture(original, near),
      overflow = begin(f.memory, near);
    f.memory.accept(
      overflow.request.requestId,
      await available(overflow),
      near + 1,
    );
    expect(f.memory.layer(near + 1)).toBeNull();
  });
  it("rejects schema substitution despite a genuine transport marker and matching asserted content hash", async () => {
    const otherSchema = ceremonySchema([
        { role: "other", title: true, grammar: true },
      ]),
      pub = publication(otherSchema);
    const { memory } = fixture();
    memory.select(pub.pin, pub.sha, 1000);
    const p = begin(memory),
      realReply = await available(p, pub, 500, otherSchema);
    memory.accept(p.request.requestId, realReply, 1001);
    expect(memory.layer(1001)).toBeNull();
    expect(openView(memory, 1001).roles).toBeNull();
  });
  it.each([
    { requirements: [{ role: "candidate", title: true, grammar: false }] },
    { requirements: [{ role: "candidate", title: false, grammar: true }] },
    {
      requirements: [
        { role: "candidate", title: true, grammar: true },
        { role: "other", title: true, grammar: false },
      ],
    },
  ])(
    "rejects marked payloads with foreign role requirements %j",
    async ({ requirements }) => {
      const otherSchema = ceremonySchema(requirements),
        pub = publication(otherSchema),
        { memory } = fixture();
      memory.select(pub.pin, pub.sha, 1000);
      const p = begin(memory),
        reply = await available(p, pub, 500, otherSchema);
      memory.accept(p.request.requestId, reply, 1001);
      expect(memory.layer(1001)).toBeNull();
      expect(openView(memory, 1001).roles).toBeNull();
    },
  );
  it.each([
    "ownerId",
    "epoch",
    "ritualId",
    "bundleId",
    "manifestSha256",
    "contentSha256",
    "schema",
  ] as const)(
    "hard-fences a changed %s and rejects old results",
    async (field) => {
      const { memory, binding } = fixture();
      await activate(memory);
      const pending = begin(memory, 1010),
        reply = await available(pending);
      const changed = {
        ...binding,
        [field]:
          field === "schema"
            ? ceremonySchema([{ role: "other", title: true, grammar: false }])
            : field.endsWith("Sha256")
              ? "7".repeat(64)
              : id(999),
      };
      memory.bind(changed, 1011);
      expect(pending.abort.signal.aborted).toBe(true);
      memory.accept(pending.request.requestId, reply, 1012);
      expect(openView(memory, 1012)).toMatchObject({
        selected: null,
        roles: null,
        hasCandidate: false,
      });
      expect(memory.layer(1012)).toBeNull();
    },
  );
  it("rejects cloned schemas, malformed binding fields and mismatched selections", async () => {
    const { memory, binding } = fixture();
    await activate(memory);
    const layer = memory.layer(1001);
    for (const pin of [
      { ...original.pin, ritualId: id(900) },
      { ...original.pin, contentSha256: "9".repeat(64) },
      { ...original.pin, locale: "he" },
    ]) {
      memory.select(pin as CeremonyPin, original.sha, 1001);
      expect(memory.layer(1001)).toBe(layer);
    }
    memory.bind({ ...binding, schema: structuredClone(binding.schema) }, 1002);
    expect(memory.view(1002)).toEqual({ enabled: false, status: "fresh" });
    memory.bind({ ...binding, epoch: "malformed" }, 1003);
    expect(memory.view(1003)).toEqual({ enabled: false, status: "fresh" });
  });
  it("keeps withdrawal terminal across switching, detach, hide, rollback and stale replies", async () => {
    const { memory, binding } = fixture();
    await activate(memory);
    const p = begin(memory, 1010),
      late = await available(p);
    memory.accept(p.request.requestId, await negative(p, "withdrawn"), 1011);
    memory.accept(p.request.requestId, late, 1012);
    expect(memory.layer(1012)).toBeNull();
    expect(memory.view(1012).status).toBe("withdrawn");
    expect(memory.begin(1012, true)).toBeNull();
    const other = publication();
    memory.select(other.pin, other.sha, 1020);
    await activate(memory, other, 1020);
    memory.select(original.pin, original.sha, 1030);
    expect(memory.view(1030).status).toBe("withdrawn");
    expect(memory.begin(1030, true)).toBeNull();
    memory.detach(1031);
    memory.select(original.pin, original.sha, 1032);
    memory.close();
    expect(memory.view(1033)).toEqual({ enabled: true, status: "withdrawn" });
    memory.bind(binding, 1034);
    memory.check(100);
    expect(memory.view(100).status).toBe("withdrawn");
    expect(memory.begin(100, true)).toBeNull();
    memory.select(other.pin, other.sha, 101);
    await activate(memory, other, 101);
    expect(memory.layer(102)).not.toBeNull();
  });
  it("saturates terminal metadata without evicting keys; only a hard fence resets it", async () => {
    const { memory, binding } = fixture();
    for (
      let revision = 1;
      revision <= CEREMONY_CONTEXT_TERMINAL_CAPACITY + 1;
      revision++
    ) {
      const now = 1000 + revision * 2;
      memory.select({ ...original.pin, revision }, original.sha, now);
      const p = begin(memory, now);
      memory.accept(
        p.request.requestId,
        await negative(p, "withdrawn"),
        now + 1,
      );
      expect(memory.view(now + 1).status).toBe(
        revision > CEREMONY_CONTEXT_TERMINAL_CAPACITY
          ? "terminal-capacity"
          : "withdrawn",
      );
    }
    const saturatedAt = 1000 + (CEREMONY_CONTEXT_TERMINAL_CAPACITY + 1) * 2 + 2;
    const selectedAtCapacity = openView(memory, saturatedAt).selected;
    expect(selectedAtCapacity?.pin.revision).toBe(257);
    // Revision257 was NOT inserted into the full Set; only the latch blocks it.
    expect(memory.begin(saturatedAt, true)).toBeNull();
    memory.select(
      { ...original.pin, revision: 258 },
      "9".repeat(64),
      saturatedAt,
    );
    expect(openView(memory, saturatedAt).selected).toEqual(selectedAtCapacity);
    expect(memory.begin(saturatedAt, true)).toBeNull();
    memory.check(100);
    memory.detach(100);
    memory.bind(binding, 101);
    memory.select(original.pin, original.sha, 101);
    expect(memory.view(101).status).toBe("terminal-capacity");
    expect(memory.begin(101, true)).toBeNull();
    expect(memory.layer(101)).toBeNull();
    expect(
      (memory as unknown as { withdrawn: Set<string> }).withdrawn.size,
    ).toBe(CEREMONY_CONTEXT_TERMINAL_CAPACITY);
    memory.clear();
    memory.bind(binding, 102);
    memory.select(original.pin, original.sha, 102);
    await activate(memory, original, 102);
    expect(memory.layer(103)).not.toBeNull();
  });
  it("keeps only derived values/metadata reachable, without payload/source/nonce/tombstone property paths", async () => {
    const { memory } = fixture();
    await activate(memory);
    const stored = JSON.stringify(memory);
    expect(stored).not.toMatch(/"(?:source|nonce|payload|tombstoneJson)":/);
    expect(stored).not.toContain(original.source);
    const p = begin(memory, 1010);
    memory.accept(p.request.requestId, await negative(p, "withdrawn"), 1011);
    expect(JSON.stringify(memory)).not.toMatch(
      /"(?:source|nonce|payload|tombstoneJson)":/,
    );
    expect(openView(memory, 1011).roles).toBeNull();
  });
});

describe("whole-role ceremony projection", () => {
  it("blocks lower-layer fallthrough for fallback and partial values while preserving explicit locals", async () => {
    for (const options of [{ fallback: true }, { titleOnly: true }]) {
      const pub = publication(original.schema, options),
        { memory } = fixture(pub);
      const { reply } = await activate(memory, pub);
      const layer = memory.layer(1001)!;
      expect(Object.getPrototypeOf(layer)).toBeNull();
      expect(Object.isFrozen(layer)).toBe(true);
      expect(Object.isFrozen(layer.candidate)).toBe(true);
      const result = resolveEnglishParticipant("candidate", declared, {
        ceremony: layer,
        ritual: { candidate: custom },
        temple: { candidate: custom },
      });
      expect(result.source).toBe("ceremony");
      expect(result.settings.title).toBe(
        options.fallback ? declared.title : "Soror",
      );
      expect(result.settings.subject).toBe(declared.subject);
      expect(result.issues).toEqual(
        options.fallback
          ? ["title-fallback", "pronoun-fallback"]
          : ["pronoun-fallback"],
      );
      expect(
        resolveEnglishParticipant("candidate", declared, {
          ceremony: layer,
          local: { candidate: custom },
        }).source,
      ).toBe("local");
      expect(
        ceremonyContextLayer(structuredClone(reply), pub.schema),
      ).toBeNull();
      expect(
        ceremonyContextLayer(reply, structuredClone(pub.schema)),
      ).toBeNull();
    }
  });
  it("handles constructor/toString and all64 Unicode roles through the actual resolver", async () => {
    const requirements = Array.from({ length: 64 }, (_, i) => ({
      role: i === 0 ? "constructor" : i === 1 ? "toString" : `speaker${i}`,
      title: true,
      grammar: true,
    }));
    const schema = ceremonySchema(requirements),
      base = publication(schema);
    const raw = JSON.parse(base.source);
    raw.roles = raw.roles.map((role: { role: string; needs: unknown }) => ({
      ...role,
      binding: {
        kind: "value",
        title: 'אח "שלום"',
        pronouns: {
          subject: "היא",
          object: "אותה",
          possessiveDeterminer: "שלה",
          possessivePronoun: "שלה",
          reflexive: "בעצמה",
          verbAgreement: "singular-verb",
        },
      },
    }));
    const payload = createCeremonyPayload(raw, schema);
    if (!payload) throw Error("Invalid Unicode fixture");
    const source = serializeCeremonyPayload(payload),
      pub = { ...base, source, sha: hash(source) };
    const { memory } = fixture(pub);
    await activate(memory, pub);
    const layer = memory.layer(1001)!;
    expect(Object.keys(layer)).toHaveLength(64);
    for (const role of schema.roles) {
      const result = resolveEnglishParticipant(role.role, declared, {
        ceremony: layer,
      });
      expect(result.source).toBe("ceremony");
      expect(result.settings.title).toBe('אח "שלום"');
      expect(result.settings.subject).toBe("היא");
    }
  });
  it("preserves a genuine single two-million-character title role through memory and the real resolver", async () => {
    const role = `p${"x".repeat(2_000_000)}`,
      schema = ceremonySchema([{ role, title: true, grammar: false }]);
    const pub = publication(schema),
      { memory } = fixture(pub);
    await activate(memory, pub);
    const layer = memory.layer(1001)!;
    expect(Object.keys(layer)).toEqual([role]);
    const result = resolveEnglishParticipant(role, declared, {
      ceremony: layer,
    });
    expect(result.settings.title).toBe("Soror");
    expect(result.settings.subject).toBe(declared.subject);
    expect(result.source).toBe("ceremony");
  });
});

// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { ceremonyContextId as id } from "../../tests/fixtures/ceremonyContext";
import { ceremonyContextResponseScope } from "../offline/ceremonyContextContract";
import { parseCeremonyContextResponse } from "../offline/ceremonyContextTransport";
import { OFFLINE_AUTHORIZATION_WINDOW_MS as WINDOW } from "../offline/lease";
import { parseTempleContextResponse } from "../offline/templeContextTransport";
import {
  type CeremonyPin,
  createCeremonyPayload,
  serializeCeremonyPayload,
} from "../temples/ceremonyPayload";
import {
  CEREMONY_CONTEXT_TERMINAL_CAPACITY,
  type PendingCeremonyContext,
} from "./ceremonyContextMemory";
import { createRitualNodeId } from "./ritualNodeIds";
import { readRitualParticipantBindingSchema } from "./ritualParticipantBindings";
import {
  type ParticipantReadingPin,
  RitualParticipantMemory,
} from "./ritualParticipantMemory";
import {
  createEnglishParticipantSettings,
  resolveEnglishParticipant,
} from "./ritualParticipants";
import { templeContextLayer } from "./templeContextLayers";

const hash = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const declared = createEnglishParticipantSettings({
  title: "Frater",
  preset: "he",
});
const own = createEnglishParticipantSettings({
  title: "My own title",
  preset: "they",
});
const temple = createEnglishParticipantSettings({
  title: "Temple title",
  preset: "he",
});
const ceremony = createEnglishParticipantSettings({
  title: "Ceremony title",
  preset: "she",
});
const { title: templeTitle, ...templeGrammar } = temple;
const { title: ceremonyTitle, ...ceremonyGrammar } = ceremony;
const profile = JSON.stringify({
  version: 2,
  locale: "en",
  participantFallbacks: { stolistes: declared },
  children: [
    {
      type: "person",
      referenceId: createRitualNodeId(),
      role: "stolistes",
      form: "title",
    },
    {
      type: "person",
      referenceId: createRitualNodeId(),
      role: "stolistes",
      form: "subject",
    },
  ],
});
const schema = readRitualParticipantBindingSchema(profile);
if (!schema) throw Error("Invalid owned synthetic requirements");
const binding = { contentSha256: hash(profile), schema };
const pin: ParticipantReadingPin = {
  ownerId: id(1),
  epoch: id(2),
  ritualId: id(3),
  bundleId: id(4),
  manifestSha256: "b".repeat(64),
};
const baseEventPin: CeremonyPin = {
  templeId: id(5),
  ceremonyId: id(6),
  revision: 1,
  ritualId: pin.ritualId,
  contentSha256: binding.contentSha256,
  locale: "en",
};
const draft = {
  fingerprint: "own-form",
  draft: { ...own, title: "My unfinished input" },
  preset: "they" as const,
};
const transport = { status: 200, sameOrigin: true, uncached: true };
function publication(
  options: { revision?: number; fallback?: boolean; titleOnly?: boolean } = {},
) {
  const eventPin = { ...baseEventPin, revision: options.revision ?? 1 };
  const payload = createCeremonyPayload(
    {
      version: 1,
      pin: eventPin,
      performanceInstantMs: 0,
      timeZone: "UTC",
      nonce: hash(`Synthetic nonce ${eventPin.revision}`),
      roles: [
        {
          role: "stolistes",
          needs: { title: true, grammar: true },
          binding: options.fallback
            ? { kind: "fallback" }
            : {
                kind: "value",
                title: ceremonyTitle,
                pronouns: options.titleOnly ? null : ceremonyGrammar,
              },
        },
      ],
    },
    schema!,
  );
  if (!payload) throw Error("Invalid canonical publication fixture");
  const source = serializeCeremonyPayload(payload);
  return { pin: payload.pin, sha: hash(source), source };
}
const event = publication();
function fixture() {
  let now = 1000;
  const clock = vi.fn(() => now),
    memory = new RitualParticipantMemory(clock);
  memory.adopt(pin, binding);
  return {
    memory,
    clock,
    now: () => now,
    setNow(value: number) {
      now = value;
    },
  };
}
type Fixture = ReturnType<typeof fixture>;
type TemplePending = NonNullable<
  ReturnType<RitualParticipantMemory["beginContext"]>
>;
let lease = 100;
async function templeReply(
  p: TemplePending,
  kind:
    | "available"
    | "content-changed"
    | "temple-selection-required" = "available",
  remaining = 500,
) {
  const templeId =
    kind === "available"
      ? (p.request.templeId ?? baseEventPin.templeId)
      : p.request.templeId;
  const scope = {
    version: 1,
    requestId: p.request.requestId,
    ownerId: p.request.expectedActorId,
    templeId,
    ritualId: p.request.ritualId,
    locale: "en",
    contentSha256: p.request.expectedContentSha256,
  };
  const contextJson = JSON.stringify({
    version: 1,
    roles: [
      {
        role: "stolistes",
        needs: { title: true, grammar: true },
        binding: {
          kind: "holder",
          title: templeTitle,
          pronouns: templeGrammar,
        },
      },
    ],
  });
  const body =
    kind === "available"
      ? {
          ...scope,
          kind,
          contextJson,
          authorization: {
            version: 1,
            leaseId: id(++lease),
            ownerId: scope.ownerId,
            templeId,
            ritualId: scope.ritualId,
            locale: "en",
            contentSha256: scope.contentSha256,
            contextIdentity: "c".repeat(64),
            withdrawalIdentity: "d".repeat(64),
            contextSha256: hash(contextJson),
            checkedAtMs: 100,
            respondedAtMs: 100 + WINDOW - remaining,
            expiresAtMs: 100 + WINDOW,
          },
        }
      : {
          ...scope,
          kind,
          ...(kind === "temple-selection-required"
            ? {
                temples: [
                  { templeId: id(50), name: "Synthetic private choice" },
                ],
              }
            : {}),
        };
  const reply = await parseTempleContextResponse(
    p.request,
    body,
    p.schema,
    transport,
  );
  if (!reply) throw Error(`Invalid marked temple fixture ${kind}`);
  return reply;
}
async function eventReply(
  p: PendingCeremonyContext,
  pub = event,
  kind:
    | "available"
    | "withdrawn"
    | "denied"
    | "authentication-required"
    | "temporarily-unavailable" = "available",
  remaining = 500,
) {
  const scope = ceremonyContextResponseScope(p.request);
  const body =
    kind === "available"
      ? {
          ...scope,
          kind,
          source: pub.source,
          authorization: {
            version: 1,
            leaseId: id(++lease),
            ownerId: scope.ownerId,
            pin: scope.pin,
            payloadSha256: scope.payloadSha256,
            checkedAtMs: 100,
            respondedAtMs: 100 + WINDOW - remaining,
            expiresAtMs: 100 + WINDOW,
          },
        }
      : {
          ...scope,
          kind,
          ...(kind === "withdrawn"
            ? {
                tombstoneJson: JSON.stringify({
                  version: 1,
                  kind,
                  pin: scope.pin,
                  payloadSha256: scope.payloadSha256,
                }),
              }
            : {}),
        };
  const reply = await parseCeremonyContextResponse(
    p.request,
    body,
    p.binding,
    transport,
  );
  if (!reply) throw Error(`Invalid marked ceremony fixture ${kind}`);
  return reply;
}
function beginTemple(f: Fixture, force = true) {
  const p = f.memory.beginContext(force);
  if (!p) throw Error("Expected owned C1 request");
  return p;
}
function beginEvent(f: Fixture, force = true) {
  const p = f.memory.beginCeremony(force);
  if (!p) throw Error("Expected owned ceremony request");
  return p;
}
async function activateTemple(f: Fixture, remaining = 500) {
  const p = beginTemple(f);
  f.memory.acceptContext(
    p.request.requestId,
    await templeReply(p, "available", remaining),
  );
  return p;
}
async function activateEvent(f: Fixture, pub = event, remaining = 500) {
  f.memory.selectCeremony(pub.pin, pub.sha);
  const p = beginEvent(f);
  f.memory.acceptCeremony(
    p.request.requestId,
    await eventReply(p, pub, "available", remaining),
  );
  return p;
}
function resolved(f: Fixture) {
  const snapshot = f.memory.readingContext();
  return resolveEnglishParticipant("stolistes", declared, {
    ...snapshot.layers,
    local: snapshot.local,
  });
}

describe("participant owner ceremony integration", () => {
  it("keeps local-only editing without context IDs and returns owned atomic locals", () => {
    const memory = new RitualParticipantMemory(() => 1000);
    memory.adopt({
      ownerId: "owner",
      epoch: "epoch",
      ritualId: "ritual",
      bundleId: "bundle",
      manifestSha256: "manifest",
    });
    memory.apply("stolistes", own);
    const view = memory.readingContext();
    expect(view).toMatchObject({
      source: "temple",
      open: true,
      enabled: false,
      contextRevision: 0,
      layers: {},
    });
    expect(view.local.stolistes).toEqual(own);
    expect(Object.getPrototypeOf(view.local)).toBeNull();
    expect(Object.isFrozen(view.local)).toBe(true);
    expect(Object.isFrozen(view.local.stolistes)).toBe(true);
    expect(() =>
      Object.defineProperty(view.local.stolistes, "title", {
        value: "Mutation",
      }),
    ).toThrow();
    expect(memory.readApplied().stolistes).toEqual(own);
    memory.selectCeremony(event.pin, event.sha);
    expect(memory.readingContext().source).toBe("temple");
  });
  it("builds exactly seven ceremony binding fields from the owned pin, not richer caller inputs", async () => {
    const f = fixture(),
      richer = { ...pin, unrelated: "Synthetic extra field" };
    f.memory.adopt(richer, binding);
    richer.ownerId = id(999);
    await activateEvent(f);
    expect(resolved(f).settings.title).toBe(ceremonyTitle);
    expect(f.memory.readingContext().enabled).toBe(true);
  });
  it("retires a temple baseline before selecting ceremony, preserving own drafts and explicit reapply", async () => {
    const f = fixture();
    await activateTemple(f);
    expect(resolved(f).source).toBe("temple");
    f.memory.apply("stolistes", own);
    f.memory.writeDraft("stolistes", draft);
    const switched = f.memory.selectCeremony(event.pin, event.sha);
    expect(switched).toEqual({
      baselineChanged: true,
      refreshContent: false,
      choices: null,
    });
    expect(f.memory.readApplied()).toEqual({});
    expect(f.memory.readDraft("stolistes", "own-form")).toEqual(draft);
    expect(f.memory.readingContext()).toMatchObject({
      source: "ceremony",
      layers: {},
      local: {},
      suspendedCount: 1,
    });
    const p = beginEvent(f);
    f.memory.acceptCeremony(p.request.requestId, await eventReply(p));
    expect(resolved(f)).toMatchObject({
      source: "ceremony",
      settings: { title: ceremonyTitle, subject: "she" },
    });
    expect(f.memory.readApplied()).toEqual({});
    f.memory.reapplySuspended();
    expect(resolved(f).source).toBe("local");
    expect(resolved(f).settings).toEqual(own);
    expect(f.memory.readDraft("stolistes", "own-form")).toEqual(draft);
  });
  it("keeps locals until a new source actually adopts if the old source has no baseline", async () => {
    const f = fixture();
    f.memory.apply("stolistes", own);
    expect(f.memory.selectCeremony(event.pin, event.sha).baselineChanged).toBe(
      false,
    );
    expect(f.memory.readApplied().stolistes).toEqual(own);
    const p = beginEvent(f);
    expect(
      f.memory.acceptCeremony(p.request.requestId, await eventReply(p))
        .baselineChanged,
    ).toBe(true);
    expect(f.memory.readApplied()).toEqual({});
    expect(f.memory.readingContext().suspendedCount).toBe(1);
  });
  it("blocks an inactive forced C1 begin and stale picker/source responses", async () => {
    const f = fixture(),
      p = beginTemple(f),
      picker = await templeReply(p, "temple-selection-required");
    f.memory.selectCeremony(event.pin, event.sha);
    expect(p.abort.signal.aborted).toBe(true);
    expect(f.memory.beginContext(true)).toBeNull();
    expect(f.memory.chooseTemple(id(50))).toEqual({
      baselineChanged: false,
      refreshContent: false,
    });
    expect(f.memory.acceptContext(p.request.requestId, picker)).toEqual({
      baselineChanged: false,
      refreshContent: false,
    });
    f.memory.finishContext(p.request.requestId);
    expect(f.memory.readingContext()).toMatchObject({
      source: "ceremony",
      layers: {},
      hasCandidate: false,
    });
    expect(f.memory.contextView()).toMatchObject({
      enabled: false,
      roles: null,
      templeId: null,
      checking: false,
      hasCandidate: false,
    });
  });
  it("inactive choose cannot reset C1's one-shot content-refresh rule even when switch-back detaches again", async () => {
    const f = fixture();
    const initial = beginTemple(f);
    expect(
      f.memory.acceptContext(
        initial.request.requestId,
        await templeReply(initial, "content-changed"),
      ).refreshContent,
    ).toBe(true);
    f.memory.selectCeremony(event.pin, event.sha);
    f.memory.chooseTemple(id(50));
    f.memory.useTempleContext();
    expect(f.memory.contextView().status).toBe("detached");
    expect(f.memory.beginContext()).toBeNull();
    const next = beginTemple(f);
    expect(
      f.memory.acceptContext(
        next.request.requestId,
        await templeReply(next, "content-changed"),
      ).refreshContent,
    ).toBe(false);
  });
  it("reopen with a new hash keeps inactive C1 detached through switch-back", () => {
    const f = fixture();
    f.memory.selectCeremony(event.pin, event.sha);
    f.memory.adopt(pin, { ...binding, contentSha256: "8".repeat(64) });
    expect(f.memory.readingContext().source).toBe("ceremony");
    f.memory.useTempleContext();
    expect(f.memory.contextView().status).toBe("detached");
    expect(f.memory.beginContext()).toBeNull();
  });
  it("switches back using the existing forced-check candidate/adopt semantics", async () => {
    const f = fixture();
    await activateEvent(f);
    f.memory.apply("stolistes", own);
    expect(f.memory.useTempleContext()).toEqual({
      baselineChanged: true,
      refreshContent: false,
      choices: null,
    });
    expect(f.memory.readApplied()).toEqual({});
    expect(f.memory.contextView().status).toBe("detached");
    expect(f.memory.beginContext()).toBeNull();
    expect(f.memory.beginCeremony(true)).toBeNull();
    const p = beginTemple(f);
    f.memory.acceptContext(p.request.requestId, await templeReply(p));
    expect(f.memory.contextView().hasCandidate).toBe(true);
    expect(f.memory.readingContext().layers).toEqual({});
    expect(resolved(f).source).toBe("document");
    f.memory.adoptContextCandidate();
    expect(resolved(f).source).toBe("temple");
    expect(f.memory.readingContext().layers).not.toHaveProperty("ceremony");
  });
  it("same-key ceremony reselect preserves copy, pending, locals and revision", async () => {
    const f = fixture();
    await activateEvent(f);
    f.memory.apply("stolistes", own);
    const before = f.memory.readingContext(),
      p = beginEvent(f);
    expect(f.memory.selectCeremony({ ...event.pin }, event.sha)).toEqual({
      baselineChanged: false,
      refreshContent: false,
    });
    expect(p.abort.signal.aborted).toBe(false);
    const after = f.memory.readingContext();
    expect(after.baselineKey).toBe(before.baselineKey);
    expect(after.contextRevision).toBe(before.contextRevision);
    expect(after.local).toEqual(before.local);
    expect(after.layers.ceremony).toBe(before.layers.ceremony);
  });
  it.each(["content", "ritual", "hash"])(
    "incompatible %s selection removes the old ceremony before refusing",
    async (kind) => {
      const f = fixture();
      await activateEvent(f);
      f.memory.apply("stolistes", own);
      const wrong = {
        ...event.pin,
        ...(kind === "content" ? { contentSha256: "9".repeat(64) } : {}),
        ...(kind === "ritual" ? { ritualId: id(999) } : {}),
      };
      f.memory.selectCeremony(wrong, kind === "hash" ? "malformed" : event.sha);
      expect(f.memory.readingContext()).toMatchObject({
        source: "ceremony",
        status: "detached",
        layers: {},
        local: {},
        suspendedCount: 1,
      });
      expect(f.memory.beginCeremony(true)).toBeNull();
    },
  );
  it("routes finish as the first expiry observer before a later read/check consumes no notice", async () => {
    const f = fixture();
    await activateEvent(f);
    f.memory.apply("stolistes", own);
    f.memory.writeDraft("stolistes", draft);
    const before = f.memory.readingContext();
    f.setNow(1010);
    const pending = beginEvent(f);
    f.setNow(1500);
    expect(f.memory.finishCeremony(pending.request.requestId)).toEqual({
      baselineChanged: true,
      refreshContent: false,
    });
    expect(pending.abort.signal.aborted).toBe(true);
    expect(f.memory.readApplied()).toEqual({});
    expect(f.memory.readDraft("stolistes", "own-form")).toEqual(draft);
    expect(f.memory.readingContext()).toMatchObject({
      layers: {},
      local: {},
      suspendedCount: 1,
      contextRevision: before.contextRevision + 1,
    });
    expect(f.memory.checkContext().baselineChanged).toBe(false);
  });
  it("reset routes the adopted baseline's one-step revision and clears all own forms", async () => {
    const f = fixture();
    await activateEvent(f);
    f.memory.apply("stolistes", own);
    f.memory.writeDraft("stolistes", draft);
    const before = f.memory.readingContext();
    f.memory.resetToDocumentDefaults();
    const after = f.memory.readingContext();
    expect(after).toMatchObject({
      source: "ceremony",
      layers: {},
      local: {},
      suspendedCount: 0,
      contextRevision: before.contextRevision + 1,
      localRevision: before.localRevision + 1,
    });
    expect(f.memory.readDraft("stolistes", "own-form")).toBeNull();
    expect(f.memory.beginCeremony(true)).toBeNull();
  });
  it("filters an inactive ceremony's deferred clear notice after hard clear/re-adopt", async () => {
    const f = fixture();
    await activateEvent(f);
    expect(f.memory.readingContext().contextRevision).toBeGreaterThan(0);
    f.memory.clear();
    f.memory.adopt(pin, binding);
    expect(f.memory.readingContext()).toMatchObject({
      source: "temple",
      contextRevision: 0,
      layers: {},
      local: {},
    });
  });
  it("one captured clock keeps the snapshot's shared and local baseline atomic", async () => {
    const f = fixture();
    await activateEvent(f);
    f.memory.apply("stolistes", own);
    f.clock.mockClear();
    f.clock
      .mockImplementationOnce(() => 1499)
      .mockImplementationOnce(() => 1500);
    const before = f.memory.readingContext();
    expect(f.clock).toHaveBeenCalledTimes(1);
    expect(before.layers).toHaveProperty("ceremony");
    expect(before.local.stolistes).toEqual(own);
    const after = f.memory.readingContext();
    expect(after.layers).toEqual({});
    expect(after.local).toEqual({});
    expect(after.suspendedCount).toBe(1);
  });
  it.each(["hidden", "resume", "change", "account"] as const)(
    "provisional %s hides values and preserves valid mode/locals on fresh reopen",
    async (reason) => {
      const f = fixture();
      await activateEvent(f);
      f.memory.apply("stolistes", own);
      f.memory.writeDraft("stolistes", draft);
      const before = f.memory.readingContext();
      f.memory.hide(reason, reason === "account");
      const closed = f.memory.readingContext();
      expect(closed).toMatchObject({
        source: "ceremony",
        open: false,
        layers: {},
        local: {},
        baselineKey: "closed",
        nextDeadlineMs: null,
      });
      expect(JSON.stringify(closed)).not.toContain(ceremonyTitle);
      expect(f.memory.contextView().baselineKey).toBe("closed");
      expect(f.memory.beginCeremony(true)).toBeNull();
      f.setNow(1100);
      f.memory.adopt(pin, binding);
      const after = f.memory.readingContext();
      expect(after.source).toBe("ceremony");
      expect(after.contextRevision).toBe(before.contextRevision);
      expect(after.local.stolistes).toEqual(own);
      expect(after.layers.ceremony).toBe(before.layers.ceremony);
      expect(f.memory.readDraft("stolistes", "own-form")).toEqual(draft);
    },
  );
  it("reopens expired/rolled-back ceremony copies as document fallback with own choices paused", async () => {
    for (const now of [1500, 999]) {
      const f = fixture();
      await activateEvent(f);
      f.memory.apply("stolistes", own);
      f.memory.hide("hidden");
      f.setNow(now);
      f.memory.adopt(pin, binding);
      expect(f.memory.readingContext()).toMatchObject({
        source: "ceremony",
        layers: {},
        local: {},
        suspendedCount: 1,
      });
    }
  });
  it.each([
    "signout",
    "expiry",
    "clock",
    "storage",
    "unmount",
    "dispose",
  ] as const)(
    "hard %s clears both contexts, own forms and source metadata",
    async (reason) => {
      const f = fixture();
      await activateEvent(f);
      f.memory.apply("stolistes", own);
      f.memory.writeDraft("stolistes", draft);
      const p = beginEvent(f),
        reply = await eventReply(p);
      f.memory.hide(reason);
      expect(p.abort.signal.aborted).toBe(true);
      expect(f.memory.readingContext()).toMatchObject({
        source: "temple",
        open: false,
        layers: {},
        local: {},
        contextRevision: 0,
      });
      f.memory.acceptCeremony(p.request.requestId, reply);
      f.memory.finishCeremony(p.request.requestId);
      f.memory.adopt(pin, binding);
      expect(f.memory.readApplied()).toEqual({});
      expect(f.memory.readDraft("stolistes", "own-form")).toBeNull();
      expect(f.memory.readingContext().contextRevision).toBe(0);
    },
  );
  it.each([
    "ownerId",
    "epoch",
    "ritualId",
    "bundleId",
    "manifestSha256",
  ] as const)(
    "a new reading %s fences the ceremony and every own form",
    async (field) => {
      const f = fixture();
      await activateEvent(f);
      f.memory.apply("stolistes", own);
      f.memory.writeDraft("stolistes", draft);
      const p = beginEvent(f),
        reply = await eventReply(p);
      f.memory.adopt(
        {
          ...pin,
          [field]: field === "manifestSha256" ? "f".repeat(64) : id(999),
        },
        binding,
      );
      expect(p.abort.signal.aborted).toBe(true);
      f.memory.acceptCeremony(p.request.requestId, reply);
      expect(f.memory.readingContext()).toMatchObject({
        source: "temple",
        layers: {},
        local: {},
        contextRevision: 0,
      });
      expect(f.memory.readDraft("stolistes", "own-form")).toBeNull();
    },
  );
  it("binding loss is a hard context reset; recovery intentionally restores C1's default auto-adoption", async () => {
    const f = fixture();
    await activateEvent(f);
    f.memory.apply("stolistes", own);
    f.memory.adopt(pin);
    expect(f.memory.readingContext()).toMatchObject({
      source: "temple",
      enabled: false,
      layers: {},
      local: {},
      suspendedCount: 1,
    });
    f.memory.adopt(pin, binding);
    const p = f.memory.beginContext();
    expect(p).not.toBeNull();
    f.memory.acceptContext(p!.request.requestId, await templeReply(p!));
    expect(resolved(f).source).toBe("temple");
    expect(f.memory.readApplied()).toEqual({});
  });
  it("renewal keeps the source revision/baseline and existing locals stable", async () => {
    const f = fixture();
    await activateEvent(f);
    f.memory.apply("stolistes", own);
    const before = f.memory.readingContext();
    f.setNow(1100);
    const p = beginEvent(f);
    expect(
      f.memory.acceptCeremony(
        p.request.requestId,
        await eventReply(p, event, "available", 1000),
      ).baselineChanged,
    ).toBe(false);
    const after = f.memory.readingContext();
    expect(after.baselineKey).toBe(before.baselineKey);
    expect(after.contextRevision).toBe(before.contextRevision);
    expect(after.local.stolistes).toEqual(own);
    expect(after.layers.ceremony).toBe(before.layers.ceremony);
  });
  it.each(["denied", "authentication-required", "withdrawn"] as const)(
    "%s removes ceremony without exposing the inactive temple source",
    async (kind) => {
      const f = fixture();
      await activateTemple(f);
      await activateEvent(f);
      f.memory.apply("stolistes", own);
      const p = beginEvent(f);
      f.memory.acceptCeremony(
        p.request.requestId,
        await eventReply(p, event, kind),
      );
      const snapshot = f.memory.readingContext();
      expect(snapshot.layers).toEqual({});
      expect(snapshot.local).toEqual({});
      expect(snapshot.suspendedCount).toBe(1);
      expect(resolved(f).source).toBe("document");
      expect(f.memory.contextView().templeId).toBeNull();
    },
  );
  it("ordinary failures preserve the selected independently leased layer", async () => {
    const f = fixture();
    await activateEvent(f);
    const before = f.memory.readingContext();
    const p = beginEvent(f);
    f.memory.acceptCeremony(
      p.request.requestId,
      await eventReply(p, event, "temporarily-unavailable"),
    );
    expect(f.memory.readingContext().layers.ceremony).toBe(
      before.layers.ceremony,
    );
  });
  it("withdrawn facts survive source switches, reset, hide and reopen", async () => {
    const f = fixture();
    await activateEvent(f);
    const p = beginEvent(f);
    f.memory.acceptCeremony(
      p.request.requestId,
      await eventReply(p, event, "withdrawn"),
    );
    f.memory.useTempleContext();
    f.memory.selectCeremony(event.pin, event.sha);
    expect(f.memory.readingContext().status).toBe("withdrawn");
    expect(f.memory.beginCeremony(true)).toBeNull();
    f.memory.resetToDocumentDefaults();
    f.memory.selectCeremony(event.pin, event.sha);
    f.memory.hide("hidden");
    f.memory.adopt(pin, binding);
    expect(f.memory.readingContext().status).toBe("withdrawn");
    expect(f.memory.beginCeremony(true)).toBeNull();
  });
  it("terminal capacity survives ordinary source and reset paths and clears only on a hard fence", async () => {
    const f = fixture();
    for (
      let revision = 1;
      revision <= CEREMONY_CONTEXT_TERMINAL_CAPACITY + 1;
      revision++
    ) {
      const pub = publication({ revision });
      f.memory.selectCeremony(pub.pin, pub.sha);
      const p = beginEvent(f);
      f.memory.acceptCeremony(
        p.request.requestId,
        await eventReply(p, pub, "withdrawn"),
      );
    }
    expect(f.memory.readingContext().status).toBe("terminal-capacity");
    f.memory.useTempleContext();
    f.memory.selectCeremony(event.pin, event.sha);
    f.memory.resetToDocumentDefaults();
    expect(f.memory.readingContext().status).toBe("terminal-capacity");
    expect(f.memory.beginCeremony(true)).toBeNull();
    f.memory.clear();
    f.memory.adopt(pin, binding);
    await activateEvent(f);
    expect(resolved(f).source).toBe("ceremony");
  });
  it("late old responses and cleanup never consume a new selected request", async () => {
    const f = fixture();
    f.memory.selectCeremony(event.pin, event.sha);
    const old = beginEvent(f),
      reply = await eventReply(old);
    f.memory.useTempleContext();
    f.memory.selectCeremony(event.pin, event.sha);
    const current = beginEvent(f);
    expect(f.memory.acceptCeremony(old.request.requestId, reply)).toEqual({
      baselineChanged: false,
      refreshContent: false,
    });
    f.memory.finishCeremony(old.request.requestId);
    expect(f.memory.readingContext().checking).toBe(true);
    expect(current.abort.signal.aborted).toBe(false);
  });
  it("fallback/partial ceremonies mask lower temple wording, and snapshots expose no private identity metadata", async () => {
    for (const options of [{ fallback: true }, { titleOnly: true }]) {
      const f = fixture(),
        pub = publication(options);
      await activateTemple(f);
      await activateEvent(f, pub);
      const snapshot = f.memory.readingContext();
      expect(snapshot.layers).not.toHaveProperty("temple");
      expect(resolved(f)).toMatchObject({
        source: "ceremony",
        settings: {
          title: options.fallback ? declared.title : ceremonyTitle,
          subject: declared.subject,
        },
      });
      expect(Object.isFrozen(snapshot)).toBe(true);
      expect(Object.isFrozen(snapshot.layers)).toBe(true);
      const metadata = { ...snapshot, layers: undefined, local: undefined };
      for (const privateValue of [
        event.pin.ceremonyId,
        event.pin.templeId,
        pin.ownerId,
        event.sha,
        binding.contentSha256,
      ])
        expect(JSON.stringify(metadata)).not.toContain(privateValue);
    }
  });
});

describe("atomic reader presentation", () => {
  it("keeps the panel, shared layer and locals on one clock across the C1 deadline", async () => {
    const f = fixture();
    await activateTemple(f);
    f.memory.apply("stolistes", own);
    f.clock.mockClear();
    f.clock
      .mockImplementationOnce(() => 1499)
      .mockImplementationOnce(() => 1500);
    const before = f.memory.readingPresentation();
    expect(f.clock).toHaveBeenCalledTimes(1);
    expect(before.temple?.roles?.[0].binding.kind).toBe("holder");
    expect(before.temple?.localRevision).toBe(before.reading.localRevision);
    expect(before.temple?.suspendedCount).toBe(before.reading.suspendedCount);
    expect(templeContextLayer(before.temple!.roles)).toEqual(
      before.reading.layers.temple,
    );
    expect(before.reading.local.stolistes).toEqual(own);
    const after = f.memory.readingPresentation();
    expect(f.clock).toHaveBeenCalledTimes(2);
    expect(after.temple).toMatchObject({
      status: "expired",
      roles: null,
      suspendedCount: 1,
    });
    expect(after.temple?.localRevision).toBe(after.reading.localRevision);
    expect(after.temple?.suspendedCount).toBe(after.reading.suspendedCount);
    expect(templeContextLayer(after.temple!.roles)).toEqual(
      after.reading.layers.temple ?? {},
    );
    expect(after.reading).toMatchObject({
      local: {},
      layers: {},
      suspendedCount: 1,
    });
    expect(Object.isFrozen(after)).toBe(true);
    expect(Object.isFrozen(after.reading)).toBe(true);
    expect(Object.isFrozen(after.temple)).toBe(true);
  });
  it("preserves the existing identifier-free reading view and existing C1 view contracts", async () => {
    const f = fixture();
    await activateTemple(f);
    const pair = f.memory.readingPresentation();
    expect(pair.reading).toEqual(f.memory.readingContext());
    expect(pair.temple).toEqual(f.memory.contextView());
    expect(Object.keys(pair.reading)).toEqual(
      Object.keys(f.memory.readingContext()),
    );
    expect(pair.temple?.templeId).toBe(baseEventPin.templeId);
    expect(JSON.stringify(pair.reading)).not.toContain(baseEventPin.templeId);
    expect(JSON.stringify(pair.reading)).not.toContain(binding.contentSha256);
  });
  it("has no temple presentation in ceremony mode and captures just one clock", async () => {
    const f = fixture();
    await activateEvent(f);
    f.memory.apply("stolistes", own);
    f.clock.mockClear();
    const pair = f.memory.readingPresentation();
    expect(f.clock).toHaveBeenCalledTimes(1);
    expect(pair.temple).toBeNull();
    expect(pair.reading.layers).toHaveProperty("ceremony");
    expect(pair.reading.layers).not.toHaveProperty("temple");
    expect(pair.reading.local.stolistes).toEqual(own);
    expect(pair.ceremony).toEqual({
      active: true,
      selected: { pin: event.pin, payloadSha256: event.sha },
    });
    expect(JSON.stringify(pair.reading)).not.toContain(baseEventPin.templeId);
  });
  it.each(["temple", "ceremony"] as const)(
    "closed %s pairs expose no shared or local values",
    async (source) => {
      const f = fixture();
      if (source === "temple") await activateTemple(f);
      else await activateEvent(f);
      f.memory.apply("stolistes", own);
      f.memory.hide("hidden");
      f.clock.mockClear();
      const pair = f.memory.readingPresentation();
      expect(f.clock).toHaveBeenCalledTimes(1);
      expect(pair.temple).toBeNull();
      expect(pair.ceremony).toBeNull();
      expect(f.memory.ceremonyIntent()).toBeNull();
      expect(pair.reading).toMatchObject({
        open: false,
        layers: {},
        local: {},
        nextDeadlineMs: null,
      });
      expect(JSON.stringify(pair)).not.toContain(own.title);
      expect(JSON.stringify(pair)).not.toContain(templeTitle);
      expect(JSON.stringify(pair)).not.toContain(ceremonyTitle);
    },
  );
  it("does not turn no-op default source choices into a remount", () => {
    const f = fixture();
    expect(f.memory.readingPresentation().reading.contextRevision).toBe(0);
    f.memory.useTempleContext();
    expect(f.memory.readingPresentation().reading.contextRevision).toBe(0);
    f.memory.adopt(pin);
    f.memory.selectCeremony(event.pin, event.sha);
    expect(f.memory.readingPresentation().reading.contextRevision).toBe(0);
  });
});

it("keeps cross-deadline C1 presentation semantically consistent independently of clock-count assertions", async () => {
  const f = fixture();
  await activateTemple(f);
  f.memory.apply("stolistes", own);
  f.clock.mockImplementationOnce(() => 1499).mockImplementationOnce(() => 1500);
  const pair = f.memory.readingPresentation();
  expect(pair.temple?.localRevision).toBe(pair.reading.localRevision);
  expect(pair.temple?.suspendedCount).toBe(pair.reading.suspendedCount);
  expect(templeContextLayer(pair.temple!.roles)).toEqual(
    pair.reading.layers.temple ?? {},
  );
  expect(pair.reading.local.stolistes).toEqual(own);
});

describe("ceremony chooser identity and atomic metadata", () => {
  it("offers ceremony eligibility in C1 without exposing an inactive selection", () => {
    const f = fixture();
    expect(f.memory.ceremonyIntent()).toBeNull();
    expect(f.memory.readingPresentation().ceremony).toEqual({
      active: false,
      selected: null,
    });
    f.memory.adopt(pin);
    const before = f.memory.templeIntent();
    f.memory.selectCeremony(event.pin, event.sha);
    expect(f.memory.templeIntent()).toBe(before);
    expect(f.memory.ceremonyIntent()).toBeNull();
    expect(f.memory.readingPresentation().ceremony).toBeNull();
  });
  it("rotates source identity across same-pin ABA and hard clear even when metadata repeats", () => {
    const f = fixture();
    f.memory.selectCeremony(event.pin, event.sha);
    const first = f.memory.ceremonyIntent();
    expect(first).not.toBeNull();
    expect(f.memory.templeIntent()).toBeNull();
    const firstRevision = f.memory.readingContext().contextRevision;
    f.memory.selectCeremony(event.pin, event.sha);
    expect(f.memory.ceremonyIntent()).toBe(first);
    expect(f.memory.readingContext().contextRevision).toBe(firstRevision);
    f.memory.useTempleContext();
    expect(f.memory.ceremonyIntent()).toBeNull();
    f.memory.selectCeremony(event.pin, event.sha);
    expect(f.memory.ceremonyIntent()).not.toBe(first);
    const second = f.memory.ceremonyIntent();
    f.memory.clear();
    expect(f.memory.ceremonyIntent()).toBeNull();
    f.memory.adopt(pin, binding);
    f.memory.selectCeremony(event.pin, event.sha);
    expect(f.memory.readingContext().contextRevision).toBe(firstRevision);
    expect(f.memory.ceremonyIntent()).not.toBe(first);
    expect(f.memory.ceremonyIntent()).not.toBe(second);
  });
  it.each(["detach", "reset"] as const)(
    "%s retains the empty source marker; reselecting rotates it",
    async (action) => {
      const f = fixture();
      await activateEvent(f);
      const marker = f.memory.ceremonyIntent();
      if (action === "detach") f.memory.detachContext();
      else f.memory.resetToDocumentDefaults();
      expect(f.memory.ceremonyIntent()).toBe(marker);
      expect(f.memory.readingPresentation().ceremony).toEqual({
        active: false,
        selected: null,
      });
      expect(f.memory.beginCeremony(true)).toBeNull();
      f.memory.selectCeremony(event.pin, event.sha);
      expect(f.memory.ceremonyIntent()).not.toBe(marker);
      expect(f.memory.readingPresentation().ceremony?.selected).toEqual({
        pin: event.pin,
        payloadSha256: event.sha,
      });
    },
  );
  it("keeps an all-fallback copy active and expires its presentation on the same clock", async () => {
    const f = fixture(),
      pub = publication({ fallback: true });
    await activateEvent(f, pub);
    f.memory.apply("stolistes", own);
    f.clock.mockClear();
    const active = f.memory.readingPresentation();
    expect(f.clock).toHaveBeenCalledTimes(1);
    expect(active.ceremony).toEqual({
      active: true,
      selected: { pin: pub.pin, payloadSha256: pub.sha },
    });
    expect(active.reading.layers.ceremony?.stolistes).toEqual({});
    f.setNow(1500);
    const expired = f.memory.readingPresentation();
    expect(f.clock).toHaveBeenCalledTimes(2);
    expect(expired.ceremony).toEqual({
      active: false,
      selected: active.ceremony!.selected,
    });
    expect(expired.reading).toMatchObject({
      status: "expired",
      layers: {},
      local: {},
      suspendedCount: 1,
    });
  });
  it("preserves the marker across provisional hide, but rejects invalid selections and binding loss", () => {
    const f = fixture();
    f.memory.selectCeremony(event.pin, event.sha);
    const marker = f.memory.ceremonyIntent();
    f.memory.hide("hidden");
    expect(f.memory.ceremonyIntent()).toBeNull();
    expect(f.memory.readingPresentation().ceremony).toBeNull();
    f.memory.adopt(pin, binding);
    expect(f.memory.ceremonyIntent()).toBe(marker);
    f.memory.selectCeremony({ ...event.pin, revision: 0 }, event.sha);
    expect(f.memory.ceremonyIntent()).not.toBe(marker);
    expect(f.memory.readingPresentation().ceremony).toEqual({
      active: false,
      selected: null,
    });
    f.memory.adopt(pin);
    expect(f.memory.ceremonyIntent()).toBeNull();
    expect(f.memory.readingPresentation().ceremony).toBeNull();
  });
});

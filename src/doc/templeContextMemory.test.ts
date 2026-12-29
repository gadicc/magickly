// @vitest-environment node
import { describe, expect, it } from "vitest";
import { OFFLINE_AUTHORIZATION_WINDOW_MS as WINDOW } from "../offline/lease";
import type { OfflineLockReason } from "../offline/lifecycle";
import type { TempleContextRequest } from "../offline/templeContextContract";
import {
  parseTempleContextResponse,
  templeContextSha256,
} from "../offline/templeContextTransport";
import { createRitualNodeId } from "./ritualNodeIds";
import { readRitualParticipantBindingSchema } from "./ritualParticipantBindings";
import {
  type ParticipantReadingPin,
  RitualParticipantMemory,
} from "./ritualParticipantMemory";
import { createEnglishParticipantSettings } from "./ritualParticipants";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const pin: ParticipantReadingPin = {
  ownerId: id(1),
  epoch: id(2),
  ritualId: id(3),
  bundleId: id(4),
  manifestSha256: "a".repeat(64),
};
const profile = JSON.stringify({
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
});
const binding = {
  contentSha256: "b".repeat(64),
  schema: readRitualParticipantBindingSchema(profile)!,
};
const local = createEnglishParticipantSettings({
  title: "My local title",
  preset: "they",
});
const transport = { status: 200, sameOrigin: true, uncached: true };
function fixture() {
  let now = 1_000;
  const memory = new RitualParticipantMemory(() => now);
  memory.adopt(pin, binding);
  return {
    memory,
    now: () => now,
    setNow(value: number) {
      now = value;
    },
    advance(value: number) {
      now += value;
    },
  };
}
async function available(
  request: TempleContextRequest,
  options: {
    identity?: string;
    withdrawal?: string;
    title?: string;
    templeId?: string;
    remaining?: number;
  } = {},
) {
  const contextJson = JSON.stringify({
    version: 1,
    roles: [
      {
        role: "stolistes",
        needs: { title: true, grammar: false },
        binding: { kind: "holder", title: options.title ?? "Soror" },
      },
    ],
  });
  const templeId = options.templeId ?? request.templeId ?? id(5),
    checkedAtMs = 100;
  const authorization = {
    version: 1,
    leaseId: id(6),
    ownerId: request.expectedActorId,
    templeId,
    ritualId: request.ritualId,
    locale: "en",
    contentSha256: request.expectedContentSha256,
    contextIdentity: options.identity ?? "c".repeat(64),
    withdrawalIdentity: options.withdrawal ?? "d".repeat(64),
    contextSha256: await templeContextSha256(contextJson),
    checkedAtMs,
    respondedAtMs: checkedAtMs + WINDOW - (options.remaining ?? WINDOW),
    expiresAtMs: checkedAtMs + WINDOW,
  };
  const reply = await parseTempleContextResponse(
    request,
    {
      version: 1,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      templeId,
      ritualId: request.ritualId,
      locale: "en",
      contentSha256: request.expectedContentSha256,
      kind: "available",
      contextJson,
      authorization,
    },
    binding.schema,
    transport,
  );
  if (reply?.kind !== "available")
    throw Error("Invalid synthetic accepted context");
  return reply;
}
async function failure(
  request: TempleContextRequest,
  kind:
    | "denied"
    | "unavailable"
    | "authentication-required"
    | "content-changed",
) {
  return parseTempleContextResponse(
    request,
    {
      version: 1,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      templeId: request.templeId,
      ritualId: request.ritualId,
      locale: "en",
      contentSha256: request.expectedContentSha256,
      kind,
    },
    binding.schema,
    transport,
  );
}
async function installed(options: Parameters<typeof available>[1] = {}) {
  const s = fixture(),
    pending = s.memory.beginContext()!;
  s.memory.acceptContext(
    pending.request.requestId,
    await available(pending.request, options),
  );
  return s;
}
async function update(
  s: ReturnType<typeof fixture>,
  options: Parameters<typeof available>[1] = {},
) {
  const pending = s.memory.beginContext(true)!;
  return s.memory.acceptContext(
    pending.request.requestId,
    await available(pending.request, options),
  );
}
describe("private context pinning and independent local choices", () => {
  it("waits for adoption before pausing local edits for the first temple baseline", async () => {
    const s = fixture();
    s.memory.apply("stolistes", local);
    s.memory.writeDraft("stolistes", {
      fingerprint: "own",
      draft: { ...local, title: "Unfinished own input" },
      preset: "custom",
    });
    const pending = s.memory.beginContext()!;
    expect(pending.request.templeId).toBeNull();
    expect(
      s.memory.acceptContext(
        pending.request.requestId,
        await available(pending.request),
      ).baselineChanged,
    ).toBe(false);
    expect(s.memory.readApplied()).toEqual({ stolistes: local });
    expect(s.memory.contextView()).toMatchObject({
      hasCandidate: true,
      suspendedCount: 0,
    });
    expect(s.memory.adoptContextCandidate().baselineChanged).toBe(true);
    expect(s.memory.readApplied()).toEqual({});
    expect(s.memory.contextView()).toMatchObject({
      status: "active",
      suspendedCount: 1,
    });
    expect(s.memory.readDraft("stolistes", "own")?.draft.title).toBe(
      "Unfinished own input",
    );
    s.memory.reapplySuspended();
    expect(s.memory.readApplied()).toEqual({ stolistes: local });
    expect(s.memory.contextView().suspendedCount).toBe(0);
  });
  it("silently renews equal identity and new W, retaining applied locals and clearing a pending candidate", async () => {
    const s = await installed();
    s.memory.apply("stolistes", local);
    await update(s, { identity: "e".repeat(64), title: "Other" });
    expect(s.memory.contextView().hasCandidate).toBe(true);
    s.advance(100);
    expect(
      (await update(s, { withdrawal: "f".repeat(64) })).baselineChanged,
    ).toBe(false);
    expect(s.memory.contextView()).toMatchObject({
      hasCandidate: false,
      status: "active",
      suspendedCount: 0,
    });
    expect(s.memory.readApplied()).toEqual({ stolistes: local });
  });
  it("offers an ordinary update without changing accepted words, deadlines, drafts or local settings", async () => {
    const s = await installed();
    s.memory.apply("stolistes", local);
    const before = s.memory.contextView();
    s.advance(100);
    expect(
      (await update(s, { identity: "e".repeat(64), title: "Replacement" }))
        .baselineChanged,
    ).toBe(false);
    const offered = s.memory.contextView();
    expect(offered.roles).toBe(before.roles);
    expect(offered.baselineKey).toBe(before.baselineKey);
    expect(offered.nextDeadlineMs).toBe(before.nextDeadlineMs);
    expect(offered.hasCandidate).toBe(true);
    expect(s.memory.readApplied()).toEqual({ stolistes: local });
    expect(s.memory.adoptContextCandidate().baselineChanged).toBe(true);
    expect(s.memory.contextView().roles?.[0].binding).toEqual({
      kind: "holder",
      title: "Replacement",
    });
    expect(s.memory.readApplied()).toEqual({});
    expect(s.memory.contextView().suspendedCount).toBe(1);
  });
  it("withdraws superseded forms now, suspends locals and requires explicit adoption of the candidate", async () => {
    const s = await installed();
    s.memory.apply("stolistes", local);
    expect(
      (
        await update(s, {
          identity: "e".repeat(64),
          withdrawal: "f".repeat(64),
          title: "Replacement",
        })
      ).baselineChanged,
    ).toBe(true);
    expect(s.memory.contextView()).toMatchObject({
      status: "withdrawn",
      roles: null,
      hasCandidate: true,
      suspendedCount: 1,
    });
    expect(s.memory.readApplied()).toEqual({});
    s.memory.adoptContextCandidate();
    expect(s.memory.contextView()).toMatchObject({
      status: "active",
      hasCandidate: false,
    });
  });
  it("consumes latency from request start and expires before a read, with content identity untouched", async () => {
    const s = fixture(),
      pending = s.memory.beginContext()!;
    s.advance(50);
    s.memory.acceptContext(
      pending.request.requestId,
      await available(pending.request, { remaining: 100 }),
    );
    expect(s.memory.contextView().nextDeadlineMs).toBe(1100);
    s.memory.apply("stolistes", local);
    s.setNow(1100);
    expect(s.memory.contextView()).toMatchObject({
      status: "expired",
      roles: null,
      suspendedCount: 1,
    });
    expect(s.memory.readApplied()).toEqual({});
    const late = s.memory.beginContext(true)!;
    s.memory.acceptContext(
      late.request.requestId,
      await available(late.request),
    );
    expect(s.memory.contextView()).toMatchObject({
      status: "expired",
      roles: null,
      hasCandidate: true,
    });
  });
  it("offers a valid response that arrives as the old pin expires, rather than extending old authority", async () => {
    const s = await installed({ remaining: 100 });
    const pending = s.memory.beginContext(true)!;
    s.advance(100);
    s.memory.acceptContext(
      pending.request.requestId,
      await available(pending.request, { identity: "e".repeat(64) }),
    );
    expect(s.memory.contextView()).toMatchObject({
      status: "expired",
      roles: null,
      hasCandidate: true,
      checking: false,
    });
  });
  it("rejects a response whose remaining duration was exhausted in transit", async () => {
    const s = fixture(),
      pending = s.memory.beginContext()!;
    s.advance(100);
    s.memory.acceptContext(
      pending.request.requestId,
      await available(pending.request, { remaining: 100 }),
    );
    expect(s.memory.contextView().roles).toBeNull();
  });
  it("drops an expired candidate without changing the accepted baseline or local forms", async () => {
    const s = await installed();
    s.memory.apply("stolistes", local);
    const before = s.memory.contextView().baselineKey;
    await update(s, { identity: "e".repeat(64), remaining: 100 });
    s.advance(100);
    expect(s.memory.contextView()).toMatchObject({
      hasCandidate: false,
      baselineKey: before,
      status: "active",
    });
    expect(s.memory.readApplied()).toEqual({ stolistes: local });
  });
  it.each(["hidden", "resume", "change"] as const)(
    "keeps only leased forms provisionally closed for %s and resumes the same pin",
    async (reason) => {
      const s = await installed(),
        before = s.memory.contextView(),
        pending = s.memory.beginContext(true)!;
      s.memory.hide(reason);
      expect(pending.abort.signal.aborted).toBe(true);
      expect(s.memory.contextView()).toMatchObject({
        roles: null,
        hasCandidate: false,
        checking: false,
      });
      expect(s.memory.beginContext(true)).toBeNull();
      s.memory.adopt(pin, binding);
      expect(s.memory.contextView()).toMatchObject({
        baselineKey: before.baselineKey,
        roles: before.roles,
      });
    },
  );
  it.each([
    "startup",
    "expiry",
    "clock",
    "signout",
    "account",
    "unmount",
    "dispose",
    "storage",
  ] as OfflineLockReason[])(
    "hard %s clears copies and blocks late replies",
    async (reason) => {
      const s = await installed(),
        pending = s.memory.beginContext(true)!,
        reply = await available(pending.request);
      s.memory.hide(reason);
      expect(pending.abort.signal.aborted).toBe(true);
      s.memory.adopt(pin, binding);
      s.memory.acceptContext(pending.request.requestId, reply);
      expect(s.memory.contextView()).toMatchObject({
        status: "fresh",
        roles: null,
        hasCandidate: false,
      });
    },
  );
  it("retains same-account provisional revalidation but removes copies at account/epoch/cleanup fences", async () => {
    for (const fence of [
      { account: null, cleanupPending: false },
      { account: { ownerId: id(99), epoch: pin.epoch }, cleanupPending: false },
      {
        account: { ownerId: pin.ownerId, epoch: id(99) },
        cleanupPending: false,
      },
      {
        account: { ownerId: pin.ownerId, epoch: pin.epoch },
        cleanupPending: true,
      },
    ]) {
      const s = await installed();
      s.memory.hide("account", true);
      s.memory.adopt(pin, binding);
      expect(s.memory.contextView().status).toBe("active");
      expect(s.memory.observe(fence)).toBe(true);
      s.memory.adopt(pin, binding);
      expect(s.memory.contextView().roles).toBeNull();
    }
  });
  it.each([
    "ownerId",
    "epoch",
    "ritualId",
    "bundleId",
    "manifestSha256",
  ] as const)(
    "a changed %s pin aborts pending work and retires shared/local copies",
    async (key) => {
      const s = await installed(),
        pending = s.memory.beginContext(true)!,
        reply = await available(pending.request);
      s.memory.apply("stolistes", local);
      s.memory.adopt(
        { ...pin, [key]: key === "manifestSha256" ? "f".repeat(64) : id(99) },
        binding,
      );
      s.memory.acceptContext(pending.request.requestId, reply);
      expect(pending.abort.signal.aborted).toBe(true);
      expect(s.memory.contextView().roles).toBeNull();
      expect(s.memory.readApplied()).toEqual({});
    },
  );
  it("a changed content hash invalidates the same-artifact context before composition", async () => {
    const s = await installed();
    s.memory.apply("stolistes", local);
    const pending = s.memory.beginContext(true)!;
    s.memory.adopt(pin, { ...binding, contentSha256: "f".repeat(64) });
    expect(pending.abort.signal.aborted).toBe(true);
    expect(s.memory.contextView()).toMatchObject({
      roles: null,
      suspendedCount: 1,
    });
    expect(s.memory.readApplied()).toEqual({});
  });
  it("rejects a forged typed reply, a stale request, and a late old-scope reply after choosing a new temple", async () => {
    const s = fixture(),
      a = s.memory.beginContext()!,
      reply = await available(a.request);
    s.memory.acceptContext(a.request.requestId, { ...reply });
    expect(s.memory.contextView().roles).toBeNull();
    const b = s.memory.beginContext(true)!;
    s.memory.acceptContext(a.request.requestId, reply);
    expect(s.memory.contextView().checking).toBe(true);
    s.memory.chooseTemple(id(8));
    expect(b.abort.signal.aborted).toBe(true);
    const c = s.memory.beginContext(true)!;
    expect(c.request.templeId).toBe(id(8));
    s.memory.acceptContext(b.request.requestId, await available(b.request));
    expect(s.memory.contextView().checking).toBe(true);
    s.memory.acceptContext(c.request.requestId, await available(c.request));
    expect(s.memory.contextView().templeId).toBe(id(8));
  });
  it("does not put changed bytes under an equal opaque identity", async () => {
    const s = await installed(),
      before = s.memory.contextView();
    await update(s, { title: "Different bytes" });
    expect(s.memory.contextView().roles).toBe(before.roles);
    expect(s.memory.contextView().hasCandidate).toBe(false);
  });
  it.each(["unavailable", "authentication-required"] as const)(
    "%s is not a denial and does not replace the accepted copy",
    async (kind) => {
      const s = await installed(),
        before = s.memory.contextView();
      const pending = s.memory.beginContext(true)!;
      s.memory.acceptContext(
        pending.request.requestId,
        await failure(pending.request, kind),
      );
      expect(s.memory.contextView().roles).toBe(before.roles);
    },
  );
  it("denial purges only context, pauses locals once, and later available values require adoption", async () => {
    const s = await installed();
    s.memory.apply("stolistes", local);
    let pending = s.memory.beginContext(true)!;
    s.memory.acceptContext(
      pending.request.requestId,
      await failure(pending.request, "denied"),
    );
    expect(s.memory.contextView()).toMatchObject({
      status: "denied",
      roles: null,
      suspendedCount: 1,
    });
    s.memory.apply("stolistes", local);
    pending = s.memory.beginContext(true)!;
    s.memory.acceptContext(
      pending.request.requestId,
      await failure(pending.request, "denied"),
    );
    expect(s.memory.readApplied()).toEqual({ stolistes: local });
    await update(s);
    expect(s.memory.contextView()).toMatchObject({
      status: "denied",
      roles: null,
      hasCandidate: true,
    });
  });
  it("requests content refresh only once without purging a valid context copy", async () => {
    const s = await installed(),
      pending = s.memory.beginContext(true)!,
      before = s.memory.contextView();
    expect(
      s.memory.acceptContext(
        pending.request.requestId,
        await failure(pending.request, "content-changed"),
      ).refreshContent,
    ).toBe(true);
    expect(s.memory.contextView().roles).toBe(before.roles);
    expect(s.memory.beginContext()).toBeNull();
    const retry = s.memory.beginContext(true)!;
    expect(retry).not.toBeNull();
    expect(
      s.memory.acceptContext(
        retry.request.requestId,
        await failure(retry.request, "content-changed"),
      ).refreshContent,
    ).toBe(false);
  });
  it("keeps picker choices on unavailable/auth replies and clears them only on a matched denial", async () => {
    const s = fixture(),
      pending = s.memory.beginContext()!;
    const request = pending.request;
    const reply = await parseTempleContextResponse(
      request,
      {
        version: 1,
        requestId: request.requestId,
        ownerId: request.expectedActorId,
        templeId: null,
        ritualId: request.ritualId,
        locale: "en",
        contentSha256: request.expectedContentSha256,
        kind: "temple-selection-required",
        temples: [{ templeId: id(8), name: "Synthetic choice" }],
      },
      binding.schema,
      transport,
    );
    expect(s.memory.acceptContext(request.requestId, reply).choices).toEqual([
      { templeId: id(8), name: "Synthetic choice" },
    ]);
    for (const kind of ["unavailable", "authentication-required"] as const) {
      const next = s.memory.beginContext(true)!;
      expect(
        s.memory.acceptContext(
          next.request.requestId,
          await failure(next.request, kind),
        ).choices,
      ).toBeUndefined();
    }
    const denied = s.memory.beginContext(true)!;
    expect(
      s.memory.acceptContext(
        denied.request.requestId,
        await failure(denied.request, "denied"),
      ).choices,
    ).toBeNull();
  });
  it("clock rollback drops context and pauses locals before the next view", async () => {
    const s = await installed();
    s.memory.apply("stolistes", local);
    s.advance(-1);
    expect(s.memory.contextView()).toMatchObject({
      status: "clock-rollback",
      roles: null,
      suspendedCount: 1,
    });
    expect(s.memory.readApplied()).toEqual({});
  });
  it("expiry while hidden is applied before the first reopened view", async () => {
    const s = await installed({ remaining: 100 });
    s.memory.apply("stolistes", local);
    s.memory.hide("hidden");
    s.advance(100);
    s.memory.adopt(pin, binding);
    expect(s.memory.contextView()).toMatchObject({
      status: "expired",
      roles: null,
      suspendedCount: 1,
    });
  });
  it("throttles automatic refresh, permits manual checks, and does not queue focus spam", async () => {
    const s = await installed();
    expect(s.memory.beginContext()).toBeNull();
    const pending = s.memory.beginContext(true)!;
    expect(s.memory.beginContext(true)).toBeNull();
    s.memory.finishContext(pending.request.requestId);
    s.advance(60_000);
    expect(s.memory.beginContext()).not.toBeNull();
  });
  it.each(["fresh", "detached"] as const)(
    "%s denial keeps document-based local choices active",
    async (status) => {
      const s = fixture();
      if (status === "detached") s.memory.detachContext();
      s.memory.apply("stolistes", local);
      const pending = s.memory.beginContext(true)!;
      expect(
        s.memory.acceptContext(
          pending.request.requestId,
          await failure(pending.request, "denied"),
        ).baselineChanged,
      ).toBe(false);
      expect(s.memory.readApplied()).toEqual({ stolistes: local });
      expect(s.memory.contextView().suspendedCount).toBe(0);
      s.memory.chooseTemple(id(8));
      expect(s.memory.readApplied()).toEqual({ stolistes: local });
    },
  );
  it("detaching pauses local choices without deleting unfinished input and permits reapply", async () => {
    const s = await installed();
    s.memory.apply("stolistes", local);
    s.memory.writeDraft("stolistes", {
      fingerprint: "own",
      draft: { ...local, title: "My unfinished title" },
      preset: "custom",
    });
    s.memory.detachContext();
    expect(s.memory.contextView()).toMatchObject({
      status: "detached",
      roles: null,
      suspendedCount: 1,
    });
    expect(s.memory.readApplied()).toEqual({});
    expect(s.memory.readDraft("stolistes", "own")?.draft.title).toBe(
      "My unfinished title",
    );
    s.memory.reapplySuspended();
    expect(s.memory.readApplied()).toEqual({ stolistes: local });
  });
  it.each(["denied", "unavailable"] as const)(
    "throttles completed %s checks without any copied defaults",
    async (kind) => {
      const s = fixture(),
        pending = s.memory.beginContext()!;
      s.advance(100);
      s.memory.acceptContext(
        pending.request.requestId,
        await failure(pending.request, kind),
      );
      expect(s.memory.beginContext()).toBeNull();
      s.advance(59_999);
      expect(s.memory.beginContext()).toBeNull();
      s.advance(1);
      expect(s.memory.beginContext()).not.toBeNull();
    },
  );
  it("an aborted first check does not throttle the resumed check", () => {
    const s = fixture(),
      pending = s.memory.beginContext()!;
    s.memory.hide("hidden");
    expect(pending.abort.signal.aborted).toBe(true);
    s.memory.adopt(pin, binding);
    expect(s.memory.beginContext()).not.toBeNull();
  });
  it("rejects changed bytes under the same candidate identity", async () => {
    const s = await installed();
    await update(s, { identity: "e".repeat(64), title: "Candidate" });
    await update(s, {
      identity: "e".repeat(64),
      title: "Conflicting candidate",
    });
    s.memory.adoptContextCandidate();
    expect(s.memory.contextView().roles?.[0].binding).toEqual({
      kind: "holder",
      title: "Candidate",
    });
  });
  it("document-default recovery detaches, removes locals and prevents automatic checks", async () => {
    const s = await installed();
    s.memory.apply("stolistes", local);
    s.memory.resetToDocumentDefaults();
    expect(s.memory.contextView()).toMatchObject({
      status: "detached",
      roles: null,
      suspendedCount: 0,
    });
    expect(s.memory.readApplied()).toEqual({});
    expect(s.memory.beginContext()).toBeNull();
    const manual = s.memory.beginContext(true)!;
    expect(manual).not.toBeNull();
    s.memory.finishContext(manual.request.requestId);
    s.memory.chooseTemple(id(5));
    expect(s.memory.beginContext(true)).not.toBeNull();
  });
  it.each([false, true])(
    "discard removes only drafts present at pause (edited later: %s)",
    async (newEdit) => {
      const s = await installed();
      s.memory.apply("stolistes", local);
      const draft = {
        fingerprint: "own",
        draft: local,
        preset: "custom" as const,
      };
      s.memory.writeDraft("stolistes", draft);
      await update(s, { identity: "e".repeat(64) });
      s.memory.adoptContextCandidate();
      if (newEdit)
        s.memory.writeDraft("stolistes", {
          ...draft,
          draft: { ...local, title: "New draft" },
        });
      s.memory.discardSuspended();
      expect(s.memory.readDraft("stolistes", "own")?.draft.title).toBe(
        newEdit ? "New draft" : undefined,
      );
      expect(s.memory.contextView().suspendedCount).toBe(0);
    },
  );
  it("retained memory never acquires ritual prose, titles, URLs, JSON or unknown metadata fields", async () => {
    const s = fixture();
    s.memory.adopt(
      {
        ...pin,
        prose: "Never retain this ritual prose",
        url: "blob:secret",
      } as ParticipantReadingPin,
      { ...binding, contentJson: "Do not keep JSON" } as typeof binding,
    );
    const encoded = JSON.stringify(s.memory);
    for (const excluded of [
      "Never retain this ritual prose",
      "blob:secret",
      "Do not keep JSON",
    ])
      expect(encoded).not.toContain(excluded);
  });
});

// @vitest-environment node
import { createHash } from "node:crypto";
import { createSecrets, staticKeyring } from "@gadicc/loom/secrets";
import { and, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTempleContextFixture } from "../../tests/templeContextFixture";
import * as schema from "../db/schema";
import { createRitualNodeId } from "../doc/ritualNodeIds";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { canonicalRole } from "../doc/ritualRoles";
import { createUuidV7 } from "../lib/ids";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "../offline/lease";
import { createTempleContextHttpHandler } from "../offline/templeContextHttp";
import {
  parseTempleContextResponse,
  readTempleContextResponse,
} from "../offline/templeContextTransport";
import type { OfficerOperation } from "./officerCommands";
import type { OfficerSqlDatabase } from "./officerRead";
import * as databaseClock from "./officerSqlRows";
import { createSqlOfficerWriter } from "./officerWrite";
import { createSqlTempleParticipantDefaultReader } from "./participantDefaultsSql";
import { createSqlParticipantSettingsService } from "./participantSettingsSql";
import { createSqlTempleContextIssuer } from "./templeContextIssuerSql";
import { createSqlTempleContextWithdrawalService } from "./templeContextWithdrawalSql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));
let fixture: Awaited<ReturnType<typeof createTempleContextFixture>>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const queries: string[] = [];
beforeAll(async () => {
  fixture = await createTempleContextFixture();
  db = drizzle(fixture.client, {
    schema,
    logger: {
      logQuery(q) {
        queries.push(q);
      },
    },
  });
});
afterAll(async () => {
  await fixture?.close();
});
const transport = { status: 200, sameOrigin: true, uncached: true };
function purposes(byte = 7) {
  const secrets = createSecrets({
    keys: staticKeyring({ 1: new Uint8Array(32).fill(byte) }),
  });
  return {
    context: secrets.purpose("temple-ritual-defaults.context-identity.v1"),
    withdrawal: secrets.purpose(
      "temple-ritual-defaults.withdrawal-identity.v1",
    ),
  };
}
const hash = (s: string) =>
  createHash("sha256").update(s, "utf8").digest("hex");
function content(refs: [string, string][] = [["stolistes", "title"]]) {
  return JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: Object.fromEntries(
      refs.map(([role]) => [
        canonicalRole(role),
        createEnglishParticipantSettings({ title: "Frater", preset: "he" }),
      ]),
    ),
    children: [
      { type: "text", value: "Synthetic שלום." },
      ...refs.map(([role, form]) => ({
        type: "person",
        referenceId: createRitualNodeId(),
        role,
        form,
      })),
    ],
  });
}
async function seed(refs?: [string, string][]) {
  const actor = createUuidV7(),
    admin = createUuidV7(),
    holder = createUuidV7(),
    outsider = createUuidV7(),
    templeId = createUuidV7(),
    membershipId = createUuidV7(),
    actorMembership = createUuidV7(),
    ritualId = createUuidV7(),
    revisionId = createUuidV7(),
    artifactId = createUuidV7(),
    termId = createUuidV7(),
    appointmentId = createUuidV7();
  await db.insert(schema.user).values(
    [actor, admin, holder, outsider].map((id) => ({
      id,
      name: "Private synthetic name",
      email: `${id}@example.invalid`,
    })),
  );
  await db.insert(schema.temples).values({
    id: templeId,
    name: "Private synthetic temple",
    slug: `default-${templeId}`,
  });
  await db.insert(schema.templeMemberships).values([
    {
      id: actorMembership,
      userId: actor,
      templeId,
      grade: 0,
      addedAt: new Date(),
    },
    {
      id: createUuidV7(),
      userId: admin,
      templeId,
      grade: 0,
      admin: true,
      addedAt: new Date(),
    },
    {
      id: membershipId,
      userId: holder,
      templeId,
      grade: 0,
      addedAt: new Date(),
      motto: "Private synthetic motto",
    },
  ]);
  const bytes = content(refs),
    source = "Synthetic source.",
    now = new Date();
  await db.insert(schema.rituals).values({
    id: ritualId,
    title: "Private synthetic ritual",
    creatorId: admin,
    scope: "temple",
    templeId,
    minGrade: 0,
  });
  await db.insert(schema.ritualRevisions).values({
    id: revisionId,
    ritualId,
    authorId: admin,
    source,
    sourceSha256: hash(source),
    sourceFormat: "synthetic",
    sourceFormatVersion: "1",
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.ritualCompiledArtifacts).values({
    id: artifactId,
    revisionId,
    sourceSha256: hash(source),
    compilerVersion: "synthetic-fixture",
    outputFormat: "json-rich-text",
    outputFormatVersion: "2",
    transformations: [],
    compiledAt: now,
    contentJson: bytes,
    contentSha256: hash(bytes),
  });
  await db
    .update(schema.rituals)
    .set({
      currentRevisionId: revisionId,
      currentCompiledArtifactId: artifactId,
    })
    .where(eq(schema.rituals.id, ritualId));
  const request = {
    version: 1 as const,
    requestId: createUuidV7(),
    expectedActorId: actor,
    templeId,
    ritualId,
    locale: "en" as const,
    expectedContentSha256: hash(bytes),
  };
  const s = {
    actor,
    admin,
    holder,
    outsider,
    templeId,
    membershipId,
    actorMembership,
    ritualId,
    revisionId,
    artifactId,
    termId,
    appointmentId,
    bytes,
    request,
  };
  return {
    ...s,
    read: createSqlTempleParticipantDefaultReader(db, async () => actor),
    publish: (operations: readonly OfficerOperation[], expectedRevision = 0) =>
      createSqlOfficerWriter(
        db,
        async () => admin,
      )({
        version: 1,
        operationId: createUuidV7(),
        expectedActorId: admin,
        templeId,
        expectedRevision,
        note: null,
        operations,
      }),
    preferences: (
      title: string | null,
      pronouns: unknown = null,
      expectedRevision = 0,
    ) =>
      createSqlParticipantSettingsService(db, async () => holder).save({
        version: 1,
        expectedActorId: holder,
        templeId,
        membershipId,
        locale: "en",
        expectedRevision,
        title,
        pronouns,
      }),
  };
}
type Seed = Awaited<ReturnType<typeof seed>>;
const term = (s: Seed): OfficerOperation => ({
  kind: "addTerm",
  id: s.termId,
  label: "Synthetic installation",
  timeZone: "Asia/Jerusalem",
  startsAt: "2020-01-01T00:00:00.000Z",
  endsAt: null,
});
const appoint = (
  s: Seed,
  office = "stolistes",
  id = s.appointmentId,
): Extract<OfficerOperation, { kind: "appoint" }> => ({
  kind: "appoint",
  id,
  termId: s.termId,
  membershipId: s.membershipId,
  office,
  startsAt: null,
  endsAt: null,
});
async function installed(s: Seed) {
  expect(await s.publish([term(s), appoint(s)])).toMatchObject({ ok: true });
}

async function issue(s: Seed, extra: Record<string, unknown> = {}, byte = 7) {
  return createSqlTempleContextIssuer(
    db,
    async () => s.actor,
    purposes(byte),
  )({ ...s.request, ...extra });
}
async function available(
  s: Seed,
  extra: Record<string, unknown> = {},
  byte = 7,
) {
  const reply = await issue(s, extra, byte);
  expect(reply).toMatchObject({ kind: "available" });
  if (reply?.kind !== "available") throw Error("Synthetic context unavailable");
  const accepted = await parseTempleContextResponse(
    { ...s.request, ...extra },
    reply,
    readRitualParticipantBindingSchema(s.bytes)!,
    transport,
  );
  expect(accepted?.kind).toBe("available");
  return reply;
}
describe("actual migrated online context issuance", () => {
  it("round-trips actual SQL, private HTTP and the actual portable client acceptance parser", async () => {
    const s = await seed();
    await installed(s);
    await s.preferences("Soror");
    const handler = createTempleContextHttpHandler(
      createSqlTempleContextIssuer(db, async () => s.actor, purposes()),
    );
    const response = await handler(
      new Request("https://example.invalid/api/rituals/temple-context", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(s.request),
      }),
    );
    expect(response.headers.get("cache-control")).toBe(
      "private, no-store, max-age=0",
    );
    const accepted = await readTempleContextResponse(
      response,
      s.request,
      readRitualParticipantBindingSchema(s.bytes)!,
      transport,
    );
    expect(accepted?.kind).toBe("available");
    if (accepted?.kind !== "available")
      throw Error("Expected accepted context");
    expect(accepted.projection.roles[0].binding).toEqual({
      kind: "holder",
      title: "Soror",
    });
    expect(
      accepted.authorization.expiresAtMs - accepted.authorization.checkedAtMs,
    ).toBe(OFFLINE_AUTHORIZATION_WINDOW_MS);
    expect(accepted.authorization.respondedAtMs).toBeGreaterThanOrEqual(
      accepted.authorization.checkedAtMs,
    );
    expect(accepted.authorization.contextIdentity).toMatch(/^[0-9a-f]{64}$/);
    expect(accepted.authorization.withdrawalIdentity).toMatch(/^[0-9a-f]{64}$/);
    const bytes = JSON.stringify(accepted);
    for (const privateValue of [
      s.membershipId,
      s.appointmentId,
      s.artifactId,
      s.revisionId,
      s.holder,
      "Private synthetic",
      "baselineTag",
      "settingsRevision",
      "nextTransition",
      "lm1.",
    ])
      expect(bytes).not.toContain(privateValue);
  });
  it("gives two authorized members the same identities, never an actor-bound MAC", async () => {
    const s = await seed();
    await installed(s);
    await s.preferences("Soror");
    const first = await available(s);
    const second = await createSqlTempleContextIssuer(
      db,
      async () => s.holder,
      purposes(),
    )({ ...s.request, expectedActorId: s.holder, requestId: createUuidV7() });
    expect(second?.kind).toBe("available");
    if (second?.kind !== "available") throw Error("Expected second member");
    expect(second.contextJson).toBe(first.contextJson);
    expect(second.authorization.contextIdentity).toBe(
      first.authorization.contextIdentity,
    );
    expect(second.authorization.withdrawalIdentity).toBe(
      first.authorization.withdrawalIdentity,
    );
    expect(second.authorization.leaseId).not.toBe(first.authorization.leaseId);
  });
  it("distinguishes ordinary settings changes from explicit withdrawal and key rotation", async () => {
    const s = await seed();
    await installed(s);
    const a = await available(s);
    await s.preferences("Soror");
    const b = await available(s);
    expect(b.authorization.contextIdentity).not.toBe(
      a.authorization.contextIdentity,
    );
    expect(b.authorization.withdrawalIdentity).toBe(
      a.authorization.withdrawalIdentity,
    );
    const withdrawal = createSqlTempleContextWithdrawalService(
      db,
      async () => s.admin,
    );
    expect(
      await withdrawal.withdraw({
        version: 1,
        templeId: s.templeId,
        expectedActorId: s.admin,
        expectedGeneration: 0,
      }),
    ).toMatchObject({ ok: true });
    const c = await available(s);
    expect(c.authorization.contextIdentity).toBe(
      b.authorization.contextIdentity,
    );
    expect(c.authorization.withdrawalIdentity).not.toBe(
      b.authorization.withdrawalIdentity,
    );
    const d = await available(s, {}, 8);
    expect(d.authorization.contextIdentity).not.toBe(
      c.authorization.contextIdentity,
    );
    expect(d.authorization.withdrawalIdentity).not.toBe(
      c.authorization.withdrawalIdentity,
    );
  });
  it("withdraws departed former-holder copies and cascades only their self settings", async () => {
    const s = await seed();
    await installed(s);
    await s.preferences("Soror");
    const a = await available(s);
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    const b = await available(s);
    expect(b.authorization.contextIdentity).not.toBe(
      a.authorization.contextIdentity,
    );
    expect(b.authorization.withdrawalIdentity).not.toBe(
      a.authorization.withdrawalIdentity,
    );
    expect(JSON.parse(b.contextJson).roles[0].binding).toEqual({
      kind: "unassigned",
    });
    expect(
      await db
        .select()
        .from(schema.templeParticipantSettings)
        .where(
          eq(schema.templeParticipantSettings.membershipId, s.membershipId),
        ),
    ).toEqual([]);
    await expect(
      db.delete(schema.user).where(eq(schema.user.id, s.holder)),
    ).rejects.toThrow();
    await expect(
      db
        .delete(schema.templeMembershipPeriods)
        .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId)),
    ).rejects.toThrow();
    await expect(
      db
        .delete(schema.templeOfficerAppointments)
        .where(eq(schema.templeOfficerAppointments.id, s.appointmentId)),
    ).rejects.toThrow();
    await db.insert(schema.templeMemberships).values({
      id: createUuidV7(),
      userId: s.holder,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    const rejoined = await available(s);
    expect(rejoined.contextJson).toBe(b.contextJson);
    expect(rejoined.authorization.withdrawalIdentity).toBe(
      b.authorization.withdrawalIdentity,
    );
  });
  it("ignores departures of people who never held an appointment", async () => {
    const s = await seed();
    await installed(s);
    const a = await available(s);
    const membership = createUuidV7();
    await db.insert(schema.templeMemberships).values({
      id: membership,
      userId: s.outsider,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, membership));
    const b = await available(s);
    expect(b.authorization.withdrawalIdentity).toBe(
      a.authorization.withdrawalIdentity,
    );
    expect(b.authorization.contextIdentity).toBe(
      a.authorization.contextIdentity,
    );
  });
  it("bootstrap derives only the actual locked temple and rejects missing/unreadable scope uniformly", async () => {
    const s = await seed();
    const a = await available(s, { templeId: null });
    expect(a.templeId).toBe(s.templeId);
    const issuer = createSqlTempleContextIssuer(
      db,
      async () => s.outsider,
      purposes(),
    );
    for (const ritualId of [s.ritualId, createUuidV7()])
      expect(
        await issuer({
          ...s.request,
          expectedActorId: s.outsider,
          templeId: null,
          ritualId,
        }),
      ).toMatchObject({ kind: "denied", templeId: null });
  });
  it("returns only own id/name choices for readable non-temple content, and reauthorizes selection", async () => {
    const s = await seed();
    await db
      .update(schema.rituals)
      .set({ scope: "public", templeId: null, minGrade: null })
      .where(eq(schema.rituals.id, s.ritualId));
    const reply = await issue(s, { templeId: null });
    expect(reply).toEqual({
      version: 1,
      requestId: s.request.requestId,
      ownerId: s.actor,
      templeId: null,
      ritualId: s.ritualId,
      locale: "en",
      contentSha256: s.request.expectedContentSha256,
      kind: "temple-selection-required",
      temples: [{ templeId: s.templeId, name: "Private synthetic temple" }],
    });
    expect(await available(s)).toMatchObject({ templeId: s.templeId });
    expect(await issue(s, { templeId: createUuidV7() })).toMatchObject({
      kind: "denied",
    });
    await db
      .update(schema.temples)
      .set({ name: "界".repeat(24000) })
      .where(eq(schema.temples.id, s.templeId));
    expect(await issue(s, { templeId: null })).toMatchObject({
      kind: "unavailable",
    });
  });
  it("refuses an over-cap membership picker instead of truncating own choices", async () => {
    const s = await seed();
    await db
      .update(schema.rituals)
      .set({ scope: "public", templeId: null, minGrade: null })
      .where(eq(schema.rituals.id, s.ritualId));
    const temples = Array.from({ length: 128 }, () => ({
      id: createUuidV7(),
      name: "Synthetic extra choice",
      slug: createUuidV7(),
    }));
    await db.insert(schema.temples).values(temples);
    await db.insert(schema.templeMemberships).values(
      temples.map((temple) => ({
        id: createUuidV7(),
        templeId: temple.id,
        userId: s.actor,
        grade: 0,
        addedAt: new Date(),
      })),
    );
    expect(await issue(s, { templeId: null })).toMatchObject({
      kind: "unavailable",
    });
  });
  it("binds account and pinned content before using any private settings", async () => {
    const s = await seed();
    const unauth = createSqlTempleContextIssuer(
      db,
      async () => null,
      purposes(),
    );
    expect(await unauth(s.request)).toMatchObject({
      kind: "authentication-required",
    });
    const changed = createSqlTempleContextIssuer(
      db,
      async () => s.holder,
      purposes(),
    );
    expect(await changed(s.request)).toMatchObject({
      kind: "authentication-required",
    });
    queries.length = 0;
    expect(
      await issue(s, { expectedContentSha256: "f".repeat(64) }),
    ).toMatchObject({ kind: "content-changed" });
    expect(queries.join("\n")).not.toContain(
      'from "temple_participant_settings"',
    );
  });
  it.each([
    { bootstrap: false, substitute: false },
    { bootstrap: true, substitute: false },
    { bootstrap: false, substitute: true },
    { bootstrap: true, substitute: true },
  ])(
    "rechecks exact selected enrollment after the clock: %j",
    async ({ bootstrap, substitute }) => {
      const s = await seed();
      await installed(s);
      const otherTemple = createUuidV7(),
        otherMembership = createUuidV7(),
        replacementPeriod = createUuidV7();
      await db.insert(schema.temples).values({
        id: otherTemple,
        name: "Synthetic independent enrollment",
        slug: `independent-${otherTemple}`,
      });
      await db.insert(schema.templeMemberships).values({
        id: otherMembership,
        userId: s.actor,
        templeId: otherTemple,
        grade: 0,
        addedAt: new Date(),
      });
      const open = await db
        .select({ id: schema.templeMembershipPeriods.membershipId })
        .from(schema.templeMembershipPeriods)
        .where(isNull(schema.templeMembershipPeriods.leftAt));
      for (const id of [otherMembership, s.actorMembership, s.membershipId])
        expect(open.map((row) => row.id)).toContain(id);
      const [admin] = await db
        .select({ id: schema.templeMembershipPeriods.membershipId })
        .from(schema.templeMembershipPeriods)
        .where(
          and(
            eq(schema.templeMembershipPeriods.userId, s.admin),
            eq(schema.templeMembershipPeriods.templeId, s.templeId),
            isNull(schema.templeMembershipPeriods.leftAt),
          ),
        );
      expect(admin).toBeDefined();
      const request = { ...s.request, templeId: bootstrap ? null : s.templeId };
      expect(await issue(s, { templeId: request.templeId })).toMatchObject({
        kind: "available",
        templeId: s.templeId,
      });
      let active:
        | Parameters<Parameters<typeof db.transaction>[0]>[0]
        | undefined;
      const observed: OfficerSqlDatabase = {
        transaction: (work, config) =>
          db.transaction(async (tx) => {
            active = tx;
            return work(tx);
          }, config),
      };
      const originalClock = databaseClock.officerDatabaseClock;
      let injected = false;
      const mac = vi.fn(async () => "Synthetic unreachable fingerprint");
      const clock = vi
        .spyOn(databaseClock, "officerDatabaseClock")
        .mockImplementation(async (reader, templeId) => {
          const sampled = await originalClock(reader, templeId);
          if (!injected) {
            injected = true;
            if (!active) throw Error("Missing owned boundary transaction");
            await active.execute(
              sql`update public.temple_membership_periods set left_at=greatest(date_trunc('milliseconds',clock_timestamp()),recorded_at) where membership_id=${s.actorMembership}`,
            );
            if (substitute)
              await active.insert(schema.templeMembershipPeriods).values({
                membershipId: replacementPeriod,
                userId: s.actor,
                templeId: s.templeId,
                recordedAt: new Date(),
                grade: 0,
                admin: false,
                addedAt: new Date(),
              });
          }
          return sampled;
        });
      queries.length = 0;
      try {
        // Actual SQL predicate/control flow only; independent native connections
        // separately certify visibility while the issuer waits on its counter.
        const reply = await createSqlTempleContextIssuer(
          observed,
          async () => s.actor,
          { context: { mac }, withdrawal: { mac } },
        )(request);
        expect(injected).toBe(true);
        expect(reply).toEqual({
          version: 1,
          requestId: request.requestId,
          ownerId: s.actor,
          templeId: request.templeId,
          ritualId: s.ritualId,
          locale: "en",
          contentSha256: s.request.expectedContentSha256,
          kind: "denied",
        });
        expect(mac).not.toHaveBeenCalled();
        expect(clock).toHaveBeenCalledTimes(1);
        const clockQuery = queries.findIndex((q) =>
          q.includes("clock_timestamp()"),
        );
        const recheck = queries.findIndex((q) =>
          q.includes(
            'from "temple_memberships" inner join "temple_membership_periods"',
          ),
        );
        expect(clockQuery).toBeGreaterThanOrEqual(0);
        expect(recheck).toBeGreaterThan(clockQuery);
        expect(queries[recheck]).not.toMatch(/ for /i);
        expect(queries.join("\n")).not.toContain(
          '"context_withdrawal_generation"',
        );
      } finally {
        clock.mockRestore();
      }
      const [restored] = await db
        .select({ leftAt: schema.templeMembershipPeriods.leftAt })
        .from(schema.templeMembershipPeriods)
        .where(
          eq(schema.templeMembershipPeriods.membershipId, s.actorMembership),
        );
      expect(restored.leftAt).toBeNull();
      expect(
        await db
          .select({ id: schema.templeMembershipPeriods.membershipId })
          .from(schema.templeMembershipPeriods)
          .where(
            eq(schema.templeMembershipPeriods.membershipId, replacementPeriod),
          ),
      ).toEqual([]);
    },
  );
  it.each(["backwards", "deadline", "invalid-first", "invalid-response"])(
    "refuses exhausted or inconsistent database clocks: %s",
    async (mode) => {
      const s = await seed();
      const first = Date.now(),
        second =
          mode === "backwards"
            ? first - 1
            : mode === "deadline"
              ? first + OFFLINE_AUTHORIZATION_WINDOW_MS
              : NaN;
      const clock = vi.spyOn(databaseClock, "officerDatabaseClock");
      try {
        clock
          .mockResolvedValueOnce(mode === "invalid-first" ? NaN : first)
          .mockResolvedValueOnce(second);
        expect(await issue(s)).toMatchObject({ kind: "unavailable" });
      } finally {
        clock.mockRestore();
      }
    },
  );
  it("reports missing keys as unavailable, not a denial", async () => {
    const s = await seed();
    const missing = {
      mac: async () => {
        throw Error("Synthetic missing key");
      },
    };
    expect(
      await createSqlTempleContextIssuer(db, async () => s.actor, {
        context: missing,
        withdrawal: missing,
      })(s.request),
    ).toMatchObject({ kind: "unavailable" });
  });
});

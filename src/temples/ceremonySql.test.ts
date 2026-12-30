// @vitest-environment node
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCeremonyServiceSubject } from "../../tests/ceremonyServiceFixtures";
import { createTempleCeremonyFixture } from "../../tests/templeCeremonyFixture";
import * as schema from "../db/schema";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { purgeRitual } from "../doc/sqlPurge";
import { createUuidV7 as id } from "../lib/ids";
import { createSqlCeremonyConsentService } from "./ceremonyConsentSql";
import { readCeremonyPayloadJson } from "./ceremonyPayload";
import { createSqlCeremonyService } from "./ceremonySql";
import { createSqlParticipantSettingsService } from "./participantSettingsSql";

vi.mock("server-only", () => ({}));
let fixture: Awaited<ReturnType<typeof createTempleCeremonyFixture>>;
let db: ReturnType<typeof drizzle<typeof schema>>;
beforeAll(async () => {
  fixture = await createTempleCeremonyFixture();
  db = drizzle(fixture.client, { schema });
});
afterAll(async () => {
  await fixture?.close();
});
const hash = (s: string) =>
  createHash("sha256").update(s, "utf8").digest("hex");
const seed = (reverseSource = false) =>
  createCeremonyServiceSubject(db, reverseSource);
describe("actual migrated ceremony consent and immutable publication", () => {
  it("starts off without creating a counter; first explicit opt-in creates it", async () => {
    const s = await seed();
    expect(await s.copy.read(s.target)).toEqual({
      ok: true,
      unchanged: true,
      snapshot: {
        templeId: s.templeId,
        membershipId: s.membershipId,
        allowed: false,
        revision: 0,
        noticeVersion: null,
      },
    });
    expect(
      await db
        .select()
        .from(schema.templeOfficerHistories)
        .where(eq(schema.templeOfficerHistories.templeId, s.templeId)),
    ).toHaveLength(0);
    const enabled = await s.enable();
    expect(enabled).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: { allowed: true, revision: 1, noticeVersion: 1 },
    });
    expect(await s.enable()).toMatchObject({
      ok: true,
      unchanged: true,
      snapshot: { revision: 1 },
    });
  });
  it("requires self identity/current enrollment, including global admins", async () => {
    const s = await seed();
    await db
      .insert(schema.userAccess)
      .values({ userId: s.outsider, admin: true });
    expect(
      await createSqlCeremonyConsentService(db, async () => s.admin).read({
        ...s.target,
        expectedActorId: s.admin,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      await createSqlCeremonyService(db, async () => s.outsider).create({
        ...s.create,
        expectedActorId: s.outsider,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      await s.copy.read({ ...s.target, expectedActorId: s.admin }),
    ).toEqual({ ok: false, code: "ACCOUNT_CHANGED" });
  });
  it("copies only permitted projected components, with no private metadata in source", async () => {
    const s = await seed();
    expect((await s.preferences()).ok).toBe(true);
    expect((await s.preferences(s.other, s.otherMembership)).ok).toBe(true);
    expect((await s.enable()).ok).toBe(true);
    const command = await s.setup(),
      published = await s.service.publish(command);
    expect(published.ok).toBe(true);
    if (!published.ok) return;
    const read = await s.service.read({
      version: 1,
      expectedActorId: s.admin,
      pin: published.pin,
    });
    expect(read.ok).toBe(true);
    if (!read.ok || !read.source) return;
    const owned = readRitualParticipantBindingSchema(s.content)!;
    const parsed = readCeremonyPayloadJson(read.source, owned, published.pin);
    expect(parsed).not.toBeNull();
    expect(parsed?.roles[0].binding).toEqual({ kind: "value", title: "Soror" });
    expect(parsed?.roles[1].binding).toEqual({ kind: "fallback" });
    expect(hash(read.source)).toBe(published.payloadSha256);
    for (const forbidden of [
      s.membershipId,
      s.otherMembership,
      s.artifactId,
      "settingsRevision",
      "membershipId",
      "lineage",
    ])
      expect(read.source).not.toContain(forbidden);
    expect(await s.service.publish(command)).toMatchObject({
      ...published,
      replayed: true,
    });
  });
  it("revokes every revision and all role lineage, preserving metadata/date and inert consent facts", async () => {
    const s = await seed();
    await s.preferences();
    await s.preferences(s.other, s.otherMembership);
    await s.enable();
    await s.enable(s.other, s.otherMembership);
    const first = await s.setup(),
      p1 = await s.service.publish(first);
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;
    const second = { ...first, expectedHeadVersion: 3, operationId: id() },
      p2 = await s.service.publish(second);
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;
    expect(
      await db
        .select()
        .from(schema.templeCeremonyLineage)
        .where(
          eq(schema.templeCeremonyLineage.ceremonyId, s.create.ceremonyId),
        ),
    ).toHaveLength(4);
    expect(
      await s.copy.set({
        ...s.target,
        expectedRevision: 1,
        allowed: false,
        noticeVersion: null,
      }),
    ).toMatchObject({ ok: true, snapshot: { revision: 2, allowed: false } });
    expect(
      await db
        .select()
        .from(schema.templeCeremonyLineage)
        .where(
          eq(schema.templeCeremonyLineage.ceremonyId, s.create.ceremonyId),
        ),
    ).toHaveLength(0);
    const rows = await db
      .select()
      .from(schema.templeCeremonyPayloads)
      .where(eq(schema.templeCeremonyPayloads.ceremonyId, s.create.ceremonyId));
    expect(rows.map((r) => r.source)).toEqual([null, null]);
    expect(await s.service.publish(first)).toMatchObject({
      ok: true,
      replayed: true,
      withdrawn: true,
      pin: p1.pin,
      payloadSha256: p1.payloadSha256,
    });
    expect(
      await s.copy.set({
        ...s.target,
        expectedRevision: 1,
        allowed: true,
        noticeVersion: 1,
      }),
    ).toEqual({ ok: false, code: "REVISION_CHANGED" });
    expect(
      await s.copy.set({
        ...s.target,
        expectedRevision: 2,
        allowed: true,
        noticeVersion: 1,
      }),
    ).toMatchObject({ ok: true, snapshot: { revision: 3 } });
    expect(await s.service.publish(first)).toMatchObject({
      ok: true,
      replayed: true,
      withdrawn: true,
    });
    expect(
      await s.service.head({
        version: 1,
        expectedActorId: s.admin,
        ceremonyId: s.create.ceremonyId,
        afterRevision: 0,
      }),
    ).toMatchObject({
      ok: true,
      snapshot: { headVersion: 4, latestRevision: 2 },
      revisions: [
        {
          revision: 1,
          performanceInstantMs: 0,
          timeZone: "UTC",
          withdrawn: true,
        },
        { revision: 2, withdrawn: true },
      ],
    });
  });
  it("raw consent revoke has the same retirement effect; consent deletion cannot reset CAS", async () => {
    const s = await seed();
    await s.preferences();
    await s.enable();
    const command = await s.setup(),
      pub = await s.service.publish(command);
    expect(pub.ok).toBe(true);
    if (!pub.ok) return;
    await db
      .update(schema.templeCeremonyConsents)
      .set({ allowed: false, noticeVersion: null, revision: 2 })
      .where(eq(schema.templeCeremonyConsents.membershipId, s.membershipId));
    const read = await s.service.read({
      version: 1,
      expectedActorId: s.admin,
      pin: pub.pin,
    });
    expect(read).toMatchObject({
      ok: true,
      source: null,
      tombstone: {
        kind: "withdrawn",
        pin: pub.pin,
        payloadSha256: pub.payloadSha256,
      },
    });
    await expect(
      db
        .delete(schema.templeCeremonyConsents)
        .where(eq(schema.templeCeremonyConsents.membershipId, s.membershipId)),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`truncate public.temple_ceremony_consents`),
    ).rejects.toThrow();
  });
  it("raw membership departure retires copied values without deleting history or reviving on rejoin", async () => {
    const s = await seed();
    await s.preferences();
    await s.enable();
    const command = await s.setup(),
      pub = await s.service.publish(command);
    expect(pub.ok).toBe(true);
    if (!pub.ok) return;
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    expect(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.pin,
      }),
    ).toMatchObject({ ok: true, source: null });
    expect(
      await s.service.publish({
        ...command,
        expectedHeadVersion: 3,
        operationId: id(),
      }),
    ).toEqual({ ok: false, code: "STALE_BINDING" });
    const replacement = id();
    await db.insert(schema.templeMemberships).values({
      id: replacement,
      userId: s.member,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    expect(
      await s.copy.read({ ...s.target, membershipId: replacement }),
    ).toMatchObject({ ok: true, snapshot: { revision: 0, allowed: false } });
    expect(await s.copy.read(s.target)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });
  it("withdraws after content access loss, idempotently and without loading wording", async () => {
    const s = await seed();
    await s.preferences();
    await s.enable();
    const command = await s.setup(),
      pub = await s.service.publish(command);
    expect(pub.ok).toBe(true);
    if (!pub.ok) return;
    // Temple admins read their own temple grades. Move to an unjoined group to
    // exercise genuine content-access loss while preserving temple administration.
    const groupId = id();
    await db
      .insert(schema.userGroups)
      .values({ id: groupId, name: "Synthetic private group" });
    await db
      .update(schema.rituals)
      .set({
        scope: "group",
        groupId,
        templeId: null,
        minGrade: null,
        creatorId: null,
      })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.pin,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      await s.service.head({
        version: 1,
        expectedActorId: s.admin,
        ceremonyId: s.create.ceremonyId,
        afterRevision: 0,
      }),
    ).toMatchObject({
      ok: true,
      revisions: [{ revision: 1, withdrawn: false }],
    });
    const request = {
      version: 1,
      expectedActorId: s.admin,
      pin: pub.pin,
      payloadSha256: pub.payloadSha256,
    };
    expect(await s.service.withdraw(request)).toMatchObject({
      ok: true,
      withdrawn: true,
    });
    expect(await s.service.withdraw(request)).toMatchObject({
      ok: true,
      withdrawn: true,
    });
  });
  it("reads and replays older pins even after current artifact disappears", async () => {
    const s = await seed();
    const command = await s.setup(),
      pub = await s.service.publish(command);
    expect(pub.ok).toBe(true);
    if (!pub.ok) return;
    await db
      .update(schema.rituals)
      .set({ currentCompiledArtifactId: null })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.pin,
      }),
    ).toMatchObject({ ok: true, payloadSha256: pub.payloadSha256 });
    expect(await s.service.publish(command)).toMatchObject({
      ok: true,
      replayed: true,
      pin: pub.pin,
    });
    expect(
      await s.service.publish({
        ...command,
        expectedHeadVersion: 3,
        operationId: id(),
      }),
    ).toEqual({ ok: false, code: "UNSUPPORTED_CONTENT" });
  });
  it("guards immutable receipts and source retirement against replacement and resurrection", async () => {
    const s = await seed();
    const command = await s.setup(),
      pub = await s.service.publish(command);
    expect(pub.ok).toBe(true);
    if (!pub.ok) return;
    const where = and(
      eq(schema.templeCeremonyPayloads.ceremonyId, s.create.ceremonyId),
      eq(schema.templeCeremonyPayloads.revision, 1),
    );
    const [payload] = await db
      .select()
      .from(schema.templeCeremonyPayloads)
      .where(where);
    await expect(
      db
        .update(schema.templeCeremonyPayloads)
        .set({ source: "replacement" })
        .where(where),
    ).rejects.toThrow();
    await expect(
      db.delete(schema.templeCeremonyPayloads).where(where),
    ).rejects.toThrow();
    await expect(
      db
        .update(schema.templeCeremonyRevisions)
        .set({ payloadSha256: "f".repeat(64) })
        .where(
          eq(schema.templeCeremonyRevisions.ceremonyId, s.create.ceremonyId),
        ),
    ).rejects.toThrow();
    expect(
      await s.service.withdraw({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.pin,
        payloadSha256: pub.payloadSha256,
      }),
    ).toMatchObject({ ok: true });
    await expect(
      db
        .update(schema.templeCeremonyPayloads)
        .set({ source: payload.source })
        .where(where),
    ).rejects.toThrow();
    expect(
      (await db.select().from(schema.templeCeremonyPayloads).where(where))[0]
        .source,
    ).toBeNull();
  });
  it("a raw source-clear retires every role lineage, including other members", async () => {
    const s = await seed();
    await s.preferences();
    await s.preferences(s.other, s.otherMembership);
    await s.enable();
    await s.enable(s.other, s.otherMembership);
    const command = await s.setup();
    expect((await s.service.publish(command)).ok).toBe(true);
    await db
      .update(schema.templeCeremonyPayloads)
      .set({ source: null })
      .where(eq(schema.templeCeremonyPayloads.ceremonyId, s.create.ceremonyId));
    expect(
      await db
        .select()
        .from(schema.templeCeremonyLineage)
        .where(
          eq(schema.templeCeremonyLineage.ceremonyId, s.create.ceremonyId),
        ),
    ).toHaveLength(0);
  });
  it("same-transaction source resurrection aborts atomically", async () => {
    const s = await seed(),
      command = await s.setup();
    expect((await s.service.publish(command)).ok).toBe(true);
    const target = eq(
      schema.templeCeremonyPayloads.ceremonyId,
      s.create.ceremonyId,
    );
    const [original] = await db
      .select()
      .from(schema.templeCeremonyPayloads)
      .where(target);
    await expect(
      db.transaction(async (tx) => {
        await tx
          .update(schema.templeCeremonyPayloads)
          .set({ source: null })
          .where(target);
        await tx
          .update(schema.templeCeremonyPayloads)
          .set({ source: original.source })
          .where(target);
      }),
    ).rejects.toThrow();
    expect(
      (await db.select().from(schema.templeCeremonyPayloads).where(target))[0]
        .source,
    ).toBe(original.source);
  });
  it("removes ceremony rows in the real ritual purge without blocking artifact deletion", async () => {
    const s = await seed();
    await s.preferences();
    await s.enable();
    const command = await s.setup();
    expect((await s.service.publish(command)).ok).toBe(true);
    const at = new Date();
    await db
      .update(schema.rituals)
      .set({ deletedAt: at, deletedById: s.admin, purgeAfter: at })
      .where(eq(schema.rituals.id, s.ritualId));
    const messages: string[] = [];
    const result = await purgeRitual({
      db,
      ritualId: s.ritualId,
      now: () => at,
      storage: {
        bucket: "synthetic-empty",
        deleteObject: async () => {},
        listPrefix: async () => [],
      },
      log: (message) => messages.push(message),
    });
    expect(result, JSON.stringify(messages)).toMatchObject({ kind: "purged" });
    expect(
      await db
        .select()
        .from(schema.templeCeremonies)
        .where(eq(schema.templeCeremonies.id, s.create.ceremonyId)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(schema.templeCeremonyRevisions)
        .where(
          eq(schema.templeCeremonyRevisions.ceremonyId, s.create.ceremonyId),
        ),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(schema.templeCeremonyPayloads)
        .where(
          eq(schema.templeCeremonyPayloads.ceremonyId, s.create.ceremonyId),
        ),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(schema.templeCeremonyLineage)
        .where(
          eq(schema.templeCeremonyLineage.ceremonyId, s.create.ceremonyId),
        ),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(schema.ritualCompiledArtifacts)
        .where(eq(schema.ritualCompiledArtifacts.id, s.artifactId)),
    ).toHaveLength(0);
  });
  it("canonicalizes reversed source declarations and first appearances through the actual owned schema", async () => {
    const s = await seed(true),
      owned = readRitualParticipantBindingSchema(s.content)!;
    expect(JSON.parse(s.content).children[0].role).toBe("stolistes");
    expect(Object.keys(JSON.parse(s.content).participantFallbacks)).toEqual([
      "stolistes",
      "candidate",
    ]);
    expect(owned.roles.map((row) => row.role)).toEqual([
      "candidate",
      "stolistes",
    ]);
    const created = await s.service.create(s.create);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.snapshot.draft.bindings.map((row) => row.role)).toEqual([
      "candidate",
      "stolistes",
    ]);
    const [stored] = await db
      .select({ bindings: schema.templeCeremonies.bindings })
      .from(schema.templeCeremonies)
      .where(eq(schema.templeCeremonies.id, s.create.ceremonyId));
    expect(stored.bindings).toEqual([
      { role: "candidate", kind: "fallback" },
      { role: "stolistes", kind: "fallback" },
    ]);
    const command = await s.setup();
    expect((await s.service.publish(command)).ok).toBe(true);
  });
  it("privacy reads and withdrawals do not depend on understanding a future draft binding", async () => {
    const s = await seed(),
      command = await s.setup(),
      pub = await s.service.publish(command);
    expect(pub.ok).toBe(true);
    if (!pub.ok) return;
    await db
      .update(schema.templeCeremonies)
      .set({
        headVersion: 4,
        bindings: [{ role: "candidate", kind: "future-binding" }],
      })
      .where(eq(schema.templeCeremonies.id, s.create.ceremonyId));
    const request = { version: 1, expectedActorId: s.admin, pin: pub.pin };
    expect(await s.service.read(request)).toMatchObject({
      ok: true,
      payloadSha256: pub.payloadSha256,
    });
    expect(
      await s.service.withdraw({
        ...request,
        payloadSha256: pub.payloadSha256,
      }),
    ).toMatchObject({ ok: true, withdrawn: true });
  });
  it("confirms matching creates, refuses changed reuse and preserves draft CAS semantics", async () => {
    const s = await seed();
    expect(await s.service.create(s.create)).toMatchObject({
      ok: true,
      replayed: false,
    });
    expect(
      await s.service.create(
        Object.fromEntries(Object.entries(s.create).reverse()),
      ),
    ).toMatchObject({ ok: true, replayed: true, snapshot: { headVersion: 1 } });
    expect(
      await s.service.create({ ...s.create, performanceInstantMs: 1 }),
    ).toEqual({ ok: false, code: "OPERATION_CONFLICT" });
    const request = {
      version: 1,
      expectedActorId: s.admin,
      ceremonyId: s.create.ceremonyId,
      expectedHeadVersion: 1,
      expectedContentSha256: s.create.expectedContentSha256,
      performanceInstantMs: 0,
      timeZone: "UTC",
      bindings: [
        { role: "candidate", kind: "fallback" },
        { role: "stolistes", kind: "fallback" },
      ],

      label: null,
    };
    expect(
      await s.service.saveDraft({ ...request, expectedHeadVersion: 2 }),
    ).toEqual({ ok: false, code: "REVISION_CHANGED" });
    expect(await s.service.saveDraft(request)).toMatchObject({
      ok: true,
      unchanged: true,
      snapshot: { headVersion: 1 },
    });
    expect(
      await s.service.saveDraft({ ...request, performanceInstantMs: 1 }),
    ).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: { headVersion: 2 },
    });
    expect(await s.service.saveDraft(request)).toEqual({
      ok: false,
      code: "REVISION_CHANGED",
    });
    expect(
      await s.service.saveDraft({
        ...request,
        expectedHeadVersion: 2,
        bindings: [],
      }),
    ).toEqual({ ok: false, code: "STALE_BINDING" });
  });
  it("current members read authorized wording; private administration stays admin-only", async () => {
    const s = await seed(),
      command = await s.setup(),
      pub = await s.service.publish(command);
    expect(pub.ok).toBe(true);
    if (!pub.ok) return;
    const memberApi = createSqlCeremonyService(db, async () => s.member),
      request = { version: 1, expectedActorId: s.member, pin: pub.pin };
    expect(await memberApi.read(request)).toMatchObject({ ok: true });
    expect(
      await memberApi.withdraw({
        ...request,
        payloadSha256: pub.payloadSha256,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      await memberApi.head({
        version: 1,
        expectedActorId: s.member,
        ceremonyId: s.create.ceremonyId,
        afterRevision: 0,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    await db
      .update(schema.rituals)
      .set({ minGrade: 1 })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(await memberApi.read(request)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(
      await createSqlCeremonyService(db, async () => s.outsider).read({
        ...request,
        expectedActorId: s.outsider,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
  });
  it("soft deletion denies content reads and replay while privacy withdrawal remains available", async () => {
    const s = await seed(),
      command = await s.setup(),
      pub = await s.service.publish(command);
    expect(pub.ok).toBe(true);
    if (!pub.ok) return;
    const at = new Date();
    await db
      .update(schema.rituals)
      .set({ deletedAt: at, deletedById: s.admin, purgeAfter: at })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.pin,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(await s.service.publish(command)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(
      await s.service.withdraw({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.pin,
        payloadSha256: pub.payloadSha256,
      }),
    ).toMatchObject({ ok: true });
    await db
      .update(schema.rituals)
      .set({ deletedAt: null, deletedById: null, purgeAfter: null })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.pin,
      }),
    ).toMatchObject({ ok: true, source: null });
  });
  it("saved preference edits leave publication bytes intact until an explicit new revision", async () => {
    const s = await seed();
    await s.preferences();
    await s.enable();
    const command = await s.setup(),
      pub = await s.service.publish(command);
    expect(pub.ok).toBe(true);
    if (!pub.ok) return;
    const request = { version: 1, expectedActorId: s.admin, pin: pub.pin },
      original = await s.service.read(request);
    expect(
      (
        await createSqlParticipantSettingsService(
          db,
          async () => s.member,
        ).save({
          version: 1,
          expectedActorId: s.member,
          templeId: s.templeId,
          membershipId: s.membershipId,
          locale: "en",
          expectedRevision: 1,
          title: "Frater",
          pronouns: null,
        })
      ).ok,
    ).toBe(true);
    expect(await s.service.read(request)).toEqual(original);
    const next = await s.service.publish({
      ...command,
      expectedHeadVersion: 3,
      operationId: id(),
    });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.payloadSha256).not.toBe(pub.payloadSha256);
  });
  it("retires copied forms across multiple ceremonies", async () => {
    const s = await seed();
    await s.preferences();
    await s.enable();
    const command = await s.setup();
    expect((await s.service.publish(command)).ok).toBe(true);
    const otherId = id();
    expect(
      (await s.service.create({ ...s.create, ceremonyId: otherId })).ok,
    ).toBe(true);
    expect(
      (
        await s.service.saveDraft({
          version: 1,
          expectedActorId: s.admin,
          ceremonyId: otherId,
          expectedHeadVersion: 1,
          expectedContentSha256: s.create.expectedContentSha256,
          performanceInstantMs: 0,
          timeZone: "UTC",
          bindings: [
            { role: "candidate", kind: "member", membershipId: s.membershipId },
            { role: "stolistes", kind: "fallback" },
          ],

          label: null,
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await s.service.publish({
          ...command,
          ceremonyId: otherId,
          operationId: id(),
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await s.copy.set({
          ...s.target,
          expectedRevision: 1,
          allowed: false,
          noticeVersion: null,
        })
      ).ok,
    ).toBe(true);
    for (const ceremonyId of [s.create.ceremonyId, otherId]) {
      expect(
        (
          await db
            .select()
            .from(schema.templeCeremonyPayloads)
            .where(eq(schema.templeCeremonyPayloads.ceremonyId, ceremonyId))
        ).map((row) => row.source),
      ).toEqual([null]);
      expect(
        await db
          .select()
          .from(schema.templeCeremonyLineage)
          .where(eq(schema.templeCeremonyLineage.ceremonyId, ceremonyId)),
      ).toHaveLength(0);
    }
  });
  it("does not reuse a creation identity from another authorized temple", async () => {
    const a = await seed(),
      b = await seed();
    expect((await a.service.create(a.create)).ok).toBe(true);
    expect(
      await b.service.create({ ...b.create, ceremonyId: a.create.ceremonyId }),
    ).toEqual({ ok: false, code: "OPERATION_CONFLICT" });
  });
  it("bounds metadata pages at 100 with a strict revision cursor", async () => {
    const s = await seed(),
      command = await s.setup();
    for (let i = 0; i < 101; i++)
      expect(
        (
          await s.service.publish({
            ...command,
            expectedHeadVersion: 2 + i,
            operationId: id(),
          })
        ).ok,
      ).toBe(true);
    const request = {
        version: 1,
        expectedActorId: s.admin,
        ceremonyId: s.create.ceremonyId,
        afterRevision: 0,
      },
      first = await s.service.head(request);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.revisions).toHaveLength(100);
    expect(first.revisions[99].revision).toBe(100);
    const second = await s.service.head({ ...request, afterRevision: 100 });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.revisions.map((row) => row.revision)).toEqual([101]);
    expect(first.snapshot.latestRevision).toBe(101);
    // Reuse the same101 real publications: the privacy view must retain identical paging.
    const privacyFirst = await s.service.privacy(request),
      privacySecond = await s.service.privacy({
        ...request,
        afterRevision: 100,
      });
    expect(privacyFirst.ok).toBe(true);
    expect(privacySecond.ok).toBe(true);
    if (!privacyFirst.ok || !privacySecond.ok)
      throw new Error("Expected privacy pages");
    expect(privacyFirst.revisions).toEqual(first.revisions);
    expect(privacySecond.revisions).toEqual(second.revisions);
    expect(privacyFirst.snapshot.latestRevision).toBe(101);
  });
  it("refuses exhausted head versions without partial publications or draft writes", async () => {
    const s = await seed();
    expect((await s.service.create(s.create)).ok).toBe(true);
    // Owned fixture setup only: represent billions of valid draft edits, then
    // restore the production guard before exercising either production writer.
    await fixture.client.exec(
      "alter table public.temple_ceremonies disable trigger temple_ceremony_head_guard",
    );
    try {
      await db
        .update(schema.templeCeremonies)
        .set({ headVersion: 2147483647 })
        .where(eq(schema.templeCeremonies.id, s.create.ceremonyId));
    } finally {
      await fixture.client.exec(
        "alter table public.temple_ceremonies enable trigger temple_ceremony_head_guard",
      );
    }
    const base = {
      version: 1,
      expectedActorId: s.admin,
      ceremonyId: s.create.ceremonyId,
      expectedHeadVersion: 2147483647,
      expectedContentSha256: s.create.expectedContentSha256,
    };
    expect(await s.service.publish({ ...base, operationId: id() })).toEqual({
      ok: false,
      code: "REVISION_EXHAUSTED",
    });
    expect(
      await s.service.saveDraft({
        ...base,
        performanceInstantMs: 1,
        timeZone: "UTC",
        label: null,
        bindings: [
          { role: "candidate", kind: "fallback" },
          { role: "stolistes", kind: "fallback" },
        ],
      }),
    ).toEqual({ ok: false, code: "REVISION_EXHAUSTED" });
    expect(
      await db
        .select()
        .from(schema.templeCeremonyRevisions)
        .where(
          eq(schema.templeCeremonyRevisions.ceremonyId, s.create.ceremonyId),
        ),
    ).toHaveLength(0);
  });
});

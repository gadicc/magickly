// @vitest-environment node
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTempleCeremonyFixture } from "../../tests/templeCeremonyFixture";
import * as schema from "../db/schema";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { createUuidV7 } from "../lib/ids";
import { createSqlOfficerReader } from "./officerRead";
import { PARTICIPANT_SETTINGS_MAX_REVISION } from "./participantSettings";
import { createSqlParticipantSettingsService } from "./participantSettingsSql";
import { createSqlTempleReader, createSqlTempleWriter } from "./sql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));
let fixture: Awaited<ReturnType<typeof createTempleCeremonyFixture>>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const queries: string[] = [];
beforeAll(async () => {
  fixture = await createTempleCeremonyFixture();
  db = drizzle(fixture.client, {
    schema,
    logger: {
      logQuery(query) {
        queries.push(query);
      },
    },
  });
});
afterAll(async () => {
  await fixture?.close();
});
async function seed() {
  const actor = createUuidV7(),
    admin = createUuidV7(),
    globalAdmin = createUuidV7(),
    templeId = createUuidV7(),
    otherTemple = createUuidV7(),
    membershipId = createUuidV7(),
    otherMembership = createUuidV7(),
    adminMembership = createUuidV7();
  await db.insert(schema.user).values(
    [actor, admin, globalAdmin].map((id) => ({
      id,
      name: "Synthetic member",
      email: `${id}@example.invalid`,
    })),
  );
  await db
    .insert(schema.userAccess)
    .values({ userId: globalAdmin, admin: true });
  await db.insert(schema.temples).values([
    {
      id: templeId,
      name: "Synthetic preference temple",
      slug: `preference-${templeId}`,
    },
    {
      id: otherTemple,
      name: "Other synthetic temple",
      slug: `preference-${otherTemple}`,
    },
  ]);
  await db
    .insert(schema.templeInvites)
    .values({ templeId, joinPass: "synthetic-preference-code" });
  await db.insert(schema.templeMemberships).values([
    {
      id: membershipId,
      userId: actor,
      templeId,
      grade: 0,
      addedAt: new Date(),
      motto: "Synthetic motto",
    },
    {
      id: adminMembership,
      userId: admin,
      templeId,
      grade: 0,
      admin: true,
      addedAt: new Date(),
    },
    {
      id: otherMembership,
      userId: actor,
      templeId: otherTemple,
      grade: 0,
      addedAt: new Date(),
    },
  ]);
  const target = {
    version: 1,
    expectedActorId: actor,
    templeId,
    membershipId,
    locale: "en",
  };
  const request = {
    ...target,
    expectedRevision: 0,
    title: null,
    pronouns: null,
  };
  const service = createSqlParticipantSettingsService(db, async () => actor);
  return {
    actor,
    admin,
    globalAdmin,
    templeId,
    otherTemple,
    membershipId,
    otherMembership,
    target,
    request,
    service,
  };
}
it("persists settings on the migrated schema, with a northern default and a database constraint", async () => {
  const { admin, templeId } = await seed();
  const read = () => createSqlTempleReader(db).getAdminTemple(admin, templeId);
  expect((await read())?.hemisphere).toBe("north");
  await expect(
    fixture.client.query(
      "insert into public.temple_settings(temple_id,hemisphere) values ($1,'other')",
      [templeId],
    ),
  ).rejects.toThrow(/temple_settings_hemisphere/);
  await fixture.client.query(
    "insert into public.temple_settings(temple_id) values ($1)",
    [templeId],
  );
  expect((await read())?.hemisphere).toBe("north");
  const result = await createSqlTempleWriter(
    db,
    async () => admin,
  ).setScheduleDefaults(
    { version: 1, expectedActorId: admin, templeId },
    "south",
    "Pacific/Auckland",
  );
  expect(result.ok).toBe(true);
  expect(await read()).toMatchObject({
    hemisphere: "south",
    timeZone: "Pacific/Auckland",
  });
  await expect(
    fixture.client.query(
      "update public.temple_settings set time_zone = '' where temple_id = $1",
      [templeId],
    ),
  ).rejects.toThrow(/temple_settings_time_zone/);
});

const grammar = () => {
  const { title: _title, ...pronouns } = createEnglishParticipantSettings({
    title: "Frater",
    preset: "they",
    reflexive: "themselves",
  });
  return pronouns;
};
async function rows(membershipId: string) {
  return db
    .select()
    .from(schema.templeParticipantSettings)
    .where(eq(schema.templeParticipantSettings.membershipId, membershipId));
}

describe("actual migrated self-only participant settings", () => {
  it("returns revision zero with explicit unset components and no insertion/counter", async () => {
    const s = await seed();
    expect(await s.service.read(s.target)).toEqual({
      ok: true,
      snapshot: {
        templeId: s.templeId,
        membershipId: s.membershipId,
        locale: "en",
        templeName: "Synthetic preference temple",
        revision: 0,
        title: null,
        pronouns: null,
      },
    });
    expect(await rows(s.membershipId)).toEqual([]);
    expect(
      await db
        .select()
        .from(schema.templeOfficerHistories)
        .where(eq(schema.templeOfficerHistories.templeId, s.templeId)),
    ).toEqual([]);
  });
  it("no-ops an absent reset without manufacturing a revision", async () => {
    const s = await seed();
    expect(await s.service.save(s.request)).toMatchObject({
      ok: true,
      unchanged: true,
      snapshot: { revision: 0 },
    });
    expect(await rows(s.membershipId)).toEqual([]);
  });
  it("saves title then grammar independently, resets without deleting, and never bumps officer history", async () => {
    const s = await seed();
    expect(
      await s.service.save({ ...s.request, title: "Soror" }),
    ).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: { title: "Soror", pronouns: null, revision: 1 },
    });
    expect(
      await s.service.save({
        ...s.request,
        expectedRevision: 1,
        pronouns: grammar(),
      }),
    ).toMatchObject({
      ok: true,
      snapshot: { title: null, pronouns: grammar(), revision: 2 },
    });
    expect(
      await s.service.save({ ...s.request, expectedRevision: 2 }),
    ).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: { title: null, pronouns: null, revision: 3 },
    });
    expect(await rows(s.membershipId)).toMatchObject([
      { revision: 3, title: null, pronouns: null, schemaVersion: 1 },
    ]);
    expect(
      await db
        .select()
        .from(schema.templeOfficerHistories)
        .where(eq(schema.templeOfficerHistories.templeId, s.templeId)),
    ).toEqual([]);
  });
  it("confirms an uncertain self-only retry at the current revision, never an operation receipt", async () => {
    const s = await seed(),
      desired = { ...s.request, title: "Soror", pronouns: grammar() };
    expect(await s.service.save(desired)).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: { revision: 1 },
    });
    expect(
      await s.service.save({
        ...desired,
        pronouns: Object.fromEntries(Object.entries(grammar()).reverse()),
      }),
    ).toMatchObject({
      ok: true,
      unchanged: true,
      snapshot: { revision: 1, pronouns: grammar() },
    });
    expect(await s.service.save({ ...desired, expectedRevision: 2 })).toEqual({
      ok: false,
      code: "REVISION_CHANGED",
    });
    expect((await rows(s.membershipId))[0].revision).toBe(1);
  });
  it("refuses stale different values and preserves the new state", async () => {
    const s = await seed();
    await s.service.save({ ...s.request, title: "Soror" });
    expect(await s.service.save({ ...s.request, title: "Frater" })).toEqual({
      ok: false,
      code: "REVISION_CHANGED",
    });
    expect(await s.service.read(s.target)).toMatchObject({
      ok: true,
      snapshot: { title: "Soror", revision: 1 },
    });
  });
  it("enforces fresh authentication and account-switch preconditions before private reads", async () => {
    const s = await seed();
    queries.length = 0;
    for (const actor of [null, "old-user", s.actor.toUpperCase()]) {
      expect(
        await createSqlParticipantSettingsService(db, async () => actor).save(
          s.request,
        ),
      ).toEqual({ ok: false, code: "NOT_AUTHENTICATED" });
    }
    expect(
      await createSqlParticipantSettingsService(db, async () => s.admin).read(
        s.target,
      ),
    ).toEqual({ ok: false, code: "ACCOUNT_CHANGED" });
    expect(queries).toEqual([]);
  });
  it.each([
    "temple-admin",
    "global-admin",
    "other-enrollment",
    "other-temple",
    "missing",
  ])("refuses %s with the same not-found outcome", async (kind) => {
    const s = await seed();
    const actor =
      kind === "temple-admin"
        ? s.admin
        : kind === "global-admin"
          ? s.globalAdmin
          : s.actor;
    const target = {
      ...s.target,
      expectedActorId: actor,
      ...(kind === "other-enrollment"
        ? { membershipId: s.otherMembership }
        : {}),
      ...(kind === "other-temple" ? { templeId: s.otherTemple } : {}),
      ...(kind === "missing" ? { membershipId: createUuidV7() } : {}),
    };
    const service = createSqlParticipantSettingsService(db, async () => actor);
    expect(await service.read(target)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(
      await service.save({ ...s.request, ...target, title: "Frater" }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(await rows(s.membershipId)).toEqual([]);
  });
  it("keeps preferences separate between two current temples for one person", async () => {
    const s = await seed();
    await s.service.save({ ...s.request, title: "Soror" });
    expect(
      await s.service.read({
        ...s.target,
        templeId: s.otherTemple,
        membershipId: s.otherMembership,
      }),
    ).toMatchObject({ ok: true, snapshot: { title: null, revision: 0 } });
  });
  it("does not expose preferences through any admin projection", async () => {
    const s = await seed();
    await s.service.save({
      ...s.request,
      title: "Secret synthetic title",
      pronouns: grammar(),
    });
    queries.length = 0;
    const reader = createSqlTempleReader(db);
    const results = [
      await reader.getAdminTemple(s.admin, s.templeId),
      await reader.getAdminMembership(s.admin, s.templeId, s.membershipId),
      await createSqlOfficerReader(db)(s.admin, s.templeId),
    ];
    expect(results.every(Boolean)).toBe(true);
    expect(JSON.stringify(results)).not.toContain("Secret synthetic title");
    expect(queries.join("\n")).not.toContain("temple_participant_settings");
  });
  it.each(["raw", "service"])(
    "clears preferences and non-officer labels on %s departure while retaining dates",
    async (kind) => {
      const s = await seed();
      await s.service.save({ ...s.request, title: "Soror" });
      if (kind === "raw")
        await db
          .delete(schema.templeMemberships)
          .where(eq(schema.templeMemberships.id, s.membershipId));
      else
        expect(
          await createSqlTempleWriter(db, async () => s.actor).leave({
            version: 1,
            expectedActorId: s.actor,
            templeId: s.templeId,
          }),
        ).toMatchObject({ ok: true });
      expect(await rows(s.membershipId)).toEqual([]);
      const [period] = await db
        .select()
        .from(schema.templeMembershipPeriods)
        .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
      expect(period.leftAt).toBeInstanceOf(Date);
      expect(period.enteredAt).toBeInstanceOf(Date);
      expect(period.departureDisplayName).toBeNull();
      expect(period.motto).toBeNull();
      expect(await s.service.save({ ...s.request, title: "Frater" })).toEqual({
        ok: false,
        code: "NOT_FOUND",
      });
      const rejoin = createUuidV7();
      await db.insert(schema.templeMemberships).values({
        id: rejoin,
        userId: s.actor,
        templeId: s.templeId,
        grade: 0,
        addedAt: new Date(),
      });
      expect(
        await s.service.read({ ...s.target, membershipId: rejoin }),
      ).toMatchObject({
        ok: true,
        snapshot: { title: null, pronouns: null, revision: 0 },
      });
      expect(await s.service.read(s.target)).toEqual({
        ok: false,
        code: "NOT_FOUND",
      });
    },
  );
  it("deletes preferences on administrator removal too", async () => {
    const s = await seed();
    await s.service.save({ ...s.request, title: "Soror" });
    expect(
      await createSqlTempleWriter(db, async () => s.admin).removeMember({
        version: 1,
        expectedActorId: s.admin,
        templeId: s.templeId,
        membershipId: s.membershipId,
      }),
    ).toMatchObject({ ok: true });
    expect(await rows(s.membershipId)).toEqual([]);
  });
  it("rolls back cascade and label capture with a rolled-back departure", async () => {
    const s = await seed();
    await s.service.save({ ...s.request, title: "Soror" });
    await expect(
      db.transaction(async (tx) => {
        await tx
          .delete(schema.templeMemberships)
          .where(eq(schema.templeMemberships.id, s.membershipId));
        throw new Error("synthetic rollback");
      }),
    ).rejects.toThrow("synthetic rollback");
    expect(await s.service.read(s.target)).toMatchObject({
      ok: true,
      snapshot: { title: "Soror", revision: 1 },
    });
    const [period] = await db
      .select()
      .from(schema.templeMembershipPeriods)
      .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
    expect(period.leftAt).toBeNull();
    expect(period.departureDisplayName).toBeNull();
  });
  it("refuses malformed stored values instead of silently overwriting or matching them", async () => {
    const s = await seed();
    await db.insert(schema.templeParticipantSettings).values({
      membershipId: s.membershipId,
      locale: "en",
      revision: 1,
      title: " bad stored title ",
    });
    expect(await s.service.read(s.target)).toEqual({
      ok: false,
      code: "INVALID_SETTINGS",
    });
    expect(
      await s.service.save({
        ...s.request,
        expectedRevision: 1,
        title: "Frater",
      }),
    ).toEqual({ ok: false, code: "INVALID_SETTINGS" });
    expect((await rows(s.membershipId))[0].title).toBe(" bad stored title ");
  });
  it("refuses revision exhaustion but can still confirm a matching state", async () => {
    const s = await seed();
    await db.insert(schema.templeParticipantSettings).values({
      membershipId: s.membershipId,
      locale: "en",
      revision: PARTICIPANT_SETTINGS_MAX_REVISION,
      title: "Soror",
    });
    expect(
      await s.service.save({
        ...s.request,
        expectedRevision: PARTICIPANT_SETTINGS_MAX_REVISION,
        title: "Frater",
      }),
    ).toEqual({ ok: false, code: "REVISION_EXHAUSTED" });
    expect(
      await s.service.save({ ...s.request, title: "Soror" }),
    ).toMatchObject({
      ok: true,
      unchanged: true,
      snapshot: { revision: PARTICIPANT_SETTINGS_MAX_REVISION },
    });
  });
  it.each([
    { locale: "he" },
    { schemaVersion: 2 },
    { revision: 0 },
    { title: "" },
    { title: "x".repeat(257) },
    { pronouns: {} },
    { pronouns: { ...grammar(), title: "Soror" } },
    { pronouns: { ...grammar(), subject: null } },
    { pronouns: { ...grammar(), verbAgreement: "auto" } },
  ])("database rejects invalid storage %j", async (change) => {
    const s = await seed();
    await expect(
      db.insert(schema.templeParticipantSettings).values({
        membershipId: s.membershipId,
        locale: "en",
        revision: 1,
        ...change,
      } as typeof schema.templeParticipantSettings.$inferInsert),
    ).rejects.toThrow();
    expect(await rows(s.membershipId)).toEqual([]);
  });
  it.each([
    ["23505", "REVISION_CHANGED"],
    ["23503", "NOT_FOUND"],
    ["55P03", "UNAVAILABLE"],
    ["40P01", "UNAVAILABLE"],
  ])(
    "maps SQL failure %s without returning raw details",
    async (sqlCode, expected) => {
      const s = await seed();
      const broken = createSqlParticipantSettingsService(
        {
          transaction: async () => {
            throw new Error("private synthetic query", {
              cause: { code: sqlCode, detail: "private synthetic parameter" },
            });
          },
        },
        async () => s.actor,
      );
      expect(await broken.save({ ...s.request, title: "Soror" })).toEqual({
        ok: false,
        code: expected,
      });
    },
  );
  it("refuses noncanonical request before SQL and hides unknown database errors", async () => {
    const s = await seed();
    queries.length = 0;
    expect(
      await s.service.save({ ...s.request, templeId: "legacy-alias" }),
    ).toEqual({ ok: false, code: "INVALID_REQUEST" });
    expect(queries).toEqual([]);
    const broken = createSqlParticipantSettingsService(
      {
        transaction: async () => {
          throw new Error("private synthetic database detail");
        },
      },
      async () => s.actor,
    );
    expect(await broken.read(s.target)).toEqual({
      ok: false,
      code: "UNAVAILABLE",
    });
  });
});

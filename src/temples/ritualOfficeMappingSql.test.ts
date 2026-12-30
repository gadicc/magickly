// @vitest-environment node
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTempleContextFixture } from "../../tests/templeContextFixture";
import * as schema from "../db/schema";
import { createRitualNodeId } from "../doc/ritualNodeIds";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { liveRitual } from "../doc/sqlPolicy";
import { listReadableSqlRitualsById } from "../doc/sqlReads";
import { createUuidV7 } from "../lib/ids";
import { createSqlOfficerWriter } from "./officerWrite";
import { createSqlTempleParticipantDefaultReader } from "./participantDefaultsSql";
import { createSqlParticipantSettingsService } from "./participantSettingsSql";
import {
  readRitualOfficeMappingChoices,
  readSelectedTempleRitualTitles,
} from "./ritualOfficeMappingChooserSql";
import { createSqlRitualOfficeMappingService } from "./ritualOfficeMappingSql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));
let fixture: Awaited<ReturnType<typeof createTempleContextFixture>>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const queries: string[] = [];
const queryParameters: unknown[][] = [];
beforeAll(async () => {
  fixture = await createTempleContextFixture();
  db = drizzle(fixture.client, {
    schema,
    logger: {
      logQuery(q, params) {
        queries.push(q);
        queryParameters.push([...params]);
      },
    },
  });
});
afterAll(async () => {
  await fixture?.close();
});
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
function content(
  roles = ["stolistes", "customSpeaker", "candidate"],
  grammar = false,
) {
  return JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: Object.fromEntries(
      roles.map((role) => [
        role,
        createEnglishParticipantSettings({ title: "Frater", preset: "he" }),
      ]),
    ),
    children: roles.flatMap((role) => [
      {
        type: "person",
        referenceId: createRitualNodeId(),
        role,
        form: "title",
      },
      ...(grammar
        ? [
            {
              type: "person",
              referenceId: createRitualNodeId(),
              role,
              form: "subject",
            },
          ]
        : []),
    ]),
  });
}
async function seed() {
  const admin = createUuidV7(),
    admin2 = createUuidV7(),
    actor = createUuidV7(),
    holder = createUuidV7(),
    global = createUuidV7(),
    templeId = createUuidV7(),
    ritualId = createUuidV7(),
    membershipId = createUuidV7(),
    adminMembership = createUuidV7();
  await db.insert(schema.user).values(
    [admin, admin2, actor, holder, global].map((id) => ({
      id,
      name: "Synthetic private name",
      email: `${id}@example.invalid`,
    })),
  );
  await db.insert(schema.userAccess).values({ userId: global, admin: true });
  await db.insert(schema.temples).values({
    id: templeId,
    name: "Synthetic private temple",
    slug: `map-${templeId}`,
  });
  await db.insert(schema.templeMemberships).values([
    {
      id: adminMembership,
      userId: admin,
      templeId,
      grade: 0,
      admin: true,
      addedAt: new Date(),
    },
    ...[
      [admin2, true],
      [actor, false],
      [holder, false],
    ].map(([userId, isAdmin]) => ({
      id: userId === holder ? membershipId : createUuidV7(),
      userId: userId as string,
      templeId,
      grade: 0,
      admin: isAdmin as boolean,
      addedAt: new Date(),
    })),
  ]);
  await db.insert(schema.rituals).values({
    id: ritualId,
    title: "Synthetic private ritual",
    creatorId: admin,
    scope: "temple",
    templeId,
    minGrade: 0,
  });
  const target = {
    version: 1,
    expectedActorId: admin,
    templeId,
    ritualId,
    locale: "en",
    expectedContentSha256: "",
  };
  async function publish(bytes: string) {
    const revisionId = createUuidV7(),
      artifactId = createUuidV7(),
      source = "Synthetic mapping source.",
      now = new Date();
    await db.insert(schema.ritualRevisions).values({
      id: revisionId,
      ritualId,
      authorId: admin,
      source,
      sourceSha256: sha(source),
      sourceFormat: "synthetic",
      sourceFormatVersion: "1",
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.ritualCompiledArtifacts).values({
      id: artifactId,
      revisionId,
      sourceSha256: sha(source),
      compilerVersion: "synthetic-fixture",
      outputFormat: "json-rich-text",
      outputFormatVersion: "2",
      transformations: [],
      contentJson: bytes,
      contentSha256: sha(bytes),
      compiledAt: now,
    });
    await db
      .update(schema.rituals)
      .set({
        currentRevisionId: revisionId,
        currentCompiledArtifactId: artifactId,
      })
      .where(and(eq(schema.rituals.id, ritualId), liveRitual));
    target.expectedContentSha256 = sha(bytes);
  }
  await publish(content());
  const service = createSqlRitualOfficeMappingService(db, async () => admin);
  const readDefaults = (userId = actor) =>
    createSqlTempleParticipantDefaultReader(
      db,
      async () => userId,
    )({ ...target, expectedActorId: userId });
  const bindingSchemaSha256 = sha(
    "magickli/ritual-office-mapping/applicability/v1\n" +
      JSON.stringify({
        extractorVersion: 1,
        locale: "en",
        roles: ["candidate", "customSpeaker", "stolistes"],
      }),
  );
  const request = {
    ...target,
    expectedRevision: 0,
    bindingSchemaSha256,
    overrides: { customSpeaker: "stolistes" },
  };
  return {
    admin,
    admin2,
    actor,
    holder,
    global,
    templeId,
    ritualId,
    membershipId,
    adminMembership,
    target,
    service,
    readDefaults,
    publish,
    request,
  };
}
type Seed = Awaited<ReturnType<typeof seed>>;
function opening(s: Seed, expectedActorId = s.admin) {
  return {
    version: 1,
    expectedActorId,
    templeId: s.templeId,
    ritualId: s.ritualId,
    locale: "en",
  };
}
const rows = (s: Seed) =>
  db
    .select()
    .from(schema.templeRitualOfficeMappings)
    .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
async function install(s: Seed) {
  expect(
    await createSqlOfficerWriter(
      db,
      async () => s.admin,
    )({
      version: 1,
      operationId: createUuidV7(),
      expectedActorId: s.admin,
      templeId: s.templeId,
      expectedRevision: 0,
      note: null,
      operations: [
        {
          kind: "addTerm",
          id: s.ritualId,
          label: "Synthetic installation",
          timeZone: "Asia/Jerusalem",
          startsAt: "2020-01-01T00:00:00.000Z",
          endsAt: null,
        },
        {
          kind: "appoint",
          id: createUuidV7(),
          termId: s.ritualId,
          membershipId: s.membershipId,
          office: "stolistes",
          startsAt: null,
          endsAt: null,
        },
      ],
    }),
  ).toMatchObject({ ok: true });
  expect(
    await createSqlParticipantSettingsService(db, async () => s.holder).save({
      version: 1,
      expectedActorId: s.holder,
      templeId: s.templeId,
      membershipId: s.membershipId,
      locale: "en",
      expectedRevision: 0,
      title: "Soror",
      pronouns: null,
    }),
  ).toMatchObject({ ok: true });
}

describe("actual migrated internal office mapping management", () => {
  it("reads canonical absence without inserting and marks participant roles nonbindable", async () => {
    const s = await seed();
    const r = await s.service.read(s.target);
    expect(r).toMatchObject({
      ok: true,
      snapshot: {
        revision: 0,
        status: "default",
        overrides: {},
        storedBindingSchemaSha256: null,
        bindingSchemaSha256: s.request.bindingSchemaSha256,
        roles: [
          { role: "candidate", bindable: false, defaultOffice: null },
          { role: "customSpeaker", bindable: true, defaultOffice: null },
          { role: "stolistes", bindable: true, defaultOffice: "stolistes" },
        ],
      },
    });
    expect(await rows(s)).toEqual([]);
  });
  it("no-ops absent reset, saves deliberate mapping, and retains a row/revision on reset", async () => {
    const s = await seed();
    expect(await s.service.save({ ...s.request, overrides: {} })).toMatchObject(
      { ok: true, unchanged: true, snapshot: { revision: 0 } },
    );
    expect(await rows(s)).toEqual([]);
    expect(await s.service.save(s.request)).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: { revision: 1, status: "current" },
    });
    expect(
      await s.service.save({
        ...s.request,
        expectedRevision: 1,
        overrides: {},
      }),
    ).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: {
        revision: 2,
        status: "default",
        storedBindingSchemaSha256: null,
      },
    });
    expect(await rows(s)).toMatchObject([
      { revision: 2, overrides: {}, bindingSchemaSha256: null },
    ]);
  });
  it("confirms matching stale state across admins without claiming operation ownership", async () => {
    const s = await seed();
    expect(await s.service.save(s.request)).toMatchObject({ ok: true });
    const other = createSqlRitualOfficeMappingService(db, async () => s.admin2);
    expect(
      await other.save({ ...s.request, expectedActorId: s.admin2 }),
    ).toMatchObject({ ok: true, unchanged: true, snapshot: { revision: 1 } });
    expect(
      await s.service.save({ ...s.request, overrides: { stolistes: null } }),
    ).toEqual({ ok: false, code: "REVISION_CHANGED" });
    expect(await s.service.save({ ...s.request, expectedRevision: 2 })).toEqual(
      { ok: false, code: "REVISION_CHANGED" },
    );
    expect(await rows(s)).toHaveLength(1);
  });
  it.each([
    { overrides: { stolistes: "stolistes" } },
    { overrides: { candidate: "sentinel" } },
    { overrides: { aspirant: "sentinel" } },
    { overrides: { customSpeaker: "aspirant" } },
    { overrides: { otherSpeaker: "sentinel" } },
  ])(
    "refuses redundant, reserved or out-of-schema requests %j",
    async (change) => {
      const s = await seed();
      expect(await s.service.save({ ...s.request, ...change })).toEqual({
        ok: false,
        code: "INVALID_REQUEST",
      });
      expect(await rows(s)).toEqual([]);
    },
  );
  it("requires exact fresh content and schema identity before changing configuration", async () => {
    const s = await seed();
    expect(
      await s.service.save({
        ...s.request,
        expectedContentSha256: "c".repeat(64),
      }),
    ).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    expect(
      await s.service.save({
        ...s.request,
        bindingSchemaSha256: "c".repeat(64),
      }),
    ).toEqual({ ok: false, code: "MAPPING_STALE" });
    expect(await rows(s)).toEqual([]);
  });
  it("requires current admin, membership and actual ritual access independently", async () => {
    const s = await seed();
    expect(
      await createSqlRitualOfficeMappingService(db, async () => s.actor).read({
        ...s.target,
        expectedActorId: s.actor,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      await createSqlRitualOfficeMappingService(db, async () => s.global).read({
        ...s.target,
        expectedActorId: s.global,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    await db.insert(schema.templeMemberships).values({
      id: createUuidV7(),
      userId: s.global,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    expect(
      await createSqlRitualOfficeMappingService(db, async () => s.global).read({
        ...s.target,
        expectedActorId: s.global,
      }),
    ).toMatchObject({ ok: true });
    const groupId = createUuidV7();
    await db
      .insert(schema.userGroups)
      .values({ id: groupId, name: "Synthetic restricted group" });
    await db
      .update(schema.rituals)
      .set({
        scope: "group",
        groupId,
        templeId: null,
        minGrade: null,
        creatorId: s.holder,
      })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(await s.service.read(s.target)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    await db
      .insert(schema.userGroupGrants)
      .values({ userId: s.admin, groupId, member: true, admin: false });
    expect(await s.service.read(s.target)).toMatchObject({ ok: true });
  });
  it("does not let a stale session or actor-switch expectation manage the map", async () => {
    const s = await seed();
    expect(
      await createSqlRitualOfficeMappingService(db, async () => null).read(
        s.target,
      ),
    ).toEqual({ ok: false, code: "NOT_AUTHENTICATED" });
    expect(
      await createSqlRitualOfficeMappingService(db, async () => s.admin2).read(
        s.target,
      ),
    ).toEqual({ ok: false, code: "ACCOUNT_CHANGED" });
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.adminMembership));
    expect(await s.service.read(s.target)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });
  it("preserves mapping on soft deletion while denying all context/management access", async () => {
    const s = await seed();
    await s.service.save(s.request);
    const now = new Date();
    await db
      .update(schema.rituals)
      .set({ deletedAt: now, deletedById: s.admin, purgeAfter: now })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(await s.service.read(s.target)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(await s.readDefaults()).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(await rows(s)).toHaveLength(1);
  });
  it("keeps stale removed roles reviewable only in the private admin snapshot", async () => {
    const s = await seed();
    await s.service.save(s.request);
    await s.publish(content(["stolistes", "newSpeaker", "candidate"]));
    const r = await s.service.read(s.target);
    expect(r).toMatchObject({
      ok: true,
      snapshot: {
        status: "stale",
        revision: 1,
        overrides: { customSpeaker: "stolistes" },
        removedRoles: ["customSpeaker"],
      },
    });
    expect(await s.readDefaults()).toEqual({
      ok: false,
      code: "MAPPING_STALE",
    });
    if (!r.ok) throw Error(r.code);
    expect(
      await s.service.save({
        ...s.request,
        ...s.target,
        expectedRevision: 1,
        bindingSchemaSha256: r.snapshot.bindingSchemaSha256,
        overrides: { newSpeaker: "stolistes" },
      }),
    ).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: { status: "current", revision: 2 },
    });
  });
  it("treats unchanged entries against a new role-set hash as an explicit revalidation write", async () => {
    const s = await seed();
    await s.service.save(s.request);
    await s.publish(
      content(["stolistes", "customSpeaker", "candidate", "newSpeaker"]),
    );
    const r = await s.service.read(s.target);
    if (!r.ok) throw Error(r.code);
    expect(r.snapshot.status).toBe("stale");
    expect(
      await s.service.save({
        ...s.request,
        ...s.target,
        expectedRevision: 1,
        bindingSchemaSha256: r.snapshot.bindingSchemaSha256,
      }),
    ).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: { revision: 2, status: "current" },
    });
  });
  it("keeps an applicable mapping through title/grammar changes for the same required roles", async () => {
    const s = await seed();
    await s.service.save(s.request);
    await s.publish(content(undefined, true));
    expect(await s.service.read(s.target)).toMatchObject({
      ok: true,
      snapshot: {
        revision: 1,
        status: "current",
        bindingSchemaSha256: s.request.bindingSchemaSha256,
      },
    });
    expect(await s.readDefaults()).toMatchObject({ ok: true });
  });
  it("withholds corrupt present mappings from reads and refuses even a full-reset overwrite", async () => {
    const s = await seed();
    await s.service.save(s.request);
    await db
      .update(schema.templeRitualOfficeMappings)
      .set({ overrides: { stolistes: "stolistes" } })
      .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
    expect(await s.service.read(s.target)).toEqual({
      ok: false,
      code: "INVALID_MAPPING",
    });
    expect(await s.readDefaults()).toEqual({
      ok: false,
      code: "INVALID_MAPPING",
    });
    expect(
      await s.service.save({
        ...s.request,
        expectedRevision: 1,
        overrides: {},
      }),
    ).toEqual({ ok: false, code: "INVALID_MAPPING" });
  });
  it("refuses forged current hashes carrying out-of-schema keys", async () => {
    const s = await seed();
    await s.service.save(s.request);
    await db
      .update(schema.templeRitualOfficeMappings)
      .set({ overrides: { otherSpeaker: "sentinel" } })
      .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
    expect(await s.service.read(s.target)).toEqual({
      ok: false,
      code: "INVALID_MAPPING",
    });
    expect(await s.readDefaults()).toEqual({
      ok: false,
      code: "INVALID_MAPPING",
    });
  });
  it("refuses revision exhaustion for changes but can confirm already-current state", async () => {
    const s = await seed();
    await s.service.save(s.request);
    await db
      .update(schema.templeRitualOfficeMappings)
      .set({ revision: 2147483647 })
      .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
    expect(await s.service.save(s.request)).toMatchObject({
      ok: true,
      unchanged: true,
      snapshot: { revision: 2147483647 },
    });
    expect(
      await s.service.save({
        ...s.request,
        expectedRevision: 2147483647,
        overrides: {},
      }),
    ).toEqual({ ok: false, code: "REVISION_EXHAUSTED" });
  });
});

describe("mapping drives the complete minimal ordinary context", () => {
  it("gives two members identical configured forms, suppresses the canonical binding and leaves the roster/preferences untouched", async () => {
    const s = await seed();
    await install(s);
    expect(
      await s.service.save({
        ...s.request,
        overrides: { customSpeaker: "stolistes", stolistes: null },
      }),
    ).toMatchObject({ ok: true });
    const a = await s.readDefaults(),
      b = await s.readDefaults(s.holder);
    expect(a).toMatchObject({
      ok: true,
      context: {
        mapping: "configured-office-v1",
        roles: [
          { role: "candidate", binding: { kind: "none" } },
          {
            role: "customSpeaker",
            binding: { kind: "holder", title: "Soror" },
          },
          { role: "stolistes", binding: { kind: "none" } },
        ],
      },
    });
    if (!a.ok || !b.ok) throw Error("Expected both members");
    expect(a.context).toEqual(b.context);
    expect(a.provenance).toEqual(b.provenance);
    expect(JSON.stringify(a)).not.toContain(s.membershipId);
    expect(JSON.stringify(a)).not.toContain('"overrides"');
    expect(
      await db
        .select()
        .from(schema.templeOfficerHistories)
        .where(eq(schema.templeOfficerHistories.templeId, s.templeId)),
    ).toMatchObject([{ revision: 1 }]);
    expect(
      await db
        .select()
        .from(schema.templeParticipantSettings)
        .where(
          eq(schema.templeParticipantSettings.membershipId, s.membershipId),
        ),
    ).toMatchObject([{ revision: 1, title: "Soror" }]);
  });
  it("makes a reset-empty row byte-equivalent to canonical absence, including baseline", async () => {
    const s = await seed();
    await install(s);
    const before = await s.readDefaults();
    expect(await s.service.save(s.request)).toMatchObject({ ok: true });
    expect(
      await s.service.save({
        ...s.request,
        expectedRevision: 1,
        overrides: {},
      }),
    ).toMatchObject({ ok: true });
    const after = await s.readDefaults();
    if (!before.ok || !after.ok) throw Error("Expected contexts");
    expect(after.context).toEqual(before.context);
    expect(after.provenance).toEqual(before.provenance);
  });
  it("keeps custom-office vacancy explicit without leaking office keys to the ordinary DTO", async () => {
    const s = await seed();
    expect(
      await s.service.save({
        ...s.request,
        overrides: { customSpeaker: "preparedCustomOffice" },
      }),
    ).toMatchObject({ ok: true });
    const r = await s.readDefaults();
    expect(r).toMatchObject({
      ok: true,
      context: {
        roles: [
          { role: "candidate", binding: { kind: "none" } },
          { role: "customSpeaker", binding: { kind: "unassigned" } },
          { role: "stolistes", binding: { kind: "unassigned" } },
        ],
      },
    });
    expect(JSON.stringify(r)).not.toContain("preparedCustomOffice");
  });
  it("reads mapping before the history counter and takes no later row locks", async () => {
    const s = await seed();
    await install(s);
    await s.service.save(s.request);
    queries.length = 0;
    queryParameters.length = 0;
    expect(await s.readDefaults()).toMatchObject({ ok: true });
    const mapping = queries.findIndex((q) =>
        q.includes('from "temple_ritual_office_mappings"'),
      ),
      counter = queries.findIndex((q) =>
        q.includes('from "temple_officer_histories"'),
      );
    expect(mapping).toBeGreaterThan(0);
    expect(counter).toBeGreaterThan(mapping);
    expect(queries[mapping]).not.toMatch(/for (share|update)/i);
    expect(
      queries
        .slice(counter + 1)
        .filter((q) => q.startsWith("select"))
        .every((q) => !/for (?:share|update|key share|no key update)/i.test(q)),
    ).toBe(true);
  });
});

it("refuses a future stored mapping version without overwriting it on reset", async () => {
  const s = await seed();
  await s.service.save(s.request);
  await fixture.client.exec(
    "alter table public.temple_ritual_office_mappings drop constraint temple_ritual_office_mappings_version",
  );
  try {
    await db
      .update(schema.templeRitualOfficeMappings)
      .set({ schemaVersion: 2 })
      .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
    expect(await s.service.read(s.target)).toEqual({
      ok: false,
      code: "INVALID_MAPPING",
    });
    expect(await s.readDefaults()).toEqual({
      ok: false,
      code: "INVALID_MAPPING",
    });
    expect(
      await s.service.save({
        ...s.request,
        expectedRevision: 1,
        overrides: {},
      }),
    ).toEqual({ ok: false, code: "INVALID_MAPPING" });
    expect(await rows(s)).toMatchObject([{ schemaVersion: 2, revision: 1 }]);
  } finally {
    await db
      .update(schema.templeRitualOfficeMappings)
      .set({ schemaVersion: 1 })
      .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
    await fixture.client.exec(
      "alter table public.temple_ritual_office_mappings add constraint temple_ritual_office_mappings_version check (schema_version=1)",
    );
  }
});
it("does not churn ordinary provenance when only the admin CAS revision changes", async () => {
  const s = await seed();
  await install(s);
  await s.service.save(s.request);
  const before = await s.readDefaults();
  await db
    .update(schema.templeRitualOfficeMappings)
    .set({ revision: 5 })
    .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
  const after = await s.readDefaults();
  if (!before.ok || !after.ok) throw Error("Expected contexts");
  expect(after.context).toEqual(before.context);
  expect(after.provenance).toEqual(before.provenance);
});
it("binds provenance to the effective office even when two offices supply identical forms", async () => {
  const s = await seed();
  await install(s);
  expect(
    await createSqlOfficerWriter(
      db,
      async () => s.admin,
    )({
      version: 1,
      operationId: createUuidV7(),
      expectedActorId: s.admin,
      templeId: s.templeId,
      expectedRevision: 1,
      note: null,
      operations: [
        {
          kind: "appoint",
          id: createUuidV7(),
          termId: s.ritualId,
          membershipId: s.membershipId,
          office: "dadouchos",
          startsAt: null,
          endsAt: null,
        },
      ],
    }),
  ).toMatchObject({ ok: true });
  await s.service.save({
    ...s.request,
    overrides: { customSpeaker: "stolistes", stolistes: null },
  });
  const before = await s.readDefaults();
  expect(
    await s.service.save({
      ...s.request,
      expectedRevision: 1,
      overrides: { customSpeaker: "dadouchos", stolistes: null },
    }),
  ).toMatchObject({ ok: true });
  const after = await s.readDefaults();
  if (!before.ok || !after.ok) throw Error("Expected contexts");
  expect(after.context).toEqual(before.context);
  expect(after.provenance).not.toEqual(before.provenance);
});
it("derives freshness only from effective mapped offices, including a prepared custom office", async () => {
  const s = await seed();
  await install(s);
  const future = "2090-01-01T00:00:00.000Z";
  expect(
    await createSqlOfficerWriter(
      db,
      async () => s.admin,
    )({
      version: 1,
      operationId: createUuidV7(),
      expectedActorId: s.admin,
      templeId: s.templeId,
      expectedRevision: 1,
      note: null,
      operations: [
        {
          kind: "appoint",
          id: createUuidV7(),
          termId: s.ritualId,
          membershipId: s.membershipId,
          office: "preparedCustomOffice",
          startsAt: future,
          endsAt: null,
        },
        {
          kind: "appoint",
          id: createUuidV7(),
          termId: s.ritualId,
          membershipId: s.membershipId,
          office: "dadouchos",
          startsAt: "2089-01-01T00:00:00.000Z",
          endsAt: null,
        },
      ],
    }),
  ).toMatchObject({ ok: true });
  expect(
    await s.service.save({
      ...s.request,
      overrides: { customSpeaker: "preparedCustomOffice", stolistes: null },
    }),
  ).toMatchObject({ ok: true });
  const r = await s.readDefaults();
  expect(r).toMatchObject({
    ok: true,
    freshness: { nextTransitionMs: Date.parse(future) },
    context: {
      roles: [
        { role: "candidate", binding: { kind: "none" } },
        { role: "customSpeaker", binding: { kind: "unassigned" } },
        { role: "stolistes", binding: { kind: "none" } },
      ],
    },
  });
});

it("requires selected-temple admin for both reads and saves, independently of another admin grant or creator rights", async () => {
  const s = await seed(),
    templeB = createUuidV7();
  await db.insert(schema.temples).values({
    id: templeB,
    name: "Synthetic other admin temple",
    slug: `mapping-other-${templeB}`,
  });
  await db.insert(schema.templeMemberships).values({
    id: createUuidV7(),
    userId: s.actor,
    templeId: templeB,
    grade: 0,
    admin: true,
    addedAt: new Date(),
  });
  const service = createSqlRitualOfficeMappingService(db, async () => s.actor);
  async function refusesBoth(templeId: string) {
    const target = { ...s.target, expectedActorId: s.actor, templeId };
    expect(await service.read(target)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(await service.save({ ...s.request, ...target })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(
      await db
        .select()
        .from(schema.templeRitualOfficeMappings)
        .where(eq(schema.templeRitualOfficeMappings.ritualId, s.ritualId)),
    ).toEqual([]);
  }
  // X has real grade-zero read access to A, but management in B confers none in A.
  expect(await s.readDefaults()).toMatchObject({ ok: true });
  await refusesBoth(s.templeId);
  // X administers the selected B and can independently read A's ritual, but
  // temple-only material still must use its own temple's mapping scope.
  await refusesBoth(templeB);
  // Ritual creator/edit rights are also independent of temple management.
  await db
    .update(schema.rituals)
    .set({ creatorId: s.actor })
    .where(eq(schema.rituals.id, s.ritualId));
  expect(await s.readDefaults()).toMatchObject({ ok: true });
  await refusesBoth(s.templeId);
});
it("keeps stale hashes explicit to admins and permits a deliberate stale-map reset", async () => {
  const s = await seed();
  await install(s);
  await s.service.save(s.request);
  await s.publish(content(["stolistes", "newSpeaker", "candidate"]));
  const state = await s.service.read(s.target);
  if (!state.ok) throw Error(state.code);
  expect(state.snapshot.status).toBe("stale");
  expect(state.snapshot.storedBindingSchemaSha256).toBe(
    s.request.bindingSchemaSha256,
  );
  expect(state.snapshot.bindingSchemaSha256).not.toBe(
    state.snapshot.storedBindingSchemaSha256,
  );
  expect(
    await s.service.save({
      ...s.request,
      ...s.target,
      expectedRevision: 1,
      bindingSchemaSha256: state.snapshot.bindingSchemaSha256,
      overrides: {},
    }),
  ).toMatchObject({
    ok: true,
    unchanged: false,
    snapshot: {
      revision: 2,
      status: "default",
      storedBindingSchemaSha256: null,
    },
  });
  expect(await s.readDefaults()).toMatchObject({
    ok: true,
    context: { mapping: "canonical-office-v1" },
  });
});
it("preserves the independently reconstructed pre-mapping canonical context and baseline formula", async () => {
  const s = await seed(),
    [parent] = await db
      .select({
        artifactId: schema.rituals.currentCompiledArtifactId,
        revisionId: schema.rituals.currentRevisionId,
        version: schema.rituals.version,
      })
      .from(schema.rituals)
      .where(eq(schema.rituals.id, s.ritualId));
  const expectedContext = {
    version: 1,
    templeId: s.templeId,
    ritualId: s.ritualId,
    locale: "en",
    contentSha256: s.target.expectedContentSha256,
    mapping: "canonical-office-v1",
    roles: [
      {
        role: "candidate",
        needs: { title: true, grammar: false },
        binding: { kind: "none" },
      },
      {
        role: "customSpeaker",
        needs: { title: true, grammar: false },
        binding: { kind: "none" },
      },
      {
        role: "stolistes",
        needs: { title: true, grammar: false },
        binding: { kind: "unassigned" },
      },
    ],
  };
  // Literal pre-mapping serialization/ordering, without using either current
  // serializer or current resolver to construct the expected baseline preimage.
  const extractor =
    '{"version":1,"locale":"en","roles":[{"role":"candidate","title":true,"grammar":false},{"role":"customSpeaker","title":true,"grammar":false},{"role":"stolistes","title":true,"grammar":false}]}';
  const roles = [
    {
      role: "candidate",
      office: null,
      appointmentId: null,
      membershipId: null,
      settingsRevision: 0,
    },
    {
      role: "customSpeaker",
      office: null,
      appointmentId: null,
      membershipId: null,
      settingsRevision: 0,
    },
    {
      role: "stolistes",
      office: "stolistes",
      appointmentId: null,
      membershipId: null,
      settingsRevision: 0,
    },
  ];
  const oldBaseline = sha(
    "magickli/temple-participant-defaults/v1\n" +
      JSON.stringify({
        context: expectedContext,
        extractor,
        artifactId: parent.artifactId,
        roles,
      }),
  );
  const before = await s.readDefaults();
  expect(before).toMatchObject({
    ok: true,
    context: expectedContext,
    provenance: { baselineTag: oldBaseline },
  });
  await s.service.save(s.request);
  await s.service.save({ ...s.request, expectedRevision: 1, overrides: {} });
  const after = await s.readDefaults();
  expect(after).toMatchObject({
    ok: true,
    context: expectedContext,
    provenance: { baselineTag: oldBaseline },
  });
  expect(
    await db
      .select({
        artifactId: schema.rituals.currentCompiledArtifactId,
        revisionId: schema.rituals.currentRevisionId,
        version: schema.rituals.version,
      })
      .from(schema.rituals)
      .where(eq(schema.rituals.id, s.ritualId)),
  ).toEqual([parent]);
});

// These checks reuse the migrated SQL engine; pure syntax lives in the opening test.
describe("private chooser and explicit current opening", () => {
  it("looks up only requested IDs using the same selected-temple eligibility as every chooser page", async () => {
    const s = await seed(),
      foreign = await seed(),
      high = await seed(),
      group = await seed(),
      uncompiled = await seed(),
      deleted = await seed(),
      noRevision = await seed(),
      publicRitual = await seed(),
      unrequested = await seed();
    try {
      const groupId = createUuidV7();
      await db
        .insert(schema.userGroups)
        .values({ id: groupId, name: "Synthetic title group" });
      await db.insert(schema.templeMemberships).values({
        id: createUuidV7(),
        userId: s.admin,
        templeId: foreign.templeId,
        grade: 0,
        admin: true,
        addedAt: new Date(),
      });
      // The selected-temple admin legitimately reads its higher-grade ritual.
      await db
        .update(schema.rituals)
        .set({ templeId: s.templeId, minGrade: 10 })
        .where(and(eq(schema.rituals.id, high.ritualId), liveRitual));
      await db
        .update(schema.rituals)
        .set({ scope: "group", groupId, templeId: null, minGrade: null })
        .where(and(eq(schema.rituals.id, group.ritualId), liveRitual));
      await db
        .update(schema.rituals)
        .set({ templeId: s.templeId, currentCompiledArtifactId: null })
        .where(and(eq(schema.rituals.id, uncompiled.ritualId), liveRitual));
      const now = new Date();
      await db
        .update(schema.rituals)
        .set({
          templeId: s.templeId,
          deletedAt: now,
          deletedById: deleted.admin,
          purgeAfter: now,
        })
        .where(and(eq(schema.rituals.id, deleted.ritualId), liveRitual));
      await db
        .update(schema.rituals)
        .set({
          templeId: s.templeId,
          currentRevisionId: null,
          currentCompiledArtifactId: null,
        })
        .where(and(eq(schema.rituals.id, noRevision.ritualId), liveRitual));
      for (const r of [publicRitual, unrequested])
        await db
          .update(schema.rituals)
          .set({ scope: "public", templeId: null, minGrade: null })
          .where(and(eq(schema.rituals.id, r.ritualId), liveRitual));
      const ids = [
        s,
        foreign,
        high,
        group,
        uncompiled,
        deleted,
        noRevision,
        publicRitual,
      ]
        .map((r) => r.ritualId)
        .sort();
      const input = {
        version: 1,
        expectedActorId: s.admin,
        templeId: s.templeId,
        ritualIds: ids,
      };
      const chooserIds = async () => {
        const ids: string[] = [];
        let after: string | undefined;
        do {
          const page = await readRitualOfficeMappingChoices(
            db,
            async () => s.admin,
            s.templeId,
            after,
          );
          ids.push(...page.rituals.map((r) => r.id));
          after = page.nextCursor ?? undefined;
        } while (after);
        return ids;
      };
      const eligible = (await chooserIds()).filter((id) => ids.includes(id));
      expect(eligible).toEqual(
        [s.ritualId, high.ritualId, publicRitual.ritualId].sort(),
      );
      const start = queries.length;
      const result = await readSelectedTempleRitualTitles(
        db,
        async () => s.admin,
        input,
      );
      expect(result.templeId).toBe(s.templeId);
      expect(result.rituals.map((r) => r.id)).toEqual(eligible);
      expect(
        result.rituals.every(
          (r) => Object.keys(r).sort().join(",") === "id,title",
        ),
      ).toBe(true);
      const selections = queries
        .map((q, i) => ({ q, params: queryParameters[i] }))
        .slice(start)
        .filter(({ q }) => q.includes('from "rituals"'));
      expect(selections).toHaveLength(1);
      expect(selections[0].q).toMatch(/"rituals"\."id" in \(/);
      expect(selections[0].params).toEqual(ids);
      expect(selections[0].q).not.toMatch(/content_json|source|entered_forms/);
      await db
        .insert(schema.userGroupGrants)
        .values({ userId: s.admin, groupId, member: true, admin: false });
      expect(
        (
          await readSelectedTempleRitualTitles(db, async () => s.admin, input)
        ).rituals.map((r) => r.id),
      ).toEqual((await chooserIds()).filter((id) => ids.includes(id)));
      expect(
        (
          await readSelectedTempleRitualTitles(db, async () => s.admin, input)
        ).rituals.map((r) => r.id),
      ).toContain(group.ritualId);
      await expect(
        fixture.client.query(
          "update public.rituals set scope='public' where id=$1",
          [s.ritualId],
        ),
      ).rejects.toMatchObject({
        code: "23514",
        constraint: "rituals_exclusive_scope",
      });
    } finally {
      // This fixture shares one engine: public choices must not leak into later paging cases.
      for (const ritual of [publicRitual, unrequested])
        await db
          .update(schema.rituals)
          .set({
            scope: "temple",
            groupId: null,
            templeId: ritual.templeId,
            minGrade: 0,
          })
          .where(and(eq(schema.rituals.id, ritual.ritualId), liveRitual));
    }
  });
  it("performs no catalog query for empty IDs and preserves account and selected-temple denials", async () => {
    const s = await seed(),
      input = {
        version: 1,
        expectedActorId: s.admin,
        templeId: s.templeId,
        ritualIds: [s.ritualId],
      };
    const start = queries.length;
    expect(await listReadableSqlRitualsById(db, null, [])).toEqual([]);
    await expect(
      readSelectedTempleRitualTitles(db, async () => s.admin, {
        ...input,
        ritualIds: [],
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(queries.length).toBe(start);
    for (const [actor, code] of [
      [null, "NOT_AUTHENTICATED"],
      [s.admin2, "ACCOUNT_CHANGED"],
    ] as const)
      await expect(
        readSelectedTempleRitualTitles(db, async () => actor, input),
      ).rejects.toMatchObject({ code });
    await expect(
      readSelectedTempleRitualTitles(db, async () => s.actor, {
        ...input,
        expectedActorId: s.actor,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      readSelectedTempleRitualTitles(db, async () => s.global, {
        ...input,
        expectedActorId: s.global,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("opens current output, then keeps subsequent writes pinned to the opened content", async () => {
    const s = await seed();
    const opened = await s.service.openCurrent(opening(s));
    expect(opened).toEqual(await s.service.read(s.target));
    if (!opened.ok) throw Error(opened.code);
    const pinned = {
      ...s.request,
      expectedContentSha256: opened.snapshot.contentSha256,
      bindingSchemaSha256: opened.snapshot.bindingSchemaSha256,
    };
    await s.publish(content(undefined, true));
    expect(await s.service.save(pinned)).toEqual({
      ok: false,
      code: "CONTENT_CHANGED",
    });
    expect(await s.service.openCurrent(opening(s))).toMatchObject({
      ok: true,
      snapshot: { contentSha256: s.target.expectedContentSha256 },
    });
    expect(await rows(s)).toEqual([]);
  });
  it("preserves pinned hash refusal before unsupported new profile decoding", async () => {
    const s = await seed(),
      old = { ...s.target };
    await s.publish(JSON.stringify({ version: 3, locale: "en", children: [] }));
    expect(await s.service.read(old)).toEqual({
      ok: false,
      code: "CONTENT_CHANGED",
    });
    expect(await s.service.save({ ...s.request, ...old })).toEqual({
      ok: false,
      code: "CONTENT_CHANGED",
    });
    expect(await s.service.openCurrent(opening(s))).toEqual({
      ok: false,
      code: "UNSUPPORTED_CONTENT",
    });
  });
  it("rechecks every selected-temple membership/admin boundary for opening and chooser", async () => {
    const s = await seed();
    async function refused(actor: string) {
      expect(
        await createSqlRitualOfficeMappingService(
          db,
          async () => actor,
        ).openCurrent(opening(s, actor)),
      ).toEqual({ ok: false, code: "NOT_FOUND" });
      await expect(
        readRitualOfficeMappingChoices(db, async () => actor, s.templeId),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    await refused(s.actor);
    await refused(s.global);
    const other = createUuidV7();
    await db.insert(schema.temples).values({
      id: other,
      name: "Synthetic other temple",
      slug: `chooser-${other}`,
    });
    await db.insert(schema.templeMemberships).values({
      id: createUuidV7(),
      userId: s.actor,
      templeId: other,
      grade: 0,
      admin: true,
      addedAt: new Date(),
    });
    await refused(s.actor);
    await db
      .update(schema.rituals)
      .set({ creatorId: s.actor })
      .where(eq(schema.rituals.id, s.ritualId));
    await refused(s.actor);
    await db.insert(schema.templeMemberships).values({
      id: createUuidV7(),
      userId: s.global,
      templeId: s.templeId,
      grade: 0,
      admin: false,
      addedAt: new Date(),
    });
    expect(
      await createSqlRitualOfficeMappingService(
        db,
        async () => s.global,
      ).openCurrent(opening(s, s.global)),
    ).toMatchObject({ ok: true });
    expect(
      (
        await readRitualOfficeMappingChoices(
          db,
          async () => s.global,
          s.templeId,
        )
      ).rituals,
    ).toContainEqual({ id: s.ritualId, title: "Synthetic private ritual" });
    // A retained current grant without an open matching enrollment is not enough.
    await db
      .update(schema.templeMembershipPeriods)
      .set({ leftAt: new Date() })
      .where(
        eq(schema.templeMembershipPeriods.membershipId, s.adminMembership),
      );
    await refused(s.admin);
  });
  it("rejects noncanonical IDs/cursors and unauthenticated opening before listing", async () => {
    const s = await seed();
    expect(
      await s.service.openCurrent({ ...opening(s), templeId: "map-slug" }),
    ).toEqual({ ok: false, code: "INVALID_REQUEST" });
    expect(
      await createSqlRitualOfficeMappingService(
        db,
        async () => null,
      ).openCurrent(opening(s)),
    ).toEqual({ ok: false, code: "NOT_AUTHENTICATED" });
    expect(
      await createSqlRitualOfficeMappingService(
        db,
        async () => s.admin2,
      ).openCurrent(opening(s)),
    ).toEqual({ ok: false, code: "ACCOUNT_CHANGED" });
    for (const after of [
      null,
      [],
      [s.ritualId],
      s.ritualId.toUpperCase(),
      "bad",
    ])
      await expect(
        readRitualOfficeMappingChoices(
          db,
          async () => s.admin,
          s.templeId,
          after,
        ),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      readRitualOfficeMappingChoices(db, async () => null, s.templeId),
    ).rejects.toMatchObject({ code: "NOT_AUTHENTICATED" });
  });
  it("lists only selected-temple/public/group readable compiled pointers, not mapping state", async () => {
    const s = await seed();
    await s.service.save(s.request);
    const another = await seed();
    await db.insert(schema.templeMemberships).values({
      id: createUuidV7(),
      userId: s.admin,
      templeId: another.templeId,
      grade: 0,
      admin: true,
      addedAt: new Date(),
    });
    const missing = createUuidV7();
    await db.insert(schema.rituals).values({
      id: missing,
      title: "Synthetic missing output",
      creatorId: s.admin,
      scope: "temple",
      templeId: s.templeId,
      minGrade: 0,
    });
    const missingRevision = createUuidV7(),
      source = "Synthetic uncompiled current revision";
    await db.insert(schema.ritualRevisions).values({
      id: missingRevision,
      ritualId: missing,
      authorId: s.admin,
      source,
      sourceSha256: sha(source),
      sourceFormat: "synthetic",
      sourceFormatVersion: "1",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await db
      .update(schema.rituals)
      .set({ currentRevisionId: missingRevision })
      .where(eq(schema.rituals.id, missing));
    const list = () =>
      readRitualOfficeMappingChoices(db, async () => s.admin, s.templeId);
    expect(await list()).toEqual({
      rituals: [{ id: s.ritualId, title: "Synthetic private ritual" }],
      nextCursor: null,
    });
    await db
      .update(schema.rituals)
      .set({ scope: "public", templeId: null, minGrade: null })
      .where(eq(schema.rituals.id, another.ritualId));
    expect((await list()).rituals.map((r) => r.id)).toEqual(
      [s.ritualId, another.ritualId].sort(),
    );
    const now = new Date();
    await db
      .update(schema.rituals)
      .set({ deletedAt: now, deletedById: another.admin, purgeAfter: now })
      .where(eq(schema.rituals.id, another.ritualId));
    expect((await list()).rituals.map((r) => r.id)).toEqual([s.ritualId]);
  });
  it("bounds readable output at50/51 and never uses an unreadable scanned ID as nextCursor", async () => {
    const s = await seed(),
      ids = [s.ritualId];
    let opaque = "";
    // Seed real parent/revision/artifact identities without invoking unrelated services.
    for (let i = 0; i < 50; i++) {
      if (i === 25) opaque = (await seed()).ritualId;
      const id = createUuidV7(),
        revisionId = createUuidV7(),
        artifactId = createUuidV7(),
        bytes = content();
      ids.push(id);
      await db.insert(schema.rituals).values({
        id,
        title: `Synthetic choice ${i}`,
        creatorId: s.admin,
        scope: "temple",
        templeId: s.templeId,
        minGrade: 0,
      });
      await db.insert(schema.ritualRevisions).values({
        id: revisionId,
        ritualId: id,
        authorId: s.admin,
        source: "Synthetic chooser source",
        sourceSha256: sha("Synthetic chooser source"),
        sourceFormat: "synthetic",
        sourceFormatVersion: "1",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.insert(schema.ritualCompiledArtifacts).values({
        id: artifactId,
        revisionId,
        sourceSha256: sha("Synthetic chooser source"),
        compilerVersion: "synthetic-fixture",
        outputFormat: "json-rich-text",
        outputFormatVersion: "2",
        transformations: [],
        contentJson: bytes,
        contentSha256: sha(bytes),
        compiledAt: new Date(),
      });
      await db
        .update(schema.rituals)
        .set({
          currentRevisionId: revisionId,
          currentCompiledArtifactId: artifactId,
        })
        .where(eq(schema.rituals.id, id));
    }
    ids.sort();
    const page = await readRitualOfficeMappingChoices(
      db,
      async () => s.admin,
      s.templeId,
    );
    expect(page.rituals.map((r) => r.id)).toEqual(ids.slice(0, 50));
    expect(page.nextCursor).toBe(ids[49]);
    expect(
      (
        await readRitualOfficeMappingChoices(
          db,
          async () => s.admin,
          s.templeId,
          page.nextCursor,
        )
      ).rituals.map((r) => r.id),
    ).toEqual(ids.slice(50));
    // An actual unreadable row is only a bound among readable rows, never a cursor in a reply.
    const nearest = ids.filter((id) => id < opaque).at(-1)!;
    const withOpaque = await readRitualOfficeMappingChoices(
      db,
      async () => s.admin,
      s.templeId,
      opaque,
    );
    expect(withOpaque).toEqual(
      await readRitualOfficeMappingChoices(
        db,
        async () => s.admin,
        s.templeId,
        nearest,
      ),
    );
    expect(withOpaque.rituals.map((r) => r.id)).toEqual(
      ids.filter((id) => id > opaque),
    );
    const now = new Date();
    await db
      .update(schema.rituals)
      .set({ deletedAt: now, deletedById: s.admin, purgeAfter: now })
      .where(eq(schema.rituals.id, ids[0]));
    expect(
      (
        await readRitualOfficeMappingChoices(
          db,
          async () => s.admin,
          s.templeId,
        )
      ).nextCursor,
    ).toBeNull();
  });
});

describe("ceremony editor's resolve-only office defaults", () => {
  it("returns canonical and reset mappings with no writes or holder, officer-history, profile-setting or ceremony reads", async () => {
    const s = await seed();
    queries.length = 0;
    expect(await s.service.resolveOfficeDefaults(s.target)).toEqual({
      ok: true,
      templeId: s.templeId,
      ritualId: s.ritualId,
      contentSha256: s.target.expectedContentSha256,
      roles: [
        { role: "candidate", office: null },
        { role: "customSpeaker", office: null },
        { role: "stolistes", office: "stolistes" },
      ],
    });
    expect(
      queries.some((q) => q.includes('from "temple_ritual_office_mappings"')),
    ).toBe(true);
    expect(queries.join("\n")).not.toMatch(
      /temple_officer_|temple_participant_settings|temple_ceremon/,
    );
    expect(
      queries.some((q) =>
        /^\s*(?:insert|update|delete|alter|create)\b/i.test(q),
      ),
    ).toBe(false);
    expect(await rows(s)).toEqual([]);
    await s.service.save(s.request);
    await s.service.save({ ...s.request, expectedRevision: 1, overrides: {} });
    expect(await s.service.resolveOfficeDefaults(s.target)).toMatchObject({
      ok: true,
      roles: [
        { role: "candidate", office: null },
        { role: "customSpeaker", office: null },
        { role: "stolistes", office: "stolistes" },
      ],
    });
    expect(await rows(s)).toHaveLength(1);
  });
  it("resolves configured custom offices and explicit null without any holder dependency", async () => {
    const s = await seed();
    await s.service.save({
      ...s.request,
      overrides: { customSpeaker: "preparedCustomOffice", stolistes: null },
    });
    expect(await s.service.resolveOfficeDefaults(s.target)).toEqual({
      ok: true,
      templeId: s.templeId,
      ritualId: s.ritualId,
      contentSha256: s.target.expectedContentSha256,
      roles: [
        { role: "candidate", office: null },
        { role: "customSpeaker", office: "preparedCustomOffice" },
        { role: "stolistes", office: null },
      ],
    });
  });
  it("refuses stale configured mappings while preserving the existing reviewable management snapshot", async () => {
    const s = await seed();
    await s.service.save(s.request);
    await s.publish(content(["stolistes", "newSpeaker", "candidate"]));
    expect(await s.service.read(s.target)).toMatchObject({
      ok: true,
      snapshot: { status: "stale" },
    });
    expect(await s.service.resolveOfficeDefaults(s.target)).toEqual({
      ok: false,
      code: "MAPPING_STALE",
    });
  });
  it("uses current management membership and exact ritual scope, never context-read authority", async () => {
    const s = await seed();
    expect(
      await createSqlRitualOfficeMappingService(
        db,
        async () => s.actor,
      ).resolveOfficeDefaults({ ...s.target, expectedActorId: s.actor }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      await createSqlRitualOfficeMappingService(
        db,
        async () => s.global,
      ).resolveOfficeDefaults({ ...s.target, expectedActorId: s.global }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      await createSqlRitualOfficeMappingService(
        db,
        async () => null,
      ).resolveOfficeDefaults(s.target),
    ).toEqual({ ok: false, code: "NOT_AUTHENTICATED" });
    expect(
      await createSqlRitualOfficeMappingService(
        db,
        async () => s.admin2,
      ).resolveOfficeDefaults(s.target),
    ).toEqual({ ok: false, code: "ACCOUNT_CHANGED" });
    const other = createUuidV7();
    await db.insert(schema.temples).values({
      id: other,
      name: "Synthetic other temple",
      slug: `defaults-${other}`,
    });
    await db
      .update(schema.rituals)
      .set({ templeId: other })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(await s.service.resolveOfficeDefaults(s.target)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });
  it("refuses mismatched content without returning another schema or inserting a mapping", async () => {
    const s = await seed();
    expect(
      await s.service.resolveOfficeDefaults({
        ...s.target,
        expectedContentSha256: "0".repeat(64),
      }),
    ).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    expect(await rows(s)).toEqual([]);
  });
  it.each([{ stolistes: "stolistes" }, { otherSpeaker: "sentinel" }])(
    "refuses corrupt or forged-current present state %j instead of canonical substitution",
    async (overrides) => {
      const s = await seed();
      await s.service.save(s.request);
      await db
        .update(schema.templeRitualOfficeMappings)
        .set({ overrides })
        .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
      expect(await s.service.resolveOfficeDefaults(s.target)).toEqual({
        ok: false,
        code: "INVALID_MAPPING",
      });
    },
  );
  it("refuses future mapping versions with the read's own closed failure", async () => {
    const s = await seed();
    await s.service.save(s.request);
    await fixture.client.exec(
      "alter table public.temple_ritual_office_mappings drop constraint temple_ritual_office_mappings_version",
    );
    try {
      await db
        .update(schema.templeRitualOfficeMappings)
        .set({ schemaVersion: 2 })
        .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
      expect(await s.service.resolveOfficeDefaults(s.target)).toEqual({
        ok: false,
        code: "INVALID_MAPPING",
      });
    } finally {
      await db
        .update(schema.templeRitualOfficeMappings)
        .set({ schemaVersion: 1 })
        .where(eq(schema.templeRitualOfficeMappings.templeId, s.templeId));
      await fixture.client.exec(
        "alter table public.temple_ritual_office_mappings add constraint temple_ritual_office_mappings_version check(schema_version=1)",
      );
    }
  });
});

it("carries actual SQL office choices and stale refusals through HTTP and the closed browser reader", async () => {
  const [
    { createCeremonyOfficeDefaultsHttpHandler },
    { fetchCeremonyOfficeDefaults },
    { parseCeremonyOfficeDefaultsRequest, readCeremonyOfficeDefaultsReply },
  ] = await Promise.all([
    import("./ceremonyOfficeDefaultsHttp"),
    import("./ceremonyOfficeDefaultsFetch"),
    import("./ceremonyOfficeDefaults"),
  ]);
  const s = await seed(),
    command = parseCeremonyOfficeDefaultsRequest(s.target);
  if (!command) throw Error("Synthetic pinned request required");
  const origin = "https://synthetic.example.invalid",
    api = createCeremonyOfficeDefaultsHttpHandler(
      (r) => s.service.resolveOfficeDefaults(r),
      async () => s.admin,
    );
  const fetcher: typeof fetch = async (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set("origin", origin);
    const response = await api(new Request(String(url), { ...init, headers }));
    Object.defineProperty(response, "url", { value: String(url) });
    return response;
  };
  const current = {
    kind: "ready" as const,
    contentSha256: command.expectedContentSha256,
    roles: [
      { role: "candidate", title: true, grammar: false, officeBindable: false },
      {
        role: "customSpeaker",
        title: true,
        grammar: false,
        officeBindable: true,
      },
      { role: "stolistes", title: true, grammar: false, officeBindable: true },
    ],
  };
  let raw = await fetchCeremonyOfficeDefaults(command, { origin, fetcher });
  expect(raw?.status).toBe(200);
  expect(
    readCeremonyOfficeDefaultsReply(raw?.value, command, current, raw?.status),
  ).toMatchObject({
    ok: true,
    roles: [
      { role: "candidate", office: null },
      { role: "customSpeaker", office: null },
      { role: "stolistes", office: "stolistes" },
    ],
  });
  await s.service.save(s.request);
  await s.publish(content(["candidate", "newSpeaker", "stolistes"]));
  const newer = parseCeremonyOfficeDefaultsRequest(s.target);
  if (!newer) throw Error("Synthetic current pin required");
  raw = await fetchCeremonyOfficeDefaults(newer, { origin, fetcher });
  expect(raw?.status).toBe(409);
  expect(
    readCeremonyOfficeDefaultsReply(
      raw?.value,
      newer,
      { ...current, contentSha256: newer.expectedContentSha256 },
      raw?.status,
    ),
  ).toEqual({ ok: false, code: "MAPPING_STALE" });
});

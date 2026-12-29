// @vitest-environment node
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTempleContextFixture } from "../../tests/templeContextFixture";
import * as schema from "../db/schema";
import { createRitualNodeId } from "../doc/ritualNodeIds";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { canonicalRole } from "../doc/ritualRoles";
import { createUuidV7 } from "../lib/ids";
import type { OfficerOperation } from "./officerCommands";
import { createSqlOfficerWriter } from "./officerWrite";
import { createSqlTempleParticipantDefaultReader } from "./participantDefaultsSql";
import { createSqlParticipantSettingsService } from "./participantSettingsSql";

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
      logQuery(query) {
        queries.push(query);
      },
    },
  });
});
afterAll(async () => {
  await fixture?.close();
});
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
    version: 1,
    expectedActorId: actor,
    templeId,
    ritualId,
    locale: "en",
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
async function good(s: Seed) {
  const result = await s.read(s.request);
  expect(result).toMatchObject({ ok: true });
  if (!result.ok) throw Error(result.code);
  return result;
}

describe("actual migrated authorized current temple defaults", () => {
  it("allows ordinary readers, projects vacancy without insertion, and never returns directory or artifact bytes", async () => {
    const s = await seed();
    const r = await good(s);
    expect(r.context.roles).toEqual([
      {
        role: "stolistes",
        needs: { title: true, grammar: false },
        binding: { kind: "unassigned" },
      },
    ]);
    expect(r.freshness.nextTransitionMs).toBeNull();
    const bytes = JSON.stringify(r);
    for (const privateValue of [
      s.actor,
      s.holder,
      s.membershipId,
      s.artifactId,
      s.revisionId,
      "Private synthetic",
      "Synthetic source.",
      "שלום",
    ])
      expect(bytes).not.toContain(privateValue);
    expect(
      await db
        .select()
        .from(schema.templeOfficerHistories)
        .where(eq(schema.templeOfficerHistories.templeId, s.templeId)),
    ).toEqual([]);
  });
  it("selects an inherited current appointment with absent, title-only and grammar-only settings", async () => {
    const s = await seed([
      ["stolistes", "title"],
      ["stolistes", "subject"],
    ]);
    await installed(s);
    expect((await good(s)).context.roles[0].binding).toEqual({
      kind: "holder",
      title: null,
      pronouns: null,
    });
    expect(await s.preferences("Soror")).toMatchObject({ ok: true });
    expect((await good(s)).context.roles[0].binding).toEqual({
      kind: "holder",
      title: "Soror",
      pronouns: null,
    });
    const { title: _title, ...pronouns } = createEnglishParticipantSettings({
      title: "Soror",
      preset: "she",
    });
    expect(await s.preferences(null, pronouns, 1)).toMatchObject({ ok: true });
    expect((await good(s)).context.roles[0].binding).toEqual({
      kind: "holder",
      title: null,
      pronouns,
    });
  });
  it("does not leak unused grammar or map candidate/group/custom roles to holders", async () => {
    const s = await seed([
      ["stolistes", "title"],
      ["candidate", "subject"],
      ["officers", "title"],
      ["customOffice", "title"],
    ]);
    await installed(s);
    const { title: _title, ...pronouns } = createEnglishParticipantSettings({
      title: "Soror",
      preset: "she",
    });
    expect(await s.preferences("Soror", pronouns)).toMatchObject({ ok: true });
    const roles = (await good(s)).context.roles;
    expect(roles.find((x) => x.role === "stolistes")?.binding).toEqual({
      kind: "holder",
      title: "Soror",
    });
    expect(
      roles
        .filter((x) => x.role !== "stolistes")
        .every((x) => x.binding.kind === "none"),
    ).toBe(true);
  });
  it("keeps baseline stable across clock samples and unrelated appointments, changes it for preferences", async () => {
    const s = await seed();
    await installed(s);
    const a = await good(s),
      b = await good(s);
    expect(a.provenance).toEqual(b.provenance);
    expect(b.freshness.observedAtMs).toBeGreaterThanOrEqual(
      a.freshness.observedAtMs,
    );
    expect(
      await s.publish([appoint(s, "dadouchos", createUuidV7())], 1),
    ).toMatchObject({ ok: true });
    expect((await good(s)).provenance).toEqual(a.provenance);
    expect(await s.preferences("Soror")).toMatchObject({ ok: true });
    expect((await good(s)).provenance).not.toEqual(a.provenance);
  });
  it("reports only the required office's future service boundary", async () => {
    const s = await seed();
    const future = "2090-01-01T00:00:00.000Z";
    expect(
      await s.publish([term(s), { ...appoint(s), startsAt: future }]),
    ).toMatchObject({ ok: true });
    const r = await good(s);
    expect(r.context.roles[0].binding.kind).toBe("unassigned");
    expect(r.freshness.nextTransitionMs).toBe(Date.parse(future));
  });
  it("omits voided appointments without erasing history", async () => {
    const s = await seed();
    await installed(s);
    expect(
      await s.publish(
        [
          {
            kind: "voidAppointment",
            id: s.appointmentId,
            reason: "Synthetic correction",
          },
        ],
        1,
      ),
    ).toMatchObject({ ok: true });
    expect((await good(s)).context.roles[0].binding.kind).toBe("unassigned");
  });
  it("requires selected-temple membership even for public rituals/global admins", async () => {
    const s = await seed();
    await db
      .update(schema.rituals)
      .set({ scope: "public", templeId: null, minGrade: null })
      .where(eq(schema.rituals.id, s.ritualId));
    await db
      .insert(schema.userAccess)
      .values({ userId: s.outsider, admin: true });
    for (const global of [true, false]) {
      await db
        .update(schema.userAccess)
        .set({ admin: global })
        .where(eq(schema.userAccess.userId, s.outsider));
      expect(
        await createSqlTempleParticipantDefaultReader(
          db,
          async () => s.outsider,
        )({ ...s.request, expectedActorId: s.outsider }),
      ).toEqual({ ok: false, code: "NOT_FOUND" });
    }
    await good(s);
  });
  it("enforces actual ritual grade and preserves existing global-admin read semantics", async () => {
    const s = await seed();
    await db
      .update(schema.rituals)
      .set({ minGrade: 5 })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(await s.read(s.request)).toEqual({ ok: false, code: "NOT_FOUND" });
    await db.insert(schema.userAccess).values({ userId: s.actor, admin: true });
    await good(s);
  });
  it("requires fresh actor identity and refuses stale expected content before returning roles", async () => {
    const s = await seed();
    expect(
      await createSqlTempleParticipantDefaultReader(
        db,
        async () => null,
      )(s.request),
    ).toEqual({ ok: false, code: "NOT_AUTHENTICATED" });
    expect(
      await createSqlTempleParticipantDefaultReader(
        db,
        async () => s.outsider,
      )(s.request),
    ).toEqual({ ok: false, code: "ACCOUNT_CHANGED" });
    expect(
      await s.read({ ...s.request, expectedContentSha256: "b".repeat(64) }),
    ).toEqual({ ok: false, code: "CONTENT_CHANGED" });
  });
  it("withholds missing/unsupported artifacts and deleted rituals", async () => {
    const s = await seed();
    await db
      .update(schema.rituals)
      .set({ currentCompiledArtifactId: null })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(await s.read(s.request)).toEqual({
      ok: false,
      code: "UNSUPPORTED_CONTENT",
    });
    await db
      .update(schema.rituals)
      .set({
        deletedAt: new Date(),
        deletedById: s.admin,
        purgeAfter: new Date(Date.now() + 1000),
      })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(await s.read(s.request)).toEqual({ ok: false, code: "NOT_FOUND" });
  });
  it("removes a raw-departed holder through retained history rather than reviving a rejoin", async () => {
    const s = await seed();
    await installed(s);
    expect(await s.preferences("Soror")).toMatchObject({ ok: true });
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    expect((await good(s)).context.roles[0].binding.kind).toBe("unassigned");
    await db.insert(schema.templeMemberships).values({
      id: createUuidV7(),
      userId: s.holder,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    expect((await good(s)).context.roles[0].binding.kind).toBe("unassigned");
  });
  it("takes no row locks on holders, periods or settings after its counter", async () => {
    const s = await seed();
    await installed(s);
    await s.preferences("Soror");
    queries.length = 0;
    await good(s);
    const counter = queries.findIndex((q) =>
      q.includes('from "temple_officer_histories"'),
    );
    expect(counter).toBeGreaterThan(0);
    expect(queries[counter]).toContain("for share");
    expect(
      queries
        .slice(counter + 1)
        .filter((q) => q.startsWith("select"))
        .every((q) => !/for (?:share|update|key share|no key update)/i.test(q)),
    ).toBe(true);
  });
});

it("independently enforces group access and refuses a different temple's roster for temple-only content", async () => {
  const s = await seed(),
    groupId = createUuidV7(),
    otherTemple = createUuidV7();
  await db
    .insert(schema.userGroups)
    .values({ id: groupId, name: "Synthetic group" });
  await db
    .update(schema.rituals)
    .set({ scope: "group", groupId, templeId: null, minGrade: null })
    .where(eq(schema.rituals.id, s.ritualId));
  expect(await s.read(s.request)).toEqual({ ok: false, code: "NOT_FOUND" });
  await db
    .insert(schema.userGroupGrants)
    .values({ userId: s.actor, groupId, member: true, admin: false });
  await good(s);
  await db
    .delete(schema.userGroupGrants)
    .where(eq(schema.userGroupGrants.userId, s.actor));
  expect(await s.read(s.request)).toEqual({ ok: false, code: "NOT_FOUND" });
  await db.insert(schema.temples).values({
    id: otherTemple,
    name: "Another synthetic temple",
    slug: `default-other-${otherTemple}`,
  });
  await db.insert(schema.templeMemberships).values({
    id: createUuidV7(),
    userId: s.actor,
    templeId: otherTemple,
    grade: 10,
    addedAt: new Date(),
  });
  await db
    .update(schema.rituals)
    .set({ scope: "temple", groupId: null, templeId: s.templeId, minGrade: 0 })
    .where(eq(schema.rituals.id, s.ritualId));
  expect(await s.read({ ...s.request, templeId: otherTemple })).toEqual({
    ok: false,
    code: "NOT_FOUND",
  });
});
it("refuses a structurally unsupported selected profile without exposing its roles", async () => {
  const s = await seed(),
    invalid = JSON.stringify({ version: 2, locale: "he", children: [] });
  await db
    .update(schema.ritualCompiledArtifacts)
    .set({ contentJson: invalid, contentSha256: hash(invalid) })
    .where(eq(schema.ritualCompiledArtifacts.id, s.artifactId));
  expect(
    await s.read({ ...s.request, expectedContentSha256: hash(invalid) }),
  ).toEqual({ ok: false, code: "UNSUPPORTED_CONTENT" });
});
it("recomputes UTF-8 content identity even when an owner bypassed the stored hash constraint", async () => {
  const s = await seed();
  await fixture.client.exec(
    "alter table public.ritual_compiled_artifacts drop constraint ritual_compiled_artifact_hash_matches",
  );
  try {
    await db
      .update(schema.ritualCompiledArtifacts)
      .set({ contentSha256: "c".repeat(64) })
      .where(eq(schema.ritualCompiledArtifacts.id, s.artifactId));
    expect(
      await s.read({ ...s.request, expectedContentSha256: "c".repeat(64) }),
    ).toEqual({ ok: false, code: "INVALID_CONTENT" });
  } finally {
    await db
      .update(schema.ritualCompiledArtifacts)
      .set({ contentSha256: hash(s.bytes) })
      .where(eq(schema.ritualCompiledArtifacts.id, s.artifactId));
    await fixture.client.exec(
      "alter table public.ritual_compiled_artifacts add constraint ritual_compiled_artifact_hash_matches check (content_sha256 = encode(sha256(convert_to(content_json,'UTF8')),'hex'))",
    );
  }
});
it("withholds malformed settings rather than treating them as an unset preference", async () => {
  const s = await seed();
  await installed(s);
  await s.preferences("Soror");
  // This whitespace value satisfies the storage size check but not the actual
  // component contract, modeling an owner/import bypass of the service boundary.
  await db
    .update(schema.templeParticipantSettings)
    .set({ title: " " })
    .where(eq(schema.templeParticipantSettings.membershipId, s.membershipId));
  expect(await s.read(s.request)).toEqual({
    ok: false,
    code: "INVALID_SETTINGS",
  });
});
it("refuses a future stored settings version and restores the fixture constraint", async () => {
  const s = await seed();
  await installed(s);
  await s.preferences("Soror");
  await fixture.client.exec(
    "alter table public.temple_participant_settings drop constraint temple_participant_settings_version",
  );
  try {
    await db
      .update(schema.templeParticipantSettings)
      .set({ schemaVersion: 2 })
      .where(eq(schema.templeParticipantSettings.membershipId, s.membershipId));
    expect(await s.read(s.request)).toEqual({
      ok: false,
      code: "INVALID_SETTINGS",
    });
  } finally {
    await db
      .update(schema.templeParticipantSettings)
      .set({ schemaVersion: 1 })
      .where(eq(schema.templeParticipantSettings.membershipId, s.membershipId));
    await fixture.client.exec(
      "alter table public.temple_participant_settings add constraint temple_participant_settings_version check (schema_version=1)",
    );
  }
});
it("changes provenance for a replacement appointment even when its projected forms are identical", async () => {
  const s = await seed();
  await installed(s);
  await s.preferences("Soror");
  const before = await good(s);
  expect(
    await s.publish(
      [
        {
          kind: "voidAppointment",
          id: s.appointmentId,
          reason: "Synthetic mistaken appointment",
        },
        appoint(s, "stolistes", createUuidV7()),
      ],
      1,
    ),
  ).toMatchObject({ ok: true });
  const after = await good(s);
  expect(after.context).toEqual(before.context);
  expect(after.provenance).not.toEqual(before.provenance);
});

// Corruption controls are unique synthetic entities in this owned migrated
// engine. They bypass guards only to seed an otherwise impossible bad state,
// never to reset tests or replace the positive production capture coverage.
async function corrupt(
  tables: readonly string[],
  mutate: () => Promise<unknown>,
  undo: () => Promise<unknown>,
  assertCorruption: () => Promise<void>,
) {
  const allowed = new Set([
    "temple_memberships",
    "temple_membership_periods",
    "temple_officer_appointments",
    "temple_officer_histories",
  ]);
  for (const table of tables)
    if (!allowed.has(table)) throw Error("Unknown corruption fixture table");
  async function bypass(work: () => Promise<unknown>) {
    try {
      for (const table of tables)
        await fixture.client.exec(
          `alter table public.${table} disable trigger all`,
        );
      await work();
    } finally {
      for (const table of tables)
        await fixture.client.exec(
          `alter table public.${table} enable trigger all`,
        );
    }
  }
  await bypass(mutate);
  try {
    await assertCorruption();
  } finally {
    await bypass(undo);
  }
}
it("refuses a current holder with a closed retained period, but does not inspect an unused holder", async () => {
  const s = await seed();
  await installed(s);
  const close = () =>
    db
      .update(schema.templeMembershipPeriods)
      .set({ leftAt: new Date() })
      .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
  const reopen = () =>
    db
      .update(schema.templeMembershipPeriods)
      .set({ leftAt: null })
      .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
  await corrupt(["temple_membership_periods"], close, reopen, async () => {
    expect(await s.read(s.request)).toEqual({
      ok: false,
      code: "INVALID_HISTORY",
    });
  });
  const unused = await seed([["dadouchos", "title"]]);
  await installed(unused);
  await corrupt(
    ["temple_membership_periods"],
    () =>
      db
        .update(schema.templeMembershipPeriods)
        .set({ leftAt: new Date() })
        .where(
          eq(schema.templeMembershipPeriods.membershipId, unused.membershipId),
        ),
    () =>
      db
        .update(schema.templeMembershipPeriods)
        .set({ leftAt: null })
        .where(
          eq(schema.templeMembershipPeriods.membershipId, unused.membershipId),
        ),
    async () => {
      expect((await good(unused)).context.roles[0].binding.kind).toBe(
        "unassigned",
      );
    },
  );
});
it("refuses a missing original holder grant even after the person rejoins under a new enrollment", async () => {
  const s = await seed();
  await installed(s);
  const [original] = await db
    .select()
    .from(schema.templeMemberships)
    .where(eq(schema.templeMemberships.id, s.membershipId));
  const rejoin = createUuidV7();
  await corrupt(
    ["temple_memberships"],
    () =>
      db
        .delete(schema.templeMemberships)
        .where(eq(schema.templeMemberships.id, s.membershipId)),
    async () => {
      await db
        .delete(schema.templeMemberships)
        .where(eq(schema.templeMemberships.id, rejoin));
      await db.insert(schema.templeMemberships).values(original);
    },
    async () => {
      expect(await s.read(s.request)).toEqual({
        ok: false,
        code: "INVALID_HISTORY",
      });
      // Bypass capture for this deliberately corrupt scenario: a second open period
      // would correctly be refused by normal rejoin. The original stays open.
      await fixture.client.exec(
        "alter table public.temple_memberships disable trigger all",
      );
      try {
        await db
          .insert(schema.templeMemberships)
          .values({ ...original, id: rejoin });
      } finally {
        await fixture.client.exec(
          "alter table public.temple_memberships enable trigger all",
        );
      }
      expect(await s.read(s.request)).toEqual({
        ok: false,
        code: "INVALID_HISTORY",
      });
    },
  );
});
it("refuses a current holder grant whose person differs from its retained appointment", async () => {
  const s = await seed();
  await installed(s);
  await corrupt(
    ["temple_memberships"],
    () =>
      db
        .update(schema.templeMemberships)
        .set({ userId: s.outsider })
        .where(eq(schema.templeMemberships.id, s.membershipId)),
    () =>
      db
        .update(schema.templeMemberships)
        .set({ userId: s.holder })
        .where(eq(schema.templeMemberships.id, s.membershipId)),
    async () => {
      expect(await s.read(s.request)).toEqual({
        ok: false,
        code: "INVALID_HISTORY",
      });
    },
  );
});
it("refuses history facts without their counter", async () => {
  const s = await seed();
  await installed(s);
  const [original] = await db
    .select()
    .from(schema.templeOfficerHistories)
    .where(eq(schema.templeOfficerHistories.templeId, s.templeId));
  await corrupt(
    ["temple_officer_histories"],
    () =>
      db
        .delete(schema.templeOfficerHistories)
        .where(eq(schema.templeOfficerHistories.templeId, s.templeId)),
    () => db.insert(schema.templeOfficerHistories).values(original),
    async () => {
      expect(await s.read(s.request)).toEqual({
        ok: false,
        code: "INVALID_HISTORY",
      });
    },
  );
});
it("validates overlaps even in an office the ritual does not need", async () => {
  const s = await seed();
  const appointmentId = createUuidV7();
  expect(
    await s.publish([term(s), appoint(s, "dadouchos", appointmentId)]),
  ).toMatchObject({ ok: true });
  const [original] = await db
    .select()
    .from(schema.templeOfficerAppointments)
    .where(eq(schema.templeOfficerAppointments.id, appointmentId));
  const duplicate = createUuidV7();
  await corrupt(
    ["temple_officer_appointments"],
    () =>
      db
        .insert(schema.templeOfficerAppointments)
        .values({ ...original, id: duplicate }),
    () =>
      db
        .delete(schema.templeOfficerAppointments)
        .where(eq(schema.templeOfficerAppointments.id, duplicate)),
    async () => {
      expect(await s.read(s.request)).toEqual({
        ok: false,
        code: "INVALID_HISTORY",
      });
    },
  );
});
it.each(["closed", "missing"])(
  "refuses an actor grant with a %s retained period",
  async (kind) => {
    const s = await seed();
    const [original] = await db
      .select()
      .from(schema.templeMembershipPeriods)
      .where(
        eq(schema.templeMembershipPeriods.membershipId, s.actorMembership),
      );
    await corrupt(
      ["temple_membership_periods"],
      () =>
        kind === "closed"
          ? db
              .update(schema.templeMembershipPeriods)
              .set({ leftAt: new Date() })
              .where(
                eq(
                  schema.templeMembershipPeriods.membershipId,
                  s.actorMembership,
                ),
              )
          : db
              .delete(schema.templeMembershipPeriods)
              .where(
                eq(
                  schema.templeMembershipPeriods.membershipId,
                  s.actorMembership,
                ),
              ),
      () =>
        kind === "closed"
          ? db
              .update(schema.templeMembershipPeriods)
              .set({ leftAt: null })
              .where(
                eq(
                  schema.templeMembershipPeriods.membershipId,
                  s.actorMembership,
                ),
              )
          : db.insert(schema.templeMembershipPeriods).values(original),
      async () => {
        expect(await s.read(s.request)).toEqual({
          ok: false,
          code: "NOT_FOUND",
        });
      },
    );
  },
);
it("omits an otherwise current-dated cancelled appointment", async () => {
  const s = await seed();
  await installed(s);
  await corrupt(
    ["temple_officer_appointments"],
    () =>
      db
        .update(schema.templeOfficerAppointments)
        .set({ cancelledAt: new Date("2019-01-01T00:00:00.000Z") })
        .where(eq(schema.templeOfficerAppointments.id, s.appointmentId)),
    () =>
      db
        .update(schema.templeOfficerAppointments)
        .set({ cancelledAt: null })
        .where(eq(schema.templeOfficerAppointments.id, s.appointmentId)),
    async () => {
      expect((await good(s)).context.roles[0].binding.kind).toBe("unassigned");
    },
  );
});
it("never maps an actual custom group-named office, and scans a populated projection for directory leakage", async () => {
  const s = await seed([
    ["stolistes", "title"],
    ["stolistes", "subject"],
    ["officers", "title"],
  ]);
  expect(
    await s.publish([
      term(s),
      appoint(s),
      appoint(s, "officers", createUuidV7()),
    ]),
  ).toMatchObject({ ok: true });
  const { title: _title, ...pronouns } = createEnglishParticipantSettings({
    title: "Soror",
    preset: "she",
  });
  expect(await s.preferences("Soror", pronouns)).toMatchObject({ ok: true });
  const r = await good(s);
  expect(r.context.roles.find((x) => x.role === "officers")?.binding).toEqual({
    kind: "none",
  });
  expect(r.context.roles.find((x) => x.role === "stolistes")?.binding).toEqual({
    kind: "holder",
    title: "Soror",
    pronouns,
  });
  const encoded = JSON.stringify(r);
  for (const forbidden of [
    s.actor,
    s.holder,
    s.membershipId,
    s.actorMembership,
    s.appointmentId,
    s.termId,
    s.artifactId,
    s.revisionId,
    "Private synthetic name",
    "Private synthetic motto",
    "Private synthetic temple",
    "Private synthetic ritual",
    "Synthetic installation",
    "Synthetic source.",
    "שלום",
  ])
    expect(encoded).not.toContain(forbidden);
});
it.each([
  ...[
    "imperator",
    "praemonstrator",
    "cancellarius",
    "hierophant",
    "pastHierophant",
    "hiereus",
    "hegemon",
    "keryx",
    "stolistes",
    "dadouchos",
    "sentinel",
    "chiefAdept",
    "secondAdept",
    "thirdAdept",
    "psaltis",
  ].map((role) => [role, role]),
  ["hiero", "hierophant"],
  ["pastHiero", "pastHierophant"],
  ["phylax", "sentinel"],
])(
  "maps ritual role %s through writer canonical office %s",
  async (role, office) => {
    const s = await seed([[role, "title"]]);
    expect(await s.publish([term(s), appoint(s, office)])).toMatchObject({
      ok: true,
    });
    expect(await s.preferences("Soror")).toMatchObject({ ok: true });
    expect((await good(s)).context.roles).toEqual([
      {
        role: office,
        needs: { title: true, grammar: false },
        binding: { kind: "holder", title: "Soror" },
      },
    ]);
  },
);

it("changes provenance when a different member supplies identical forms", async () => {
  const s = await seed();
  await installed(s);
  expect(await s.preferences("Soror")).toMatchObject({ ok: true });
  const before = await good(s),
    replacement = createUuidV7();
  await db.insert(schema.templeMemberships).values({
    id: replacement,
    userId: s.outsider,
    templeId: s.templeId,
    grade: 0,
    addedAt: new Date(),
  });
  expect(
    await createSqlParticipantSettingsService(db, async () => s.outsider).save({
      version: 1,
      expectedActorId: s.outsider,
      templeId: s.templeId,
      membershipId: replacement,
      locale: "en",
      expectedRevision: 0,
      title: "Soror",
      pronouns: null,
    }),
  ).toMatchObject({ ok: true });
  expect(
    await s.publish(
      [
        {
          kind: "voidAppointment",
          id: s.appointmentId,
          reason: "Synthetic replacement",
        },
        {
          ...appoint(s, "stolistes", createUuidV7()),
          membershipId: replacement,
        },
      ],
      1,
    ),
  ).toMatchObject({ ok: true });
  const after = await good(s);
  expect(after.context).toEqual(before.context);
  expect(after.provenance).not.toEqual(before.provenance);
});
it("pins unsupported-output behavior without falling back to another artifact", async () => {
  const s = await seed();
  await db
    .update(schema.ritualCompiledArtifacts)
    .set({ outputFormatVersion: "1" })
    .where(eq(schema.ritualCompiledArtifacts.id, s.artifactId));
  expect(await s.read(s.request)).toEqual({
    ok: false,
    code: "UNSUPPORTED_CONTENT",
  });
});

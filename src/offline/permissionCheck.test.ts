import { createHash } from "node:crypto";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import {
  afterAll,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from "vitest";
import { user } from "../db/schema/auth";
import {
  templeInvites,
  templeMemberships,
  temples,
  userGroupGrants,
  userGroups,
} from "../db/schema/memberships";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  ritualRevisions,
  ritualScopeKind,
  rituals,
} from "../db/schema/rituals";
import { userAccess } from "../db/schema/userProfile";
import { compileRitualSource } from "../doc/compileContract";
import type { SqlRitualParentRow } from "../doc/sqlPolicy";
import { selectSqlReadRenderIdentity } from "../doc/sqlReadRendered";
import type { SqlRitualReadDatabase } from "../doc/sqlReads";
import { createUuidV7 } from "../lib/ids";
import { readProfile2 } from "./fixtures/ritualReadV2";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "./lease";
import {
  parseRitualPermissionResponse,
  type RitualPermissionResponseV1,
  type RitualRenderDescriptorV1,
} from "./permissionContract";
import {
  parseRitualReadPermissionResponseV2,
  type RitualReadPermissionResponseV2,
  type RitualReadRequest,
  type RitualRenderDescriptorAnyV,
} from "./ritualReadContractV2";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import { createSqlRitualPermissionChecker } from "./sqlPermissionCheck";
import { createSqlRitualReadPermissionChecker } from "./sqlReadPermissionCheck";
import type { BoundRitualPermission } from "./sqlRitualPermissionCore";

vi.mock("server-only", () => ({}));

const schema = {
  user,
  userAccess,
  temples,
  templeInvites,
  templeMemberships,
  userGroups,
  userGroupGrants,
  rituals,
  ritualRevisions,
  ritualScopeKind,
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
};
const harness = await createMemoryPgliteHarness({ schema });
const queries: string[] = [];
const db = drizzle(harness.client, {
  schema,
  logger: { logQuery: (query) => queries.push(query) },
});
afterAll(() => harness.client.close());
const actor = Object.fromEntries(
  [
    "creator",
    "global",
    "member",
    "groupAdmin",
    "gradeZero",
    "gradeTwo",
    "templeAdmin",
    "otherAdmin",
    "outsider",
  ].map((name) => [name, createUuidV7()]),
);
const group = createUuidV7(),
  otherGroup = createUuidV7(),
  temple = createUuidV7(),
  otherTemple = createUuidV7();
const ritualIds = Object.fromEntries(
  ["public", "group", "zero", "two", "otherGroup", "otherTemple", "shell"].map(
    (name) => [name, createUuidV7()],
  ),
);
const revisions = new Map<string, { previous: string; current: string }>();
const when = new Date("2026-09-12T12:00:00.123Z");
const text = (id: string) =>
  `p exact ${id}\r\n\t|  e\u0301 é \u{1F30D}\r\n\r\n`;
const hash = (source: string) =>
  createHash("sha256").update(source, "utf8").digest("hex");
const compiledJson = JSON.stringify(
  {
    children: [
      {
        type: "task",
        forMe: true,
        children: [
          {
            type: "text",
            value: "Synthetic \uFEFFe\u0301 é 🌍\r\n",
            children: [],
          },
        ],
      },
    ],
  },
  null,
  2,
);

beforeEach(async () => {
  await db.update(rituals).set({ currentCompiledArtifactId: null });
  await db.delete(ritualCompiledArtifacts);
  await db.delete(legacyRitualCompiledArchives);
  await db.update(rituals).set({ currentRevisionId: null });
  await db.delete(ritualRevisions);
  await db.delete(rituals);
  await db.delete(templeMemberships);
  await db.delete(templeInvites);
  await db.delete(userGroupGrants);
  await db.delete(temples);
  await db.delete(userGroups);
  await db.delete(userAccess);
  await db.delete(user);
  revisions.clear();
  await db.transaction(async (tx) => {
    await tx.insert(user).values(
      Object.entries(actor).map(([name, id]) => ({
        id,
        name,
        email: `private-${name}@example.test`,
      })),
    );
    await tx.insert(userAccess).values({ userId: actor.global, admin: true });
    await tx.insert(userGroups).values([
      { id: group, name: "Synthetic group" },
      { id: otherGroup, name: "Other group" },
    ]);
    await tx.insert(temples).values([
      { id: temple, name: "Synthetic temple", slug: "synthetic" },
      { id: otherTemple, name: "Other temple", slug: "other" },
    ]);
    await tx
      .insert(templeInvites)
      .values({ templeId: temple, joinPass: "synthetic-invite-secret" });
    await tx.insert(userGroupGrants).values([
      { userId: actor.member, groupId: group, member: true },
      { userId: actor.groupAdmin, groupId: group, member: false, admin: true },
      { userId: actor.otherAdmin, groupId: otherGroup, admin: true },
    ]);
    await tx.insert(templeMemberships).values(
      [
        // The creator stays in the temple: removal ends creator rights too.
        { userId: actor.creator, grade: 0 },
        { userId: actor.gradeZero, grade: 0 },
        { userId: actor.gradeTwo, grade: 2 },
        { userId: actor.templeAdmin, grade: 0, admin: true },
      ].map((row) => ({
        ...row,
        templeId: temple,
        addedAt: when,
        motto: "synthetic-private-motto",
      })),
    );
    await tx.insert(templeMemberships).values({
      userId: actor.otherAdmin,
      templeId: otherTemple,
      grade: 0,
      admin: true,
      addedAt: when,
    });
    const policy = {
      public: { scope: "public" as const },
      group: { scope: "group" as const, groupId: group },
      zero: {
        scope: "temple" as const,
        templeId: temple,
        minGrade: 0,
        creatorId: null,
      },
      two: { scope: "temple" as const, templeId: temple, minGrade: 2 },
      otherGroup: { scope: "group" as const, groupId: otherGroup },
      otherTemple: {
        scope: "temple" as const,
        templeId: otherTemple,
        minGrade: 100,
      },
      shell: { scope: "public" as const },
    };
    for (const name of Object.keys(policy) as (keyof typeof policy)[]) {
      const id = ritualIds[name];
      await tx.insert(rituals).values({
        id,
        title: `Synthetic ${name}`,
        creatorId: actor.creator,
        ...policy[name],
        createdAt: null,
        updatedAt: when,
        version: 7,
        legacySyncUpdatedAtMilliseconds: 17,
      });
      if (name === "shell") continue;
      const ids = { previous: createUuidV7(), current: createUuidV7() };
      revisions.set(id, ids);
      await tx.insert(ritualRevisions).values(
        Object.values(ids).map((revisionId) => ({
          id: revisionId,
          ritualId: id,
          authorId: actor.creator,
          source: text(revisionId),
          sourceSha256: hash(text(revisionId)),
          sourceFormat: "magickli-pug-shortcuts",
          sourceFormatVersion: "legacy-unversioned",
          createdAt: when,
          updatedAt: when,
        })),
      );
      await tx.insert(legacyRitualCompiledArchives).values({
        ritualId: id,
        claimedRevisionId: ids.current,
        contentJson: compiledJson,
        contentSha256: hash(compiledJson),
        serializationVersion: "json-stringify-utf8-v1",
        importedAt: when,
      });
      await tx
        .update(rituals)
        .set({ currentRevisionId: ids.current })
        .where(eq(rituals.id, id));
    }
  });
  queries.length = 0;
});

const request = (who = "creator", name = "group") => ({
  version: 1 as const,
  requestId: createUuidV7(),
  expectedActorId: actor[who],
  ritualId: ritualIds[name],
});
const checker = (
  who: string | null = "creator",
  database: SqlRitualReadDatabase = db,
  now = () => when.getTime(),
) =>
  createSqlRitualPermissionChecker(
    database,
    async () => (who === null ? null : (actor[who] ?? who)),
    { now },
  );
const transport = { status: 200, sameOrigin: true, uncached: true };
const selectedQueries = () =>
  queries.filter(
    (query) =>
      query.includes('from "ritual_compiled_artifacts"') ||
      query.includes('from "legacy_ritual_compiled_archives"'),
  );

describe("server permission check", () => {
  it.each([
    ["outsider", "public", true, false],
    ["outsider", "group", false, false],
    ["member", "group", true, false],
    ["member", "otherGroup", false, false],
    ["groupAdmin", "group", true, true],
    ["groupAdmin", "public", true, false],
    ["gradeZero", "zero", true, false],
    ["gradeZero", "two", false, false],
    ["gradeTwo", "two", true, false],
    ["templeAdmin", "two", true, true],
    ["otherAdmin", "two", false, false],
    ["otherAdmin", "otherTemple", true, true],
    ["creator", "group", true, true],
    ["creator", "two", true, true],
    ["global", "group", true, true],
    ["global", "zero", true, true],
  ])(
    "evaluates %s/%s from SQL",
    async (who: string, name: string, allowed: boolean, edit: boolean) => {
      const input = request(who, name),
        reply = await checker(who)(input);
      expect(reply?.kind).toBe(allowed ? "granted" : "denied");
      expect(parseRitualPermissionResponse(input, reply, transport)).toEqual(
        reply,
      );
      if (reply?.kind === "granted") {
        expect(reply.grant.sourceEdit).toBe(edit);
        expect(reply.grant.expiresAtMs - reply.grant.checkedAtMs).toBe(
          OFFLINE_AUTHORIZATION_WINDOW_MS,
        );
        expect(reply.rendered.kind).toBe("available");
        expect(reply.editor).toEqual(
          edit
            ? {
                currentRevisionId: revisions.get(input.ritualId)!.current,
                parentVersion: 7,
              }
            : null,
        );
        if (!edit)
          expect(JSON.stringify(reply)).not.toContain(
            revisions.get(input.ritualId)!.current,
          );
      }
      expect(selectedQueries()).toHaveLength(allowed ? 1 : 0);
      expect(queries.some((q) => q.includes('from "ritual_revisions"'))).toBe(
        false,
      );
      expect(JSON.stringify(reply)).not.toMatch(
        /synthetic-invite-secret|private-|sourceSha256|contentJson|legacySync|bundleId|assets/,
      );
    },
  );
  it.each([null, "malformed", createUuidV7(), "member"])(
    "requires verified matching existing identity %s",
    async (who) => {
      const reply = await checker(who)(request());
      expect(reply?.kind).toBe("authentication-required");
      expect(queries).toHaveLength(0);
    },
  );
  it("treats a now-deleted canonical user as reauthentication, even for public content", async () => {
    const input = request("outsider", "public");
    await db.delete(user).where(eq(user.id, input.expectedActorId));
    queries.length = 0;
    expect((await checker("outsider")(input))?.kind).toBe(
      "authentication-required",
    );
    expect(queries.filter((q) => q.startsWith("select"))).toHaveLength(1);
    expect(queries.some((q) => q.includes('from "rituals"'))).toBe(false);
  });
  it("denies an absent ritual only after a verified existing user is loaded", async () => {
    const input = { ...request(), ritualId: createUuidV7() };
    expect((await checker()(input))?.kind).toBe("denied");
    expect(selectedQueries()).toHaveLength(0);
  });
  it.each(["creator", "member"])(
    "renews %s permission independently of missing output",
    async (who) => {
      await db
        .delete(legacyRitualCompiledArchives)
        .where(eq(legacyRitualCompiledArchives.ritualId, ritualIds.group));
      const input = request(who),
        reply = await checker(who)(input);
      expect(reply?.kind).toBe("granted");
      if (reply?.kind !== "granted") throw Error();
      expect(reply.rendered).toEqual({ kind: "temporarily-unavailable" });
      expect(reply.grant.sourceEdit).toBe(who === "creator");
      expect(parseRitualPermissionResponse(input, reply, transport)).toEqual(
        reply,
      );
    },
  );
  it("renews an editor's source capability for a parent without any current revision", async () => {
    const reply = await checker()(request("creator", "shell"));
    expect(reply).toMatchObject({
      kind: "granted",
      grant: { sourceEdit: true },
      editor: null,
      rendered: { kind: "temporarily-unavailable" },
    });
    expect(selectedQueries()).toHaveLength(0);
  });
  it("does not select a stale archive or a matching archive when selected format is unsupported", async () => {
    const ids = revisions.get(ritualIds.group)!;
    await db
      .update(legacyRitualCompiledArchives)
      .set({ claimedRevisionId: ids.previous })
      .where(eq(legacyRitualCompiledArchives.ritualId, ritualIds.group));
    expect(await checker()(request())).toMatchObject({
      kind: "granted",
      rendered: { kind: "temporarily-unavailable" },
    });
    await db
      .update(legacyRitualCompiledArchives)
      .set({ claimedRevisionId: ids.current })
      .where(eq(legacyRitualCompiledArchives.ritualId, ritualIds.group));
    const artifact = createUuidV7();
    await db.insert(ritualCompiledArtifacts).values({
      id: artifact,
      revisionId: ids.current,
      ...compileRitualSource(text(ids.current))!,
      outputFormatVersion: "unsupported",
      compiledAt: when,
    });
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: artifact })
      .where(eq(rituals.id, ritualIds.group));
    queries.length = 0;
    expect(await checker()(request())).toMatchObject({
      kind: "granted",
      rendered: { kind: "temporarily-unavailable" },
    });
    expect(selectedQueries()).toHaveLength(1);
    expect(selectedQueries()[0]).toContain('from "ritual_compiled_artifacts"');
  });
  it("uses shared selected output and hashes identity without exposing source tokens to readers", async () => {
    const artifact = createUuidV7();
    const compiled = compileRitualSource(
      text(revisions.get(ritualIds.group)!.current),
    )!;
    await db.insert(ritualCompiledArtifacts).values({
      id: artifact,
      revisionId: revisions.get(ritualIds.group)!.current,
      ...compiled,
      compilerVersion: "future-compatible-compiler",
      compiledAt: when,
    });
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: artifact })
      .where(eq(rituals.id, ritualIds.group));
    const first = await checker("member")(request("member"));
    expect(first).toMatchObject({
      kind: "granted",
      editor: null,
      rendered: {
        kind: "available",
        descriptor: { contentSha256: compiled.contentSha256 },
      },
    });
    const same = await checker("member")(request("member"));
    expect(
      first?.kind === "granted" && same?.kind === "granted" && first.rendered,
    ).toEqual(same?.kind === "granted" && same.rendered);
    await db
      .update(rituals)
      .set({ version: 8 })
      .where(eq(rituals.id, ritualIds.group));
    const changed = await checker("member")(request("member"));
    expect(first?.kind === "granted" && first.rendered).not.toEqual(
      changed?.kind === "granted" && changed.rendered,
    );
  });
  it.each(["global", "groupAdmin", "templeAdmin"])(
    "observes persisted %s revocation on the next check",
    async (who) => {
      const name = who === "templeAdmin" ? "two" : "group";
      const input = request(who, name);
      expect(await checker(who)(input)).toMatchObject({
        kind: "granted",
        grant: { sourceEdit: true },
      });
      if (who === "global")
        await db
          .update(userAccess)
          .set({ admin: false })
          .where(eq(userAccess.userId, actor[who]));
      else if (who === "groupAdmin")
        await db
          .update(userGroupGrants)
          .set({ member: true, admin: false })
          .where(eq(userGroupGrants.userId, actor[who]));
      else
        await db
          .update(templeMemberships)
          .set({ admin: false })
          .where(eq(templeMemberships.userId, actor[who]));
      expect(await checker(who)(input)).toMatchObject(
        who === "groupAdmin"
          ? { kind: "granted", grant: { sourceEdit: false }, editor: null }
          : { kind: "denied" },
      );
    },
  );
  it("uses exactly one read-only repeatable-read transaction", async () => {
    const transaction = vi.spyOn(db, "transaction");
    expect((await checker("creator", db)(request()))?.kind).toBe("granted");
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][1]).toEqual({
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
    transaction.mockRestore();
  });
  it("keeps an inconsistent persisted policy temporary, even for creator/admin", async () => {
    await db.transaction(async (tx) => {
      await tx.execute(
        "ALTER TABLE rituals DROP CONSTRAINT rituals_exclusive_scope",
      );
      await tx
        .update(rituals)
        .set({ groupId: group })
        .where(eq(rituals.id, ritualIds.public));
      const database: SqlRitualReadDatabase = {
        transaction: (work) => work(tx),
      };
      expect(
        await checker("creator", database)(request("creator", "public")),
      ).toMatchObject({ kind: "temporarily-unavailable" });
      expect(
        await checker("global", database)(request("global", "public")),
      ).toMatchObject({ kind: "temporarily-unavailable" });
      await tx
        .update(rituals)
        .set({ minGrade: -1 })
        .where(eq(rituals.id, ritualIds.two));
      expect(
        await checker("creator", database)(request("creator", "two")),
      ).toMatchObject({ kind: "temporarily-unavailable" });
      await tx
        .update(rituals)
        .set({ minGrade: 2 })
        .where(eq(rituals.id, ritualIds.two));
      await tx
        .update(rituals)
        .set({ groupId: null })
        .where(eq(rituals.id, ritualIds.public));
      await tx.execute(
        "ALTER TABLE rituals ADD CONSTRAINT rituals_exclusive_scope CHECK ((scope = 'public' and group_id is null and temple_id is null and min_grade is null) or (scope = 'group' and group_id is not null and temple_id is null and min_grade is null) or (scope = 'temple' and group_id is null and temple_id is not null and min_grade is not null and min_grade between 0 and 9007199254740991))",
      );
    });
  });
  it("rejects invalid requests before session or database access", async () => {
    const session = vi.fn();
    const transaction = vi.fn();
    expect(
      await createSqlRitualPermissionChecker(
        { transaction },
        session,
      )({ ...request(), version: 2 }),
    ).toBeNull();
    expect(session).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it("snapshots caller request fields before async session verification", async () => {
    const input = request();
    const original = { ...input };
    const session = async () => {
      input.ritualId = createUuidV7();
      input.expectedActorId = actor.outsider;
      return original.expectedActorId;
    };
    expect(
      await createSqlRitualPermissionChecker(db, session, {
        now: () => when.getTime(),
      })(input),
    ).toMatchObject({
      kind: "granted",
      ritualId: original.ritualId,
      ownerId: original.expectedActorId,
      grant: { ritualId: original.ritualId },
      editor: { currentRevisionId: revisions.get(original.ritualId)!.current },
      rendered: { kind: "available" },
    });
  });
  it.each(["session", "database"])(
    "maps %s faults to temporary without echoing errors",
    async (mode) => {
      const fault = () => {
        throw new Error("synthetic-private-error");
      };
      const check = createSqlRitualPermissionChecker(
        mode === "database" ? { transaction: fault } : db,
        mode === "session" ? fault : async () => actor.creator,
      );
      expect(await check(request())).toMatchObject({
        kind: "temporarily-unavailable",
      });
    },
  );
  it.each([-1, NaN, Infinity, -0, Number.MAX_SAFE_INTEGER])(
    "rejects invalid or overflowing check clock %s",
    async (value) => {
      expect(
        await checker("creator", db, () => value)(request()),
      ).toMatchObject({ kind: "temporarily-unavailable" });
      expect(queries).toHaveLength(0);
    },
  );
  it.each([-1, NaN, 0, OFFLINE_AUTHORIZATION_WINDOW_MS])(
    "does not issue a lease after invalid/backward/expired response clock %s",
    async (offset) => {
      const start = when.getTime();
      let calls = 0;
      const now = () =>
        ++calls === 1
          ? start
          : offset === 0
            ? start - 1
            : offset === -1
              ? -1
              : offset === OFFLINE_AUTHORIZATION_WINDOW_MS
                ? start + offset
                : NaN;
      expect(await checker("creator", db, now)(request())).toMatchObject({
        kind: "temporarily-unavailable",
      });
    },
  );
  it("preparation consumes a configurable shorter lease and default clock works", async () => {
    let calls = 0;
    const check = createSqlRitualPermissionChecker(
      db,
      async () => actor.creator,
      {
        now: () => when.getTime() + (calls++ ? 500 : 0),
        leaseDurationMs: 1000,
      },
    );
    expect(await check(request())).toMatchObject({
      kind: "granted",
      grant: {
        checkedAtMs: when.getTime(),
        respondedAtMs: when.getTime() + 500,
        expiresAtMs: when.getTime() + 1000,
      },
    });
    expect(
      (
        await createSqlRitualPermissionChecker(
          db,
          async () => actor.creator,
        )(request())
      )?.kind,
    ).toBe("granted");
  });
  it.each([0, -1, NaN, -0, OFFLINE_AUTHORIZATION_WINDOW_MS + 1])(
    "rejects invalid configuration %s",
    (value) =>
      expect(() =>
        createSqlRitualPermissionChecker(db, async () => actor.creator, {
          leaseDurationMs: value,
        }),
      ).toThrow(RangeError),
  );
});

describe("server permission check of a deleted ritual", () => {
  it("denies it with exactly the reply for a missing row", async () => {
    const id = ritualIds.group,
      input = request("global", "group");
    expect((await checker("global")(input))?.kind).toBe("granted");
    await db
      .update(rituals)
      .set({
        deletedAt: when,
        deletedById: actor.creator,
        purgeAfter: new Date(when.getTime() + 30 * 86_400_000),
      })
      .where(eq(rituals.id, id));
    queries.length = 0;
    const deleted = await checker("global")(input);
    expect(deleted?.kind).toBe("denied");
    expect(selectedQueries()).toHaveLength(0);
    expect(parseRitualPermissionResponse(input, deleted, transport)).toEqual(
      deleted,
    );
    // The same request once the row is gone altogether.
    await db
      .update(rituals)
      .set({ currentRevisionId: null })
      .where(eq(rituals.id, id));
    await db
      .delete(legacyRitualCompiledArchives)
      .where(eq(legacyRitualCompiledArchives.ritualId, id));
    await db.delete(ritualRevisions).where(eq(ritualRevisions.ritualId, id));
    await db.delete(rituals).where(eq(rituals.id, id));
    const missing = await checker("global")(input);
    expect(deleted).toEqual(missing);
    expect(Object.keys(deleted!)).toEqual(Object.keys(missing!));
    expect(Object.keys(deleted!).sort()).toEqual([
      "kind",
      "ownerId",
      "requestId",
      "ritualId",
      "version",
    ]);
  });
});

// Independent Python-generated literal vectors; run unchanged before/after core extraction.
const goldenPermissionIds = {
  ritual: "01994a00-0000-7000-8000-000000000001",
  revision: "01994a00-0000-7000-8000-000000000002",
  artifact: "01994a00-0000-7000-8000-000000000003",
  owner: "01994a00-0000-7000-8000-000000000004",
  request: "01994a00-0000-7000-8000-000000000005",
  lease: "01994a00-0000-7000-8000-000000000006",
  missing: "01994a00-0000-7000-8000-000000000007",
};
async function seedGoldenPermission(artifact: boolean) {
  const g = goldenPermissionIds;
  const source = "p Synthetic golden source";
  await db.insert(user).values({
    id: g.owner,
    name: "Synthetic golden owner",
    email: "golden-owner@example.test",
  });
  await db.insert(rituals).values({
    id: g.ritual,
    title: "Synthetic golden ritual",
    creatorId: g.owner,
    scope: "public",
    version: 7,
  });
  await db.insert(ritualRevisions).values({
    id: g.revision,
    ritualId: g.ritual,
    authorId: g.owner,
    source,
    sourceSha256: hash(source),
    sourceFormat: "magickli-pug-shortcuts",
    sourceFormatVersion: "legacy-unversioned",
    createdAt: when,
    updatedAt: when,
  });
  await db.insert(legacyRitualCompiledArchives).values({
    ritualId: g.ritual,
    claimedRevisionId: g.revision,
    contentJson: compiledJson,
    contentSha256: hash(compiledJson),
    serializationVersion: "json-stringify-utf8-v1",
    importedAt: when,
  });
  if (artifact)
    await db.insert(ritualCompiledArtifacts).values({
      id: g.artifact,
      revisionId: g.revision,
      sourceSha256: hash(source),
      compilerVersion: "synthetic-golden-v1",
      outputFormat: "json-rich-text",
      outputFormatVersion: "1",
      transformations: [],
      contentJson: compiledJson,
      contentSha256: hash(compiledJson),
      compiledAt: when,
    });
  await db
    .update(rituals)
    .set({
      currentRevisionId: g.revision,
      currentCompiledArtifactId: artifact ? g.artifact : null,
    })
    .where(eq(rituals.id, g.ritual));
  return {
    version: 1 as const,
    requestId: g.request,
    expectedActorId: g.owner,
    ritualId: g.ritual,
  };
}

describe("literal V1 server reply contract before/after core extraction", () => {
  it.each([
    "archive",
    "artifact",
    "unavailable",
    "denied",
    "authentication-required",
    "temporarily-unavailable",
  ] as const)("pins %s bytes and key order", async (mode) => {
    const input = await seedGoldenPermission(mode === "artifact");
    const g = goldenPermissionIds;
    if (mode === "unavailable")
      await db
        .delete(legacyRitualCompiledArchives)
        .where(eq(legacyRitualCompiledArchives.ritualId, g.ritual));
    if (mode === "denied") input.ritualId = g.missing;
    let calls = 0;
    const check = createSqlRitualPermissionChecker(
      mode === "temporarily-unavailable"
        ? {
            transaction: async () => {
              throw new Error("Synthetic golden fault");
            },
          }
        : db,
      async () => (mode === "authentication-required" ? null : g.owner),
      { now: () => 1789214400123 + (calls++ ? 5 : 0) },
    );
    const ids = await import("../lib/ids");
    const uuid = vi.spyOn(ids, "createUuidV7").mockReturnValue(g.lease);
    try {
      const reply = await check(input);
      const base = {
        version: 1 as const,
        requestId: g.request,
        ownerId: g.owner,
        ritualId: input.ritualId,
      };
      const granted =
        mode === "archive" || mode === "artifact" || mode === "unavailable";
      const expected = granted
        ? {
            ...base,
            kind: "granted",
            rendered:
              mode === "unavailable"
                ? { kind: "temporarily-unavailable" }
                : {
                    kind: "available",
                    descriptor: {
                      descriptorSha256:
                        mode === "artifact"
                          ? "47173851d82bb0cf92c48b057c84a6c626615f5603daade9da7d929c6456b92d"
                          : "2174edd81803ca1d5c7345a8253061f5086d670d1b702dd7ac45698259ccd4b9",
                      contentSha256:
                        "71cb81b88bfc112d68d8c2c6e433967cce500e72f307215aa91d24f986aafc1e",
                      outputFormat: "json-rich-text",
                      outputFormatVersion: "1",
                    },
                  },
            editor: { currentRevisionId: g.revision, parentVersion: 7 },
            grant: {
              version: 1,
              leaseId: g.lease,
              ownerId: g.owner,
              ritualId: g.ritual,
              checkedAtMs: 1789214400123,
              expiresAtMs: 1790424000123,
              respondedAtMs: 1789214400128,
              sourceEdit: true,
            },
          }
        : { ...base, kind: mode };
      expect(hash(compiledJson)).toBe(
        "71cb81b88bfc112d68d8c2c6e433967cce500e72f307215aa91d24f986aafc1e",
      );
      expect(JSON.stringify(reply)).toBe(JSON.stringify(expected));
      expect(Object.keys(reply!)).toEqual(
        granted
          ? [
              "version",
              "requestId",
              "ownerId",
              "ritualId",
              "kind",
              "rendered",
              "editor",
              "grant",
            ]
          : ["version", "requestId", "ownerId", "ritualId", "kind"],
      );
      if (reply?.kind === "granted")
        expect(Object.keys(reply.grant)).toEqual([
          "version",
          "leaseId",
          "ownerId",
          "ritualId",
          "checkedAtMs",
          "expiresAtMs",
          "respondedAtMs",
          "sourceEdit",
        ]);
      expect(uuid).toHaveBeenCalledTimes(granted ? 1 : 0);
    } finally {
      uuid.mockRestore();
    }
  });
});

const newReadRequest = (
  who = "creator",
  name = "group",
  version: 3 | 4 = 3,
): RitualReadRequest => {
  const bound = request(who, name);
  return version === 3 ? { ...bound, version: 3 } : { ...bound, version: 4 };
};
const newReadChecker = (
  who: string | null = "creator",
  database: SqlRitualReadDatabase = db,
  now = () => when.getTime(),
) =>
  createSqlRitualReadPermissionChecker(
    database,
    async () => (who === null ? null : (actor[who] ?? who)),
    { now },
  );
async function selectReadIdentity(
  ritualId = ritualIds.group,
  overrides: Partial<SqlRitualParentRow> = {},
) {
  const [row] = await db.select().from(rituals).where(eq(rituals.id, ritualId));
  return db.transaction(
    (tx) => selectSqlReadRenderIdentity(tx, { ...row, ...overrides }),
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
async function insertReadArtifact(
  options: {
    version?: string;
    format?: string;
    select?: boolean;
    revisionId?: string;
  } = {},
) {
  const id = createUuidV7(),
    revisionId = options.revisionId ?? revisions.get(ritualIds.group)!.current;
  const version = options.version ?? "2";
  const contentJson =
    version === "2"
      ? JSON.stringify(readProfile2())
      : JSON.stringify({
          children: [
            { type: "text", value: `Synthetic selected ${id}`, children: [] },
          ],
        });
  await db.insert(ritualCompiledArtifacts).values({
    id,
    revisionId,
    ...compileRitualSource(text(revisionId))!,
    compilerVersion: "synthetic-reader-test",
    outputFormat: options.format ?? "json-rich-text",
    outputFormatVersion: version,
    contentJson,
    contentSha256: hash(contentJson),
    compiledAt: when,
  });
  if (options.select !== false)
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: id })
      .where(eq(rituals.id, ritualIds.group));
  return { id, revisionId, contentJson, contentSha256: hash(contentJson) };
}

describe("new reader permission2 SQL boundary", () => {
  it("keeps each generic body exactly assignable to its protocol DTO", () => {
    expectTypeOf<
      { version: 1 } & BoundRitualPermission<RitualRenderDescriptorV1>
    >().toEqualTypeOf<RitualPermissionResponseV1>();
    expectTypeOf<
      { version: 2 } & BoundRitualPermission<RitualRenderDescriptorAnyV>
    >().toEqualTypeOf<RitualReadPermissionResponseV2>();
  });
  it.each([
    ["outsider", "public", true, false],
    ["outsider", "group", false, false],
    ["member", "group", true, false],
    ["member", "otherGroup", false, false],
    ["groupAdmin", "group", true, true],
    ["groupAdmin", "public", true, false],
    ["gradeZero", "zero", true, false],
    ["gradeZero", "two", false, false],
    ["gradeTwo", "two", true, false],
    ["templeAdmin", "two", true, true],
    ["otherAdmin", "two", false, false],
    ["otherAdmin", "otherTemple", true, true],
    ["creator", "group", true, true],
    ["creator", "two", true, true],
    ["global", "group", true, true],
    ["global", "zero", true, true],
  ])(
    "retains %s/%s SQL authorization",
    async (who: string, name: string, allowed: boolean, edit: boolean) => {
      const input = newReadRequest(who, name),
        reply = await newReadChecker(who)(input);
      expect(reply?.version).toBe(2);
      expect(reply?.kind).toBe(allowed ? "granted" : "denied");
      expect(
        parseRitualReadPermissionResponseV2(input, reply, transport),
      ).toEqual(reply);
      if (reply?.kind === "granted") {
        expect(Object.keys(reply)).toEqual([
          "version",
          "requestId",
          "ownerId",
          "ritualId",
          "kind",
          "rendered",
          "editor",
          "grant",
        ]);
        expect(Object.keys(reply.grant)).toEqual([
          "version",
          "leaseId",
          "ownerId",
          "ritualId",
          "checkedAtMs",
          "expiresAtMs",
          "respondedAtMs",
          "sourceEdit",
        ]);
        expect(reply.grant.sourceEdit).toBe(edit);
        expect(reply.grant.version).toBe(1);
        expect(reply.grant.expiresAtMs - reply.grant.checkedAtMs).toBe(
          OFFLINE_AUTHORIZATION_WINDOW_MS,
        );
        expect(reply.rendered.kind).toBe("available");
        expect(reply.editor).toEqual(
          edit
            ? {
                currentRevisionId: revisions.get(input.ritualId)!.current,
                parentVersion: 7,
              }
            : null,
        );
        if (!edit)
          expect(JSON.stringify(reply)).not.toContain(
            revisions.get(input.ritualId)!.current,
          );
      }
      expect(selectedQueries()).toHaveLength(allowed ? 1 : 0);
      expect(queries.some((q) => q.includes('from "ritual_revisions"'))).toBe(
        false,
      );
      expect(selectedQueries().join(" ")).not.toMatch(
        /content_json|source_sha256|compiler_version/,
      );
      expect(JSON.stringify(reply)).not.toMatch(
        /synthetic-invite-secret|private-|sourceSha256|contentJson|legacySync|bundleId|assets/,
      );
    },
  );
  it.each([3, 4] as const)(
    "selects exact profile2 for request%d without widening old checker",
    async (version) => {
      await insertReadArtifact({ version: "1", select: false });
      const selected = await insertReadArtifact({ version: "2" });
      const input = newReadRequest("creator", "group", version),
        reply = await newReadChecker()(input);
      const descriptor = createRitualRenderDescriptorV2(
        {
          id: ritualIds.group,
          currentRevisionId: selected.revisionId,
          currentCompiledArtifactId: selected.id,
          version: 7,
        },
        selected,
      );
      expect(reply).toMatchObject({
        version: 2,
        kind: "granted",
        grant: { sourceEdit: true },
        editor: { currentRevisionId: selected.revisionId, parentVersion: 7 },
        rendered: { kind: "available", descriptor },
      });
      expect(
        parseRitualReadPermissionResponseV2(input, reply, transport),
      ).toEqual(reply);
      expect((await selectReadIdentity())?.artifactId).toBe(selected.id);
      const old = await checker()(request());
      expect(old).toMatchObject({
        version: 1,
        kind: "granted",
        rendered: { kind: "temporarily-unavailable" },
      });
      if (reply?.kind !== "granted" || old?.kind !== "granted") throw Error();
      expect(old.editor).toEqual(reply.editor);
      expect({ ...old.grant, leaseId: "lease" }).toEqual({
        ...reply.grant,
        leaseId: "lease",
      });
    },
  );
  it.each([false, true])(
    "keeps profile1 descriptor parity (artifact=%s)",
    async (artifact) => {
      if (artifact) await insertReadArtifact({ version: "1" });
      const old = await checker()(request()),
        reply = await newReadChecker()(newReadRequest());
      if (old?.kind !== "granted" || reply?.kind !== "granted") throw Error();
      expect(reply.rendered).toEqual(old.rendered);
      expect(reply.editor).toEqual(old.editor);
      const identity = await selectReadIdentity();
      expect(identity).toMatchObject({
        source: artifact ? "artifact" : "archive",
        outputFormatVersion: "1",
      });
      expect(identity).not.toHaveProperty("contentJson");
    },
  );
  it.each(["3", "01", "2.0", "html"])(
    "keeps unsupported selected %s separate from grant renewal",
    async (mode) => {
      await insertReadArtifact({
        version: mode === "html" ? "2" : mode,
        format: mode === "html" ? "html" : "json-rich-text",
      });
      queries.length = 0;
      const input = newReadRequest(),
        reply = await newReadChecker()(input);
      expect(reply).toMatchObject({
        version: 2,
        kind: "granted",
        grant: { sourceEdit: true },
        rendered: { kind: "temporarily-unavailable" },
      });
      expect(
        parseRitualReadPermissionResponseV2(input, reply, transport),
      ).toEqual(reply);
      expect(selectedQueries()).toHaveLength(1);
      expect(selectedQueries()[0]).toContain(
        'from "ritual_compiled_artifacts"',
      );
    },
  );
  it("does not substitute a stale archive or an alternate unselected artifact", async () => {
    await db
      .update(legacyRitualCompiledArchives)
      .set({ claimedRevisionId: revisions.get(ritualIds.group)!.previous })
      .where(eq(legacyRitualCompiledArchives.ritualId, ritualIds.group));
    await insertReadArtifact({ version: "2", select: false });
    expect(await selectReadIdentity()).toBeNull();
    expect(await newReadChecker()(newReadRequest())).toMatchObject({
      kind: "granted",
      rendered: { kind: "temporarily-unavailable" },
    });
  });
  it("returns no identity for null revision, wrong pointer or wrong revision tuple", async () => {
    const selected = await insertReadArtifact();
    expect(
      await selectReadIdentity(ritualIds.group, { currentRevisionId: null }),
    ).toBeNull();
    expect(
      await selectReadIdentity(ritualIds.group, {
        currentRevisionId: revisions.get(ritualIds.group)!.previous,
      }),
    ).toBeNull();
    expect(
      await selectReadIdentity(ritualIds.group, {
        currentCompiledArtifactId: createUuidV7(),
      }),
    ).toBeNull();
    expect((await selectReadIdentity())?.artifactId).toBe(selected.id);
    expect(
      await newReadChecker()(newReadRequest("creator", "shell")),
    ).toMatchObject({
      kind: "granted",
      editor: null,
      rendered: { kind: "temporarily-unavailable" },
    });
  });
  it("lets the real schema reject cross-ritual revisions and artifact pointers", async () => {
    const selected = await insertReadArtifact();
    await expect(
      db
        .update(rituals)
        .set({
          currentRevisionId: revisions.get(ritualIds.public)!.current,
          currentCompiledArtifactId: null,
        })
        .where(eq(rituals.id, ritualIds.group)),
    ).rejects.toMatchObject({
      cause: { constraint: "rituals_current_revision_own_parent" },
    });
    await expect(
      db
        .update(rituals)
        .set({ currentCompiledArtifactId: selected.id })
        .where(eq(rituals.id, ritualIds.public)),
    ).rejects.toMatchObject({
      cause: { constraint: "rituals_current_artifact_own_revision" },
    });
    await expect(
      db
        .update(rituals)
        .set({ currentRevisionId: null })
        .where(eq(rituals.id, ritualIds.group)),
    ).rejects.toMatchObject({
      cause: { constraint: "rituals_selected_artifact_requires_revision" },
    });
    expect((await selectReadIdentity())?.artifactId).toBe(selected.id);
  });
  it.each([1, 2, 5, "3", null])(
    "rejects wrong new request version %s before session/SQL",
    async (version) => {
      const session = vi.fn(async () => actor.creator),
        transaction = vi.fn();
      expect(
        await createSqlRitualReadPermissionChecker(
          { transaction },
          session,
        )({ ...newReadRequest(), version }),
      ).toBeNull();
      expect(session).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
    },
  );
  it.each([3, 4])(
    "keeps old checker rejecting request%d before session/SQL",
    async (version) => {
      const session = vi.fn(async () => actor.creator),
        transaction = vi.fn();
      expect(
        await createSqlRitualPermissionChecker(
          { transaction },
          session,
        )({ ...request(), version }),
      ).toBeNull();
      expect(session).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
    },
  );
  it("owns request binding before async session mutation", async () => {
    const input = newReadRequest(),
      original = { ...input };
    const reply = await createSqlRitualReadPermissionChecker(
      db,
      async () => {
        input.ritualId = ritualIds.shell;
        input.expectedActorId = actor.outsider;
        return original.expectedActorId;
      },
      { now: () => when.getTime() },
    )(input);
    expect(reply).toMatchObject({
      version: 2,
      kind: "granted",
      ownerId: original.expectedActorId,
      ritualId: original.ritualId,
      requestId: original.requestId,
      grant: { ritualId: original.ritualId },
      editor: { currentRevisionId: revisions.get(original.ritualId)!.current },
      rendered: { kind: "available" },
    });
  });
  it("rejects hostile ownership operations and accessors without calling session", async () => {
    const session = vi.fn(async () => actor.creator),
      transaction = vi.fn();
    const check = createSqlRitualReadPermissionChecker(
      { transaction },
      session,
    );
    const getter = Object.defineProperty(newReadRequest(), "version", {
      enumerable: true,
      get: () => {
        throw Error("Synthetic getter");
      },
    });
    const proxy = new Proxy(
      {},
      {
        ownKeys: () => {
          throw Error("Synthetic proxy");
        },
      },
    );
    for (const input of [
      getter,
      proxy,
      { ...newReadRequest(), extra: true },
      Object.create({ version: 3 }),
    ])
      expect(await check(input)).toBeNull();
    expect(session).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([null, "malformed", createUuidV7(), "member"])(
    "returns uniformly versioned authentication for %s",
    async (who) => {
      const input = newReadRequest(),
        reply = await newReadChecker(who)(input);
      expect(reply).toMatchObject({
        version: 2,
        kind: "authentication-required",
      });
      expect(
        parseRitualReadPermissionResponseV2(input, reply, transport),
      ).toEqual(reply);
      expect(queries).toHaveLength(0);
    },
  );
  it("denies missing and deleted rituals with exact request binding", async () => {
    const input = { ...newReadRequest(), ritualId: createUuidV7() },
      reply = await newReadChecker()(input);
    expect(reply).toEqual({
      version: 2,
      requestId: input.requestId,
      ownerId: input.expectedActorId,
      ritualId: input.ritualId,
      kind: "denied",
    });
    expect(Object.keys(reply!)).toEqual([
      "version",
      "requestId",
      "ownerId",
      "ritualId",
      "kind",
    ]);
    await db
      .update(rituals)
      .set({
        deletedAt: when,
        deletedById: actor.creator,
        purgeAfter: new Date(when.getTime() + 1000),
      })
      .where(eq(rituals.id, ritualIds.group));
    expect(await newReadChecker()(newReadRequest())).toMatchObject({
      version: 2,
      kind: "denied",
    });
  });
  it("keeps one read-only repeatable-read transaction and the same factory validation", async () => {
    const transaction = vi.spyOn(db, "transaction");
    try {
      expect((await newReadChecker()(newReadRequest()))?.kind).toBe("granted");
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(transaction.mock.calls[0][1]).toEqual({
        isolationLevel: "repeatable read",
        accessMode: "read only",
      });
    } finally {
      transaction.mockRestore();
    }
    for (const leaseDurationMs of [
      0,
      -0,
      -1,
      NaN,
      Infinity,
      OFFLINE_AUTHORIZATION_WINDOW_MS + 1,
    ])
      expect(() =>
        createSqlRitualReadPermissionChecker(db, async () => actor.creator, {
          leaseDurationMs,
        }),
      ).toThrowError(new RangeError("Invalid offline permission duration"));
  });
  it("owns factory option values once and maps operational faults to permission2 temporary", async () => {
    let clocks = 0,
      durations = 0;
    const options = {
      get now() {
        clocks++;
        return () => when.getTime();
      },
      get leaseDurationMs() {
        durations++;
        return 1000;
      },
    };
    const fault = () => {
      throw Error("Synthetic private fault");
    };
    const check = createSqlRitualReadPermissionChecker(
      { transaction: fault },
      async () => actor.creator,
      options,
    );
    expect([clocks, durations]).toEqual([1, 1]);
    const input = newReadRequest(),
      reply = await check(input);
    expect(reply).toEqual({
      version: 2,
      requestId: input.requestId,
      ownerId: input.expectedActorId,
      ritualId: input.ritualId,
      kind: "temporarily-unavailable",
    });
    expect(
      parseRitualReadPermissionResponseV2(input, reply, transport),
    ).toEqual(reply);
    expect([clocks, durations]).toEqual([1, 1]);
    expect(
      await createSqlRitualReadPermissionChecker(db, fault)(input),
    ).toEqual(reply);
  });
});

it.each(["selector", "descriptor"] as const)(
  "contains a %s failure as a whole permission2 temporary before issuing a lease",
  async (mode) => {
    await insertReadArtifact({ version: "2" });
    const input = newReadRequest();
    const failure = new TypeError("Invalid selected ritual identity");
    const fault =
      mode === "selector"
        ? vi
            .spyOn(
              await import("../doc/sqlReadRendered"),
              "selectSqlReadRenderIdentity",
            )
            .mockRejectedValueOnce(failure)
        : vi
            .spyOn(
              await import("./ritualRenderDescriptorV2"),
              "createRitualRenderDescriptorV2",
            )
            .mockImplementationOnce(() => {
              throw failure;
            });
    const lease = vi.spyOn(await import("../lib/ids"), "createUuidV7");
    try {
      const reply = await newReadChecker()(input);
      expect(reply).toEqual({
        version: 2,
        requestId: input.requestId,
        ownerId: input.expectedActorId,
        ritualId: input.ritualId,
        kind: "temporarily-unavailable",
      });
      expect(
        parseRitualReadPermissionResponseV2(input, reply, transport),
      ).toEqual(reply);
      expect(fault).toHaveBeenCalledTimes(1);
      expect(lease).not.toHaveBeenCalled();
    } finally {
      fault.mockRestore();
      lease.mockRestore();
    }
  },
);

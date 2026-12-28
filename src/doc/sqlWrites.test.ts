import { createHash } from "node:crypto";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { user } from "../db/schema/auth";
import {
  templeInvites,
  templeMemberships,
  temples,
  userGroupGrants,
  userGroups,
} from "../db/schema/memberships";
import { ritualWriteReceipts } from "../db/schema/ritualCommands";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  ritualRevisions,
  ritualScopeKind,
  rituals,
} from "../db/schema/rituals";
import { userAccess } from "../db/schema/userProfile";
import { createUuidV7 } from "../lib/ids";
import { createSqlRitualPublicationSelectionReaderV2 } from "../offline/sqlRitualPublicationSelection";
import * as compiler from "./compileContract";
import messageGolden from "./fixtures/ritualMessageV1.json";
import { createParticipantReadingFixture } from "./fixtures/ritualParticipantReading";
import oldV2Receipts from "./fixtures/semanticV2BrowserFloorReceipts.json";
import hashGoldens from "./fixtures/sqlUpgradeRequestHashes.json";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "./ritualReaderV2";
import {
  confirmRitualUpgradeOperationV2,
  prepareRitualUpgradeOperationV2,
  readRitualUpgradeOperationV2,
} from "./ritualUpgradeOperationV2";
import { prepareRitualUpgradeV2 } from "./ritualUpgradeV2";
import { semanticFromJrt, semanticToJrt } from "./semantic";
import * as semanticCompiler from "./semanticCompile";
import * as semanticV2Compiler from "./semanticV2Compile";
import { parseSqlRitualWriteResult } from "./sqlEditorContract";
import { createSqlRitualEditorHttpHandlers } from "./sqlEditorHttp";
import { createSqlRitualEditorRuntime } from "./sqlEditorRuntimeFactory";
import { createSqlRitualReader } from "./sqlReads";
import type { SqlRitualWriteRequest } from "./sqlWriteContract";
import {
  createSqlRitualWriter,
  type SqlRitualWriteDatabase,
} from "./sqlWrites";
import {
  SQL_V4_SOURCE_UTF8_BYTES,
  SQL_V4_WRITE_HEADER,
  SQL_V4_WRITE_REQUEST_BYTES,
} from "./sqlWriteTransportV4";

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
  ritualWriteReceipts,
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
const reader = (userId: string | null) =>
  createSqlRitualReader(db, async () => userId);

beforeEach(async () => {
  await db.delete(ritualWriteReceipts);
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: null, currentRevisionId: null });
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
  vi.restoreAllMocks();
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

const writer = (
  name: string | null = "creator",
  database: SqlRitualWriteDatabase = db,
) =>
  createSqlRitualWriter(
    database,
    async () => (name === null ? null : actor[name]),
    { now: () => new Date(when) },
  );
function save(
  name = "group",
  by = "creator",
): Extract<SqlRitualWriteRequest, { kind: "save" }> {
  return {
    version: 2,
    operationId: createUuidV7(),
    expectedActorId: actor[by],
    kind: "save",
    ritualId: ritualIds[name],
    expectedRevisionId: revisions.get(ritualIds[name])!.current,
    expectedVersion: 7,
    source: "p Exact e\u0301 é 🌍\r\n",
  };
}
function create(
  by = "global",
  scope: Extract<SqlRitualWriteRequest, { kind: "create" }>["scope"] = {
    kind: "public",
  },
): Extract<SqlRitualWriteRequest, { kind: "create" }> {
  return {
    version: 2,
    operationId: createUuidV7(),
    expectedActorId: actor[by],
    kind: "create",
    scope,
    title: "  Exact title  ",
    source: "",
  };
}
function publish(
  name = "two",
  by = "global",
): Extract<SqlRitualWriteRequest, { kind: "publish" }> {
  const { source: _, ...base } = save(name, by);
  return { ...base, version: 2, kind: "publish" };
}
async function counts() {
  return {
    parents: (await db.select().from(rituals)).length,
    revisions: (await db.select().from(ritualRevisions)).length,
    artifacts: (await db.select().from(ritualCompiledArtifacts)).length,
    archives: (await db.select().from(legacyRitualCompiledArchives)).length,
    receipts: (await db.select().from(ritualWriteReceipts)).length,
  };
}
async function current(id = ritualIds.group) {
  return (await db.select().from(rituals).where(eq(rituals.id, id)))[0];
}

describe("atomic canonical SQL-v2 ritual writes", () => {
  const sourceV2 = JSON.stringify(
    {
      format: "magickli-ritual",
      version: 2,
      nodes: [
        {
          kind: "element",
          id: "Note000000000001",
          tag: "note",
          attrs: {},
          children: [{ kind: "text", text: "Synthetic profile two." }],
        },
      ],
    },
    null,
    2,
  );
  const sourceV1 =
    JSON.stringify({ ...JSON.parse(sourceV2), version: 1 }, null, 2) + "\r\n";

  async function installHead(
    sourceFormat: string,
    sourceFormatVersion: string,
  ) {
    const ritualId = ritualIds.group;
    const revisionId = createUuidV7();
    const source =
      sourceFormat === "magickli-semantic-json"
        ? sourceFormatVersion === "1"
          ? sourceV1
          : sourceV2
        : "p Synthetic saved Pug\r\n";
    await db.insert(ritualRevisions).values({
      id: revisionId,
      ritualId,
      authorId: actor.creator,
      source,
      sourceSha256: hash(source),
      sourceFormat,
      sourceFormatVersion,
      createdAt: when,
      updatedAt: when,
    });
    await db
      .update(rituals)
      .set({ currentRevisionId: revisionId, currentCompiledArtifactId: null })
      .where(eq(rituals.id, ritualId));
    revisions.get(ritualId)!.current = revisionId;
    queries.length = 0;
    return { ritualId, revisionId, source };
  }

  const knownHeads = [
    ["magickli-pug-shortcuts", "1", { 2: true, 3: true, 4: true }],
    [
      "magickli-pug-shortcuts",
      "legacy-unversioned",
      { 2: true, 3: true, 4: true },
    ],
    ["magickli-semantic-json", "1", { 2: true, 3: true, 4: true }],
    ["magickli-semantic-json", "2", { 2: false, 3: false, 4: true }],
    ["magickli-semantic-json", "3", { 2: false, 3: false, 4: false }],
    ["magickli-pug-shortcuts", "unknown", { 2: false, 3: false, 4: false }],
    ["unknown-source-format", "1", { 2: false, 3: false, 4: false }],
  ] as const;
  it.each(
    knownHeads.flatMap(([format, version, policy]) =>
      ([2, 3, 4] as const).map((protocol) => ({
        format,
        version,
        protocol,
        allowed: policy[protocol],
      })),
    ),
  )(
    "checks the saved-source allow matrix: $format/$version with protocol$protocol",
    async ({ format, version, protocol, allowed }) => {
      await installHead(format, version);
      const enabled = createSqlRitualWriter(db, async () => actor.creator, {
        enableSemanticV2: true,
      });
      const command = {
        ...save(),
        version: protocol,
        source:
          protocol === 4
            ? sourceV2
            : protocol === 3
              ? sourceV1
              : "p Valid replacement\r\n",
      };
      const before = await counts();
      const result = await enabled(command);
      if (allowed) {
        expect(result).toMatchObject({ ok: true, replayed: false, version: 8 });
        const after = await counts();
        expect(after.revisions).toBe(before.revisions + 1);
        expect(after.artifacts).toBe(before.artifacts + 1);
        expect(after.receipts).toBe(before.receipts + 1);
      } else {
        expect(result).toMatchObject({
          ok: false,
          code: "UPGRADE_REQUIRED",
          retryable: false,
        });
        expect(await counts()).toEqual(before);
      }
      expect(
        queries.some(
          (query) =>
            query.includes('from "ritual_revisions"') &&
            query.endsWith("for share"),
        ),
      ).toBe(true);
    },
  );

  it("protects a semantic2 head when the protocol4 gate is rolled back, before compiling old input", async () => {
    await installHead("magickli-semantic-json", "2");
    const before = await counts();
    for (const protocol of [2, 3] as const) {
      for (const source of protocol === 2
        ? ["p Valid legacy source", 'p(title="unclosed)']
        : [sourceV1, '{"nodes":[{}]}']) {
        const command = { ...save(), version: protocol, source };
        const result = await writer()(command);
        expect(result).toMatchObject({
          ok: false,
          code: "UPGRADE_REQUIRED",
          retryable: false,
        });
        expect(parseSqlRitualWriteResult(command, result)).toEqual(result);
      }
    }
    expect(await counts()).toEqual(before);
    // Prove the same malformed sources fail on an admitting head, so an early
    // compile could not accidentally satisfy the refusal assertion above.
    for (const protocol of [2, 3] as const) {
      await installHead(
        protocol === 2 ? "magickli-pug-shortcuts" : "magickli-semantic-json",
        "1",
      );
      const admittingCounts = await counts();
      expect(
        await writer()({
          ...save(),
          version: protocol,
          source: protocol === 2 ? 'p(title="unclosed)' : '{"nodes":[{}]}',
        }),
      ).toMatchObject({ ok: false, code: "INVALID_SOURCE" });
      expect(await counts()).toEqual(admittingCounts);
    }
  });

  it("replays an accepted old operation before the format barrier after upgrading its head", async () => {
    const old = save();
    const first = await writer()(old);
    if (!first.ok) throw Error("Expected old save");
    const enabled = createSqlRitualWriter(db, async () => actor.creator, {
      enableSemanticV2: true,
    });
    const upgraded = await enabled({
      ...old,
      operationId: createUuidV7(),
      version: 4,
      expectedRevisionId: first.revisionId,
      expectedVersion: first.version,
      source: sourceV2,
    });
    if (!upgraded.ok) throw Error("Expected upgrade");
    // A deliberate metadata fault discriminates replay-before-format-read:
    // the old expected revision would now refuse protocol2 if consulted.
    await db
      .update(ritualRevisions)
      .set({ sourceFormat: "magickli-semantic-json", sourceFormatVersion: "2" })
      .where(eq(ritualRevisions.id, old.expectedRevisionId));
    const before = await counts();
    expect(await writer()(old)).toEqual({ ...first, replayed: true });
    expect(await counts()).toEqual(before);
    expect((await current()).currentRevisionId).toBe(upgraded.revisionId);
  });

  it("confirms actual SQL4 outcomes as frozen recovery records and retains unknown results on gate-off retry", async () => {
    const base = await installHead("magickli-semantic-json", "1");
    const candidate = prepareRitualUpgradeV2(base.source);
    if (candidate.status !== "prepared")
      throw Error("Expected literal preparation");
    const pending = prepareRitualUpgradeOperationV2({
      ownerId: actor.creator,
      ritualId: base.ritualId,
      baseRevisionId: base.revisionId,
      baseVersion: 7,
      originalSource: base.source,
      candidateSource: candidate.documentJson,
      operationId: createUuidV7(),
      createdAt: 123,
    })!;
    const enabled = createSqlRitualWriter(db, async () => actor.creator, {
      enableSemanticV2: true,
      now: () => when,
    });
    const accepted = await enabled(pending.request);
    expect(accepted).toMatchObject({ ok: true, updatedAt: when.toISOString() });
    const confirmed = confirmRitualUpgradeOperationV2(pending, accepted)!;
    expect(confirmed.state).toBe("confirmed");
    expect(
      readRitualUpgradeOperationV2(
        confirmed,
        pending.ownerId,
        pending.ritualId,
      ),
    ).toEqual(confirmed);
    const blocked = await writer()(pending.request);
    expect(blocked).toMatchObject({ ok: false, code: "UPGRADE_REQUIRED" });
    expect(confirmRitualUpgradeOperationV2(pending, blocked)).toBeNull();
    expect(pending.state).toBe("pending");
    const replay = await enabled(pending.request);
    expect(replay).toMatchObject({ ok: true, replayed: true });
    expect(confirmRitualUpgradeOperationV2(pending, replay)).toEqual(confirmed);
  });

  it("pins retained request hashes in the normal SQL suite independently of transport key order", async () => {
    expect(
      hashGoldens.cases.some((entry) =>
        entry.canonicalRequestJson.includes("\u2028"),
      ),
    ).toBe(true);
    await db.insert(user).values({
      id: hashGoldens.actorId,
      name: "Synthetic hash owner",
      email: "hash-owner@example.test",
    });
    await db
      .insert(userAccess)
      .values({ userId: hashGoldens.actorId, admin: true });
    await db
      .insert(userGroups)
      .values({ id: hashGoldens.groupId, name: "Synthetic hash group" });
    await db.insert(temples).values({
      id: hashGoldens.templeId,
      name: "Synthetic hash temple",
      slug: "synthetic-hash",
    });
    const execute = createSqlRitualWriter(db, async () => hashGoldens.actorId, {
      enableSemanticV2: true,
      now: () => when,
    });
    for (const entry of hashGoldens.cases) {
      expect(hash(entry.canonicalRequestJson), entry.name).toBe(entry.sha256);
      const input = JSON.parse(entry.canonicalRequestJson);
      if (input.kind !== "create") {
        await db.insert(rituals).values({
          id: input.ritualId,
          creatorId: hashGoldens.actorId,
          title: "Synthetic hash parent",
          scope: "public",
          version: 7,
          updatedAt: when,
        });
        await db.insert(ritualRevisions).values({
          id: input.expectedRevisionId,
          ritualId: input.ritualId,
          authorId: hashGoldens.actorId,
          source: sourceV1,
          sourceSha256: hash(sourceV1),
          sourceFormat: "magickli-semantic-json",
          sourceFormatVersion: "1",
          createdAt: when,
          updatedAt: when,
        });
        await db
          .update(rituals)
          .set({ currentRevisionId: input.expectedRevisionId })
          .where(eq(rituals.id, input.ritualId));
      }
      const result = await execute(
        Object.fromEntries(Object.entries(input).reverse()),
      );
      expect(result, entry.name).toMatchObject({ ok: true, replayed: false });
      const [receipt] = await db
        .select()
        .from(ritualWriteReceipts)
        .where(eq(ritualWriteReceipts.operationId, input.operationId));
      expect(receipt.requestHash, entry.name).toBe(entry.sha256);
    }
  });

  it("upgrades only after review, reopens saved participants and preserves them across rollback", async () => {
    const runtime = (write: boolean) =>
      createSqlRitualEditorRuntime(db, async () => actor.global, {
        semanticSourceV2Enabled: true,
        semanticWriteV2Enabled: write,
      });
    const enabled = runtime(true),
      stopped = runtime(false);
    const post = (body: unknown, version4 = false) =>
      new Request("https://example.test/api/rituals", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(version4 ? { [SQL_V4_WRITE_HEADER]: "4" } : {}),
        },
        body: JSON.stringify(body),
      });
    const created = await writer("global")({
      ...create(),
      version: 3,
      source: sourceV1,
    });
    if (!created.ok) throw Error("Expected semantic1 creation");
    const ritualId = created.ritualId;
    const reopen = async (http = enabled) =>
      (
        await http.source(
          post({
            version: 2,
            requestId: createUuidV7(),
            expectedActorId: actor.global,
            ritualId,
          }),
        )
      ).json();
    const original = await reopen();
    expect(original.source).toMatchObject({
      source: sourceV1,
      sourceFormatVersion: "1",
    });
    const prepared = prepareRitualUpgradeV2(original.source.source);
    if (prepared.status !== "prepared") throw Error(prepared.status);
    const command = {
      kind: "save",
      version: 4,
      operationId: createUuidV7(),
      expectedActorId: actor.global,
      ritualId,
      expectedRevisionId: created.revisionId,
      expectedVersion: created.version,
      source: prepared.documentJson,
    };
    expect((await enabled.write(post(command))).status).toBe(400);
    expect((await reopen()).source).toEqual(original.source);
    const upgraded = await (await enabled.write(post(command, true))).json();
    expect(upgraded).toMatchObject({ ok: true, replayed: false });
    const sample = createParticipantReadingFixture();
    const source = JSON.stringify({
      ...sample,
      nodes: sample.nodes.slice(0, 3),
    });
    const saveParticipant = {
      ...command,
      operationId: createUuidV7(),
      expectedRevisionId: upgraded.revisionId,
      expectedVersion: upgraded.version,
      source,
    };
    const result = await (
      await enabled.write(post(saveParticipant, true))
    ).json();
    expect(result).toMatchObject({ ok: true, replayed: false });
    expect(
      await (await enabled.write(post(saveParticipant, true))).json(),
    ).toEqual({ ...result, replayed: true });
    const saved = (await reopen()).source;
    expect(saved).toMatchObject({
      sourceFormatVersion: "2",
      revisionId: result.revisionId,
      source,
    });
    const [artifact] = await db
      .select()
      .from(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.revisionId, result.revisionId));
    const profile = readRitualReaderV2(artifact.contentJson)!;
    const text = (value: unknown): string => {
      if (!value || typeof value !== "object") return "";
      const node = value as {
        type?: string;
        value?: string;
        children?: unknown[];
      };
      return node.type === "text"
        ? String(node.value)
        : (node.children?.map(text).join("") ?? "");
    };
    expect(text(materializeRitualReaderV2(profile).document)).toContain(
      "Frater Stolistes. He is ready.",
    );
    const local = {
      stolistes: createEnglishParticipantSettings({
        title: "Soror",
        preset: "they",
      }),
    };
    expect(
      text(materializeRitualReaderV2(profile, { local }).document),
    ).toContain("Soror Stolistes. They are ready.");
    const next = {
      ...command,
      operationId: createUuidV7(),
      expectedRevisionId: result.revisionId,
      expectedVersion: result.version,
    };
    expect((await stopped.write(post(next, true))).status).toBe(400);
    expect(
      await (
        await stopped.write(post({ ...next, version: 3, source: sourceV1 }))
      ).json(),
    ).toMatchObject({ ok: false });
    expect((await reopen(stopped)).source).toEqual(saved);
  });

  it("saves semantic1 over its own newly created head", async () => {
    const execute = createSqlRitualWriter(db, async () => actor.global);
    const created = await execute({
      version: 3,
      kind: "create",
      operationId: createUuidV7(),
      expectedActorId: actor.global,
      scope: { kind: "public" },
      title: "Synthetic semantic1",
      source: sourceV1,
    });
    if (!created.ok) throw Error("Expected semantic1 create");
    const saved = await execute({
      version: 3,
      kind: "save",
      operationId: createUuidV7(),
      expectedActorId: actor.global,
      ritualId: created.ritualId,
      expectedRevisionId: created.revisionId,
      expectedVersion: created.version,
      source: sourceV1,
    });
    expect(saved).toMatchObject({
      ok: true,
      replayed: false,
      version: created.version + 1,
    });
  });

  it.each([
    "x".repeat(500),
    "",
    "Title\nsecond line",
    "\u0002",
    "\ufffe\uffff",
  ])(
    "accepts the frontend usable-title boundaries without normalizing SQL4 saves (%#)",
    async (title) => {
      const enabled = createSqlRitualWriter(db, async () => actor.creator, {
        enableSemanticV2: true,
      });
      const command = { ...save(), version: 4, source: sourceV2, title };
      expect(await enabled(command)).toMatchObject({
        ok: true,
        replayed: false,
      });
      expect((await current()).title).toBe(title);
    },
  );

  it("keeps SQL-v4 disabled in normal writers before the reader rollout", async () => {
    const transaction = vi.fn();
    const getActor = vi.fn(async () => actor.creator);
    const disabled = createSqlRitualWriter({ transaction }, getActor);
    expect(
      await disabled({ ...save(), version: 4, source: sourceV2 }),
    ).toMatchObject({
      ok: false,
      code: "UPGRADE_REQUIRED",
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(getActor).not.toHaveBeenCalled();
  });

  it("atomically repairs a legacy title with SQL4 and distinguishes an empty choice from omission on receipt replay", async () => {
    const command = { ...save(), version: 4, source: sourceV2, title: "" };
    await db
      .update(rituals)
      .set({ title: "x".repeat(501) })
      .where(eq(rituals.id, command.ritualId));
    const enabled = createSqlRitualWriter(db, async () => actor.creator, {
      enableSemanticV2: true,
    });
    const first = await enabled(command);
    expect(first).toMatchObject({
      ok: true,
      replayed: false,
      version: command.expectedVersion + 1,
    });
    if (!first.ok) throw Error("Expected synthetic title repair");
    expect(await current()).toMatchObject({
      title: "",
      currentRevisionId: first.revisionId,
      version: first.version,
    });
    const baseline = await counts();
    expect(await enabled(command)).toEqual({ ...first, replayed: true });
    const { title: _title, ...withoutTitle } = command;
    expect(await enabled(withoutTitle)).toMatchObject({
      ok: false,
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    expect(await enabled({ ...command, title: "Other" })).toMatchObject({
      ok: false,
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    expect(await counts()).toEqual(baseline);
    expect((await current()).title).toBe("");
  });

  it("round-trips an escape-dense one-MiB SQL4 candidate through HTTP and actual SQL TEXT", async () => {
    const enabled = createSqlRitualWriter(db, async () => actor.creator, {
      enableSemanticV2: true,
    });
    const makeSource = (text: string) =>
      JSON.stringify({
        format: "magickli-ritual",
        version: 2,
        nodes: [{ kind: "text", text }],
      });
    const base = Buffer.byteLength(makeSource(""));
    const quotes = '"'.repeat(
      Math.floor((SQL_V4_SOURCE_UTF8_BYTES - base) / 2),
    );
    let source = makeSource(quotes);
    if (Buffer.byteLength(source) < SQL_V4_SOURCE_UTF8_BYTES)
      source = makeSource(quotes + "a");
    expect(Buffer.byteLength(source)).toBe(SQL_V4_SOURCE_UTF8_BYTES);
    const command = { ...save(), version: 4 as const, source };
    const body = JSON.stringify(command);
    expect(Buffer.byteLength(body)).toBeGreaterThan(1024 * 1024 + 16 * 1024);
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(
      SQL_V4_WRITE_REQUEST_BYTES,
    );
    const services = {
      source: async () => null,
      creationOptions: async () => null,
      write: enabled,
    };
    const handlers = createSqlRitualEditorHttpHandlers(services, {
      allowSemanticV2Write: async () => true,
    });
    const request = (header: boolean) =>
      new Request("https://example.test/api/rituals/write", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          ...(header ? { [SQL_V4_WRITE_HEADER]: "4" } : {}),
        },
      });
    expect((await handlers.write(request(false))).status).toBe(400);
    const result = await (await handlers.write(request(true))).json();
    expect(result).toMatchObject({ ok: true, replayed: false, version: 8 });
    const stored = await reader(actor.creator).getCurrentSource(
      command.ritualId,
    );
    expect(stored?.revision.source).toBe(source);
    expect(stored?.revision.sourceSha256).toBe(hash(source));
    expect(await (await handlers.write(request(true))).json()).toEqual({
      ...result,
      replayed: true,
    });
    const tooLarge = {
      ...command,
      operationId: createUuidV7(),
      source: source + " ",
    };
    expect(await enabled(tooLarge)).toMatchObject({
      ok: false,
      code: "INVALID_REQUEST",
    });
  });

  it("binds explicitly enabled SQL-v4 to exact semantic-2 source and artifact bytes", async () => {
    const enabled = createSqlRitualWriter(db, async () => actor.creator, {
      enableSemanticV2: true,
    });
    const command = { ...save(), version: 4 as const, source: sourceV2 };
    const before = await counts();
    const first = await enabled(command);
    expect(first).toMatchObject({ ok: true, replayed: false, version: 8 });
    if (!first.ok) throw new Error("Expected gated semantic-2 save");
    expect(await enabled(command)).toEqual({ ...first, replayed: true });
    const after = await counts();
    expect(after).toEqual({
      ...before,
      revisions: before.revisions + 1,
      artifacts: before.artifacts + 1,
      receipts: before.receipts + 1,
    });
    const stored = await reader(actor.creator).getCurrentSource(
      command.ritualId,
    );
    expect(stored?.revision).toMatchObject({
      source: sourceV2,
      sourceSha256: hash(sourceV2),
      sourceFormat: "magickli-semantic-json",
      sourceFormatVersion: "2",
    });
    const selected = await current();
    const [artifact] = await db
      .select()
      .from(ritualCompiledArtifacts)
      .where(
        eq(ritualCompiledArtifacts.id, selected.currentCompiledArtifactId!),
      );
    const compiled = semanticV2Compiler.compileSemanticV2Source(sourceV2)!;
    expect(artifact).toMatchObject({
      revisionId: first.revisionId,
      sourceSha256: hash(sourceV2),
      compilerVersion: semanticV2Compiler.SEMANTIC_V2_COMPILER_VERSION,
      outputFormat: "json-rich-text",
      outputFormatVersion: "2",
      contentJson: compiled.contentJson,
      contentSha256: hash(compiled.contentJson),
    });
    // Old readers cannot silently interpret a selected profile-2 artifact.
    expect(await reader(actor.member).getRendered(command.ritualId)).toBeNull();
    expect(await enabled({ ...command, version: 3 })).toMatchObject({
      ok: false,
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    expect(await counts()).toEqual(after);
    const transaction = vi.fn();
    const disabled = createSqlRitualWriter(
      { transaction },
      async () => actor.creator,
    );
    expect(await disabled(command)).toMatchObject({
      ok: false,
      code: "UPGRADE_REQUIRED",
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("creates SQL-v4 rituals in public and temple scopes with participant atoms", async () => {
    const source = JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [
        {
          kind: "element",
          id: "Declare000000001",
          tag: "declareParticipant",
          attrs: {
            role: "candidate",
            locale: "en",
            settings: createEnglishParticipantSettings({
              title: "Frater",
              preset: "he",
            }),
          },
        },
        {
          kind: "element",
          id: "Person0000000001",
          tag: "person",
          attrs: { role: "candidate", form: "subject" },
        },
        {
          kind: "element",
          id: "Message000000001",
          tag: "message",
          attrs: { message: messageGolden.message },
        },
      ],
    });
    for (const scope of [
      { kind: "public" } as const,
      { kind: "temple", templeId: temple, minGrade: 0 } as const,
    ]) {
      const enabled = createSqlRitualWriter(db, async () => actor.global, {
        enableSemanticV2: true,
      });
      const command = {
        ...create("global", scope),
        version: 4 as const,
        source,
      };
      const before = await counts();
      const result = await enabled(command);
      expect(result).toMatchObject({ ok: true, version: 1, replayed: false });
      if (!result.ok) throw new Error("Expected semantic-2 creation");
      expect(await enabled(command)).toEqual({ ...result, replayed: true });
      expect(await counts()).toEqual({
        ...before,
        parents: before.parents + 1,
        revisions: before.revisions + 1,
        artifacts: before.artifacts + 1,
        receipts: before.receipts + 1,
      });
      const stored = await reader(actor.global).getCurrentSource(
        result.ritualId,
      );
      expect(stored?.revision).toMatchObject({
        source,
        sourceFormatVersion: "2",
      });
    }
    const enabled = createSqlRitualWriter(db, async () => actor.creator, {
      enableSemanticV2: true,
    });
    const before = await counts();
    for (const invalid of [
      source.replace(
        '"role":"candidate","form":"subject"',
        '"role":"unknown","form":"subject"',
      ),
      source.replace(
        '"form":"subject"',
        '"form":"address","label":"Candidate","authoredTitle":"Soror","sourceLocale":"en"',
      ),
      source.replace('"locale":"en"', '"locale":"en","locale":"en"'),
      source.replace('"fallback":', '"fallback":"Other","fallback":'),
    ])
      expect(
        await enabled({ ...save(), version: 4, source: invalid }),
      ).toMatchObject({ ok: false, code: "INVALID_SOURCE" });
    expect(await counts()).toEqual(before);
  });

  it("rejects protocol/format mismatch and duplicate semantic-2 fields atomically", async () => {
    const enabled = createSqlRitualWriter(db, async () => actor.creator, {
      enableSemanticV2: true,
    });
    const before = await counts();
    for (const source of [
      JSON.stringify(semanticFromJrt({ children: [] })),
      sourceV2.replace('"version": 2', '"version": 1, "version": 2'),
    ])
      expect(await enabled({ ...save(), version: 4, source })).toMatchObject({
        ok: false,
        code: "INVALID_SOURCE",
      });
    expect(
      await enabled({ ...save(), version: 3, source: sourceV2 }),
    ).toMatchObject({ ok: false, code: "INVALID_SOURCE" });
    expect(await enabled({ ...publish(), version: 4 })).toMatchObject({
      ok: false,
      code: "INVALID_REQUEST",
    });
    expect(await counts()).toEqual(before);
  });

  it("accepts v3 writes by default through the normal permission boundary", async () => {
    const command = {
      ...save(),
      version: 3 as const,
      source: JSON.stringify(semanticFromJrt({ children: [] })),
    };
    const enabled = createSqlRitualWriter(db, async () => actor.creator);
    const before = await counts();
    expect(await enabled(command)).toMatchObject({ ok: true });
    expect(await counts()).not.toEqual(before);
  });

  it("accepts SQL-v3 semantic JSON with exact source/artifact binding and replay", async () => {
    const command = save();
    command.version = 3;
    const jrt = {
      children: [
        {
          type: "task",
          say: true,
          role: "hiero",
          children: [{ type: "text", value: "שלום 🌍" }],
        },
      ],
    };
    const document = semanticFromJrt(jrt);
    document.nodes.unshift(
      {
        kind: "annotation",
        style: "comment",
        text: "Synthetic author comment",
      },
      { kind: "annotation", style: "blank", text: "" },
    );
    command.source = JSON.stringify(document, null, 2);
    const first = await writer()(command);
    expect(first).toMatchObject({ ok: true, replayed: false, version: 8 });
    if (!first.ok) throw new Error("Expected semantic save");
    const second = await writer()(command);
    expect(second).toMatchObject({ ...first, replayed: true });
    const parent = await current();
    const [revision] = await db
      .select()
      .from(ritualRevisions)
      .where(eq(ritualRevisions.id, first.revisionId));
    expect(revision).toMatchObject({
      source: command.source,
      sourceSha256: hash(command.source),
      sourceFormat: semanticCompiler.SEMANTIC_SOURCE_FORMAT,
      sourceFormatVersion: semanticCompiler.SEMANTIC_SOURCE_FORMAT_VERSION,
    });
    const [artifact] = await db
      .select()
      .from(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.id, parent.currentCompiledArtifactId!));
    expect(artifact).toMatchObject({
      revisionId: first.revisionId,
      sourceSha256: hash(command.source),
      compilerVersion: semanticCompiler.SEMANTIC_COMPILER_VERSION,
      outputFormat: compiler.RITUAL_OUTPUT_FORMAT,
      outputFormatVersion: compiler.RITUAL_OUTPUT_FORMAT_VERSION,
    });
    expect(JSON.parse(artifact.contentJson)).toEqual(jrt);
    expect(JSON.parse(revision.source).nodes.slice(0, 2)).toEqual(
      document.nodes.slice(0, 2),
    );
    expect(
      await reader(actor.member).getRendered(command.ritualId),
    ).toMatchObject({
      contentJson: artifact.contentJson,
    });
  });

  it("creates the empty semantic ritual the creation form sends, once", async () => {
    // The exact bytes /gd/rituals sends; the author writes it in the editor.
    const source = '{"format":"magickli-ritual","version":1,"nodes":[]}';
    const command = {
      ...create("templeAdmin", {
        kind: "temple",
        templeId: temple,
        minGrade: 0,
      }),
      version: 3 as const,
      source,
    };
    const first = await writer("templeAdmin")(command);
    expect(first).toMatchObject({ ok: true, version: 1, replayed: false });
    if (!first.ok) throw new Error("Expected empty semantic create");
    const after = await counts();
    expect(await writer("templeAdmin")(command)).toEqual({
      ...first,
      replayed: true,
    });
    expect(await counts()).toEqual(after);
    const stored = await reader(actor.templeAdmin).getCurrentSource(
      first.ritualId,
    );
    expect(stored?.revision).toMatchObject({
      source,
      sourceFormat: semanticCompiler.SEMANTIC_SOURCE_FORMAT,
    });
    const rendered = await reader(actor.templeAdmin).getRendered(
      first.ritualId,
    );
    expect(JSON.parse(rendered!.contentJson)).toEqual(
      semanticToJrt(JSON.parse(source)),
    );
  });

  it("creates a semantic ritual with a selected profile-1 artifact", async () => {
    const command = create();
    command.version = 3;
    command.source = JSON.stringify(
      semanticFromJrt({
        children: [
          {
            type: "task",
            do: true,
            role: "all",
            children: [{ type: "text", value: "Begin." }],
          },
        ],
      }),
    );
    const result = await writer("global")(command);
    expect(result).toMatchObject({ ok: true, version: 1, replayed: false });
    if (!result.ok) throw new Error("Expected semantic create");
    const [revision] = await db
      .select()
      .from(ritualRevisions)
      .where(eq(ritualRevisions.id, result.revisionId));
    expect(revision).toMatchObject({
      source: command.source,
      sourceFormat: semanticCompiler.SEMANTIC_SOURCE_FORMAT,
    });
    expect(
      await reader(actor.global).getRendered(result.ritualId),
    ).toMatchObject({
      contentJson: expect.stringContaining('"role":"all"'),
    });
  });

  it("rejects invalid semantic source without changing revision or receipt state", async () => {
    const command = save();
    command.version = 3;
    command.source = '{"format":"magickli-ritual","version":1,"nodes":[{}]}';
    const before = await counts();
    const parent = await current();
    expect(await writer()(command)).toMatchObject({
      ok: false,
      code: "INVALID_SOURCE",
    });
    expect(await current()).toEqual(parent);
    expect(await counts()).toEqual(before);
  });

  it("keeps a v2 operation ID distinct from a v3 payload", async () => {
    const command = save();
    const first = await writer()(command);
    expect(first.ok).toBe(true);
    const semantic = {
      ...command,
      version: 3 as const,
      source: JSON.stringify(semanticFromJrt({ children: [] })),
    };
    expect(await writer()(semantic)).toMatchObject({
      ok: false,
      code: "IDEMPOTENCY_KEY_REUSED",
    });
  });

  it("appends exact source and a selected versioned artifact with parent CAS/receipt in one commit", async () => {
    const command = save();
    command.source = "\uFEFFp Exact e\u0301 é 🌍\r\n\r\n";
    command.title = "Exact title";
    const before = await current(),
      baseline = await counts();
    const archives = await db.select().from(legacyRitualCompiledArchives);
    const result = await writer()(command);
    expect(result).toMatchObject({
      ok: true,
      replayed: false,
      ritualId: command.ritualId,
      version: 8,
      updatedAt: when.toISOString(),
    });
    if (!result.ok) throw new Error("Expected synthetic save");
    const parent = await current();
    expect(parent).toMatchObject({
      ...before,
      currentRevisionId: result.revisionId,
      currentCompiledArtifactId: expect.any(String),
      version: 8,
      title: command.title,
    });
    const [revision] = await db
      .select()
      .from(ritualRevisions)
      .where(eq(ritualRevisions.id, result.revisionId));
    // Wrapped JSON avoids PGlite's bare-text leading-BOM result-decoding caveat.
    const bytes = await db.execute<{ source: string }>(
      sql`select source from (select to_json(source)::text as source from ritual_revisions where id=${result.revisionId}) q`,
    );
    expect(JSON.parse(bytes.rows[0].source)).toBe(command.source);
    expect(revision).toMatchObject({
      ritualId: command.ritualId,
      authorId: actor.creator,
      sourceSha256: hash(command.source),
      sourceFormat: compiler.RITUAL_SOURCE_FORMAT,
      sourceFormatVersion: compiler.RITUAL_SOURCE_FORMAT_VERSION,
      createdAt: when,
      updatedAt: when,
      legacySyncUpdatedAtMilliseconds: null,
    });
    const [artifact] = await db
      .select()
      .from(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.id, parent.currentCompiledArtifactId!));
    expect(artifact).toMatchObject({
      revisionId: result.revisionId,
      sourceSha256: hash(command.source),
      compilerVersion: compiler.RITUAL_COMPILER_VERSION,
      outputFormat: compiler.RITUAL_OUTPUT_FORMAT,
      outputFormatVersion: compiler.RITUAL_OUTPUT_FORMAT_VERSION,
      transformations: [],
      compiledAt: when,
    });
    expect(artifact.contentSha256).toBe(hash(artifact.contentJson));
    expect(
      await reader(actor.member).getRendered(command.ritualId),
    ).toMatchObject({
      contentJson: artifact.contentJson,
      contentSha256: artifact.contentSha256,
    });
    expect(await db.select().from(legacyRitualCompiledArchives)).toEqual(
      archives,
    );
    expect(await counts()).toEqual({
      ...baseline,
      revisions: baseline.revisions + 1,
      artifacts: 1,
      receipts: 1,
    });
    expect(
      (await reader(actor.creator).listSourceHistory(command.ritualId))
        ?.revisions,
    ).toHaveLength(3);
  });
  it.each([
    ["global", { kind: "public" }],
    ["global", { kind: "group", groupId: group }],
    ["global", { kind: "temple", templeId: temple, minGrade: 0 }],
    ["groupAdmin", { kind: "group", groupId: group }],
    ["templeAdmin", { kind: "temple", templeId: temple, minGrade: 2 }],
  ] as const)(
    "creates one canonical ritual/revision/artifact for %s",
    async (by, scope) => {
      const command = create(by, scope);
      const baseline = await counts();
      const result = await writer(by)(command);
      expect(result).toMatchObject({ ok: true, version: 1, replayed: false });
      if (!result.ok) throw new Error("Expected synthetic creation");
      expect(result.ritualId).not.toBe(result.revisionId);
      expect(await current(result.ritualId)).toMatchObject({
        creatorId: actor[by],
        scope: scope.kind,
        title: command.title,
        currentRevisionId: result.revisionId,
        currentCompiledArtifactId: expect.any(String),
        version: 1,
        createdAt: when,
        updatedAt: when,
        legacySyncUpdatedAtMilliseconds: null,
      });
      expect(
        (await reader(actor[by]).getCurrentSource(result.ritualId))?.revision
          .source,
      ).toBe("");
      expect(
        await reader(actor[by]).getRendered(result.ritualId),
      ).toMatchObject({ contentJson: '{"children":[]}' });
      expect(await counts()).toEqual({
        ...baseline,
        parents: baseline.parents + 1,
        revisions: baseline.revisions + 1,
        artifacts: 1,
        receipts: 1,
      });
    },
  );
  it.each([
    ["creator", "group", true],
    ["global", "two", true],
    ["groupAdmin", "group", true],
    ["templeAdmin", "two", true],
    ["member", "group", false],
    ["gradeTwo", "two", false],
    ["gradeZero", "zero", false],
    ["otherAdmin", "two", false],
    ["groupAdmin", "two", false],
    ["templeAdmin", "group", false],
    ["creator", "zero", false],
  ] as const)(
    "uses shared edit policy for %s on %s",
    async (by, target, allowed) => {
      const baseline = await counts();
      const result = await writer(by)(save(target, by));
      expect(result.ok).toBe(allowed);
      if (!allowed) {
        expect(result).toMatchObject({ code: "FORBIDDEN", retryable: false });
        expect(await counts()).toEqual(baseline);
      }
    },
  );
  it.each([
    ["creator", { kind: "public" }],
    ["member", { kind: "group", groupId: group }],
    ["groupAdmin", { kind: "group", groupId: otherGroup }],
    ["templeAdmin", { kind: "temple", templeId: otherTemple, minGrade: 0 }],
  ] as const)("refuses creation outside %s authority", async (by, scope) => {
    const baseline = await counts();
    expect(await writer(by)(create(by, scope))).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await counts()).toEqual(baseline);
  });
  it("rejects a nonexistent creation scope even for global admins", async () => {
    expect(
      await writer("global")(
        create("global", { kind: "group", groupId: createUuidV7() }),
      ),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
  it("publishes only through explicit global authority without changing source or artifact", async () => {
    const baseline = await counts(),
      before = await current(ritualIds.two),
      command = publish();
    expect(
      await writer("templeAdmin")(publish("two", "templeAdmin")),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(await writer("global")(command)).toMatchObject({
      ok: true,
      version: 8,
      revisionId: before.currentRevisionId,
    });
    expect(await current(ritualIds.two)).toMatchObject({
      ...before,
      scope: "public",
      templeId: null,
      minGrade: null,
      version: 8,
    });
    expect(await counts()).toEqual({ ...baseline, receipts: 1 });
    expect(await reader(null).getRendered(ritualIds.two)).not.toBeNull();
    await db
      .update(userAccess)
      .set({ admin: false })
      .where(eq(userAccess.userId, actor.global));
    expect(await writer("global")(command)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
  });
  it("replays original outcomes after later saves without compiling or changing state", async () => {
    const command = save(),
      first = await writer()(command);
    if (!first.ok) throw new Error("Expected save");
    const next = {
      ...command,
      operationId: createUuidV7(),
      expectedRevisionId: first.revisionId,
      expectedVersion: first.version,
      source: "p Later source",
    };
    expect(await writer()(next)).toMatchObject({ ok: true, version: 9 });
    const baseline = await counts();
    const compile = vi
      .spyOn(compiler, "compileRitualSource")
      .mockImplementation(() => {
        throw new Error("Replay must not compile");
      });
    const replay = createSqlRitualWriter(db, async () => actor.creator, {
      now: () => {
        throw new Error("Replay must not allocate time");
      },
      generateId: () => {
        throw new Error("Replay must not allocate IDs");
      },
    });
    expect(await replay(command)).toEqual({ ...first, replayed: true });
    expect(compile).not.toHaveBeenCalled();
    expect(await counts()).toEqual(baseline);
    expect((await current()).version).toBe(9);
  });
  it("replays uncertain creation with the original IDs, never a second copy", async () => {
    const command = create();
    const first = await writer("global")(command);
    expect(first.ok).toBe(true);
    const baseline = await counts();
    expect(await writer("global")(command)).toEqual({
      ...first,
      replayed: true,
    });
    expect(await counts()).toEqual(baseline);
  });
  it.each(["source", "title", "expectedVersion", "actor"] as const)(
    "rejects changed %s under an accepted operation ID",
    async (field) => {
      const command = save();
      expect((await writer()(command)).ok).toBe(true);
      const baseline = await counts();
      const changed = {
        ...command,
        ...(field === "source"
          ? { source: "p Other" }
          : field === "title"
            ? { title: "Other" }
            : field === "expectedVersion"
              ? { expectedVersion: 8 }
              : { expectedActorId: actor.global }),
      };
      expect(
        await writer(field === "actor" ? "global" : "creator")(changed),
      ).toMatchObject({ ok: false, code: "IDEMPOTENCY_KEY_REUSED" });
      expect(await counts()).toEqual(baseline);
    },
  );
  it.each(["revision", "version"] as const)(
    "rejects a stale %s token without partial rows",
    async (token) => {
      const command = save(),
        baseline = await counts(),
        before = await current();
      if (token === "revision")
        command.expectedRevisionId = revisions.get(command.ritualId)!.previous;
      else command.expectedVersion = 6;
      expect(await writer()(command)).toMatchObject({
        ok: false,
        code: "CONFLICT",
      });
      expect(await counts()).toEqual(baseline);
      expect(await current()).toEqual(before);
    },
  );
  it("serializes duplicate delivery and lets only one conflicting operation win", async () => {
    const first = save();
    const duplicates = await Promise.all([writer()(first), writer()(first)]);
    expect(duplicates.every((result) => result.ok)).toBe(true);
    expect(
      duplicates.filter((result) => result.ok && result.replayed),
    ).toHaveLength(1);
    const base = await current();
    const second = {
      ...save(),
      expectedRevisionId: base.currentRevisionId!,
      expectedVersion: base.version,
    };
    const competing = await Promise.all([
      writer()(second),
      writer()({
        ...second,
        operationId: createUuidV7(),
        source: "p Concurrent source",
      }),
    ]);
    expect(competing.filter((result) => result.ok)).toHaveLength(1);
    expect(
      competing.filter((result) => !result.ok && result.code === "CONFLICT"),
    ).toHaveLength(1);
    expect((await counts()).receipts).toBe(2);
  });
  it("resolves a lost commit acknowledgement by replaying its durable receipt", async () => {
    const command = save();
    const uncertain: SqlRitualWriteDatabase = {
      transaction: async (work, config) => {
        await db.transaction(work, config);
        throw new Error("synthetic connection failure after commit");
      },
    };
    expect(await writer("creator", uncertain)(command)).toMatchObject({
      ok: false,
      code: "UNAVAILABLE",
      retryable: true,
    });
    const baseline = await counts();
    expect(await writer()(command)).toMatchObject({
      ok: true,
      replayed: true,
      version: 8,
    });
    expect(await counts()).toEqual(baseline);
  });
  it("rolls back source, artifact, parent CAS and receipt on a precommit failure", async () => {
    const baseline = await counts(),
      before = await current();
    const failing: SqlRitualWriteDatabase = {
      transaction: (work, config) =>
        db.transaction(async (tx) => {
          await work(tx);
          throw new Error("synthetic failure before commit");
        }, config),
    };
    expect(await writer("creator", failing)(save())).toMatchObject({
      ok: false,
      code: "UNAVAILABLE",
    });
    expect(await counts()).toEqual(baseline);
    expect(await current()).toEqual(before);
    expect(await writer("global", failing)(create())).toMatchObject({
      ok: false,
      code: "UNAVAILABLE",
    });
    expect(await counts()).toEqual(baseline);
  });
  it.each(["global", "groupAdmin", "templeAdmin"] as const)(
    "checks current %s permission before receipt replay",
    async (by) => {
      const target = by === "groupAdmin" ? "group" : "two",
        command = save(target, by);
      expect((await writer(by)(command)).ok).toBe(true);
      const baseline = await counts();
      if (by === "global")
        await db
          .update(userAccess)
          .set({ admin: false })
          .where(eq(userAccess.userId, actor.global));
      else if (by === "groupAdmin")
        await db
          .delete(userGroupGrants)
          .where(eq(userGroupGrants.userId, actor.groupAdmin));
      else
        await db
          .delete(templeMemberships)
          .where(eq(templeMemberships.userId, actor.templeAdmin));
      expect(await writer(by)(command)).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });
      expect(await counts()).toEqual(baseline);
    },
  );
  it("denies a removed temple creator until they rejoin, even at grade zero", async () => {
    const command = save("two");
    const write = writer();
    const baseline = await counts();
    await db
      .delete(templeMemberships)
      .where(eq(templeMemberships.userId, actor.creator));
    expect(await write(command)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await counts()).toEqual(baseline);

    await db.insert(templeMemberships).values({
      userId: actor.creator,
      templeId: temple,
      grade: 0,
      addedAt: when,
    });
    expect(await write(command)).toMatchObject({ ok: true, replayed: false });
  });
  it("reloads changed group scope and permits creator access independently of group membership", async () => {
    const command = save("group", "groupAdmin");
    await db
      .update(rituals)
      .set({ groupId: otherGroup })
      .where(eq(rituals.id, command.ritualId));
    expect(await writer("groupAdmin")(command)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(
      await writer()({ ...command, expectedActorId: actor.creator }),
    ).toMatchObject({ ok: true });
  });
  it("retains historical receipts without recreating a removed parent", async () => {
    const command = create(),
      accepted = await writer("global")(command);
    if (!accepted.ok) throw new Error("Expected creation");
    await db
      .update(rituals)
      .set({ currentRevisionId: null, currentCompiledArtifactId: null })
      .where(eq(rituals.id, accepted.ritualId));
    await db
      .delete(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.revisionId, accepted.revisionId));
    await db
      .delete(ritualRevisions)
      .where(eq(ritualRevisions.id, accepted.revisionId));
    await db.delete(rituals).where(eq(rituals.id, accepted.ritualId));
    const baseline = await counts();
    expect(await writer("global")(command)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await counts()).toEqual(baseline);
    expect(baseline.receipts).toBe(1);
  });
  it("does not treat a receipt as edit permission when publishing authority is revoked but creator access remains", async () => {
    const command = create(),
      created = await writer("global")(command);
    if (!created.ok) throw new Error("Expected creation");
    const publication = {
      version: 2 as const,
      operationId: createUuidV7(),
      expectedActorId: actor.global,
      kind: "publish" as const,
      ritualId: created.ritualId,
      expectedRevisionId: created.revisionId,
      expectedVersion: created.version,
    };
    expect((await writer("global")(publication)).ok).toBe(true);
    await db
      .update(userAccess)
      .set({ admin: false })
      .where(eq(userAccess.userId, actor.global));
    expect(await writer("global")(publication)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await writer("global")(command)).toMatchObject({
      ok: true,
      replayed: true,
    });
  });
  it("takes the operation lock before receipt reads and holds grants/parent through a read-write transaction", async () => {
    expect((await writer()(save())).ok).toBe(true);
    const lock = queries.findIndex((query) =>
        query.includes("pg_advisory_xact_lock"),
      ),
      receipt = queries.findIndex(
        (query) =>
          query.startsWith("select") &&
          query.includes('from "ritual_write_receipts_v2"'),
      );
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(receipt).toBeGreaterThan(lock);
    expect(
      queries.some((query) =>
        /set transaction isolation level read committed read write/.test(query),
      ),
    ).toBe(true);
    expect(
      queries.some(
        (query) =>
          query.includes('from "auth_user"') && query.endsWith("for key share"),
      ),
    ).toBe(true);
    for (const table of [
      "user_access",
      "user_group_grants",
      "temple_memberships",
    ])
      expect(
        queries.some(
          (query) =>
            query.includes(`from "${table}"`) && query.endsWith("for share"),
        ),
      ).toBe(true);
    expect(
      queries.some(
        (query) =>
          query.includes('from "rituals"') && query.endsWith("for update"),
      ),
    ).toBe(true);
  });
  it("rejects unsupported v1 and account-switch claims before any database access", async () => {
    const verified = vi.fn(async () => actor.creator),
      service = createSqlRitualWriter(db, verified);
    expect(
      await service({ ...save(), version: 1, expectedUpdatedAt: 17 }),
    ).toMatchObject({ ok: false, code: "UPGRADE_REQUIRED" });
    expect(verified).not.toHaveBeenCalled();
    expect(queries).toEqual([]);
    expect(
      await service({ ...save(), expectedActorId: actor.global }),
    ).toMatchObject({ ok: false, code: "ACCOUNT_CHANGED" });
    expect(queries).toEqual([]);
    expect(await writer(null)(save())).toMatchObject({
      ok: false,
      code: "NOT_AUTHENTICATED",
    });
    expect(queries).toEqual([]);
  });
  it("accepts canonical verified-session casing without admitting a nonexistent identity", async () => {
    expect(
      await createSqlRitualWriter(db, async () => actor.creator.toUpperCase())(
        save(),
      ),
    ).toMatchObject({ ok: true });
    const id = createUuidV7();
    expect(
      await createSqlRitualWriter(
        db,
        async () => id,
      )({ ...save(), expectedActorId: id }),
    ).toMatchObject({ ok: false, code: "NOT_AUTHENTICATED" });
  });
  it.each([
    { source: "" },
    { source: "p \0" },
    { source: "p \uD800" },
    { source: "é".repeat(524289) },
    { title: "x".repeat(501) },
    { title: undefined },
    { title: "\0" },
    { operationId: "012345678901234567890123" },
    { operationId: createUuidV7().toUpperCase() },
    { expectedActorId: "012345678901234567890123" },
    { expectedRevisionId: null },
    { expectedVersion: -0 },
    { expectedVersion: 1.5 },
    { expectedVersion: Number.MAX_SAFE_INTEGER + 1 },
    { scope: { kind: "public" } },
    { creatorId: actor.global },
    { expectedUpdatedAt: 17 },
    { docId: "old" },
    { kind: "delete" },
  ])("rejects malformed v2 request %# without writes", async (patch) => {
    const baseline = await counts();
    expect(await writer()({ ...save(), ...patch })).toMatchObject({
      ok: false,
      code: "INVALID_REQUEST",
    });
    expect(await counts()).toEqual(baseline);
  });
  it.each([
    { title: " " },
    { scope: { kind: "group", groupId: "old-id" } },
    { scope: { kind: "temple", templeId: "old-id", minGrade: 0 } },
    { scope: { kind: "temple", templeId: temple, minGrade: -1 } },
    { scope: { kind: "public", groupId: group } },
    { source: null },
  ])("rejects malformed creation %#", async (patch) => {
    expect(await writer("global")({ ...create(), ...patch })).toMatchObject({
      ok: false,
      code: "INVALID_REQUEST",
    });
  });
  it("rejects malformed source without storing compiler details or partial shells", async () => {
    const baseline = await counts();
    const result = await writer("global")({
      ...create(),
      source: 'p(title="unclosed)',
    });
    expect(result).toMatchObject({ ok: false, code: "INVALID_SOURCE" });
    expect(JSON.stringify(result)).not.toContain("unclosed");
    expect(await counts()).toEqual(baseline);
  });
  it("fails closed on absent/shell parents and version exhaustion", async () => {
    expect(
      await writer()({ ...save(), ritualId: createUuidV7() }),
    ).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(
      await writer()({ ...save(), ritualId: ritualIds.shell }),
    ).toMatchObject({ ok: false, code: "INVALID_STATE" });
    await db
      .update(rituals)
      .set({ version: Number.MAX_SAFE_INTEGER })
      .where(eq(rituals.id, ritualIds.group));
    expect(
      await writer()({ ...save(), expectedVersion: Number.MAX_SAFE_INTEGER }),
    ).toMatchObject({ ok: false, code: "INVALID_STATE" });
  });
  it.each(["55P03", "40001", "40P01", "57014"])(
    "returns safe retry classification for %s",
    async (code) => {
      const database: SqlRitualWriteDatabase = {
        transaction: async () => {
          throw { cause: { code, message: "PRIVATE DATABASE DETAILS" } };
        },
      };
      const result = await writer("creator", database)(save());
      expect(result).toMatchObject({
        ok: false,
        code: "RETRYABLE",
        retryable: true,
      });
      expect(JSON.stringify(result)).not.toContain("PRIVATE");
    },
  );
  it("handles verification, cyclic backend errors and invalid server generators without fallback", async () => {
    const baseline = await counts();
    expect(
      await createSqlRitualWriter(db, async () => {
        throw new Error("PRIVATE SESSION");
      })(save()),
    ).toMatchObject({ ok: false, code: "UNAVAILABLE" });
    const cycle: { cause?: unknown } = {};
    cycle.cause = cycle;
    expect(
      await writer("creator", {
        transaction: async () => {
          throw cycle;
        },
      })(save()),
    ).toMatchObject({ ok: false, code: "UNAVAILABLE" });
    expect(
      await createSqlRitualWriter(db, async () => actor.global, {
        generateId: () => "bad-id",
      })(create()),
    ).toMatchObject({ ok: false, code: "UNAVAILABLE" });
    expect(
      await createSqlRitualWriter(db, async () => actor.creator, {
        now: () => new Date(Number.NaN),
      })(save()),
    ).toMatchObject({ ok: false, code: "UNAVAILABLE" });
    expect(await counts()).toEqual(baseline);
  });
});

describe("writes to a deleted ritual", () => {
  const remove = (id: string) =>
    db
      .update(rituals)
      .set({
        deletedAt: when,
        deletedById: actor.creator,
        purgeAfter: new Date(when.getTime() + 30 * 86_400_000),
      })
      .where(eq(rituals.id, id));

  it("refuses save, title change and publish as for a missing ritual and writes nothing", async () => {
    await remove(ritualIds.group);
    await remove(ritualIds.two);
    const baseline = await counts(),
      before = await current();
    const missing = await writer("global")({
      ...save("group", "global"),
      ritualId: createUuidV7(),
    });
    expect(missing).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await writer()(save())).toEqual(missing);
    expect(await writer("global")(save("group", "global"))).toEqual(missing);
    expect(
      await writer()({
        ...save(),
        title: "A new title",
      } as SqlRitualWriteRequest),
    ).toEqual(missing);
    expect(await writer("global")(publish())).toEqual(missing);
    expect(await counts()).toEqual(baseline);
    expect(await current()).toEqual(before);
  });

  it("refuses a receipt replay after the ritual is deleted, never replaying ok", async () => {
    const saved = save(),
      created = create();
    expect((await writer()(saved)).ok).toBe(true);
    const made = await writer("global")(created);
    if (!made.ok) throw new Error("Expected creation");
    await remove(ritualIds.group);
    await remove(made.ritualId);
    const baseline = await counts();
    expect(await writer()(saved)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await writer("global")(created)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await counts()).toEqual(baseline);
  });

  it("still creates rituals, and loads the parent only while live, for update", async () => {
    await remove(ritualIds.group);
    expect(await writer("global")(create())).toMatchObject({ ok: true });
    queries.length = 0;
    expect((await writer()(save("two"))).ok).toBe(true);
    const parentLoads = queries.filter(
      (query) =>
        query.startsWith("select") &&
        query.includes('from "rituals"') &&
        query.endsWith("for update"),
    );
    expect(parentLoads.length).toBeGreaterThan(0);
    for (const query of parentLoads)
      expect(query).toContain('"deleted_at" is null');
  });
});

describe("SQL-v2 canonical request and receipt constraints", () => {
  it("requires own request properties and rejects negative-zero grade normalization", async () => {
    expect(await writer()(Object.create(save()))).toMatchObject({
      ok: false,
      code: "INVALID_REQUEST",
    });
    expect(
      await writer("global")(
        create("global", { kind: "temple", templeId: temple, minGrade: -0 }),
      ),
    ).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
  });
  it("enforces receipt UUIDv7, hash, kind and safe-version constraints", async () => {
    expect((await writer()(save())).ok).toBe(true);
    const [receipt] = await db.select().from(ritualWriteReceipts);
    const v4 = createUuidV7().slice(0, 14) + "4" + createUuidV7().slice(15);
    for (const patch of [
      { operationId: v4 },
      { ritualId: v4 },
      { revisionId: v4 },
      { requestHash: "bad-hash" },
      { kind: "unknown" as never },
      { version: 0 },
      { version: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      await expect(db.update(ritualWriteReceipts).set(patch)).rejects.toThrow();
    }
    expect(await db.select().from(ritualWriteReceipts)).toEqual([receipt]);
  });
});

describe("explicit current compiled artifact selection", () => {
  it("reads a future compatible compiler identity and never falls back to a matching archive for unsupported format", async () => {
    const id = ritualIds.group,
      currentRevision = revisions.get(id)!.current;
    const content = compiler.compileRitualSource(text(currentRevision))!;
    const [future] = await db
      .insert(ritualCompiledArtifacts)
      .values({
        revisionId: currentRevision,
        sourceSha256: content.sourceSha256,
        compilerVersion: "compatible-future-compiler-v2",
        outputFormat: compiler.RITUAL_OUTPUT_FORMAT,
        outputFormatVersion: compiler.RITUAL_OUTPUT_FORMAT_VERSION,
        transformations: [],
        contentJson: content.contentJson,
        contentSha256: content.contentSha256,
        compiledAt: when,
      })
      .returning();
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: future.id, version: 8 })
      .where(eq(rituals.id, id));
    expect(await reader(actor.member).getRendered(id)).toMatchObject({
      contentJson: content.contentJson,
      contentSha256: content.contentSha256,
    });
    expect(content.contentJson).not.toBe(compiledJson);
    await db
      .update(ritualCompiledArtifacts)
      .set({ outputFormatVersion: "unsupported-format-v2" })
      .where(eq(ritualCompiledArtifacts.id, future.id));
    expect(await reader(actor.member).getRendered(id)).toBeNull();
    const [archive] = await db
      .select()
      .from(legacyRitualCompiledArchives)
      .where(eq(legacyRitualCompiledArchives.ritualId, id));
    expect(archive.claimedRevisionId).toBe(currentRevision);
    expect(archive.contentJson).toBe(compiledJson);
  });
  it("never selects an unrequested artifact and fails closed on incompatible selected format", async () => {
    const command = save(),
      saved = await writer()(command);
    if (!saved.ok) throw new Error("Expected save");
    const parent = await current();
    const before = await reader(actor.member).getRendered(command.ritualId);
    await db.insert(ritualCompiledArtifacts).values({
      revisionId: saved.revisionId,
      sourceSha256: hash(command.source),
      compilerVersion: "unselected-v2",
      outputFormat: compiler.RITUAL_OUTPUT_FORMAT,
      outputFormatVersion: compiler.RITUAL_OUTPUT_FORMAT_VERSION,
      transformations: [],
      contentJson: '{"newer":true}',
      contentSha256: hash('{"newer":true}'),
      compiledAt: new Date(when.getTime() + 1),
    });
    expect(await reader(actor.member).getRendered(command.ritualId)).toEqual(
      before,
    );
    await db
      .update(ritualCompiledArtifacts)
      .set({ outputFormat: "other-format" })
      .where(eq(ritualCompiledArtifacts.id, parent.currentCompiledArtifactId!));
    expect(await reader(actor.member).getRendered(command.ritualId)).toBeNull();
    expect((await db.select().from(legacyRitualCompiledArchives)).length).toBe(
      6,
    );
  });
  it("binds selection to its exact current revision and own parent at database level", async () => {
    const first = await writer()(save()),
      second = await writer()(save("two"));
    if (!first.ok || !second.ok) throw new Error("Expected saves");
    const a = await current(),
      b = await current(ritualIds.two);
    await expect(
      db
        .update(rituals)
        .set({ currentCompiledArtifactId: b.currentCompiledArtifactId })
        .where(eq(rituals.id, a.id)),
    ).rejects.toThrow();
    await expect(
      db
        .update(rituals)
        .set({ currentRevisionId: null })
        .where(eq(rituals.id, a.id)),
    ).rejects.toThrow();
    await expect(
      db
        .update(rituals)
        .set({ currentCompiledArtifactId: createUuidV7() })
        .where(eq(rituals.id, a.id)),
    ).rejects.toThrow();
    expect(await current()).toEqual(a);
  });
});

describe("historical V2 compiler compatibility", () => {
  // File-level beforeEach resets all synthetic rows/mocks before every test;
  // afterAll closes this owned database, including the temporary email change.
  it("replays historical V2 receipts and publishes old compiler artifacts unchanged", async () => {
    const historical = oldV2Receipts;
    const revive = <T>(row: Record<string, unknown>): T =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [
          k,
          (k.endsWith("At") || k === "purgeAfter") && typeof v === "string"
            ? new Date(v)
            : v,
        ]),
      ) as T;
    await db
      .update(user)
      .set({ email: "new-fixture-global@example.test" })
      .where(eq(user.id, actor.global));
    await db
      .insert(user)
      .values(revive<typeof user.$inferInsert>(historical.principal));
    await db
      .insert(userAccess)
      .values(revive<typeof userAccess.$inferInsert>(historical.access));
    for (const item of historical.cases) {
      await db.insert(rituals).values({
        ...revive<typeof rituals.$inferInsert>(item.parent),
        currentRevisionId: null,
        currentCompiledArtifactId: null,
      });
      await db
        .insert(ritualRevisions)
        .values(revive<typeof ritualRevisions.$inferInsert>(item.revision));
      await db
        .insert(ritualCompiledArtifacts)
        .values(
          revive<typeof ritualCompiledArtifacts.$inferInsert>(item.artifact),
        );
      await db
        .update(rituals)
        .set({
          currentRevisionId: item.parent.currentRevisionId,
          currentCompiledArtifactId: item.parent.currentCompiledArtifactId,
        })
        .where(eq(rituals.id, item.parent.id));
      await db
        .insert(ritualWriteReceipts)
        .values(revive<typeof ritualWriteReceipts.$inferInsert>(item.receipt));
    }
    const enabled = createSqlRitualWriter(
      db,
      async () => historical.principal.id,
      { enableSemanticV2: true },
    );
    const selection = createSqlRitualPublicationSelectionReaderV2(
      db,
      async () => historical.principal.id,
    );
    const before = await counts();
    const command = {
      ...historical.cases[0].command,
      operationId: createUuidV7(),
    };
    const compilation = vi
      .spyOn(semanticV2Compiler, "compileSemanticV2Source")
      .mockImplementation(() => {
        throw Error("receipt replay must not compile");
      });
    try {
      for (const item of historical.cases) {
        expect(await enabled(item.command)).toEqual({
          ...item.outcome,
          replayed: true,
        });
        const rendered = await selection({
          expectedActorId: historical.principal.id,
          ritualId: item.outcome.ritualId,
          expectedRevisionId: item.outcome.revisionId,
          expectedVersion: item.outcome.version,
        });
        expect(rendered.contentJson).toBe(item.artifact.contentJson);
        const [artifact] = await db
          .select()
          .from(ritualCompiledArtifacts)
          .where(eq(ritualCompiledArtifacts.id, item.artifact.id));
        const [revision] = await db
          .select()
          .from(ritualRevisions)
          .where(eq(ritualRevisions.id, item.revision.id));
        const [parent] = await db
          .select()
          .from(rituals)
          .where(eq(rituals.id, item.parent.id));
        const [receipt] = await db
          .select()
          .from(ritualWriteReceipts)
          .where(eq(ritualWriteReceipts.operationId, item.receipt.operationId));
        expect(artifact).toEqual(revive(item.artifact));
        expect(revision).toEqual(revive(item.revision));
        expect(parent).toEqual(revive(item.parent));
        expect(receipt).toEqual(revive(item.receipt));
      }
      expect(compilation).not.toHaveBeenCalled();
      expect(await counts()).toEqual(before);
      expect(await enabled(command)).toMatchObject({
        ok: false,
        code: "UNAVAILABLE",
      });
      expect(compilation).toHaveBeenCalledOnce();
      expect(await counts()).toEqual(before);
    } finally {
      compilation.mockRestore();
    }
    const fresh = await enabled(command);
    expect(fresh).toMatchObject({ ok: true, replayed: false });
    if (!fresh.ok) throw Error("fresh compilation expected");
    const [newArtifact] = await db
      .select()
      .from(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.revisionId, fresh.revisionId));
    expect(newArtifact.compilerVersion).toBe(
      semanticV2Compiler.SEMANTIC_V2_COMPILER_VERSION,
    );
    expect(newArtifact.contentJson).toBe(
      historical.cases[0].artifact.contentJson,
    );

    const item = historical.cases.find(
      (entry) => entry.name === "direct-person",
    )!;
    const source = JSON.parse(item.command.source);
    source.nodes.push({ kind: "text", text: " Synthetic updated prose." });
    const savedSource = JSON.stringify(source);
    const beforeSave = await counts();
    const saved = await enabled({
      version: 4,
      kind: "save",
      operationId: createUuidV7(),
      expectedActorId: historical.principal.id,
      ritualId: item.parent.id,
      expectedRevisionId: item.revision.id,
      expectedVersion: item.parent.version,
      source: savedSource,
    });
    expect(saved).toMatchObject({
      ok: true,
      replayed: false,
      version: item.parent.version + 1,
    });
    if (!saved.ok) throw Error("Expected save over historical V2 revision");
    const [savedArtifact] = await db
      .select()
      .from(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.revisionId, saved.revisionId));
    expect(savedArtifact.compilerVersion).toBe(
      semanticV2Compiler.SEMANTIC_V2_COMPILER_VERSION,
    );
    expect(savedArtifact.contentJson).toBe(
      semanticV2Compiler.compileSemanticV2Source(savedSource)!.contentJson,
    );
    const [advanced] = await db
      .select()
      .from(rituals)
      .where(eq(rituals.id, item.parent.id));
    expect(advanced).toMatchObject({
      currentRevisionId: saved.revisionId,
      currentCompiledArtifactId: savedArtifact.id,
      version: saved.version,
    });
    expect(advanced.currentRevisionId).not.toBe(item.revision.id);
    expect(advanced.currentCompiledArtifactId).not.toBe(item.artifact.id);
    expect(await counts()).toEqual({
      ...beforeSave,
      revisions: beforeSave.revisions + 1,
      artifacts: beforeSave.artifacts + 1,
      receipts: beforeSave.receipts + 1,
    });
    const [oldRevision] = await db
      .select()
      .from(ritualRevisions)
      .where(eq(ritualRevisions.id, item.revision.id));
    const [oldArtifact] = await db
      .select()
      .from(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.id, item.artifact.id));
    const [oldReceipt] = await db
      .select()
      .from(ritualWriteReceipts)
      .where(eq(ritualWriteReceipts.operationId, item.receipt.operationId));
    expect(oldRevision).toEqual(revive(item.revision));
    expect(oldArtifact).toEqual(revive(item.artifact));
    expect(oldReceipt).toEqual(revive(item.receipt));
  });
});

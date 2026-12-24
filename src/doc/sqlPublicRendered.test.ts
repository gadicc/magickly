import { createHash } from "node:crypto";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertPublicReadContract,
  compilePublicReadFixture,
  PUBLIC_LEGACY_JSON,
  PUBLIC_READ_GROUP,
  PUBLIC_READ_OWNER,
  PUBLIC_READ_TEMPLE,
  PUBLIC_READ_WHEN,
  publicReadContractCases,
  publicReadId,
} from "../../tests/fixtures/public-ritual-reading";
import { user } from "../db/schema/auth";
import { temples, userGroups } from "../db/schema/memberships";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  ritualRevisions,
  ritualScopeKind,
  rituals,
} from "../db/schema/rituals";
import type { RitualFileRecord } from "../files/repository";
import { createRitualFileAuthorizer } from "../files/ritualFileAccess";
import { createSqlPublicRenderedReader } from "./sqlPublicRendered";
import { createSqlRitualReader } from "./sqlReads";

vi.mock("server-only", () => ({}));
const schema = {
  user,
  temples,
  userGroups,
  rituals,
  ritualScopeKind,
  ritualRevisions,
  ritualCompiledArtifacts,
  legacyRitualCompiledArchives,
};
const harness = await createMemoryPgliteHarness({ schema });
const db = drizzle(harness.client, { schema });
afterAll(() => harness.client.close());
const hash = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const cases = publicReadContractCases(hash(PUBLIC_LEGACY_JSON));
const { source, compiled } = compilePublicReadFixture();
const reader = createSqlPublicRenderedReader(db);
const legacyReader = createSqlRitualReader(db, async () => null);

beforeEach(async () => {
  // Clear the cycle before deleting immutable history; this database is owned by this suite.
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: null, currentRevisionId: null });
  await db.delete(ritualCompiledArtifacts);
  await db.delete(legacyRitualCompiledArchives);
  await db.delete(ritualRevisions);
  await db.delete(rituals);
  await db.delete(temples);
  await db.delete(userGroups);
  await db.delete(user);
  await db.insert(user).values({
    id: PUBLIC_READ_OWNER,
    name: "Synthetic owner",
    email: "public-reader@example.test",
  });
  await db
    .insert(userGroups)
    .values({ id: PUBLIC_READ_GROUP, name: "Synthetic group" });
  await db.insert(temples).values({
    id: PUBLIC_READ_TEMPLE,
    name: "Synthetic temple",
    slug: "public-reader-test",
  });
  for (const [offset, entry] of cases.entries()) {
    const index = offset + 1,
      revisionId = publicReadId(2000 + index);
    await db.insert(rituals).values({
      id: entry.id,
      title: entry.title,
      creatorId: PUBLIC_READ_OWNER,
      scope: entry.scope,
      groupId: entry.scope === "group" ? PUBLIC_READ_GROUP : null,
      templeId: entry.scope === "temple" ? PUBLIC_READ_TEMPLE : null,
      minGrade: entry.scope === "temple" ? 0 : null,
      createdAt: null,
      updatedAt: PUBLIC_READ_WHEN,
      ...(entry.deleted
        ? {
            deletedAt: PUBLIC_READ_WHEN,
            deletedById: PUBLIC_READ_OWNER,
            purgeAfter: PUBLIC_READ_WHEN,
          }
        : {}),
    });
    await db.insert(ritualRevisions).values({
      id: revisionId,
      ritualId: entry.id,
      authorId: PUBLIC_READ_OWNER,
      source,
      sourceSha256: compiled.sourceSha256,
      sourceFormat: compiled.sourceFormat,
      sourceFormatVersion: compiled.sourceFormatVersion,
      createdAt: PUBLIC_READ_WHEN,
      updatedAt: PUBLIC_READ_WHEN,
    });
    if (entry.storage === "archive1") {
      await db.insert(legacyRitualCompiledArchives).values({
        ritualId: entry.id,
        claimedRevisionId: revisionId,
        contentJson: PUBLIC_LEGACY_JSON,
        contentSha256: hash(PUBLIC_LEGACY_JSON),
        serializationVersion: "json-stringify-utf8-v1",
        importedAt: PUBLIC_READ_WHEN,
      });
    } else {
      await db.insert(ritualCompiledArtifacts).values({
        id: publicReadId(1000 + index),
        revisionId,
        sourceSha256: compiled.sourceSha256,
        compilerVersion: compiled.compilerVersion,
        outputFormat: compiled.outputFormat,
        outputFormatVersion: entry.storage === "artifact2" ? "2" : "1",
        transformations: [],
        compiledAt: PUBLIC_READ_WHEN,
        contentJson:
          entry.storage === "artifact2"
            ? compiled.contentJson
            : PUBLIC_LEGACY_JSON,
        contentSha256:
          entry.storage === "artifact2"
            ? compiled.contentSha256
            : hash(PUBLIC_LEGACY_JSON),
      });
    }
    await db
      .update(rituals)
      .set({
        currentRevisionId: revisionId,
        currentCompiledArtifactId:
          entry.storage === "archive1" ? null : publicReadId(1000 + index),
      })
      .where(eq(rituals.id, entry.id));
  }
});

async function addArchiveToV2() {
  await db.insert(legacyRitualCompiledArchives).values({
    ritualId: publicReadId(3),
    claimedRevisionId: publicReadId(2003),
    contentJson: PUBLIC_LEGACY_JSON,
    contentSha256: hash(PUBLIC_LEGACY_JSON),
    serializationVersion: "json-stringify-utf8-v1",
    importedAt: PUBLIC_READ_WHEN,
  });
}

describe("anonymous selected public rendered SQL", () => {
  it("runs the shared SQL/data-fake contract: public 1/archive/2, group/temple/deleted/missing denial", async () => {
    await assertPublicReadContract(reader, cases);
  });

  it("preserves exact pinned legacy DTOs and canonicalizes input without changing the old reader", async () => {
    for (const index of [1, 2]) {
      const id = publicReadId(index);
      const actual = await reader.getRendered(id.toUpperCase());
      expect(actual?.kind).toBe("v1");
      const { kind: _kind, ...untagged } = actual!;
      expect(untagged).toEqual(await legacyReader.getRendered(id));
    }
  });

  it("round-trips actual compiler bytes through PostgreSQL text and returns only the presentation DTO", async () => {
    const [stored] = await db
      .select({
        contentJson: ritualCompiledArtifacts.contentJson,
        contentSha256: ritualCompiledArtifacts.contentSha256,
        columnType: sql<string>`pg_typeof(${ritualCompiledArtifacts.contentJson})::text`,
      })
      .from(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.id, publicReadId(1003)));
    expect(stored).toEqual({
      contentJson: compiled.contentJson,
      contentSha256: compiled.contentSha256,
      columnType: "text",
    });
    const actual = await reader.getRendered(publicReadId(3));
    expect(actual?.kind).toBe("v2");
    expect(Object.keys(actual!).sort()).toEqual([
      "contentJson",
      "contentSha256",
      "generation",
      "kind",
      "ritual",
    ]);
    expect(Object.keys(actual!.ritual).sort()).toEqual([
      "canEdit",
      "createdAt",
      "id",
      "title",
      "updatedAt",
    ]);
    expect(JSON.stringify(actual)).not.toContain(publicReadId(2003));
    expect(JSON.stringify(actual)).not.toContain(publicReadId(1003));
  });

  it("uses exactly one read-only repeatable-read transaction", async () => {
    const transaction = vi.spyOn(db, "transaction");
    try {
      await reader.getRendered(publicReadId(3));
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(transaction.mock.calls[0][1]).toEqual({
        isolationLevel: "repeatable read",
        accessMode: "read only",
      });
    } finally {
      transaction.mockRestore();
    }
  });

  it("does not substitute an archive or another artifact for an unsupported selected version", async () => {
    await addArchiveToV2();
    const [selected] = await db
      .select()
      .from(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.id, publicReadId(1003)));
    await db.insert(ritualCompiledArtifacts).values({
      ...selected,
      id: publicReadId(3003),
      outputFormatVersion: "1",
      contentJson: PUBLIC_LEGACY_JSON,
      contentSha256: hash(PUBLIC_LEGACY_JSON),
    });
    await db
      .update(ritualCompiledArtifacts)
      .set({ outputFormatVersion: "3" })
      .where(eq(ritualCompiledArtifacts.id, publicReadId(1003)));
    expect(await reader.getRendered(publicReadId(3))).toBeNull();
  });

  it.each([
    '{"version":1,"version":2,"locale":"en","participantFallbacks":{},"children":[]}',
    PUBLIC_LEGACY_JSON,
  ])(
    "rejects original invalid 2 bytes with a correct stored digest, without archive fallback",
    async (contentJson) => {
      await addArchiveToV2();
      await db
        .update(ritualCompiledArtifacts)
        .set({ contentJson, contentSha256: hash(contentJson) })
        .where(eq(ritualCompiledArtifacts.id, publicReadId(1003)));
      expect(await reader.getRendered(publicReadId(3))).toBeNull();
    },
  );

  it("never interprets modern-looking version-1 content as participant output", async () => {
    await db
      .update(ritualCompiledArtifacts)
      .set({
        contentJson: compiled.contentJson,
        contentSha256: compiled.contentSha256,
      })
      .where(eq(ritualCompiledArtifacts.id, publicReadId(1001)));
    expect(await reader.getRendered(publicReadId(1))).toEqual({
      kind: "v1",
      ritual: cases[0].expected!.ritual,
      contentJson: compiled.contentJson,
      contentSha256: compiled.contentSha256,
    });
  });

  it("withholds a parent without a current revision and an unselected version-2 artifact", async () => {
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: null, currentRevisionId: null })
      .where(eq(rituals.id, publicReadId(3)));
    expect(await reader.getRendered(publicReadId(3))).toBeNull();
    await db
      .update(rituals)
      .set({ currentRevisionId: publicReadId(2003) })
      .where(eq(rituals.id, publicReadId(3)));
    expect(await reader.getRendered(publicReadId(3))).toBeNull();
  });

  it("database constraints reject mixed scope, stale or missing pointers and noncanonical hashes", async () => {
    // These are not insertable legacy states: retain the real schema checks rather than faking rows.
    await expect(
      db
        .update(rituals)
        .set({ groupId: PUBLIC_READ_GROUP })
        .where(eq(rituals.id, publicReadId(3))),
    ).rejects.toMatchObject({
      cause: { constraint: "rituals_exclusive_scope" },
    });
    for (const currentCompiledArtifactId of [
      publicReadId(1001),
      publicReadId(9999),
    ])
      await expect(
        db
          .update(rituals)
          .set({ currentCompiledArtifactId })
          .where(eq(rituals.id, publicReadId(3))),
      ).rejects.toMatchObject({
        cause: { constraint: "rituals_current_artifact_own_revision" },
      });
    await expect(
      db
        .update(ritualCompiledArtifacts)
        .set({ contentSha256: compiled.contentSha256.toUpperCase() })
        .where(eq(ritualCompiledArtifacts.id, publicReadId(1003))),
    ).rejects.toMatchObject({
      cause: { constraint: "ritual_compiled_artifact_hash_matches" },
    });
    await expect(
      db
        .update(legacyRitualCompiledArchives)
        .set({ contentSha256: hash(PUBLIC_LEGACY_JSON).toUpperCase() }),
    ).rejects.toMatchObject({
      cause: { constraint: "legacy_ritual_archive_hash_matches" },
    });
  });

  it("a selected artifact replacement remounts equal bytes, while repeat requests remain stable", async () => {
    const before = await reader.getRendered(publicReadId(3));
    expect(before?.kind).toBe("v2");
    const [selected] = await db
      .select()
      .from(ritualCompiledArtifacts)
      .where(eq(ritualCompiledArtifacts.id, publicReadId(1003)));
    await db
      .insert(ritualCompiledArtifacts)
      .values({ ...selected, id: publicReadId(3003) });
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: publicReadId(3003) })
      .where(eq(rituals.id, publicReadId(3)));
    const after = await reader.getRendered(publicReadId(3));
    expect(after?.kind).toBe("v2");
    expect(after?.contentJson).toBe(before?.contentJson);
    expect(after?.kind === "v2" && after.generation).not.toBe(
      before?.kind === "v2" && before.generation,
    );
    expect(await reader.getRendered(publicReadId(3))).toEqual(after);
  });

  it("keeps a fixed-profile legacy file adapter closed to selected format 2", async () => {
    expect((await reader.getRendered(publicReadId(3)))?.kind).toBe("v2");
    expect(await legacyReader.getRendered(publicReadId(3))).toBeNull();
    const locator = {
      ritualId: publicReadId(3),
      attachmentId: publicReadId(4001),
      fileId: publicReadId(4002),
    };
    const record = {
      id: locator.fileId,
      ritualId: locator.ritualId,
      attachmentId: locator.attachmentId,
    } as RitualFileRecord;
    expect(
      await createRitualFileAuthorizer({
        getSelectedForFileAccess: async (id) => {
          const selected = await legacyReader.getRendered(id);
          return selected
            ? {
                ritual: {
                  id: selected.ritual.id,
                  canEdit: selected.ritual.canEdit,
                },
                contentJson: selected.contentJson,
                outputFormatVersion: "1" as const,
              }
            : null;
        },
      })(record, locator),
    ).toBe(false);
  });
});

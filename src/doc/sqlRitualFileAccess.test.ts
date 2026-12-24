import { createHash } from "node:crypto";
import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  compileFileReadFixture,
  FILE_READ_LOCATORS,
  FILE_READ_URLS,
  fileReadId,
  FILE_READ_RITUAL as R,
} from "../../tests/fixtures/ritual-file-reading";
import { user } from "../db/schema/auth";
import {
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
import type { RitualFileRecord } from "../files/repository";
import { createRitualFileAuthorizer } from "../files/ritualFileAccess";
import {
  RITUAL_OUTPUT_FORMAT,
  RITUAL_OUTPUT_FORMAT_VERSION,
} from "./compileContract";
import { RITUAL_V2_LIMITS } from "./semanticV2";
import {
  createSqlRitualFileAccessReader,
  createSqlRitualReader,
} from "./sqlReads";
import { selectSqlRenderedRitual } from "./sqlRendered";
import * as selectedV2 from "./sqlRenderedV2";

vi.mock("server-only", () => ({}));
const schema = {
  user,
  userAccess,
  userGroups,
  userGroupGrants,
  temples,
  templeMemberships,
  rituals,
  ritualScopeKind,
  ritualRevisions,
  ritualCompiledArtifacts,
  legacyRitualCompiledArchives,
};
const harness = await createMemoryPgliteHarness({ schema });
const db = drizzle(harness.client, { schema });
afterAll(() => harness.client.close());
afterEach(() => vi.restoreAllMocks());
const OWNER = fileReadId(1),
  MEMBER = fileReadId(2),
  GROUP_ADMIN = fileReadId(3),
  TEMPLE_ADMIN = fileReadId(4),
  OTHER = fileReadId(5),
  GLOBAL = fileReadId(6),
  LOW = fileReadId(7),
  GROUP = fileReadId(8),
  TEMPLE = fileReadId(9),
  REVISION = fileReadId(20),
  OLD_REVISION = fileReadId(21),
  ARTIFACT = fileReadId(30),
  OLD_ARTIFACT = fileReadId(31);
const when = new Date("2026-11-01T00:00:00.000Z");
const { source, compiled } = compileFileReadFixture();
const hash = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const legacyJson = ` {"children":[{"type":"img","src":${JSON.stringify(FILE_READ_URLS[0])}}]}\n`;
const reader = (actor: string | null = null) =>
  createSqlRitualFileAccessReader(db, async () => actor);
const locator = FILE_READ_LOCATORS[0];
const record = {
  id: locator.fileId,
  ritualId: locator.ritualId,
  attachmentId: locator.attachmentId,
} as RitualFileRecord;

beforeEach(async () => {
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: null, currentRevisionId: null });
  await db.delete(ritualCompiledArtifacts);
  await db.delete(legacyRitualCompiledArchives);
  await db.delete(ritualRevisions);
  await db.delete(rituals);
  await db.delete(userGroupGrants);
  await db.delete(templeMemberships);
  await db.delete(temples);
  await db.delete(userGroups);
  await db.delete(userAccess);
  await db.delete(user);
  await db.insert(user).values(
    [OWNER, MEMBER, GROUP_ADMIN, TEMPLE_ADMIN, OTHER, GLOBAL, LOW].map(
      (id, i) => ({
        id,
        name: `Synthetic file member ${i}`,
        email: `file-member-${i}@example.invalid`,
      }),
    ),
  );
  await db.insert(userAccess).values({ userId: GLOBAL, admin: true });
  await db
    .insert(userGroups)
    .values({ id: GROUP, name: "Synthetic file group" });
  await db.insert(temples).values({
    id: TEMPLE,
    name: "Synthetic file temple",
    slug: "synthetic-file-temple",
  });
  await db.insert(userGroupGrants).values([
    { userId: MEMBER, groupId: GROUP, member: true },
    { userId: GROUP_ADMIN, groupId: GROUP, admin: true },
  ]);
  await db.insert(templeMemberships).values(
    [
      { userId: OWNER, grade: 0 },
      { userId: MEMBER, grade: 2 },
      { userId: TEMPLE_ADMIN, grade: 0, admin: true },
      { userId: LOW, grade: 0 },
    ].map((row, i) => ({
      ...row,
      id: fileReadId(300 + i),
      templeId: TEMPLE,
      addedAt: when,
    })),
  );
  await db.insert(rituals).values({
    id: R,
    title: "Synthetic selected file reading",
    creatorId: OWNER,
    scope: "public",
  });
  await db.insert(ritualRevisions).values(
    [REVISION, OLD_REVISION].map((id) => ({
      id,
      ritualId: R,
      authorId: OWNER,
      source,
      sourceSha256: compiled.sourceSha256,
      sourceFormat: compiled.sourceFormat,
      sourceFormatVersion: compiled.sourceFormatVersion,
      createdAt: when,
      updatedAt: when,
    })),
  );
  await db.insert(ritualCompiledArtifacts).values(
    [ARTIFACT, OLD_ARTIFACT].map((id, i) => ({
      id,
      revisionId: i === 0 ? REVISION : OLD_REVISION,
      sourceSha256: compiled.sourceSha256,
      compilerVersion: compiled.compilerVersion,
      outputFormat: "json-rich-text",
      outputFormatVersion: "2",
      transformations: [],
      compiledAt: when,
      contentJson: compiled.contentJson,
      contentSha256: compiled.contentSha256,
    })),
  );
  await db
    .update(rituals)
    .set({ currentRevisionId: REVISION, currentCompiledArtifactId: ARTIFACT })
    .where(eq(rituals.id, R));
});
async function archive() {
  await db.insert(legacyRitualCompiledArchives).values({
    ritualId: R,
    claimedRevisionId: REVISION,
    contentJson: legacyJson,
    contentSha256: hash(legacyJson),
    serializationVersion: "json-stringify-utf8-v1",
    importedAt: when,
  });
}
async function content(contentJson: string, outputFormatVersion = "2") {
  await db
    .update(ritualCompiledArtifacts)
    .set({ contentJson, contentSha256: hash(contentJson), outputFormatVersion })
    .where(eq(ritualCompiledArtifacts.id, ARTIFACT));
}
async function scope(kind: "public" | "group" | "temple") {
  await db
    .update(rituals)
    .set({
      scope: kind,
      groupId: kind === "group" ? GROUP : null,
      templeId: kind === "temple" ? TEMPLE : null,
      minGrade: kind === "temple" ? 2 : null,
    })
    .where(eq(rituals.id, R));
}

it("pins legacy selection to format 1 before a future writer contract changes", () => {
  expect(
    RITUAL_OUTPUT_FORMAT,
    "Legacy selector needs its own literal before any writer bump",
  ).toBe("json-rich-text");
  expect(
    RITUAL_OUTPUT_FORMAT_VERSION,
    "Legacy selector must remain fixed to 1",
  ).toBe("1");
});
it("returns only selected file fields, canonical identity and exact original bytes", async () => {
  const value = await reader().getSelectedForFileAccess(R.toUpperCase());
  expect(value).toEqual({
    ritual: { id: R, canEdit: false },
    contentJson: compiled.contentJson,
    outputFormatVersion: "2",
  });
  expect(Object.keys(value!).sort()).toEqual([
    "contentJson",
    "outputFormatVersion",
    "ritual",
  ]);
  expect(Object.keys(value!.ritual).sort()).toEqual(["canEdit", "id"]);
  await expect(
    createRitualFileAuthorizer(reader())(record, locator),
  ).resolves.toBe(true);
});
it.each(["artifact", "archive"] as const)(
  "preserves exact selected legacy %s bytes",
  async (kind) => {
    if (kind === "artifact") await content(legacyJson, "1");
    else {
      await archive();
      await db
        .update(rituals)
        .set({ currentCompiledArtifactId: null })
        .where(eq(rituals.id, R));
    }
    await expect(reader().getSelectedForFileAccess(R)).resolves.toEqual({
      ritual: { id: R, canEdit: false },
      contentJson: legacyJson,
      outputFormatVersion: "1",
    });
    await expect(
      createRitualFileAuthorizer(reader())(record, locator),
    ).resolves.toBe(true);
  },
);
it("keeps selected 2 authoritative over an archive claiming the current revision", async () => {
  await archive();
  expect(
    (await reader().getSelectedForFileAccess(R))?.outputFormatVersion,
  ).toBe("2");
  expect(
    await createSqlRitualReader(db, async () => null).getRendered(R),
  ).toBeNull();
});
it("withholds corrupt selected-2 grammar from readers and editors despite a tempting archive", async () => {
  await archive();
  await content('{"children":"not an array"}');
  for (const actor of [null, OWNER]) {
    await expect(reader(actor).getSelectedForFileAccess(R)).resolves.toBeNull();
    await expect(
      createRitualFileAuthorizer(reader(actor))(record, locator),
    ).resolves.toBe(false);
  }
});
it("withholds oversized stored output before editor preview", async () => {
  await content(
    compiled.contentJson + " ".repeat(RITUAL_V2_LIMITS.sourceBytes + 1),
  );
  for (const actor of [null, OWNER])
    await expect(reader(actor).getSelectedForFileAccess(R)).resolves.toBeNull();
});
it("checks the returned exact digest before a non-editor inventory can grant access", async () => {
  // The real DB forbids bad hashes. Fault only the selected-result boundary,
  // still executing its actual SQL; never disable schema constraints.
  await expect(
    db
      .update(ritualCompiledArtifacts)
      .set({ contentSha256: "0".repeat(64) })
      .where(eq(ritualCompiledArtifacts.id, ARTIFACT)),
  ).rejects.toMatchObject({
    cause: { constraint: "ritual_compiled_artifact_hash_matches" },
  });
  await expect(
    createRitualFileAuthorizer(reader())(record, locator),
  ).resolves.toBe(true);
  const original = selectedV2.selectSqlRenderedRitualV2;
  const selected = vi
    .spyOn(selectedV2, "selectSqlRenderedRitualV2")
    .mockImplementation(async (...args) => {
      const row = await original(...args);
      return row ? { ...row, contentSha256: "0".repeat(64) } : null;
    });
  await expect(reader().getSelectedForFileAccess(R)).resolves.toBeNull();
  await expect(
    createRitualFileAuthorizer(reader())(record, locator),
  ).resolves.toBe(false);
  expect(selected).toHaveBeenCalledTimes(2);
});
it.each(["1", "2"])(
  "SQL selectors reject another revision's artifact for version %s",
  async (version) => {
    await archive();
    await db
      .update(ritualCompiledArtifacts)
      .set({ outputFormatVersion: version })
      .where(eq(ritualCompiledArtifacts.id, OLD_ARTIFACT));
    // A stale persisted pointer is forbidden by the real FK. Exercise the SQL
    // selector's defensive binding with a mismatched parent value instead.
    await expect(
      db
        .update(rituals)
        .set({ currentCompiledArtifactId: OLD_ARTIFACT })
        .where(eq(rituals.id, R)),
    ).rejects.toMatchObject({
      cause: { constraint: "rituals_current_artifact_own_revision" },
    });
    const parent = {
      id: R,
      currentRevisionId: REVISION,
      currentCompiledArtifactId: OLD_ARTIFACT,
    };
    await expect(
      (version === "1"
        ? selectSqlRenderedRitual
        : selectedV2.selectSqlRenderedRitualV2)(db, parent),
    ).resolves.toBeNull();
  },
);
it("never consults an archive when the selected format is unsupported", async () => {
  await archive();
  await content(compiled.contentJson, "3");
  for (const actor of [null, OWNER])
    await expect(reader(actor).getSelectedForFileAccess(R)).resolves.toBeNull();
  await expect(
    createRitualFileAuthorizer(reader())(record, locator),
  ).resolves.toBe(false);
  // The archive is valid and accessible once it actually becomes authoritative.
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: null })
    .where(eq(rituals.id, R));
  expect(
    (await reader().getSelectedForFileAccess(R))?.outputFormatVersion,
  ).toBe("1");
  await expect(
    createRitualFileAuthorizer(reader())(record, locator),
  ).resolves.toBe(true);
});
it("withholds unknown output versions and shells, including from editors", async () => {
  await content(compiled.contentJson, "3");
  await expect(reader(OWNER).getSelectedForFileAccess(R)).resolves.toBeNull();
  await db
    .update(rituals)
    .set({ currentCompiledArtifactId: null })
    .where(eq(rituals.id, R));
  await expect(reader(OWNER).getSelectedForFileAccess(R)).resolves.toBeNull();
  await db
    .update(rituals)
    .set({ currentRevisionId: null })
    .where(eq(rituals.id, R));
  await expect(reader(OWNER).getSelectedForFileAccess(R)).resolves.toBeNull();
});
it.each([
  ["public", null, false],
  ["public", OWNER, true],
  ["public", OTHER, false],
  ["group", null, null],
  ["group", OWNER, true],
  ["group", MEMBER, false],
  ["group", GROUP_ADMIN, true],
  ["group", OTHER, null],
  ["group", GLOBAL, true],
  ["temple", null, null],
  ["temple", OWNER, true],
  ["temple", MEMBER, false],
  ["temple", TEMPLE_ADMIN, true],
  ["temple", LOW, null],
  ["temple", GLOBAL, true],
] as const)(
  "uses fresh %s policy for actor %s and canEdit %s",
  async (kind, actor, canEdit) => {
    await scope(kind);
    const value = await reader(actor).getSelectedForFileAccess(R);
    if (canEdit === null) expect(value).toBeNull();
    else expect(value?.ritual).toEqual({ id: R, canEdit });
  },
);
it("rechecks group revocation, temple grade and removed temple creator membership", async () => {
  await scope("group");
  const member = reader(MEMBER);
  expect(await member.getSelectedForFileAccess(R)).not.toBeNull();
  await db
    .delete(userGroupGrants)
    .where(
      and(
        eq(userGroupGrants.userId, MEMBER),
        eq(userGroupGrants.groupId, GROUP),
      ),
    );
  await expect(member.getSelectedForFileAccess(R)).resolves.toBeNull();
  await scope("temple");
  expect(await member.getSelectedForFileAccess(R)).not.toBeNull();
  await db
    .update(templeMemberships)
    .set({ grade: 0 })
    .where(eq(templeMemberships.userId, MEMBER));
  await expect(member.getSelectedForFileAccess(R)).resolves.toBeNull();
  expect(
    (await reader(OWNER).getSelectedForFileAccess(R))?.ritual.canEdit,
  ).toBe(true);
  await db.delete(templeMemberships).where(eq(templeMemberships.userId, OWNER));
  await expect(reader(OWNER).getSelectedForFileAccess(R)).resolves.toBeNull();
});
it("keeps real mixed-scope constraints and denies deleted parents to editors", async () => {
  await expect(
    db.update(rituals).set({ groupId: GROUP }).where(eq(rituals.id, R)),
  ).rejects.toMatchObject({
    cause: { constraint: "rituals_exclusive_scope" },
  });
  await db
    .update(rituals)
    .set({ deletedAt: when, deletedById: OWNER, purgeAfter: when })
    .where(eq(rituals.id, R));
  await expect(reader(OWNER).getSelectedForFileAccess(R)).resolves.toBeNull();
  await expect(reader().getSelectedForFileAccess(R)).resolves.toBeNull();
});
it("resolves the verified actor before one readonly snapshot and skips invalid IDs", async () => {
  const actor = vi.fn(async () => OWNER);
  const transaction = vi.spyOn(db, "transaction");
  const current = createSqlRitualFileAccessReader(db, actor);
  await expect(
    current.getSelectedForFileAccess("not-an-id"),
  ).resolves.toBeNull();
  expect(actor).not.toHaveBeenCalled();
  expect(transaction).not.toHaveBeenCalled();
  expect((await current.getSelectedForFileAccess(R))?.ritual.canEdit).toBe(
    true,
  );
  expect(actor).toHaveBeenCalledOnce();
  expect(actor.mock.invocationCallOrder[0]).toBeLessThan(
    transaction.mock.invocationCallOrder[0],
  );
  expect(transaction).toHaveBeenCalledOnce();
  expect(transaction.mock.calls[0][1]).toEqual({
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
});

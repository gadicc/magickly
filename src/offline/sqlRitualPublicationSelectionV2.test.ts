import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from "vitest";
import {
  BUNDLE_FIXTURE_POLICY,
  BUNDLE_FIXTURE_TIME,
  bundleSchema,
  clearRitualBundleFixture,
  type RitualBundleFixture,
  seedRitualBundleFixture,
} from "../../tests/ritualBundleFixtures";
import { templeMemberships } from "../db/schema/memberships";
import { ritualBundlePublicationIntents } from "../db/schema/ritualBundles";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  ritualRevisions,
  rituals,
} from "../db/schema/rituals";
import { getRitualAccess } from "../doc/access";
import { loadSqlRitualPrincipal, sqlRitualPolicy } from "../doc/sqlPolicy";
import { selectSqlRenderedRitualV2 } from "../doc/sqlRenderedV2";
import { readProfile2 } from "./fixtures/ritualReadV2";
import {
  bundleTextSha256 as hash,
  ritualBundleRequestHash,
} from "./ritualBundlePublication";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import { createSqlRitualPublicationBackfillReader } from "./sqlRitualPublicationBackfill";
import {
  createSqlRitualPublicationSelectionReader,
  createSqlRitualPublicationSelectionReaderV2,
  type RitualPublicationSelection,
  type RitualPublicationSelectionV2,
  type SqlRitualPublicationSelectionDatabase,
} from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));
const harness = await createMemoryPgliteHarness({ schema: bundleSchema });
const queries: string[] = [];
let onQuery: ((query: string) => void) | undefined;
const db = drizzle(harness.client, {
  schema: bundleSchema,
  logger: {
    logQuery(query) {
      queries.push(query);
      onQuery?.(query);
    },
  },
});
let fixture: RitualBundleFixture;
let actorId: string | null;
let contentJson: string;
const id = (n: number) =>
  `019af005-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
let serial: number;
const bodies = () =>
  queries.filter((q) => q.includes('from "ritual_compiled_artifacts"'));
beforeEach(async () => {
  vi.restoreAllMocks();
  onQuery = undefined;
  await clearRitualBundleFixture(db);
  serial = 0;
  fixture = await seedRitualBundleFixture(db, {
    images: false,
    generateId: () => id(++serial),
  });
  actorId = fixture.actors.creator;
  contentJson = JSON.stringify(readProfile2());
  await db
    .update(ritualCompiledArtifacts)
    .set({
      contentJson,
      contentSha256: hash(contentJson),
      outputFormatVersion: "2",
    })
    .where(eq(ritualCompiledArtifacts.id, fixture.artifact.id));
  queries.length = 0;
});
afterEach(() => {
  onQuery = undefined;
  fixture.dispose();
});
afterAll(() => harness.close());
const request = () => ({
  expectedActorId: actorId!,
  ritualId: fixture.parent.id,
  expectedRevisionId: fixture.parent.currentRevisionId!,
  expectedVersion: fixture.parent.version,
});
const reader = (
  database: SqlRitualPublicationSelectionDatabase = db,
  actor = async () => actorId,
) => createSqlRitualPublicationSelectionReaderV2(database, actor);
async function archive() {
  await db.insert(legacyRitualCompiledArchives).values({
    ritualId: fixture.parent.id,
    claimedRevisionId: fixture.revision.id,
    contentJson: fixture.contentJson,
    contentSha256: hash(fixture.contentJson),
    serializationVersion: "json-stringify-utf8-v1",
    importedAt: new Date(BUNDLE_FIXTURE_TIME),
  });
}

describe("profile2 full selected output SQL predicates", () => {
  it("loads only the selected artifact, ignoring a newer same-revision sibling", async () => {
    await db.insert(ritualCompiledArtifacts).values({
      ...fixture.artifact,
      id: id(100),
      outputFormatVersion: "2",
      contentJson: '{"children":[]}',
      contentSha256: hash('{"children":[]}'),
      compiledAt: new Date(BUNDLE_FIXTURE_TIME + 1000),
    });
    const selected = await selectSqlRenderedRitualV2(db, fixture.parent);
    expect(selected).toEqual({ contentJson, contentSha256: hash(contentJson) });
    expect(Object.isFrozen(selected)).toBe(true);
  });
  it("returns null when the supplied artifact belongs to a different revision", async () => {
    // A real parent cannot violate its composite FK. Test the helper's IDs directly.
    await db
      .insert(ritualRevisions)
      .values({ ...fixture.revision, id: id(101) });
    expect(
      await selectSqlRenderedRitualV2(db, {
        ...fixture.parent,
        currentRevisionId: id(101),
      }),
    ).toBeNull();
  });
  it.each([
    ["outputFormat", "other-format"],
    ["outputFormatVersion", "1"],
    ["outputFormatVersion", "3"],
  ] as const)("returns null for unsupported %s=%s", async (key, value) => {
    await db
      .update(ritualCompiledArtifacts)
      .set({ [key]: value })
      .where(eq(ritualCompiledArtifacts.id, fixture.artifact.id));
    expect(await selectSqlRenderedRitualV2(db, fixture.parent)).toBeNull();
  });
  it("returns null for missing IDs with no sibling substitution", async () => {
    expect(
      await selectSqlRenderedRitualV2(db, {
        ...fixture.parent,
        currentCompiledArtifactId: id(102),
      }),
    ).toBeNull();
  });
  it.each([
    '{"children":[{"type":"text","value":"e\u0301 é 🌍 שלום"}]}',
    ' \r\n\t{"children":[]} \r\n',
    '{"children":[{"type":"text","value":"embedded \uFEFF BOM"}]}',
    '{"children":[{"type":"text","value":"escape \\u0061 \\n \\\""}]}',
  ])("preserves stored content bytes and hash: %s", async (bytes) => {
    await db
      .update(ritualCompiledArtifacts)
      .set({ contentJson: bytes, contentSha256: hash(bytes) })
      .where(eq(ritualCompiledArtifacts.id, fixture.artifact.id));
    const selected = await selectSqlRenderedRitualV2(db, fixture.parent);
    if (bytes.includes("embedded")) expect(bytes).toContain("\uFEFF");
    if (bytes.includes("שלום")) {
      expect(bytes).toContain("e\u0301");
      expect(bytes).toContain("\u00E9");
    }
    expect(selected?.contentJson).toBe(bytes);
    expect(hash(selected!.contentJson)).toBe(selected?.contentSha256);
  });
});

describe("edit-authorized profile2 publication selection", () => {
  it("pins owned scalar DTO order, frozen-ness and proper descriptor2", async () => {
    // Positive control for the logger predicate used to assert no source reads.
    await db
      .select({ id: ritualRevisions.id })
      .from(ritualRevisions)
      .where(eq(ritualRevisions.id, fixture.revision.id));
    expect(queries.some((q) => q.includes('from "ritual_revisions"'))).toBe(
      true,
    );
    queries.length = 0;
    const transaction = vi.spyOn(db, "transaction");
    const selected = await reader()(request());
    expect(Object.isFrozen(selected)).toBe(true);
    expect(selected.descriptor).toEqual({
      descriptorSha256:
        "e66ca1b734657ff02c8642220b8b476d8a9a2db80688930252b6f31e0987e96c",
      contentSha256:
        "ea2074c71a6d5d9785bdb0871e99756cc6d2bf39f8830a96da4f2679b5f3c5ca",
      outputFormat: "json-rich-text",
      outputFormatVersion: "2",
    });
    expect(JSON.stringify(selected)).toBe(
      JSON.stringify({
        ritualId: fixture.parent.id,
        title: fixture.parent.title,
        contentJson,
        currentRevisionId: fixture.revision.id,
        currentCompiledArtifactId: fixture.artifact.id,
        version: fixture.parent.version,
        descriptor: createRitualRenderDescriptorV2(
          {
            ...fixture.parent,
            currentRevisionId: fixture.revision.id,
            currentCompiledArtifactId: fixture.artifact.id,
          },
          { contentSha256: hash(contentJson) },
        ),
      }),
    );
    expect(transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
    expect(bodies()).toHaveLength(1);
    expect(queries.some((q) => q.includes('from "ritual_revisions"'))).toBe(
      false,
    );
  });
  it("keeps the public selection types distinct", () => {
    expectTypeOf<
      Awaited<
        ReturnType<ReturnType<typeof createSqlRitualPublicationSelectionReader>>
      >
    >().toEqualTypeOf<RitualPublicationSelection>();
    expectTypeOf<
      Awaited<
        ReturnType<
          ReturnType<typeof createSqlRitualPublicationSelectionReaderV2>
        >
      >
    >().toEqualTypeOf<RitualPublicationSelectionV2>();
    const pin = (
      one: RitualPublicationSelection,
      two: RitualPublicationSelectionV2,
    ) => {
      // @ts-expect-error Profile1 descriptor and nullable artifact cannot enter profile2.
      const wrong2: RitualPublicationSelectionV2 = one;
      // @ts-expect-error Profile2 descriptor cannot enter the unchanged profile1 API.
      const wrong1: RitualPublicationSelection = two;
      return [wrong1, wrong2];
    };
    expect(pin).toBeTypeOf("function");
  });
  it.each(["null", "one"])(
    "refuses %s output despite an available archive1",
    async (kind) => {
      await archive();
      if (kind === "null")
        await db
          .update(rituals)
          .set({ currentCompiledArtifactId: null })
          .where(eq(rituals.id, fixture.parent.id));
      else
        await db
          .update(ritualCompiledArtifacts)
          .set({ outputFormatVersion: "1" })
          .where(eq(ritualCompiledArtifacts.id, fixture.artifact.id));
      if (kind === "null") {
        const legacy = await createSqlRitualPublicationSelectionReader(
          db,
          async () => actorId,
        )(request());
        expect(legacy.contentJson).toBe(fixture.contentJson);
        expect(
          queries.some((q) =>
            q.includes('from "legacy_ritual_compiled_archives"'),
          ),
        ).toBe(true);
      }
      queries.length = 0;
      await expect(reader()(request())).rejects.toMatchObject({
        code: "UNAVAILABLE",
      });
      expect(
        queries.some((q) =>
          q.includes('from "legacy_ritual_compiled_archives"'),
        ),
      ).toBe(false);
      expect(bodies()).toHaveLength(kind === "null" ? 0 : 1);
    },
  );
  it.each([null, "invalid", "absent"])(
    "requires persisted authentication for %s",
    async (who) => {
      actorId = who === "absent" ? id(999) : who;
      await expect(
        reader()({ ...request(), expectedActorId: fixture.actors.creator }),
      ).rejects.toMatchObject({
        code: who === "absent" ? "ACTOR_CHANGED" : "AUTH_REQUIRED",
      });
      expect(bodies()).toHaveLength(0);
    },
  );
  it("refuses a missing persisted principal after a matching verified session", async () => {
    actorId = id(999);
    await expect(reader()(request())).rejects.toMatchObject({
      code: "AUTH_REQUIRED",
    });
    expect(bodies()).toHaveLength(0);
  });
  it("requires EDIT even when the member can read", async () => {
    actorId = fixture.actors.gradeZero;
    const principal = await loadSqlRitualPrincipal(db, actorId);
    expect(
      getRitualAccess(sqlRitualPolicy(fixture.parent), principal!),
    ).toMatchObject({
      read: true,
      edit: false,
    });
    await expect(reader()(request())).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(bodies()).toHaveLength(0);
  });
  it("refuses revoked temple membership even for the creator", async () => {
    await db
      .delete(templeMemberships)
      .where(eq(templeMemberships.userId, actorId!));
    queries.length = 0;
    await expect(reader()(request())).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(bodies()).toHaveLength(0);
  });
  it.each(["revision", "version"])(
    "refuses stale %s before content selection",
    async (field) => {
      await expect(
        reader()({
          ...request(),
          ...(field === "revision"
            ? { expectedRevisionId: id(888) }
            : { expectedVersion: 0 }),
        }),
      ).rejects.toMatchObject({ code: "STALE" });
      expect(bodies()).toHaveLength(0);
    },
  );
  it("refuses deleted and missing parents before content selection", async () => {
    await db
      .update(rituals)
      .set({
        deletedAt: new Date(BUNDLE_FIXTURE_TIME),
        deletedById: actorId,
        purgeAfter: new Date(BUNDLE_FIXTURE_TIME + 30 * 86400000),
      })
      .where(eq(rituals.id, fixture.parent.id));
    queries.length = 0;
    for (const ritualId of [fixture.parent.id, id(777)])
      await expect(reader()({ ...request(), ritualId })).rejects.toMatchObject({
        code: "UNAVAILABLE",
      });
    expect(bodies()).toHaveLength(0);
  });
  it.each(["global", "templeAdmin"] as const)(
    "allows current %s editors",
    async (who) => {
      actorId = fixture.actors[who];
      expect(await reader()(request())).toMatchObject({ contentJson });
    },
  );
  it("refuses a parent shell with no current revision before selecting bytes", async () => {
    await db
      .update(rituals)
      .set({ currentRevisionId: null, currentCompiledArtifactId: null })
      .where(eq(rituals.id, fixture.parent.id));
    queries.length = 0;
    await expect(reader()(request())).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    expect(bodies()).toHaveLength(0);
  });
  it("clones request before the verified actor await", async () => {
    const input = request(),
      original = { ...input };
    const load = reader(db, async () => {
      input.ritualId = id(999);
      input.expectedVersion = 0;
      input.expectedActorId = id(998);
      return actorId;
    });
    expect(await load(input)).toMatchObject({
      ritualId: original.ritualId,
      version: original.expectedVersion,
    });
  });
  it("keeps transaction receiver and late-bound method lookup", async () => {
    const database: SqlRitualPublicationSelectionDatabase = {
      transaction(work, config) {
        expect(this).toBe(database);
        return db.transaction(work, config);
      },
    };
    const load = reader(database);
    const original = database.transaction;
    const late = vi.fn(function (
      this: SqlRitualPublicationSelectionDatabase,
      ...args: Parameters<typeof original>
    ) {
      expect(this).toBe(database);
      return original.apply(this, args);
    });
    database.transaction = late as typeof original;
    expect(await load(request())).toBeTruthy();
    expect(late).toHaveBeenCalledTimes(1);
  });
  it.each(["before", "actor", "principal", "selection"])(
    "checks abort at %s boundary",
    async (phase) => {
      const abort = new AbortController(),
        actor = vi.fn(async () => {
          if (phase === "actor") abort.abort();
          return actorId;
        });
      if (phase === "before") abort.abort();
      if (phase === "principal")
        onQuery = (q) => {
          if (q.includes('from "auth_user"')) abort.abort();
        };
      if (phase === "selection")
        onQuery = (q) => {
          if (q.includes('from "ritual_compiled_artifacts"')) abort.abort();
        };
      await expect(
        reader(db, actor)(request(), abort.signal),
      ).rejects.toMatchObject({ code: "UNAVAILABLE" });
      expect(actor).toHaveBeenCalledTimes(phase === "before" ? 0 : 1);
      if (phase !== "selection") expect(bodies()).toHaveLength(0);
    },
  );
  it.each([1, 2] as const)(
    "pins profile%s post-selection abort",
    async (profile) => {
      if (profile === 1)
        await db
          .update(ritualCompiledArtifacts)
          .set({
            contentJson: fixture.contentJson,
            contentSha256: hash(fixture.contentJson),
            outputFormatVersion: "1",
          })
          .where(eq(ritualCompiledArtifacts.id, fixture.artifact.id));
      const load =
        profile === 1
          ? createSqlRitualPublicationSelectionReader(db, async () => actorId)
          : reader();
      expect((await load(request())).contentJson).toBe(
        profile === 1 ? fixture.contentJson : contentJson,
      );
      queries.length = 0;
      const abort = new AbortController();
      onQuery = (q) => {
        if (q.includes('from "ritual_compiled_artifacts"')) abort.abort();
      };
      await expect(load(request(), abort.signal)).rejects.toMatchObject({
        code: "UNAVAILABLE",
      });
      expect(bodies()).toHaveLength(1);
    },
  );
  it.each([
    [1, "forbidden"],
    [1, "stale"],
    [1, "valid"],
    [2, "forbidden"],
    [2, "stale"],
    [2, "valid"],
  ] as const)(
    "preserves profile%s absence of post-parent abort check: %s",
    async (profile, mode) => {
      if (profile === 1)
        await db
          .update(ritualCompiledArtifacts)
          .set({
            contentJson: fixture.contentJson,
            contentSha256: hash(fixture.contentJson),
            outputFormatVersion: "1",
          })
          .where(eq(ritualCompiledArtifacts.id, fixture.artifact.id));
      queries.length = 0;
      const load =
        profile === 1
          ? createSqlRitualPublicationSelectionReader(db, async () => actorId)
          : reader();
      if (mode === "forbidden") actorId = fixture.actors.gradeZero;
      const abort = new AbortController();
      onQuery = (q) => {
        if (q.includes('from "rituals"')) abort.abort();
      };
      await expect(
        load(
          {
            ...request(),
            expectedVersion: mode === "valid" ? fixture.parent.version : 0,
          },
          abort.signal,
        ),
      ).rejects.toMatchObject({
        code:
          mode === "forbidden"
            ? "FORBIDDEN"
            : mode === "stale"
              ? "STALE"
              : "UNAVAILABLE",
      });
      expect(bodies()).toHaveLength(mode === "valid" ? 1 : 0);
    },
  );
  it("maps transaction faults to UNAVAILABLE while preserving session faults", async () => {
    const failure = new Error("Synthetic driver failure");
    await expect(
      reader({
        transaction: async () => {
          throw failure;
        },
      })(request()),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await expect(
      reader(db, async () => {
        throw failure;
      })(request()),
    ).rejects.toBe(failure);
  });
  it("rejects malformed request before session or SQL", async () => {
    const actor = vi.fn(async () => actorId);
    await expect(
      reader(db, actor)({ ...request(), expectedVersion: -0 }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(actor).not.toHaveBeenCalled();
    expect(queries).toHaveLength(0);
  });
});

/** Constraint-valid metadata stand-ins, not evidence of publisher2's output. */
async function pending(
  profile: 1 | 2,
  artifactId: string | null,
  sequence: number,
) {
  const selected = {
    ...fixture.parent,
    currentRevisionId: fixture.revision.id,
    currentCompiledArtifactId: artifactId,
  };
  const contentSha256 = hash(profile === 1 ? fixture.contentJson : contentJson);
  const descriptor =
    profile === 1
      ? createRitualRenderDescriptor(selected, { contentSha256 })
      : createRitualRenderDescriptorV2(
          { ...selected, currentCompiledArtifactId: artifactId! },
          { contentSha256 },
        );
  const operationId = id(400 + sequence),
    bundleId = id(600 + sequence);
  const manifestJson = JSON.stringify({
    version: profile,
    bundleId,
    ritualId: fixture.parent.id,
    descriptor,
  });
  const planJson = JSON.stringify({
    profile: "magickli-ritual-asset-plan-v5",
    inventoryProfile: "magickli-jrt-assets-v3",
    privateCatalogSha256: null,
    contentSha256,
    resolutionComplete: true,
    issues: [],
  });
  const intent = {
    operationId,
    bundleId,
    actorId: fixture.actors.global,
    ritualId: fixture.parent.id,
    currentRevisionId: fixture.revision.id,
    currentCompiledArtifactId: artifactId,
    parentVersion: fixture.parent.version,
    descriptorSha256: descriptor.descriptorSha256,
    contentSha256,
    publicationPolicyId: BUNDLE_FIXTURE_POLICY,
    manifestJson,
    manifestSha256: hash(manifestJson),
    planJson,
    planSha256: hash(planJson),
    requestHash: "",
    createdAt: new Date(BUNDLE_FIXTURE_TIME),
    expiresAt: new Date(BUNDLE_FIXTURE_TIME + 86400000),
    claimId: null,
    claimStartedAt: null,
    claimExpiresAt: null,
    completedAt: null,
  };
  intent.requestHash = ritualBundleRequestHash(intent);
  await db.insert(ritualBundlePublicationIntents).values(intent);
  return operationId;
}
function backfill() {
  return createSqlRitualPublicationBackfillReader(
    db,
    async () => fixture.actors.global,
    {
      publicationPolicyId: BUNDLE_FIXTURE_POLICY,
      now: () => BUNDLE_FIXTURE_TIME,
    },
  )({
    expectedActorId: fixture.actors.global,
    afterRitualId: null,
  });
}

describe("unchanged backfill profile-neighbor separation", () => {
  it("keeps each profile's LIMIT 2 slots across the current-artifact pointer flip", async () => {
    const artifact1 = id(100);
    await db
      .insert(ritualCompiledArtifacts)
      .values({ ...fixture.artifact, id: artifact1 });
    const two: string[] = [],
      one: string[] = [];
    for (const n of [1, 2, 3])
      two.push(await pending(2, fixture.artifact.id, n));
    for (const n of [11, 12, 13]) one.push(await pending(1, artifact1, n));
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: artifact1 })
      .where(eq(rituals.id, fixture.parent.id));
    const first = await backfill();
    expect(first).toEqual({
      exhausted: true,
      candidates: [
        {
          ritualId: fixture.parent.id,
          currentRevisionId: fixture.revision.id,
          currentCompiledArtifactId: artifact1,
          version: fixture.parent.version,
          pendingOperationIds: one.slice(0, 2),
        },
      ],
    });
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.candidates)).toBe(true);
    expect(Object.isFrozen(first.candidates[0].pendingOperationIds)).toBe(true);
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: fixture.artifact.id })
      .where(eq(rituals.id, fixture.parent.id));
    expect((await backfill()).candidates[0]).toEqual({
      ...first.candidates[0],
      currentCompiledArtifactId: fixture.artifact.id,
      pendingOperationIds: two.slice(0, 2),
    });
  });
  it("keeps artifact-bound V2 neighbors out of null-artifact archive slots", async () => {
    await archive();
    await pending(2, fixture.artifact.id, 1);
    await pending(2, fixture.artifact.id, 2);
    const archiveOperation = await pending(1, null, 11);
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: null })
      .where(eq(rituals.id, fixture.parent.id));
    expect((await backfill()).candidates[0]).toMatchObject({
      currentCompiledArtifactId: null,
      pendingOperationIds: [archiveOperation],
    });
  });
});

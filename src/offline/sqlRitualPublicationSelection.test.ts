import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  BUNDLE_FIXTURE_TIME,
  bundleSchema,
  clearRitualBundleFixture,
  type RitualBundleFixture,
  seedRitualBundleFixture,
} from "../../tests/ritualBundleFixtures";
import {
  legacyRitualCompiledArchives,
  ritualCompiledArtifacts,
  rituals,
} from "../db/schema/rituals";
import { createUuidV7 } from "../lib/ids";
import { readProfile2 } from "./fixtures/ritualReadV2";
import { bundleTextSha256 as hash } from "./ritualBundlePublication";
import { createSqlRitualPublicationSelectionReader } from "./sqlRitualPublicationSelection";

vi.mock("server-only", () => ({}));

const harness = await createMemoryPgliteHarness({ schema: bundleSchema });
const { db } = harness;
let fixture: RitualBundleFixture;
let actorId: string | null;

beforeEach(async () => {
  await clearRitualBundleFixture(db);
  let serial = 0;
  fixture = await seedRitualBundleFixture(db, {
    images: false,
    generateId: () =>
      `019af003-0000-7000-8000-${(++serial).toString(16).padStart(12, "0")}`,
  });
  actorId = fixture.actors.creator;
});
afterEach(() => fixture.dispose());
afterAll(() => harness.client.close());

const request = () => ({
  expectedActorId: actorId!,
  ritualId: fixture.parent.id,
  expectedRevisionId: fixture.parent.currentRevisionId!,
  expectedVersion: fixture.parent.version,
});
const reader = () =>
  createSqlRitualPublicationSelectionReader(db, async () => actorId);

describe("SQL ritual publication selection", () => {
  it("returns the exact selected rendering only to its current editor", async () => {
    await expect(reader()(request())).resolves.toMatchObject({
      ritualId: fixture.parent.id,
      title: fixture.prepared.manifest.title,
      contentJson: fixture.contentJson,
      currentRevisionId: fixture.parent.currentRevisionId,
      version: fixture.parent.version,
      descriptor: fixture.prepared.manifest.descriptor,
    });
    actorId = fixture.actors.outsider;
    await expect(
      reader()({ ...request(), expectedActorId: actorId }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("rechecks actor and current CAS state on every call", async () => {
    const load = reader();
    const original = request();
    await expect(load(original)).resolves.toBeTruthy();
    actorId = fixture.actors.global;
    await expect(load(original)).rejects.toMatchObject({
      code: "ACTOR_CHANGED",
    });
    actorId = fixture.actors.creator;
    await db
      .update(rituals)
      .set({ version: fixture.parent.version + 1 })
      .where(eq(rituals.id, fixture.parent.id));
    await expect(load(request())).rejects.toMatchObject({ code: "STALE" });
  });

  it("rejects malformed identities before session work", async () => {
    const actor = vi.fn(async () => actorId);
    const load = createSqlRitualPublicationSelectionReader(db, actor);
    await expect(
      load({ ...request(), ritualId: createUuidV7().toUpperCase() }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(actor).not.toHaveBeenCalled();
  });
});

describe("SQL ritual publication selection of a deleted ritual", () => {
  it("refuses it as for a missing ritual, even for a global admin", async () => {
    const removedAt = new Date(BUNDLE_FIXTURE_TIME);
    await db
      .update(rituals)
      .set({
        deletedAt: removedAt,
        deletedById: fixture.actors.creator,
        purgeAfter: new Date(removedAt.getTime() + 30 * 86_400_000),
      })
      .where(eq(rituals.id, fixture.parent.id));
    for (const actor of [fixture.actors.creator, fixture.actors.global]) {
      actorId = actor;
      const missing = await reader()({
        ...request(),
        ritualId: createUuidV7(),
      }).catch((error: unknown) => error);
      expect(missing).toMatchObject({ code: "UNAVAILABLE" });
      await expect(reader()(request())).rejects.toMatchObject({
        code: (missing as { code: string }).code,
      });
    }
  });
});

describe("literal V1 publication selection baseline", () => {
  it("pins the artifact response bytes and frozen DTO", async () => {
    const result = await reader()(request());
    expect(Object.isFrozen(result)).toBe(true);
    expect(JSON.stringify(result)).toBe(ARTIFACT_GOLDEN);
  });

  it("pins the archive response bytes and frozen DTO", async () => {
    await db.insert(legacyRitualCompiledArchives).values({
      ritualId: fixture.parent.id,
      claimedRevisionId: fixture.revision.id,
      contentJson: fixture.contentJson,
      contentSha256: hash(fixture.contentJson),
      serializationVersion: "json-stringify-utf8-v1",
      importedAt: new Date(BUNDLE_FIXTURE_TIME),
    });
    await db
      .update(rituals)
      .set({ currentCompiledArtifactId: null })
      .where(eq(rituals.id, fixture.parent.id));
    const result = await reader()(request());
    expect(Object.isFrozen(result)).toBe(true);
    expect(JSON.stringify(result)).toBe(ARCHIVE_GOLDEN);
  });

  it("refuses a selected actual profile2 artifact without using archive1", async () => {
    await db.insert(legacyRitualCompiledArchives).values({
      ritualId: fixture.parent.id,
      claimedRevisionId: fixture.revision.id,
      contentJson: fixture.contentJson,
      contentSha256: hash(fixture.contentJson),
      serializationVersion: "json-stringify-utf8-v1",
      importedAt: new Date(BUNDLE_FIXTURE_TIME),
    });
    const contentJson = JSON.stringify(readProfile2());
    await db
      .update(ritualCompiledArtifacts)
      .set({
        outputFormatVersion: "2",
        contentJson,
        contentSha256: hash(contentJson),
      })
      .where(eq(ritualCompiledArtifacts.id, fixture.artifact.id));
    await expect(reader()(request())).rejects.toMatchObject({
      name: "SqlRitualPublicationSelectionError",
      message: "UNAVAILABLE",
      code: "UNAVAILABLE",
    });
  });
});

const ARTIFACT_GOLDEN =
  '{"ritualId":"019af003-0000-7000-8000-00000000000e","title":"﻿ Synthetic é é 🌍\\r\\n","contentJson":"{\\n  \\"children\\": [\\n    {\\n      \\"type\\": \\"text\\",\\n      \\"value\\": \\"exact é é 🌍\\\\r\\\\n\\"\\n    }\\n  ]\\n}","currentRevisionId":"019af003-0000-7000-8000-00000000000f","currentCompiledArtifactId":"019af003-0000-7000-8000-000000000010","version":7,"descriptor":{"descriptorSha256":"c371195bb6935f4165c4f33b8035e4a2fb2498508bcf6510c165975def447057","contentSha256":"234d82249fdbcd0c552b7b597e02d5797ce47cdc7dbe0465bd32a455bbc8a380","outputFormat":"json-rich-text","outputFormatVersion":"1"}}';

const ARCHIVE_GOLDEN =
  '{"ritualId":"019af003-0000-7000-8000-00000000000e","title":"﻿ Synthetic é é 🌍\\r\\n","contentJson":"{\\n  \\"children\\": [\\n    {\\n      \\"type\\": \\"text\\",\\n      \\"value\\": \\"exact é é 🌍\\\\r\\\\n\\"\\n    }\\n  ]\\n}","currentRevisionId":"019af003-0000-7000-8000-00000000000f","currentCompiledArtifactId":null,"version":7,"descriptor":{"descriptorSha256":"0dbe3dbc2d7f0468c36eeaff0ceff4ef5bfc79c6f9cf0d293412bf6f36dffbb6","contentSha256":"234d82249fdbcd0c552b7b597e02d5797ce47cdc7dbe0465bd32a455bbc8a380","outputFormat":"json-rich-text","outputFormatVersion":"1"}}';

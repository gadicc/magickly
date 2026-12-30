import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { expect } from "vitest";
import * as schema from "../src/db/schema";
import { createEnglishParticipantSettings } from "../src/doc/ritualParticipants";
import { liveRitual } from "../src/doc/sqlPolicy";
import { createUuidV7 as id } from "../src/lib/ids";
import { createSqlCeremonyConsentService } from "../src/temples/ceremonyConsentSql";
import { createSqlCeremonyService } from "../src/temples/ceremonySql";
import { createSqlParticipantSettingsService } from "../src/temples/participantSettingsSql";

const hash = (source: string) =>
  createHash("sha256").update(source, "utf8").digest("hex");
/** Synthetic service fixture shared by current-pointer and scheduled-office SQL cases. */
function bytes() {
  return JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: {
      candidate: createEnglishParticipantSettings({
        title: "Frater",
        preset: "he",
      }),
      stolistes: createEnglishParticipantSettings({
        title: "Frater",
        preset: "he",
      }),
    },
    children: [
      {
        type: "person",
        referenceId: "Ceremony00000001",
        role: "candidate",
        form: "title",
      },
      {
        type: "person",
        referenceId: "Ceremony00000002",
        role: "stolistes",
        form: "subject",
      },
    ],
  });
}
function reverseBytes() {
  const value = JSON.parse(bytes());
  value.participantFallbacks = Object.fromEntries(
    Object.entries(value.participantFallbacks).reverse(),
  );
  value.children.reverse();
  return JSON.stringify(value);
}
/** Seed only synthetic accounts/template and expose the actual SQL service factories. */
export async function createCeremonyServiceSubject(
  db: PgliteDatabase<typeof schema>,
  reverseSource = false,
  sourceOverride?: string,
) {
  const admin = id(),
    member = id(),
    other = id(),
    outsider = id(),
    templeId = id(),
    membershipId = id(),
    otherMembership = id(),
    adminMembership = id(),
    ritualId = id();
  await db.insert(schema.user).values(
    [admin, member, other, outsider].map((userId) => ({
      id: userId,
      name: "Synthetic person",
      email: `${userId}@example.invalid`,
    })),
  );
  await db.insert(schema.temples).values({
    id: templeId,
    name: "Synthetic ceremony temple",
    slug: `ceremony-${templeId}`,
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
    {
      id: membershipId,
      userId: member,
      templeId,
      grade: 0,
      addedAt: new Date(),
    },
    {
      id: otherMembership,
      userId: other,
      templeId,
      grade: 0,
      addedAt: new Date(),
    },
  ]);
  const source = "Synthetic source.",
    content = sourceOverride ?? (reverseSource ? reverseBytes() : bytes()),
    revisionId = id(),
    artifactId = id();
  await db.insert(schema.rituals).values({
    id: ritualId,
    title: "Synthetic ceremony template",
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
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await db.insert(schema.ritualCompiledArtifacts).values({
    id: artifactId,
    revisionId,
    sourceSha256: hash(source),
    compilerVersion: "synthetic",
    outputFormat: "json-rich-text",
    outputFormatVersion: "2",
    transformations: [],
    compiledAt: new Date(),
    contentJson: content,
    contentSha256: hash(content),
  });
  await db
    .update(schema.rituals)
    .set({
      currentRevisionId: revisionId,
      currentCompiledArtifactId: artifactId,
    })
    .where(and(eq(schema.rituals.id, ritualId), liveRitual));
  const service = createSqlCeremonyService(db, async () => admin),
    copy = createSqlCeremonyConsentService(db, async () => member);
  const target = {
    version: 1,
    expectedActorId: member,
    templeId,
    membershipId,
  };
  const create = {
    version: 1,
    expectedActorId: admin,
    ceremonyId: id(),
    templeId,
    ritualId,
    expectedContentSha256: hash(content),
    performanceInstantMs: 0,
    timeZone: "UTC",
  };
  const grammar = createEnglishParticipantSettings({
    title: "Soror",
    preset: "she",
  });
  const { title: _title, ...pronouns } = grammar;
  async function preferences(
    actor = member,
    membership = membershipId,
    title: string | null = "Soror",
  ) {
    return createSqlParticipantSettingsService(db, async () => actor).save({
      version: 1,
      expectedActorId: actor,
      templeId,
      membershipId: membership,
      locale: "en",
      expectedRevision: 0,
      title,
      pronouns,
    });
  }
  async function enable(actor = member, membership = membershipId) {
    return createSqlCeremonyConsentService(db, async () => actor).set({
      version: 1,
      expectedActorId: actor,
      templeId,
      membershipId: membership,
      expectedRevision: 0,
      allowed: true,
      noticeVersion: 1,
    });
  }
  async function setup() {
    expect((await service.create(create)).ok).toBe(true);
    const saved = await service.saveDraft({
      version: 1,
      expectedActorId: admin,
      ceremonyId: create.ceremonyId,
      expectedHeadVersion: 1,
      expectedContentSha256: hash(content),
      performanceInstantMs: 0,
      timeZone: "UTC",
      bindings: [
        { role: "candidate", kind: "member", membershipId },
        { role: "stolistes", kind: "member", membershipId: otherMembership },
      ],

      label: null,
    });
    expect(saved.ok).toBe(true);
    return {
      version: 1,
      expectedActorId: admin,
      ceremonyId: create.ceremonyId,
      expectedHeadVersion: 2,
      expectedContentSha256: hash(content),
      operationId: id(),
    };
  }
  return {
    admin,
    member,
    other,
    outsider,
    templeId,
    membershipId,
    otherMembership,
    adminMembership,
    ritualId,
    content,
    artifactId,
    create,
    service,
    copy,
    target,
    preferences,
    enable,
    setup,
  };
}

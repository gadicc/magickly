// @vitest-environment node
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCeremonyServiceSubject } from "../../tests/ceremonyServiceFixtures";
import { createTempleCeremonyFixture } from "../../tests/templeCeremonyFixture";
import * as schema from "../db/schema";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { createUuidV7 as id } from "../lib/ids";
import type { PublishCeremony } from "./ceremonyCommands";
import {
  createCeremonyPayload,
  readCeremonyPayloadJson,
  serializeCeremonyPayload,
} from "./ceremonyPayload";
import type { OfficerOperation } from "./officerCommands";
import { createSqlOfficerWriter } from "./officerWrite";
import { createSqlParticipantSettingsService } from "./participantSettingsSql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));
let fixture: Awaited<ReturnType<typeof createTempleCeremonyFixture>>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const queries: string[] = [];
beforeAll(async () => {
  fixture = await createTempleCeremonyFixture();
  db = drizzle(fixture.client, {
    schema,
    logger: { logQuery: (q) => queries.push(q) },
  });
});
afterAll(async () => {
  await fixture?.close();
});
const seed = () => createCeremonyServiceSubject(db);
type Subject = Awaited<ReturnType<typeof seed>>;
const at = (iso: string) => Date.parse(iso);
function ok<T extends { ok: boolean }>(
  result: T,
): asserts result is T & { ok: true } {
  expect(result).toMatchObject({ ok: true });
}
async function forms(
  s: Subject,
  actor = s.member,
  membership = s.membershipId,
  preset: "he" | "she" | "they" = "she",
) {
  const { title, ...pronouns } = createEnglishParticipantSettings({
    title: preset === "she" ? "Soror" : "Frater",
    preset,
  });
  ok(
    await createSqlParticipantSettingsService(db, async () => actor).save({
      version: 1,
      expectedActorId: actor,
      templeId: s.templeId,
      membershipId: membership,
      locale: "en",
      expectedRevision: 0,
      title,
      pronouns,
    }),
  );
}
async function write(
  s: Subject,
  operations: readonly OfficerOperation[],
  revision = 0,
) {
  const result = await createSqlOfficerWriter(
    db,
    async () => s.admin,
  )({
    version: 1,
    operationId: id(),
    expectedActorId: s.admin,
    templeId: s.templeId,
    expectedRevision: revision,
    note: null,
    operations,
  });
  ok(result);
  return result;
}
async function install(s: Subject, office = "stolistes", future = false) {
  const first = id(),
    second = id(),
    firstAppointment = id(),
    secondAppointment = id();
  await write(s, [
    {
      kind: "addTerm",
      id: first,
      label: "Synthetic first term",
      timeZone: "UTC",
      startsAt: future
        ? "2030-01-01T00:00:00.000Z"
        : "2024-01-01T00:00:00.000Z",
      endsAt: future ? "2030-07-01T00:00:00.000Z" : "2024-07-01T00:00:00.000Z",
    },
    {
      kind: "appoint",
      id: firstAppointment,
      termId: first,
      membershipId: s.membershipId,
      office,
      startsAt: null,
      endsAt: null,
    },
    ...(!future
      ? [
          {
            kind: "addTerm" as const,
            id: second,
            label: "Synthetic second term",
            timeZone: "UTC",
            startsAt: "2024-07-01T00:00:00.000Z",
            endsAt: "2025-01-01T00:00:00.000Z",
          },
          {
            kind: "appoint" as const,
            id: secondAppointment,
            termId: second,
            membershipId: s.otherMembership,
            office,
            startsAt: null,
            endsAt: null,
          },
        ]
      : []),
  ]);
  return { first, second, firstAppointment, secondAppointment };
}
async function setup(
  s: Subject,
  instant = at("2024-03-01T00:00:00Z"),
  office = "stolistes",
): Promise<PublishCeremony> {
  ok(await s.service.create(s.create));
  ok(
    await s.service.saveDraft({
      version: 1,
      expectedActorId: s.admin,
      ceremonyId: s.create.ceremonyId,
      expectedHeadVersion: 1,
      expectedContentSha256: s.create.expectedContentSha256,
      performanceInstantMs: instant,
      timeZone: "UTC",
      bindings: [
        { role: "candidate", kind: "fallback" },
        { role: "stolistes", kind: "office", office },
      ],

      label: null,
    }),
  );
  return {
    version: 1,
    expectedActorId: s.admin,
    ceremonyId: s.create.ceremonyId,
    expectedHeadVersion: 2,
    expectedContentSha256: s.create.expectedContentSha256,
    operationId: id(),
  };
}
async function publish(s: Subject, command: PublishCeremony) {
  const result = await s.service.publish(command);
  ok(result);
  const read = await s.service.read({
    version: 1,
    expectedActorId: s.admin,
    pin: result.pin,
  });
  ok(read);
  const owned = readRitualParticipantBindingSchema(s.content)!;
  const payload = readCeremonyPayloadJson(read.source, owned, result.pin);
  expect(payload).not.toBeNull();
  if (!payload) throw new Error("Expected synthetic payload");
  return { result, payload };
}
async function lineage(s: Subject, revision = 1) {
  return db
    .select({
      role: schema.templeCeremonyLineage.role,
      membershipId: schema.templeCeremonyLineage.membershipId,
      settingsRevision: schema.templeCeremonyLineage.settingsRevision,
    })
    .from(schema.templeCeremonyLineage)
    .where(
      and(
        eq(schema.templeCeremonyLineage.ceremonyId, s.create.ceremonyId),
        eq(schema.templeCeremonyLineage.revision, revision),
      ),
    );
}
/** Corrupt only this owned fixture; restore both fact guards before production calls. */
async function corruptAppointment(work: () => Promise<unknown>) {
  await fixture.client.exec(
    "alter table public.temple_officer_appointments disable trigger temple_officer_appointments_guard; alter table public.temple_officer_appointments disable trigger temple_officer_appointments_audit",
  );
  try {
    await work();
  } finally {
    await fixture.client.exec(
      "alter table public.temple_officer_appointments enable trigger temple_officer_appointments_guard; alter table public.temple_officer_appointments enable trigger temple_officer_appointments_audit",
    );
  }
}
async function noPublication(s: Subject) {
  expect(
    await db
      .select()
      .from(schema.templeCeremonyRevisions)
      .where(
        eq(schema.templeCeremonyRevisions.ceremonyId, s.create.ceremonyId),
      ),
  ).toHaveLength(0);
  expect(
    (
      await db
        .select()
        .from(schema.templeCeremonies)
        .where(eq(schema.templeCeremonies.id, s.create.ceremonyId))
    )[0],
  ).toMatchObject({ headVersion: 2, latestRevision: 0 });
}
describe("scheduled offices through actual migrated ceremony SQL", () => {
  it.each([
    ["before", "2023-12-31T23:59:59.999Z", null],
    ["first start", "2024-01-01T00:00:00.000Z", "first"],
    ["last first millisecond", "2024-06-30T23:59:59.999Z", "first"],
    ["second start", "2024-07-01T00:00:00.000Z", "second"],
    ["after second end", "2025-01-01T00:00:00.000Z", null],
  ] as const)(
    "selects real term intervals at %s",
    async (_name, date, holder) => {
      const s = await seed();
      await forms(s);
      await forms(s, s.other, s.otherMembership, "he");
      await s.enable();
      await s.enable(s.other, s.otherMembership);
      await install(s);
      const command = await setup(s, at(date)),
        { payload } = await publish(s, command),
        binding = payload.roles[1].binding;
      if (holder === null) {
        expect(binding).toEqual({ kind: "fallback" });
        expect(await lineage(s)).toEqual([]);
      } else {
        const { title: _title, ...pronouns } = createEnglishParticipantSettings(
          {
            title: holder === "first" ? "Soror" : "Frater",
            preset: holder === "first" ? "she" : "he",
          },
        );
        expect(binding).toEqual({ kind: "value", pronouns });
        expect(await lineage(s)).toEqual([
          {
            role: "stolistes",
            membershipId:
              holder === "first" ? s.membershipId : s.otherMembership,
            settingsRevision: 1,
          },
        ]);
        expect(JSON.stringify(payload)).not.toContain(s.membershipId);
        expect(JSON.stringify(payload)).not.toContain("office");
      }
    },
  );
  it("stores office intent without resolving history and confirms jsonb round-trips", async () => {
    const s = await seed(),
      command = await setup(s);
    queries.length = 0;
    const head = await s.service.head({
      version: 1,
      expectedActorId: s.admin,
      ceremonyId: s.create.ceremonyId,
      afterRevision: 0,
    });
    ok(head);
    expect(head.snapshot.draft.bindings).toEqual([
      { role: "candidate", kind: "fallback" },
      { role: "stolistes", kind: "office", office: "stolistes" },
    ]);
    const saved = await s.service.saveDraft({
      ...command,
      operationId: undefined,
    });
    expect(saved).toEqual({ ok: false, code: "INVALID_REQUEST" });
    ok(
      await s.service.saveDraft({
        version: 1,
        expectedActorId: s.admin,
        ceremonyId: s.create.ceremonyId,
        expectedHeadVersion: 2,
        expectedContentSha256: s.create.expectedContentSha256,
        performanceInstantMs: at("2024-03-01T00:00:00Z"),
        timeZone: "UTC",
        bindings: [
          { office: "stolistes", role: "stolistes", kind: "office" },
          { role: "candidate", kind: "fallback" },
        ],

        label: null,
      }),
    );
    expect(
      queries.some(
        (q) =>
          q.includes('from "temple_officer_terms"') ||
          q.includes('from "temple_officer_appointments"'),
      ),
    ).toBe(false);
    expect(
      (
        await db
          .select()
          .from(schema.templeCeremonies)
          .where(eq(schema.templeCeremonies.id, s.create.ceremonyId))
      )[0].headVersion,
    ).toBe(2);
  });
  it.each([
    "vacant",
    "unshared",
    "opted-out",
    "no-settings",
    "both-null",
  ] as const)("uses a document fallback for %s", async (kind) => {
    const s = await seed();
    if (kind !== "vacant") await install(s);
    if (kind !== "no-settings" && kind !== "both-null") await forms(s);
    if (kind !== "unshared") await s.enable();
    if (kind === "opted-out")
      ok(
        await s.copy.set({
          version: 1,
          expectedActorId: s.member,
          templeId: s.templeId,
          membershipId: s.membershipId,
          expectedRevision: 1,
          allowed: false,
          noticeVersion: null,
        }),
      );
    if (kind === "both-null")
      ok(
        await createSqlParticipantSettingsService(
          db,
          async () => s.member,
        ).save({
          version: 1,
          expectedActorId: s.member,
          templeId: s.templeId,
          membershipId: s.membershipId,
          locale: "en",
          expectedRevision: 0,
          title: null,
          pronouns: null,
        }),
      );
    const { payload } = await publish(
      s,
      await setup(
        s,
        undefined,
        kind === "vacant" ? "unfilledCustomOffice" : "stolistes",
      ),
    );
    expect(payload.roles[1].binding).toEqual({ kind: "fallback" });
    expect(await lineage(s)).toEqual([]);
  });
  it("refuses corrupt permitted settings without partial publication", async () => {
    const s = await seed();
    await forms(s);
    await s.enable();
    await install(s);
    const command = await setup(s);
    // This satisfies SQL shape constraints but is not a valid visible title.
    await db
      .update(schema.templeParticipantSettings)
      .set({ title: " " })
      .where(eq(schema.templeParticipantSettings.membershipId, s.membershipId));
    expect(await s.service.publish(command)).toEqual({
      ok: false,
      code: "INVALID_CONTENT",
    });
    await noPublication(s);
  });
  it("resolves a canonical custom office before or after its first appointment", async () => {
    const s = await seed();
    await forms(s);
    await s.enable();
    await install(s, "marshal");
    const { payload } = await publish(s, await setup(s, undefined, "marshal"));
    expect(payload.roles[1].binding).toMatchObject({
      kind: "value",
      pronouns: { subject: "she" },
    });
  });
  it("uses a prospective appointment and excludes its audited cancellation", async () => {
    const s = await seed();
    await forms(s);
    await s.enable();
    const history = await install(s, "stolistes", true);
    const first = await publish(s, await setup(s, at("2030-03-01T00:00:00Z")));
    expect(first.payload.roles[1].binding).toMatchObject({ kind: "value" });
    await write(
      s,
      [{ kind: "withdrawAppointment", id: history.firstAppointment }],
      1,
    );
    const second = await publish(s, {
      version: 1,
      expectedActorId: s.admin,
      ceremonyId: s.create.ceremonyId,
      expectedHeadVersion: 3,
      expectedContentSha256: s.create.expectedContentSha256,
      operationId: id(),
    });
    expect(second.payload.roles[1].binding).toEqual({ kind: "fallback" });
  });
  it("a legitimate departed historic holder falls back and never relinks a rejoin by userId", async () => {
    const s = await seed();
    await forms(s);
    await s.enable();
    await install(s);
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    const rejoined = id();
    await db.insert(schema.templeMemberships).values({
      id: rejoined,
      userId: s.member,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    await forms(s, s.member, rejoined, "they");
    await s.enable(s.member, rejoined);
    const { payload } = await publish(s, await setup(s));
    expect(payload.roles[1].binding).toEqual({ kind: "fallback" });
    expect(await lineage(s)).toEqual([]);
  });
  it("office and explicit-member selection give equal roles/lineage, with independent real nonces", async () => {
    const s = await seed();
    await forms(s);
    await s.enable();
    await install(s);
    const command = await setup(s),
      one = await publish(s, command);
    ok(
      await s.service.saveDraft({
        version: 1,
        expectedActorId: s.admin,
        ceremonyId: s.create.ceremonyId,
        expectedHeadVersion: 3,
        expectedContentSha256: s.create.expectedContentSha256,
        performanceInstantMs: one.payload.performanceInstantMs,
        timeZone: "UTC",
        bindings: [
          { role: "candidate", kind: "fallback" },
          { role: "stolistes", kind: "member", membershipId: s.membershipId },
        ],

        label: null,
      }),
    );
    const two = await publish(s, {
      ...command,
      expectedHeadVersion: 4,
      operationId: id(),
    });
    expect(two.payload.roles).toEqual(one.payload.roles);
    expect(await lineage(s, 2)).toEqual(await lineage(s, 1));
    expect(two.payload.nonce).not.toBe(one.payload.nonce);
    const owned = readRitualParticipantBindingSchema(s.content)!;
    const controlled = (roles: typeof one.payload.roles) =>
      serializeCeremonyPayload(
        createCeremonyPayload(
          { ...one.payload, roles, nonce: "0".repeat(64) },
          owned,
        )!,
      );
    expect(controlled(one.payload.roles)).toBe(controlled(two.payload.roles));
  });
  it.each(["matching", "user-mismatch", "temple-mismatch"] as const)(
    "refuses a closed period with a present %s grant",
    async (kind) => {
      const s = await seed();
      await forms(s);
      await s.enable();
      await install(s);
      const command = await setup(s);
      await db
        .update(schema.templeMembershipPeriods)
        .set({ leftAt: new Date() })
        .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
      if (kind !== "matching") {
        await fixture.client.exec(
          "alter table public.temple_memberships disable trigger temple_membership_period_capture",
        );
        try {
          if (kind === "user-mismatch") {
            const other = id();
            await db.insert(schema.user).values({
              id: other,
              name: "Synthetic changed grant",
              email: `${other}@example.invalid`,
            });
            await db
              .update(schema.templeMemberships)
              .set({ userId: other })
              .where(eq(schema.templeMemberships.id, s.membershipId));
          } else {
            const other = id();
            await db.insert(schema.temples).values({
              id: other,
              name: "Synthetic other temple",
              slug: `other-${other}`,
            });
            await db
              .update(schema.templeMemberships)
              .set({ templeId: other })
              .where(eq(schema.templeMemberships.id, s.membershipId));
          }
        } finally {
          await fixture.client.exec(
            "alter table public.temple_memberships enable trigger temple_membership_period_capture",
          );
        }
      }
      expect(await s.service.publish(command)).toEqual({
        ok: false,
        code: "INVALID_CONTENT",
      });
      await noPublication(s);
    },
  );
  it("refuses an open period whose grant is missing instead of treating it as a departure", async () => {
    const s = await seed();
    await forms(s);
    await s.enable();
    await install(s);
    const command = await setup(s);
    await fixture.client.exec(
      "alter table public.temple_memberships disable trigger temple_membership_period_capture",
    );
    try {
      await db
        .delete(schema.templeMemberships)
        .where(eq(schema.templeMemberships.id, s.membershipId));
    } finally {
      await fixture.client.exec(
        "alter table public.temple_memberships enable trigger temple_membership_period_capture",
      );
    }
    expect(
      (
        await db
          .select()
          .from(schema.templeMembershipPeriods)
          .where(
            eq(schema.templeMembershipPeriods.membershipId, s.membershipId),
          )
      )[0].leftAt,
    ).toBeNull();
    expect(await s.service.publish(command)).toEqual({
      ok: false,
      code: "INVALID_CONTENT",
    });
    await noPublication(s);
  });
  it.each(["voidTerm", "voidAppointment"] as const)(
    "excludes an audited %s without changing an old publication",
    async (kind) => {
      const s = await seed();
      await forms(s);
      await s.enable();
      const history = await install(s),
        command = await setup(s);
      const original = await publish(s, command);
      await write(
        s,
        [
          {
            kind,
            id: kind === "voidTerm" ? history.first : history.firstAppointment,
            reason: "Synthetic correction",
          },
        ],
        1,
      );
      const current = await publish(s, {
        ...command,
        expectedHeadVersion: 3,
        operationId: id(),
      });
      expect(current.payload.roles[1].binding).toEqual({ kind: "fallback" });
      const replay = await publish(s, command);
      expect(replay.result.replayed).toBe(true);
      expect(replay.payload).toEqual(original.payload);
    },
  );
  it("copies a new enrollment only when it serves that date, with its own consent", async () => {
    const s = await seed();
    await forms(s);
    await s.enable();
    await install(s);
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    const rejoined = id(),
      term = id();
    await db.insert(schema.templeMemberships).values({
      id: rejoined,
      userId: s.member,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    await forms(s, s.member, rejoined, "they");
    // Old A's retained consent is true; B is a distinct enrollment, initially off.
    await write(
      s,
      [
        {
          kind: "addTerm",
          id: term,
          label: "Synthetic rejoin term",
          timeZone: "UTC",
          startsAt: "2030-01-01T00:00:00.000Z",
          endsAt: "2030-07-01T00:00:00.000Z",
        },
        {
          kind: "appoint",
          id: id(),
          termId: term,
          membershipId: rejoined,
          office: "stolistes",
          startsAt: null,
          endsAt: null,
        },
      ],
      1,
    );
    const command = await setup(s, at("2030-03-01T00:00:00Z"));
    expect((await publish(s, command)).payload.roles[1].binding).toEqual({
      kind: "fallback",
    });
    await s.enable(s.member, rejoined);
    const copied = await publish(s, {
      ...command,
      expectedHeadVersion: 3,
      operationId: id(),
    });
    expect(copied.payload.roles[1].binding).toMatchObject({
      kind: "value",
      pronouns: { subject: "they" },
    });
    expect(await lineage(s, 2)).toEqual([
      { role: "stolistes", membershipId: rejoined, settingsRevision: 1 },
    ]);
  });
  it.each(["unbounded", "overlong", "after-departure"] as const)(
    "refuses a contradictory closed service range: %s",
    async (kind) => {
      const s = await seed(),
        term = id(),
        appointment = id();
      await forms(s);
      await s.enable();
      await write(s, [
        {
          kind: "addTerm",
          id: term,
          label: "Synthetic open term",
          timeZone: "UTC",
          startsAt: "2024-01-01T00:00:00.000Z",
          endsAt: null,
        },
        {
          kind: "appoint",
          id: appointment,
          termId: term,
          membershipId: s.membershipId,
          office: "stolistes",
          startsAt: null,
          endsAt: null,
        },
      ]);
      const command = await setup(
        s,
        at(
          kind === "after-departure"
            ? "2030-03-01T00:00:00Z"
            : "2024-03-01T00:00:00Z",
        ),
      );
      await db
        .delete(schema.templeMemberships)
        .where(eq(schema.templeMemberships.id, s.membershipId));
      await corruptAppointment(() =>
        db
          .update(schema.templeOfficerAppointments)
          .set({
            endsAt:
              kind === "unbounded" ? null : new Date("2031-01-01T00:00:00Z"),
          })
          .where(eq(schema.templeOfficerAppointments.id, appointment)),
      );
      expect(await s.service.publish(command)).toEqual({
        ok: false,
        code: "INVALID_CONTENT",
      });
      await noPublication(s);
    },
  );
  it("all-fallback publication skips unrelated overlapping history while office selection refuses it", async () => {
    const s = await seed(),
      history = await install(s);
    const [appointment] = await db
      .select()
      .from(schema.templeOfficerAppointments)
      .where(eq(schema.templeOfficerAppointments.id, history.firstAppointment));
    await corruptAppointment(() =>
      db
        .insert(schema.templeOfficerAppointments)
        .values({ ...appointment, id: id() }),
    );
    const command = await setup(s);
    expect(await s.service.publish(command)).toEqual({
      ok: false,
      code: "INVALID_CONTENT",
    });
    await noPublication(s);
    ok(
      await s.service.saveDraft({
        version: 1,
        expectedActorId: s.admin,
        ceremonyId: s.create.ceremonyId,
        expectedHeadVersion: 2,
        expectedContentSha256: s.create.expectedContentSha256,
        performanceInstantMs: at("2024-03-01T00:00:00Z"),
        timeZone: "UTC",
        bindings: [
          { role: "candidate", kind: "fallback" },
          { role: "stolistes", kind: "fallback" },
        ],

        label: null,
      }),
    );
    queries.length = 0;
    const fallback = await publish(s, { ...command, expectedHeadVersion: 3 });
    expect(
      fallback.payload.roles.every((row) => row.binding.kind === "fallback"),
    ).toBe(true);
    expect(
      queries.some(
        (q) =>
          q.includes('from "temple_officer_terms"') ||
          q.includes('from "temple_officer_appointments"'),
      ),
    ).toBe(false);
  });
});

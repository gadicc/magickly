// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { exerciseCeremonyEnteredChecks } from "../../tests/ceremonyEnteredConstraintFixture";
import { createCeremonyServiceSubject } from "../../tests/ceremonyServiceFixtures";
import { createTempleCeremonyFixture } from "../../tests/templeCeremonyFixture";
import * as schema from "../db/schema";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { createUuidV7 as id } from "../lib/ids";
import type { CeremonyDraftBinding } from "./ceremonyCommands";
import {
  CEREMONY_MAX_REVISION,
  type CeremonyEnteredForms,
} from "./ceremonyEnteredForms";
import { readCeremonyPayloadJson } from "./ceremonyPayload";
import { createSqlCeremonyService } from "./ceremonySql";
import type { OfficerSqlDatabase } from "./officerRead";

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
  const recorded = await fixture.client.query<{ hash: string }>(
    "select hash from drizzle.__drizzle_migrations order by created_at desc limit 3",
  );
  expect(recorded.rows[0].hash).toBe(
    createHash("sha256")
      .update(readFileSync("drizzle/0044_temple_time_zone.sql"))
      .digest("hex"),
  );
  expect(recorded.rows[1].hash).toBe(
    createHash("sha256")
      .update(readFileSync("drizzle/0043_temple_ceremony_admin.sql"))
      .digest("hex"),
  );
  expect(recorded.rows[2].hash).toBe(
    createHash("sha256")
      .update(readFileSync("drizzle/0042_temple_ceremony_entered_forms.sql"))
      .digest("hex"),
  );
});
afterAll(async () => {
  await fixture?.close();
});
const seed = (content?: string) =>
  createCeremonyServiceSubject(db, false, content);
type Subject = Awaited<ReturnType<typeof seed>>;
function ok<T extends { ok: boolean }>(
  result: T,
): asserts result is T & { ok: true } {
  expect(result).toMatchObject({ ok: true });
}
const form = (
  title = "Soror Synthetic",
  preset: "he" | "she" | "they" = "she",
) => {
  const { title: chosen, ...pronouns } = createEnglishParticipantSettings({
    title,
    preset,
  });
  return { title: chosen, pronouns };
};
async function setup(
  s: Subject,
  forms: CeremonyEnteredForms,
  bindings: readonly CeremonyDraftBinding[],
) {
  ok(await s.service.create(s.create));
  const save = {
    version: 1,
    expectedActorId: s.admin,
    ceremonyId: s.create.ceremonyId,
    expectedHeadVersion: 1,
    expectedContentSha256: s.create.expectedContentSha256,
    performanceInstantMs: 0,
    timeZone: "UTC",
    bindings,
    enteredForms: forms,

    label: null,
  };
  ok(await s.service.saveDraft(save));
  return save;
}
const command = (s: Subject, head = 2, operationId = id()) => ({
  version: 1,
  expectedActorId: s.admin,
  ceremonyId: s.create.ceremonyId,
  expectedHeadVersion: head,
  expectedContentSha256: s.create.expectedContentSha256,
  operationId,
});
const scope = (s: Subject) => ({
  version: 1,
  expectedActorId: s.admin,
  ceremonyId: s.create.ceremonyId,
});
const redact = (s: Subject, entryId: string) =>
  s.service.redactEnteredParticipant({ ...scope(s), entryId });
async function publish(s: Subject, head = 2, operationId = id()) {
  const request = command(s, head, operationId),
    result = await s.service.publish(request);
  ok(result);
  const read = await s.service.read({
    version: 1,
    expectedActorId: s.admin,
    pin: result.pin,
  });
  ok(read);
  const payload = readCeremonyPayloadJson(
    read.source,
    readRitualParticipantBindingSchema(s.content)!,
    result.pin,
  );
  expect(payload).not.toBeNull();
  return { request, result, source: read.source, payload: payload! };
}
async function enteredLineage(s: Subject) {
  return db
    .select({
      revision: schema.templeCeremonyEnteredLineage.revision,
      role: schema.templeCeremonyEnteredLineage.role,
      entryId: schema.templeCeremonyEnteredLineage.entryId,
    })
    .from(schema.templeCeremonyEnteredLineage)
    .where(
      eq(schema.templeCeremonyEnteredLineage.ceremonyId, s.create.ceremonyId),
    );
}
function noFormsQuery() {
  expect(
    queries.filter(
      (q) => /^select\b/i.test(q) && q.includes('"entered_forms"'),
    ),
  ).toEqual([]);
  expect(queries.filter((q) => /returning.*"entered_forms"/is.test(q))).toEqual(
    [],
  );
}
function errorFact(error: unknown): {
  code?: string;
  message?: string;
  constraint?: string;
  column?: string;
} {
  for (let i = 0; i < 5 && error && typeof error === "object"; i++) {
    const row = error as {
      code?: string;
      message?: string;
      constraint?: string;
      constraint_name?: string;
      column?: string;
      column_name?: string;
      cause?: unknown;
    };
    if (row.code)
      return {
        code: row.code,
        message: row.message,
        ...((row.constraint ?? row.constraint_name)
          ? { constraint: row.constraint ?? row.constraint_name }
          : {}),
        ...((row.column ?? row.column_name)
          ? { column: row.column ?? row.column_name }
          : {}),
      };
    error = row.cause;
  }
  return {};
}
function titleTemplate(roles: readonly string[]) {
  const fallback = createEnglishParticipantSettings({
    title: "Frater",
    preset: "he",
  });
  return JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: Object.fromEntries(
      roles.map((role) => [role, fallback]),
    ),
    children: roles.map((role, i) => ({
      type: "person",
      referenceId: `EntryRef${String(i).padStart(8, "0")}`,
      role,
      form: "title",
    })),
  });
}
async function versionFixture(s: Subject, version: number) {
  await fixture.client.exec(
    "alter table public.temple_ceremonies disable trigger temple_ceremony_head_guard",
  );
  try {
    await db
      .update(schema.templeCeremonies)
      .set({ headVersion: version })
      .where(eq(schema.templeCeremonies.id, s.create.ceremonyId));
  } finally {
    await fixture.client.exec(
      "alter table public.temple_ceremonies enable trigger temple_ceremony_head_guard",
    );
  }
}
describe("actual entered participant forms and linked privacy SQL", () => {
  it("keeps metadata/read/replay forms-free while exposing a separately authorized full draft", async () => {
    const s = await seed(),
      entry = id(),
      forms = { [entry]: form() };
    queries.length = 0;
    ok(await s.service.create(s.create));
    noFormsQuery();
    const save = {
      version: 1,
      expectedActorId: s.admin,
      ceremonyId: s.create.ceremonyId,
      expectedHeadVersion: 1,
      expectedContentSha256: s.create.expectedContentSha256,
      performanceInstantMs: 0,
      timeZone: "UTC",
      bindings: [
        { role: "candidate", kind: "entered", entryId: entry },
        { role: "stolistes", kind: "entered", entryId: entry },
      ],
      enteredForms: forms,

      label: null,
    };
    ok(await s.service.saveDraft(save));
    queries.length = 0;
    const metadata = await s.service.head({ ...scope(s), afterRevision: 0 });
    ok(metadata);
    expect(JSON.stringify(metadata)).not.toContain("Soror Synthetic");
    noFormsQuery();
    const full = await s.service.draft(scope(s));
    ok(full);
    expect(full.enteredForms).toEqual(forms);
    expect(
      await createSqlCeremonyService(db, async () => s.member).draft({
        ...scope(s),
        expectedActorId: s.member,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    const pub = await publish(s);
    expect(pub.payload.roles[0].binding).toEqual({
      kind: "value",
      title: "Soror Synthetic",
    });
    expect(pub.payload.roles[1].binding).toEqual({
      kind: "value",
      pronouns: form().pronouns,
    });
    expect(pub.source).not.toContain(entry);
    expect(await enteredLineage(s)).toHaveLength(2);
    queries.length = 0;
    ok(await s.service.publish(pub.request));
    ok(await s.service.create(s.create));
    ok(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.result.pin,
      }),
    );
    ok(
      await s.service.withdraw({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.result.pin,
        payloadSha256: pub.result.payloadSha256,
      }),
    );
    noFormsQuery();
    expect(await enteredLineage(s)).toEqual([]);
  });
  it("redacts every linked revision and current role, and defeats a pending stale save", async () => {
    const s = await seed(),
      entry = id(),
      bindings = [
        { role: "candidate", kind: "entered" as const, entryId: entry },
        { role: "stolistes", kind: "entered" as const, entryId: entry },
      ];
    const save = await setup(s, { [entry]: form() }, bindings),
      first = await publish(s),
      second = await publish(s, 3);
    queries.length = 0;
    expect(await redact(s, entry)).toEqual({
      ok: true,
      ceremonyId: s.create.ceremonyId,
      entryId: entry,
      headVersion: 5,
      draftChanged: true,
      retiredRevisions: 2,
    });
    noFormsQuery();
    expect(
      await s.service.saveDraft({ ...save, expectedHeadVersion: 4 }),
    ).toEqual({ ok: false, code: "REVISION_CHANGED" });
    expect(await enteredLineage(s)).toEqual([]);
    const full = await s.service.draft(scope(s));
    ok(full);
    expect(full.enteredForms).toEqual({});
    expect(full.snapshot.draft.bindings).toEqual([
      { role: "candidate", kind: "fallback" },
      { role: "stolistes", kind: "fallback" },
    ]);
    for (const pub of [first, second]) {
      const replay = await s.service.publish(pub.request);
      ok(replay);
      expect(replay.withdrawn).toBe(true);
      expect(
        await s.service.read({
          version: 1,
          expectedActorId: s.admin,
          pin: pub.result.pin,
        }),
      ).toMatchObject({ ok: true, source: null });
    }
    expect(await redact(s, entry)).toMatchObject({
      ok: true,
      headVersion: 5,
      draftChanged: false,
      retiredRevisions: 0,
    });
  });
  it("uses fallback without lineage for null or unneeded entered components", async () => {
    for (const partial of [false, true]) {
      const s = await seed(),
        a = id(),
        b = id();
      await setup(
        s,
        {
          [a]: { title: null, pronouns: partial ? form().pronouns : null },
          [b]: { title: partial ? "Soror" : null, pronouns: null },
        },
        [
          { role: "candidate", kind: "entered", entryId: a },
          { role: "stolistes", kind: "entered", entryId: b },
        ],
      );
      const pub = await publish(s);
      expect(
        pub.payload.roles.every((row) => row.binding.kind === "fallback"),
      ).toBe(true);
      expect(await enteredLineage(s)).toEqual([]);
    }
  });
  it("retains discovery after unbinding and erases history at MAX without a head row update", async () => {
    const s = await seed(),
      entry = id();
    const save = await setup(s, { [entry]: form() }, [
      { role: "candidate", kind: "entered", entryId: entry },
      { role: "stolistes", kind: "fallback" },
    ]);
    await publish(s);
    ok(
      await s.service.saveDraft({
        ...save,
        expectedHeadVersion: 3,
        bindings: [
          { role: "candidate", kind: "fallback" },
          { role: "stolistes", kind: "fallback" },
        ],
        enteredForms: {},
      }),
    );
    const head = await s.service.head({ ...scope(s), afterRevision: 0 });
    ok(head);
    expect(head.revisions[0].enteredCopies).toEqual([
      { entryId: entry, rolePreview: "candidate", roleTruncated: false },
    ]);
    await versionFixture(s, CEREMONY_MAX_REVISION);
    expect(await redact(s, entry)).toMatchObject({
      ok: true,
      headVersion: CEREMONY_MAX_REVISION,
      draftChanged: false,
      retiredRevisions: 1,
    });
  });
  it("retains privacy authority after losing current ritual access without selecting forms", async () => {
    const s = await seed(),
      entry = id();
    await setup(s, { [entry]: form() }, [
      { role: "candidate", kind: "entered", entryId: entry },
      { role: "stolistes", kind: "fallback" },
    ]);
    await publish(s);
    const temple = id();
    await db.insert(schema.temples).values({
      id: temple,
      name: "Synthetic new scope",
      slug: `scope-${temple}`,
    });
    await db
      .update(schema.rituals)
      .set({ templeId: temple, creatorId: s.other })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(await s.service.draft(scope(s))).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    queries.length = 0;
    ok(await s.service.head({ ...scope(s), afterRevision: 0 }));
    ok(await redact(s, entry));
    noFormsQuery();
    expect(await enteredLineage(s)).toEqual([]);
  });
  it("retires mixed member/entered values together on member opt-out", async () => {
    const s = await seed(),
      entry = id();
    ok(await s.preferences());
    await s.enable();
    await setup(s, { [entry]: form() }, [
      { role: "candidate", kind: "entered", entryId: entry },
      { role: "stolistes", kind: "member", membershipId: s.membershipId },
    ]);
    const pub = await publish(s);
    expect(await enteredLineage(s)).toHaveLength(1);
    ok(
      await s.copy.set({
        ...s.target,
        expectedRevision: 1,
        allowed: false,
        noticeVersion: null,
      }),
    );
    expect(await enteredLineage(s)).toEqual([]);
    expect(
      await db
        .select()
        .from(schema.templeCeremonyLineage)
        .where(
          eq(schema.templeCeremonyLineage.ceremonyId, s.create.ceremonyId),
        ),
    ).toEqual([]);
    expect(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.result.pin,
      }),
    ).toMatchObject({ ok: true, source: null });
  });
  it.each([null, 3, "text", [], [{}]])(
    "refuses a non-object stored map with a CHECK error: %s",
    async (value) => {
      const s = await seed();
      ok(await s.service.create(s.create));
      await expect(
        fixture.client.query(
          "update public.temple_ceremonies set head_version=head_version+1,entered_forms=$1::jsonb where id=$2",
          [JSON.stringify(value), s.create.ceremonyId],
        ),
      ).rejects.toMatchObject({
        code: "23514",
        constraint: "temple_ceremonies_entered_correspondence",
      });
    },
  );
  it("directly exercises the database reserve, correspondence and map-count CHECKs", async () => {
    const s = await seed();
    ok(await s.service.create(s.create));
    expect(
      await exerciseCeremonyEnteredChecks(
        async (text, params = []) =>
          (await fixture.client.query<Record<string, unknown>>(text, params))
            .rows,
        s.create.ceremonyId,
        Array.from({ length: 65 }, () => id()),
      ),
    ).toEqual({
      refusals: 8,
      acceptedBoundaryStates: 4,
      overlappingConstraintRestored: true,
    });
  });
  it("saves all64 maximal forms through the service within PostgreSQL's jsonb text byte bound", async () => {
    const roles = Array.from({ length: 64 }, (_, i) => `maxRole${i}`),
      entries = Array.from({ length: 64 }, () => id()),
      s = await seed(titleTemplate(roles)),
      max = "界".repeat(256),
      value = {
        title: max,
        pronouns: {
          subject: max,
          object: max,
          possessiveDeterminer: max,
          possessivePronoun: max,
          reflexive: max,
          verbAgreement: "plural-verb" as const,
        },
      };
    await setup(
      s,
      Object.fromEntries(entries.map((entry) => [entry, value])),
      roles.map((role, i) => ({ role, kind: "entered", entryId: entries[i] })),
    );
    const rows = await fixture.client.query<{ bytes: number; count: number }>(
      "select octet_length(entered_forms::text) as bytes,jsonb_array_length(jsonb_path_query_array(entered_forms,'$.*')) as count from public.temple_ceremonies where id=$1",
      [s.create.ceremonyId],
    );
    expect(rows.rows[0].count).toBe(64);
    expect(rows.rows[0].bytes).toBeGreaterThan(250000);
    expect(rows.rows[0].bytes).toBeLessThan(1048576);
    const full = await s.service.draft(scope(s));
    ok(full);
    expect(
      Object.values(full.enteredForms).every(
        (forms) => forms.title === max && forms.pronouns?.subject === max,
      ),
    ).toBe(true);
  });
  it("redacts known entered pointers without interpreting unknown draft kinds", async () => {
    const s = await seed(),
      entry = id(),
      unknown = {
        role: "stolistes",
        kind: "future",
        opaque: "Synthetic opaque field",
      };
    await setup(s, { [entry]: form() }, [
      { role: "candidate", kind: "entered", entryId: entry },
      { role: "stolistes", kind: "fallback" },
    ]);
    const pub = await publish(s);
    await db
      .update(schema.templeCeremonies)
      .set({
        headVersion: 4,
        bindings: [
          { role: "candidate", kind: "entered", entryId: entry },
          unknown,
        ],
      })
      .where(eq(schema.templeCeremonies.id, s.create.ceremonyId));
    expect(await s.service.head({ ...scope(s), afterRevision: 0 })).toEqual({
      ok: false,
      code: "INVALID_CONTENT",
    });
    queries.length = 0;
    expect(await redact(s, entry)).toMatchObject({
      ok: true,
      headVersion: 5,
      draftChanged: true,
      retiredRevisions: 1,
    });
    noFormsQuery();
    const [stored] = await db
      .select({
        bindings: schema.templeCeremonies.bindings,
        forms: schema.templeCeremonies.enteredForms,
      })
      .from(schema.templeCeremonies)
      .where(eq(schema.templeCeremonies.id, s.create.ceremonyId));
    expect(stored).toEqual({
      bindings: [{ role: "candidate", kind: "fallback" }, unknown],
      forms: {},
    });
    expect(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.result.pin,
      }),
    ).toMatchObject({ ok: true, source: null });
  });
  it("scopes erasure to one ceremony even if another reuses the same opaque entry ID", async () => {
    const entry = id(),
      a = await seed(),
      b = await seed();
    for (const s of [a, b])
      await setup(s, { [entry]: form() }, [
        { role: "candidate", kind: "entered", entryId: entry },
        { role: "stolistes", kind: "fallback" },
      ]);
    await publish(a);
    const retained = await publish(b);
    ok(await redact(a, entry));
    expect(await enteredLineage(a)).toEqual([]);
    expect(await enteredLineage(b)).toHaveLength(1);
    expect(
      await b.service.read({
        version: 1,
        expectedActorId: b.admin,
        pin: retained.result.pin,
      }),
    ).toMatchObject({ ok: true, source: retained.source });
  });
  it("reserves enough capacity to redact all64 stored entries individually", async () => {
    const roles = Array.from({ length: 64 }, (_, i) => `slot${i}`),
      fallback = createEnglishParticipantSettings({
        title: "Frater",
        preset: "he",
      });
    const content = JSON.stringify({
      version: 2,
      locale: "en",
      participantFallbacks: Object.fromEntries(
        roles.map((role) => [role, fallback]),
      ),
      children: roles.map((role, i) => ({
        type: "person",
        referenceId: `EntryRef${String(i).padStart(8, "0")}`,
        role,
        form: "title",
      })),
    });
    const s = await seed(content),
      entries = roles.map(() => id()),
      forms = Object.fromEntries(entries.map((entry) => [entry, form()]));
    const bindings = roles.map((role, i) => ({
      role,
      kind: "entered" as const,
      entryId: entries[i],
    }));
    const save = await setup(s, forms, bindings);
    await publish(s);
    await versionFixture(s, CEREMONY_MAX_REVISION - 64);
    expect(
      await s.service.publish(command(s, CEREMONY_MAX_REVISION - 64)),
    ).toEqual({ ok: false, code: "REVISION_EXHAUSTED" });
    expect(
      await s.service.saveDraft({
        ...save,
        expectedHeadVersion: CEREMONY_MAX_REVISION - 64,
        enteredForms: { ...forms, [entries[0]]: form("Changed synthetic") },
      }),
    ).toEqual({ ok: false, code: "REVISION_EXHAUSTED" });
    for (let i = 0; i < 64; i++)
      expect(await redact(s, entries[i])).toMatchObject({
        ok: true,
        headVersion: CEREMONY_MAX_REVISION - 63 + i,
        draftChanged: true,
        retiredRevisions: i === 0 ? 1 : 0,
      });
    const full = await s.service.draft(scope(s));
    ok(full);
    expect(full.snapshot.headVersion).toBe(CEREMONY_MAX_REVISION);
    expect(full.enteredForms).toEqual({});
    expect(
      full.snapshot.draft.bindings.every(
        (binding) => binding.kind === "fallback",
      ),
    ).toBe(true);
  });
  it.each([
    { memberFirst: true, long: false },
    { memberFirst: false, long: false },
    { memberFirst: true, long: true },
    { memberFirst: false, long: true },
  ])(
    "enforces exclusive value sources in both original-transaction insertion orders: $memberFirst, long: $long",
    async ({ memberFirst, long }) => {
      const role = long ? "custom" + "x".repeat(16384) : "candidate";
      const s = await seed(long ? titleTemplate([role]) : undefined),
        entry = id();
      ok(await s.preferences());
      await s.enable();
      await setup(s, memberFirst ? {} : { [entry]: form() }, [
        {
          role,
          ...(memberFirst
            ? { kind: "member" as const, membershipId: s.membershipId }
            : { kind: "entered" as const, entryId: entry }),
        },
        ...(!long ? [{ role: "stolistes", kind: "fallback" as const }] : []),
      ]);
      let observedSourceRows = 0,
        fact: { code?: string; message?: string } = {};
      const injected: OfficerSqlDatabase = {
        transaction: (work, config) =>
          db.transaction(async (tx) => {
            const value = await work(tx);
            const existing = memberFirst
              ? await tx
                  .select()
                  .from(schema.templeCeremonyLineage)
                  .where(
                    eq(
                      schema.templeCeremonyLineage.ceremonyId,
                      s.create.ceremonyId,
                    ),
                  )
              : await tx
                  .select()
                  .from(schema.templeCeremonyEnteredLineage)
                  .where(
                    eq(
                      schema.templeCeremonyEnteredLineage.ceremonyId,
                      s.create.ceremonyId,
                    ),
                  );
            observedSourceRows = existing.length;
            try {
              if (memberFirst)
                await tx.insert(schema.templeCeremonyEnteredLineage).values({
                  ceremonyId: s.create.ceremonyId,
                  revision: 1,
                  role,
                  entryId: entry,
                });
              else
                await tx.insert(schema.templeCeremonyLineage).values({
                  ceremonyId: s.create.ceremonyId,
                  revision: 1,
                  role,
                  membershipId: s.membershipId,
                  settingsRevision: 1,
                });
            } catch (error) {
              fact = errorFact(error);
              throw error;
            }
            return value;
          }, config),
      };
      expect(
        await createSqlCeremonyService(injected, async () => s.admin).publish(
          command(s),
        ),
      ).toEqual({ ok: false, code: "UNAVAILABLE" });
      expect(observedSourceRows).toBe(1);
      expect(fact).toEqual({
        code: "MH001",
        message: "Ceremony role has one value source",
      });
      const head = await s.service.head({ ...scope(s), afterRevision: 0 });
      ok(head);
      expect(head.revisions).toEqual([]);
      expect(head.snapshot).toMatchObject({
        headVersion: 2,
        latestRevision: 0,
      });
      expect(await enteredLineage(s)).toEqual([]);
      expect(
        await db
          .select()
          .from(schema.templeCeremonyPayloads)
          .where(
            eq(schema.templeCeremonyPayloads.ceremonyId, s.create.ceremonyId),
          ),
      ).toEqual([]);
    },
  );
  it("guards entered lineage birth, immutability and deletion, then clears it on raw source retirement", async () => {
    const s = await seed(),
      entry = id();
    await setup(s, { [entry]: form() }, [
      { role: "candidate", kind: "entered", entryId: entry },
      { role: "stolistes", kind: "fallback" },
    ]);
    await publish(s);
    await expect(
      fixture.client.query(
        "update public.temple_ceremony_entered_lineage set entry_id=$1 where ceremony_id=$2",
        [id(), s.create.ceremonyId],
      ),
    ).rejects.toMatchObject({ code: "MH001" });
    await expect(
      fixture.client.query(
        "delete from public.temple_ceremony_entered_lineage where ceremony_id=$1",
        [s.create.ceremonyId],
      ),
    ).rejects.toMatchObject({ code: "MH001" });
    await expect(
      fixture.client.exec("truncate public.temple_ceremony_entered_lineage"),
    ).rejects.toMatchObject({ code: "MH001" });
    await expect(
      fixture.client.query(
        "insert into public.temple_ceremony_entered_lineage(ceremony_id,revision,role,entry_id) values($1,1,'stolistes',$2)",
        [s.create.ceremonyId, entry],
      ),
    ).rejects.toMatchObject({ code: "MH001" });
    await fixture.client.query(
      "update public.temple_ceremony_payloads set source=null where ceremony_id=$1",
      [s.create.ceremonyId],
    );
    expect(await enteredLineage(s)).toEqual([]);
    await expect(
      fixture.client.query(
        "insert into public.temple_ceremony_entered_lineage(ceremony_id,revision,role,entry_id) values($1,1,'candidate',$2)",
        [s.create.ceremonyId, entry],
      ),
    ).rejects.toMatchObject({ code: "MH001" });
  });
  it("bounds historical role previews without changing exact draft role identities", async () => {
    const role = "custom" + "x".repeat(200),
      entry = id(),
      s = await seed(titleTemplate([role]));
    await setup(s, { [entry]: form() }, [
      { role, kind: "entered", entryId: entry },
    ]);
    await publish(s);
    const head = await s.service.head({ ...scope(s), afterRevision: 0 });
    ok(head);
    expect(head.snapshot.draft.bindings[0].role).toBe(role);
    expect(head.revisions[0].enteredCopies).toEqual([
      { entryId: entry, rolePreview: role.slice(0, 128), roleTruncated: true },
    ]);
    expect(JSON.stringify(head.revisions)).not.toContain(role);
    ok(await redact(s, entry));
  });
  it("publishes a very long valid frozen role without adding a per-role identifier limit", async () => {
    const role = "r" + "x".repeat((4 * 1024 * 1024 - 4096) / 2),
      content = titleTemplate([role]);
    expect(readRitualParticipantBindingSchema(content)).not.toBeNull();
    const s = await seed(content),
      entry = id();
    await setup(s, { [entry]: form() }, [
      { role, kind: "entered", entryId: entry },
    ]);
    let fact: { code?: string; message?: string } = {};
    const observed: OfficerSqlDatabase = {
      transaction: (work, config) =>
        db.transaction(async (tx) => {
          try {
            return await work(tx);
          } catch (error) {
            fact = errorFact(error);
            throw error;
          }
        }, config),
    };
    const result = await createSqlCeremonyService(
      observed,
      async () => s.admin,
    ).publish(command(s));
    expect(result.ok, JSON.stringify(fact)).toBe(true);
    ok(result);
    const [stored] = await db
      .select({
        role: schema.templeCeremonyEnteredLineage.role,
        key: schema.templeCeremonyEnteredLineage.roleKey,
      })
      .from(schema.templeCeremonyEnteredLineage)
      .where(
        eq(schema.templeCeremonyEnteredLineage.ceremonyId, s.create.ceremonyId),
      );
    expect(stored.role === role).toBe(true);
    expect(stored.key).toBe(
      createHash("sha256").update(role, "utf8").digest("hex"),
    );
    const read = await s.service.read({
      version: 1,
      expectedActorId: s.admin,
      pin: result.pin,
    });
    ok(read);
    expect(JSON.parse(read.source!).roles[0].role === role).toBe(true);
    ok(await redact(s, entry));
    expect(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: result.pin,
      }),
    ).toMatchObject({ ok: true, source: null });
    expect(await enteredLineage(s)).toEqual([]);
  });
  it("uses short named stored-generated keys and the same role grammar on both tables", async () => {
    const rows = await fixture.client.query<{
      relname: string;
      attgenerated: string;
      attnotnull: boolean;
      expression: string;
      conname: string;
      key_columns: string[];
      role_check: string;
      deterministic: boolean;
    }>(`
      select c.relname,a.attgenerated,a.attnotnull,pg_get_expr(d.adbin,d.adrelid) as expression,p.conname,
        array(select x.attname::text from unnest(p.conkey) with ordinality as k(attnum,n)
          join pg_attribute x on x.attrelid=c.oid and x.attnum=k.attnum order by k.n) as key_columns,
        pg_get_constraintdef(r.oid) as role_check,co.collisdeterministic as deterministic
      from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
      join pg_attribute a on a.attrelid=c.oid and a.attname='role_key'
      join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
      join pg_constraint p on p.conrelid=c.oid and p.contype='p'
      join pg_constraint r on r.conrelid=c.oid and r.conname=c.relname||'_role'
      join pg_collation co on co.oid=a.attcollation
      where ns.nspname='public' and c.relname in ('temple_ceremony_lineage','temple_ceremony_entered_lineage') order by c.relname`);
    expect(rows.rows).toHaveLength(2);
    for (const row of rows.rows) {
      expect(row.attgenerated).toBe("s");
      expect(row.attnotnull).toBe(true);
      expect(row.deterministic).toBe(true);
      expect(row.key_columns).toEqual(["ceremony_id", "revision", "role_key"]);
      expect(row.conname).toBe(row.relname + "_role_key_pk");
      expect(row.conname.length).toBeLessThan(64);
      expect(row.expression).toContain("^[A-Za-z][A-Za-z0-9]*$");
      expect(row.role_check).toContain("^[A-Za-z][A-Za-z0-9]*$");
    }
    const funcs = await fixture.client.query<{
      proname: string;
      provolatile: string;
    }>(
      "select proname,provolatile from pg_proc where pronamespace='pg_catalog'::regnamespace and proname in ('byteain','textout','sha256','encode','textregexeq')",
    );
    expect(new Set(funcs.rows.map((row) => row.proname)).size).toBe(5);
    expect(funcs.rows.every((row) => row.provolatile === "i")).toBe(true);
  });
  it("publishes and retires a very long member-copy role with its exact UTF8-derived key", async () => {
    const role = "r" + "x".repeat((4 * 1024 * 1024 - 4096) / 2),
      s = await seed(titleTemplate([role]));
    ok(await s.preferences());
    await s.enable();
    await setup(s, {}, [
      { role, kind: "member", membershipId: s.membershipId },
    ]);
    const pub = await publish(s);
    const [stored] = await db
      .select({
        role: schema.templeCeremonyLineage.role,
        key: schema.templeCeremonyLineage.roleKey,
      })
      .from(schema.templeCeremonyLineage)
      .where(eq(schema.templeCeremonyLineage.ceremonyId, s.create.ceremonyId));
    expect(stored.role === role).toBe(true);
    expect(stored.key).toBe(
      createHash("sha256").update(role, "utf8").digest("hex"),
    );
    ok(
      await s.copy.set({
        ...s.target,
        expectedRevision: 1,
        allowed: false,
        noticeVersion: null,
      }),
    );
    expect(
      await s.service.read({
        version: 1,
        expectedActorId: s.admin,
        pin: pub.result.pin,
      }),
    ).toMatchObject({ ok: true, source: null });
  });
  it.each(["entered", "member"] as const)(
    "keeps less-compressible role identifiers intact for %s",
    async (kind) => {
      const alphabet =
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      let state = 37129,
        role = "r";
      for (let i = 0; i < 16384; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        role += alphabet[(state >>> 16) % alphabet.length];
      }
      const s = await seed(titleTemplate([role])),
        entry = id();
      if (kind === "member") {
        ok(await s.preferences());
        await s.enable();
      }
      await setup(s, kind === "entered" ? { [entry]: form() } : {}, [
        {
          role,
          ...(kind === "entered"
            ? { kind, entryId: entry }
            : { kind, membershipId: s.membershipId }),
        },
      ]);
      const pub = await publish(s);
      expect(pub.payload.roles[0].role === role).toBe(true);
      const table =
        kind === "entered"
          ? schema.templeCeremonyEnteredLineage
          : schema.templeCeremonyLineage;
      const [stored] = await db
        .select({ key: table.roleKey })
        .from(table)
        .where(eq(table.ceremonyId, s.create.ceremonyId));
      expect(stored.key).toBe(
        createHash("sha256").update(role, "utf8").digest("hex"),
      );
      if (kind === "entered") ok(await redact(s, entry));
      else
        ok(
          await s.copy.set({
            ...s.target,
            expectedRevision: 1,
            allowed: false,
            noticeVersion: null,
          }),
        );
      expect(
        await s.service.read({
          version: 1,
          expectedActorId: s.admin,
          pin: pub.result.pin,
        }),
      ).toMatchObject({ ok: true, source: null });
    },
  );
  it.each(["entered", "member"] as const)(
    "rejects supplied generated %s keys before any row persists",
    async (kind) => {
      const s = await seed(),
        entry = id();
      await setup(s, { [entry]: form() }, [
        { role: "candidate", kind: "entered", entryId: entry },
        { role: "stolistes", kind: "fallback" },
      ]);
      await publish(s);
      if (kind === "entered")
        await expect(
          fixture.client.query(
            "insert into public.temple_ceremony_entered_lineage(ceremony_id,revision,role,entry_id,role_key) values($1,1,'other',$2,'fake')",
            [s.create.ceremonyId, entry],
          ),
        ).rejects.toMatchObject({ code: "428C9" });
      else
        await expect(
          fixture.client.query(
            "insert into public.temple_ceremony_lineage(ceremony_id,revision,role,membership_id,settings_revision,role_key) values($1,1,'other',$2,1,'fake')",
            [s.create.ceremonyId, s.membershipId],
          ),
        ).rejects.toMatchObject({ code: "428C9" });
    },
  );
  it.each(["entered", "member"] as const)(
    "preserves grammar errors and duplicate refusal in the original %s transaction",
    async (kind) => {
      for (const invalid of [
        "a\\",
        String.raw`\x41`,
        String.raw`a\\b`,
        "1a",
        "a-b",
        "aé",
        "a\n",
        "",
        null,
        "candidate",
      ]) {
        const s = await seed(),
          entry = id();
        if (kind === "member") {
          ok(await s.preferences());
          await s.enable();
        }
        await setup(s, kind === "entered" ? { [entry]: form() } : {}, [
          {
            role: "candidate",
            ...(kind === "entered"
              ? { kind, entryId: entry }
              : { kind, membershipId: s.membershipId }),
          },
          { role: "stolistes", kind: "fallback" },
        ]);
        let fact: ReturnType<typeof errorFact> = {};
        const injected: OfficerSqlDatabase = {
          transaction: (work, config) =>
            db.transaction(async (tx) => {
              const value = await work(tx);
              try {
                if (kind === "entered")
                  await tx.execute(
                    sql`insert into public.temple_ceremony_entered_lineage(ceremony_id,revision,role,entry_id) values(${s.create.ceremonyId}::uuid,1,${invalid},${entry}::uuid)`,
                  );
                else
                  await tx.execute(
                    sql`insert into public.temple_ceremony_lineage(ceremony_id,revision,role,membership_id,settings_revision) values(${s.create.ceremonyId}::uuid,1,${invalid},${s.membershipId}::uuid,1)`,
                  );
              } catch (error) {
                fact = errorFact(error);
                throw error;
              }
              return value;
            }, config),
        };
        expect(
          await createSqlCeremonyService(injected, async () => s.admin).publish(
            command(s),
          ),
        ).toEqual({ ok: false, code: "UNAVAILABLE" });
        if (invalid === null) {
          expect(fact.code).toBe("23502");
          expect(fact.column).toBe("role");
        } else if (invalid === "candidate") expect(fact.code).toBe("23505");
        else {
          expect(fact.code, JSON.stringify(fact)).toBe("23514");
          expect(fact.constraint).toBe(
            kind === "entered"
              ? "temple_ceremony_entered_lineage_role"
              : "temple_ceremony_lineage_role",
          );
        }
        const head = await s.service.head({ ...scope(s), afterRevision: 0 });
        ok(head);
        expect(head.revisions).toEqual([]);
        expect(head.snapshot.headVersion).toBe(2);
      }
    },
  );
});

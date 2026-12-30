// @vitest-environment node
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCeremonyServiceSubject } from "../../tests/ceremonyServiceFixtures";
import { createTempleCeremonyFixture } from "../../tests/templeCeremonyFixture";
import * as schema from "../db/schema";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import { liveRitual } from "../doc/sqlPolicy";
import { createUuidV7 as id } from "../lib/ids";
import { ceremonyCreatedMetadata } from "./ceremonyAdminMetadata";
import { CEREMONY_MAX_REVISION as MAX } from "./ceremonyEnteredForms";
import { isCeremonyLabel } from "./ceremonyLabels";
import { createSqlCeremonyService } from "./ceremonySql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));
let fixture: Awaited<ReturnType<typeof createTempleCeremonyFixture>>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const queries: string[] = [];
beforeAll(async () => {
  fixture = await createTempleCeremonyFixture();
  db = drizzle(fixture.client, {
    schema,
    logger: { logQuery: (query) => queries.push(query) },
  });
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
const keys = (result: object, expected: readonly string[]) =>
  expect(Object.keys(result).sort()).toEqual([...expected].sort());
const scope = (s: Subject) => ({
  version: 1,
  expectedActorId: s.admin,
  ceremonyId: s.create.ceremonyId,
});
const listing = (s: Subject) => ({
  version: 1,
  expectedActorId: s.admin,
  templeId: s.templeId,
  before: null,
});
function draft(
  s: Subject,
  label: string | null = null,
  expectedHeadVersion = 1,
) {
  const required = readRitualParticipantBindingSchema(s.content);
  expect(required).not.toBeNull();
  return {
    ...scope(s),
    expectedHeadVersion,
    expectedContentSha256: s.create.expectedContentSha256,
    performanceInstantMs: 0,
    timeZone: "UTC",
    label,
    enteredForms: {},
    bindings: required!.roles.map(({ role }) => ({
      role,
      kind: "fallback" as const,
    })),
  };
}
const publication = (s: Subject, expectedHeadVersion: number) => ({
  ...scope(s),
  expectedHeadVersion,
  expectedContentSha256: s.create.expectedContentSha256,
  operationId: id(),
});
const sha = (source: string) =>
  createHash("sha256").update(source, "utf8").digest("hex");
function template(roles: readonly string[]) {
  return JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: Object.fromEntries(
      roles.map((role) => [
        role,
        createEnglishParticipantSettings({ title: "Frater", preset: "he" }),
      ]),
    ),
    children: roles.map((role, i) => ({
      type: "person",
      role,
      form: "title",
      referenceId: `AdminRef${String(i).padStart(8, "0")}`,
    })),
  });
}
async function manual(s: Subject) {
  ok(await s.service.create(s.create));
  const entryId = id();
  const settings = { title: "Soror Occasion", pronouns: null };
  const request = {
    ...draft(s),
    enteredForms: { [entryId]: settings },
    bindings: [
      { role: "candidate", kind: "entered", entryId },
      { role: "stolistes", kind: "fallback" },
    ],
  };
  ok(await s.service.saveDraft(request));
  return { entryId, settings, request };
}

describe("actual ceremony admin metadata and private editing context", () => {
  it("reauthorizes preparation and privacy for the actual account, open enrollment and administrator", async () => {
    const s = await seed();
    ok(await s.service.create(s.create));
    for (const [actor, expectedActorId, code] of [
      [null, s.admin, "NOT_AUTHENTICATED"],
      [s.other, s.admin, "ACCOUNT_CHANGED"],
      [s.member, s.member, "NOT_FOUND"],
      [s.outsider, s.outsider, "NOT_FOUND"],
    ] as const) {
      const api = createSqlCeremonyService(db, async () => actor);
      expect(
        await api.prepareCreate({
          version: 1,
          expectedActorId,
          templeId: s.templeId,
          ritualId: s.ritualId,
        }),
      ).toEqual({ ok: false, code });
      expect(
        await api.privacy({
          version: 1,
          expectedActorId,
          ceremonyId: s.create.ceremonyId,
          afterRevision: 0,
        }),
      ).toEqual({ ok: false, code });
    }
    await db.insert(schema.userAccess).values([
      { userId: s.member, admin: true },
      { userId: s.outsider, admin: true },
    ]);
    await db
      .insert(schema.templeSettings)
      .values({ templeId: s.templeId, timeZone: "Asia/Jerusalem" });
    expect(
      await s.service.prepareCreate({
        version: 1,
        expectedActorId: s.admin,
        templeId: s.templeId,
        ritualId: s.ritualId,
      }),
    ).toMatchObject({ ok: true, defaultTimeZone: "Asia/Jerusalem" });
    const enrolledGlobal = createSqlCeremonyService(db, async () => s.member),
      unaffiliatedGlobal = createSqlCeremonyService(db, async () => s.outsider);
    expect(
      (
        await enrolledGlobal.prepareCreate({
          version: 1,
          expectedActorId: s.member,
          templeId: s.templeId,
          ritualId: s.ritualId,
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await enrolledGlobal.privacy({
          ...scope(s),
          expectedActorId: s.member,
          afterRevision: 0,
        })
      ).ok,
    ).toBe(true);
    expect(
      await unaffiliatedGlobal.privacy({
        ...scope(s),
        expectedActorId: s.outsider,
        afterRevision: 0,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.adminMembership));
    expect(await s.service.privacy({ ...scope(s), afterRevision: 0 })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(
      await s.service.prepareCreate({
        version: 1,
        expectedActorId: s.admin,
        templeId: s.templeId,
        ritualId: s.ritualId,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
  });
  it("returns privacy-only exact keys and shares the original revision query without loading private values", async () => {
    const s = await seed(),
      entered = await manual(s);
    ok(await s.service.publish(publication(s, 2)));
    let start = queries.length;
    const legacy = await s.service.head({ ...scope(s), afterRevision: 0 });
    ok(legacy);
    const oldQuery = queries
      .slice(start)
      .filter((q) => q.includes('from "temple_ceremony_revisions"'));
    start = queries.length;
    const result = await s.service.privacy({ ...scope(s), afterRevision: 0 });
    ok(result);
    keys(result, ["ok", "snapshot", "revisions"]);
    keys(result.snapshot, [
      "ceremonyId",
      "templeId",
      "ritualId",
      "headVersion",
      "latestRevision",
      "label",
      "performanceInstantMs",
      "timeZone",
      "enteredDraftEntries",
      "unmanagedDraftChoices",
    ]);
    expect(result.snapshot.enteredDraftEntries).toEqual([
      {
        entryId: entered.entryId,
        roles: [{ rolePreview: "candidate", roleTruncated: false }],
      },
    ]);
    expect(result.snapshot.unmanagedDraftChoices).toBe(false);
    expect(result.revisions).toEqual(legacy.revisions);
    expect(
      queries
        .slice(start)
        .filter((q) => q.includes('from "temple_ceremony_revisions"')),
    ).toEqual(oldQuery);
    expect(queries.slice(start).join("\n")).not.toMatch(
      /entered_forms|from "rituals"/,
    );
    expect(queries.slice(start).join("\n")).not.toMatch(
      /(?:select|,)\s*"temple_ceremonies"\."bindings"\s*(?:,|from)/i,
    );
    expect(JSON.stringify(result)).not.toContain(entered.settings.title);
    expect(Object.isFrozen(result.snapshot.enteredDraftEntries[0].roles)).toBe(
      true,
    );
  });
  it("keeps unknown draft privacy and known-entry erasure usable after ritual access is lost", async () => {
    const s = await seed(),
      entered = await manual(s);
    ok(await s.service.publish(publication(s, 2)));
    await fixture.client.query(
      "update public.temple_ceremonies set bindings=$1::jsonb,label=$2,head_version=head_version+1 where id=$3",
      [
        JSON.stringify([
          entered.request.bindings[0],
          {
            role: "stolistes",
            kind: "future",
            opaque: "SYNTHETIC_UNSUPPORTED_VALUE",
          },
        ]),
        "Synthetic label",
        s.create.ceremonyId,
      ],
    );
    const groupId = id();
    await db
      .insert(schema.userGroups)
      .values({ id: groupId, name: "Synthetic unavailable group" });
    await db
      .update(schema.rituals)
      .set({
        scope: "group",
        groupId,
        templeId: null,
        minGrade: null,
        creatorId: s.other,
      })
      .where(and(eq(schema.rituals.id, s.ritualId), liveRitual));
    expect(await s.service.head({ ...scope(s), afterRevision: 0 })).toEqual({
      ok: false,
      code: "INVALID_CONTENT",
    });
    const view = await s.service.privacy({ ...scope(s), afterRevision: 0 });
    ok(view);
    expect(view.snapshot.unmanagedDraftChoices).toBe(true);
    expect(view.snapshot.enteredDraftEntries[0].entryId).toBe(entered.entryId);
    expect(JSON.stringify(view)).not.toMatch(
      /SYNTHETIC_UNSUPPORTED_VALUE|Soror Occasion/,
    );
    expect(await s.service.clearLabel(scope(s))).toMatchObject({
      ok: true,
      cleared: true,
    });
    expect(
      await s.service.redactEnteredParticipant({
        ...scope(s),
        entryId: entered.entryId,
      }),
    ).toMatchObject({ ok: true, draftChanged: true, retiredRevisions: 1 });
    const after = await s.service.privacy({ ...scope(s), afterRevision: 0 });
    ok(after);
    expect(after.snapshot.enteredDraftEntries).toEqual([]);
    expect(after.snapshot.label).toBeNull();
    expect(after.revisions[0]).toMatchObject({
      withdrawn: true,
      enteredCopies: [],
    });
    expect(await s.service.head({ ...scope(s), afterRevision: 0 })).toEqual({
      ok: false,
      code: "INVALID_CONTENT",
    });
  });
  it("handles null, scalar, missing-kind and malformed entered identities without SQL errors or raw values", async () => {
    const s = await seed();
    ok(await s.service.create(s.create));
    const privateText = "SYNTHETIC_PRIVATE_INVALID_ENTRY";
    await fixture.client.query(
      "update public.temple_ceremonies set bindings=$1::jsonb,entered_forms=$2::jsonb,head_version=head_version+1 where id=$3",
      [
        JSON.stringify([
          null,
          7,
          {},
          { kind: "entered", role: "candidate", entryId: "invalid" },
        ]),
        JSON.stringify({ invalid: { title: privateText, pronouns: null } }),
        s.create.ceremonyId,
      ],
    );
    const result = await s.service.privacy({ ...scope(s), afterRevision: 0 });
    ok(result);
    expect(result.snapshot.unmanagedDraftChoices).toBe(true);
    expect(result.snapshot.enteredDraftEntries).toEqual([]);
    expect(JSON.stringify(result)).not.toContain(privateText);
    expect(await s.service.head({ ...scope(s), afterRevision: 0 })).toEqual({
      ok: false,
      code: "INVALID_CONTENT",
    });
  });
  it("bounds preparation and privacy responses for a full two-million-character role", async () => {
    const role = "r".repeat(2_000_000),
      s = await seed(template([role])),
      entryId = id();
    const prepared = await s.service.prepareCreate({
      version: 1,
      expectedActorId: s.admin,
      templeId: s.templeId,
      ritualId: s.ritualId,
    });
    ok(prepared);
    keys(prepared, [
      "ok",
      "templeId",
      "ritualId",
      "current",
      "defaultTimeZone",
    ]);
    expect(prepared.defaultTimeZone).toBe("UTC");
    keys(prepared.current, ["kind", "contentSha256"]);
    expect(prepared.current).toEqual({
      kind: "ready",
      contentSha256: s.create.expectedContentSha256,
    });
    expect(JSON.stringify(prepared).length).toBeLessThan(400);
    const created = await s.service.create(s.create);
    ok(created);
    const boundedCreate = ceremonyCreatedMetadata(created);
    expect(JSON.stringify(boundedCreate).length).toBeLessThan(600);
    expect(JSON.stringify(boundedCreate)).not.toContain("bindings");
    ok(
      await s.service.saveDraft({
        ...draft(s),
        bindings: [{ role, kind: "entered", entryId }],
        enteredForms: {
          [entryId]: { title: "Soror Occasion", pronouns: null },
        },
      }),
    );
    const result = await s.service.privacy({ ...scope(s), afterRevision: 0 });
    ok(result);
    expect(result.snapshot.enteredDraftEntries).toEqual([
      {
        entryId,
        roles: [{ rolePreview: role.slice(0, 128), roleTruncated: true }],
      },
    ]);
    expect(JSON.stringify(result).length).toBeLessThan(2000);
    expect(result.snapshot.unmanagedDraftChoices).toBe(false);
  });
  it("returns definitive unsupported Create for65 roles without writing head or counter", async () => {
    const s = await seed(
      template(Array.from({ length: 65 }, (_, i) => `role${i}`)),
    );
    const prepared = await s.service.prepareCreate({
      version: 1,
      expectedActorId: s.admin,
      templeId: s.templeId,
      ritualId: s.ritualId,
    });
    ok(prepared);
    expect(prepared.current).toEqual({
      kind: "unavailable",
      code: "UNSUPPORTED_CONTENT",
    });
    keys(prepared.current, ["kind", "code"]);
    expect(await s.service.create(s.create)).toEqual({
      ok: false,
      code: "UNSUPPORTED_CONTENT",
    });
    expect(
      (
        await fixture.client.query(
          "select id from public.temple_ceremonies where id=$1",
          [s.create.ceremonyId],
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await fixture.client.query(
          "select temple_id from public.temple_officer_histories where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([]);
  });
  it("reserves the last head slot for the proposed label at save, with an unlabelled positive control", async () => {
    const s = await seed();
    ok(await s.service.create(s.create));
    await fixture.client.exec(
      "alter table public.temple_ceremonies disable trigger temple_ceremony_head_guard",
    );
    try {
      await fixture.client.query(
        "update public.temple_ceremonies set head_version=$1 where id=$2",
        [MAX - 1, s.create.ceremonyId],
      );
    } finally {
      await fixture.client.exec(
        "alter table public.temple_ceremonies enable trigger temple_ceremony_head_guard",
      );
    }
    const request = {
      ...draft(s, "Synthetic last slot", MAX - 1),
      performanceInstantMs: 1,
    };
    expect(await s.service.saveDraft(request)).toEqual({
      ok: false,
      code: "REVISION_EXHAUSTED",
    });
    expect(
      (
        await fixture.client.query(
          "select head_version,label,performance_instant_ms from public.temple_ceremonies where id=$1",
          [s.create.ceremonyId],
        )
      ).rows,
    ).toEqual([
      { head_version: MAX - 1, label: null, performance_instant_ms: 0 },
    ]);
    const saved = await s.service.saveDraft({ ...request, label: null });
    ok(saved);
    expect(saved.unchanged).toBe(false);
    expect(saved.snapshot).toMatchObject({
      headVersion: MAX,
      label: null,
      draft: { performanceInstantMs: 1 },
    });
  });
  it("reserves the last head slot for the stored label at publish without writing a revision", async () => {
    const s = await seed();
    ok(await s.service.create(s.create));
    await fixture.client.exec(
      "alter table public.temple_ceremonies disable trigger temple_ceremony_head_guard",
    );
    try {
      await fixture.client.query(
        "update public.temple_ceremonies set head_version=$1,label=$2 where id=$3",
        [MAX - 1, "Synthetic last slot", s.create.ceremonyId],
      );
    } finally {
      await fixture.client.exec(
        "alter table public.temple_ceremonies enable trigger temple_ceremony_head_guard",
      );
    }
    expect(await s.service.publish(publication(s, MAX - 1))).toEqual({
      ok: false,
      code: "REVISION_EXHAUSTED",
    });
    expect(
      (
        await fixture.client.query(
          "select head_version,label,latest_revision from public.temple_ceremonies where id=$1",
          [s.create.ceremonyId],
        )
      ).rows,
    ).toEqual([
      {
        head_version: MAX - 1,
        label: "Synthetic last slot",
        latest_revision: 0,
      },
    ]);
    expect(
      (
        await fixture.client.query(
          "select revision from public.temple_ceremony_revisions where ceremony_id=$1",
          [s.create.ceremonyId],
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await fixture.client.query(
          "select revision from public.temple_ceremony_payloads where ceremony_id=$1",
          [s.create.ceremonyId],
        )
      ).rows,
    ).toEqual([]);
  });
  it.each([true, false])(
    "keeps all64 entry erasures and the independent label clear possible at the version edge (label first: %s)",
    async (labelFirst) => {
      const roles = Array.from({ length: 64 }, (_, i) => `role${i}`),
        s = await seed(template(roles));
      ok(await s.service.create(s.create));
      const entries = roles.map(() => id());
      const request = {
        ...draft(s, "Synthetic boundary"),
        enteredForms: Object.fromEntries(
          entries.map((entry) => [
            entry,
            { title: "Soror Occasion", pronouns: null },
          ]),
        ),
        bindings: roles.map((role, i) => ({
          role,
          kind: "entered",
          entryId: entries[i],
        })),
      };
      ok(await s.service.saveDraft(request));
      await fixture.client.exec(
        "alter table public.temple_ceremonies disable trigger temple_ceremony_head_guard",
      );
      try {
        await fixture.client.query(
          "update public.temple_ceremonies set head_version=$1 where id=$2",
          [MAX - 65, s.create.ceremonyId],
        );
      } finally {
        await fixture.client.exec(
          "alter table public.temple_ceremonies enable trigger temple_ceremony_head_guard",
        );
      }
      if (labelFirst)
        expect(await s.service.clearLabel(scope(s))).toMatchObject({
          ok: true,
          cleared: true,
        });
      for (const entryId of entries)
        expect(
          await s.service.redactEnteredParticipant({ ...scope(s), entryId }),
        ).toMatchObject({ ok: true, draftChanged: true });
      if (!labelFirst)
        expect(await s.service.clearLabel(scope(s))).toMatchObject({
          ok: true,
          cleared: true,
        });
      const full = await s.service.draft(scope(s));
      ok(full);
      expect(full.snapshot.headVersion).toBe(MAX);
      expect(full.snapshot.label).toBeNull();
      expect(full.enteredForms).toEqual({});
      expect(
        full.snapshot.draft.bindings.every(
          (binding) => binding.kind === "fallback",
        ),
      ).toBe(true);
      expect(await s.service.clearLabel(scope(s))).toMatchObject({
        ok: true,
        cleared: false,
        headVersion: MAX,
      });
      expect(await s.service.saveDraft(request)).toEqual({
        ok: false,
        code: "REVISION_CHANGED",
      });
    },
  );
  it("keeps label at the snapshot boundary and out of every immutable/read/retirement response", async () => {
    const s = await seed();
    const created = await s.service.create(s.create);
    ok(created);
    keys(created, ["ok", "snapshot", "replayed"]);
    expect(created.snapshot.label).toBeNull();
    const request = draft(s, "Synthetic occasion");
    const saved = await s.service.saveDraft(request);
    ok(saved);
    keys(saved, ["ok", "snapshot", "unchanged"]);
    keys(saved.snapshot, [
      "ceremonyId",
      "templeId",
      "ritualId",
      "headVersion",
      "latestRevision",
      "label",
      "draft",
    ]);
    expect(saved.snapshot.label).toBe(request.label);
    expect(saved.snapshot.draft).not.toHaveProperty("label");
    const replay = await s.service.create(s.create);
    ok(replay);
    expect(replay.snapshot.label).toBe(request.label);
    const full = await s.service.draft(scope(s));
    ok(full);
    keys(full, ["ok", "snapshot", "enteredForms", "current"]);
    expect(full.current).toEqual({
      kind: "ready",
      contentSha256: s.create.expectedContentSha256,
      roles: [
        {
          role: "candidate",
          title: true,
          grammar: false,
          officeBindable: false,
        },
        {
          role: "stolistes",
          title: false,
          grammar: true,
          officeBindable: true,
        },
      ],
    });
    if (full.current.kind === "ready") {
      keys(full.current, ["kind", "contentSha256", "roles"]);
      for (const role of full.current.roles) {
        keys(role, ["role", "title", "grammar", "officeBindable"]);
        expect(Object.isFrozen(role)).toBe(true);
      }
    }
    const command = publication(s, 2),
      published = await s.service.publish(command);
    ok(published);
    keys(published, ["ok", "pin", "payloadSha256", "replayed", "withdrawn"]);
    const validRead = await s.service.read({
      version: 1,
      expectedActorId: s.admin,
      pin: published.pin,
    });
    ok(validRead);
    keys(validRead, ["ok", "pin", "payloadSha256", "source", "tombstone"]);
    expect(validRead.source).not.toContain(request.label);
    const head = await s.service.head({ ...scope(s), afterRevision: 0 });
    ok(head);
    keys(head, ["ok", "snapshot", "revisions"]);
    expect(head.revisions[0]).not.toHaveProperty("label");
    const cleared = await s.service.clearLabel(scope(s));
    ok(cleared);
    keys(cleared, ["ok", "ceremonyId", "headVersion", "cleared"]);
    const again = await s.service.publish(command);
    ok(again);
    keys(again, ["ok", "pin", "payloadSha256", "replayed", "withdrawn"]);
    expect(again.payloadSha256).toBe(published.payloadSha256);
    expect(again.pin).toEqual(published.pin);
    const erased = await s.service.redactEnteredParticipant({
      ...scope(s),
      entryId: id(),
    });
    ok(erased);
    keys(erased, [
      "ok",
      "ceremonyId",
      "entryId",
      "headVersion",
      "draftChanged",
      "retiredRevisions",
    ]);
    const withdrawn = await s.service.withdraw({
      version: 1,
      expectedActorId: s.admin,
      pin: published.pin,
      payloadSha256: published.payloadSha256,
    });
    ok(withdrawn);
    keys(withdrawn, ["ok", "pin", "payloadSha256", "withdrawn"]);
  });
  it("confirms the same saved state, then prevents a stale save from restoring a cleared label", async () => {
    const s = await seed();
    ok(await s.service.create(s.create));
    const request = draft(s, "Synthetic occasion");
    expect(await s.service.saveDraft(request)).toMatchObject({
      ok: true,
      unchanged: false,
      snapshot: { label: request.label, headVersion: 2 },
    });
    expect(await s.service.saveDraft(request)).toMatchObject({
      ok: true,
      unchanged: true,
      snapshot: { label: request.label, headVersion: 2 },
    });
    queries.length = 0;
    expect(await s.service.clearLabel(scope(s))).toMatchObject({
      ok: true,
      cleared: true,
      headVersion: 3,
    });
    expect(queries.filter((q) => /^select\b/i.test(q)).join("\n")).not.toMatch(
      /"bindings"|"entered_forms"/,
    );
    expect(await s.service.clearLabel(scope(s))).toMatchObject({
      ok: true,
      cleared: false,
      headVersion: 3,
    });
    expect(await s.service.saveDraft(request)).toEqual({
      ok: false,
      code: "REVISION_CHANGED",
    });
  });
  it("pages exactly50/51 rows by exclusive date/ID and never reads protected ritual/draft fields", async () => {
    const s = await seed(),
      foreign = await seed();
    ok(
      await foreign.service.create({
        ...foreign.create,
        performanceInstantMs: 1000,
      }),
    );
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) {
      const ceremonyId = id();
      ids.push(ceremonyId);
      ok(await s.service.create({ ...s.create, ceremonyId }));
    }
    const fifty = await s.service.list(listing(s));
    ok(fifty);
    expect(fifty.ceremonies).toHaveLength(50);
    expect(fifty.nextCursor).toBeNull();
    const extra = id();
    ids.push(extra);
    ok(await s.service.create({ ...s.create, ceremonyId: extra }));
    queries.length = 0;
    const first = await s.service.list(listing(s));
    ok(first);
    keys(first, ["ok", "templeId", "ceremonies", "nextCursor"]);
    expect(queries.join("\n")).not.toMatch(
      /"rituals"|"bindings"|"entered_forms"|"content_json"|"title"/,
    );
    const ordered = ids.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
    expect(first.ceremonies.map((row) => row.ceremonyId)).toEqual(
      ordered.slice(0, 50),
    );
    expect(first.nextCursor).toEqual({
      performanceInstantMs: 0,
      ceremonyId: ordered[49],
    });
    for (const row of first.ceremonies) {
      keys(row, [
        "ceremonyId",
        "ritualId",
        "label",
        "performanceInstantMs",
        "timeZone",
        "headVersion",
        "latestRevision",
        "latestRetained",
        "retainedCopies",
      ]);
      expect(row.latestRetained).toBe(false);
      expect(row.retainedCopies).toBe(false);
    }
    const next = await s.service.list({
      ...listing(s),
      before: first.nextCursor,
    });
    ok(next);
    expect(next.ceremonies.map((row) => row.ceremonyId)).toEqual(
      ordered.slice(50),
    );
    expect(next.nextCursor).toBeNull();
    const above = await s.service.list({
      ...listing(s),
      before: {
        performanceInstantMs: 1,
        ceremonyId: foreign.create.ceremonyId,
      },
    });
    ok(above);
    expect(above.ceremonies.map((row) => row.ceremonyId)).toEqual(
      ordered.slice(0, 50),
    );
    const below = await s.service.list({
      ...listing(s),
      before: {
        performanceInstantMs: -1,
        ceremonyId: foreign.create.ceremonyId,
      },
    });
    ok(below);
    expect(below.ceremonies).toEqual([]);
  });
  it("uses existing selected-temple authority, including enrolled global admins and actual departures", async () => {
    const s = await seed();
    ok(await s.service.create(s.create));
    for (const actor of [s.member, s.outsider])
      expect(
        await createSqlCeremonyService(db, async () => actor).list({
          ...listing(s),
          expectedActorId: actor,
        }),
      ).toEqual({ ok: false, code: "NOT_FOUND" });
    await db.insert(schema.userAccess).values([
      { userId: s.outsider, admin: true },
      { userId: s.member, admin: true },
    ]);
    expect(
      await createSqlCeremonyService(db, async () => s.outsider).list({
        ...listing(s),
        expectedActorId: s.outsider,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    ok(
      await createSqlCeremonyService(db, async () => s.member).list({
        ...listing(s),
        expectedActorId: s.member,
      }),
    );
    await db
      .update(schema.templeMemberships)
      .set({ admin: true })
      .where(eq(schema.templeMemberships.id, s.otherMembership));
    await fixture.client.query(
      "delete from public.temple_memberships where id=$1",
      [s.adminMembership],
    );
    expect(await s.service.list(listing(s))).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(await s.service.clearLabel(scope(s))).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });
  it("retains discovery and label erasure without ritual access or a parseable draft", async () => {
    const s = await seed();
    ok(await s.service.create(s.create));
    ok(await s.service.saveDraft(draft(s, "Synthetic private occasion")));
    const otherTemple = id();
    await db.insert(schema.temples).values({
      id: otherTemple,
      name: "Synthetic moved scope",
      slug: `moved-${otherTemple}`,
    });
    await db
      .update(schema.rituals)
      .set({ templeId: otherTemple, creatorId: s.other })
      .where(and(eq(schema.rituals.id, s.ritualId), liveRitual));
    expect(await s.service.draft(scope(s))).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    const unknown = [
      { role: "candidate", kind: "future", opaque: "synthetic" },
    ];
    await fixture.client.query(
      "update public.temple_ceremonies set bindings=$1::jsonb,head_version=head_version+1 where id=$2",
      [JSON.stringify(unknown), s.create.ceremonyId],
    );
    const listed = await s.service.list(listing(s));
    ok(listed);
    expect(listed.ceremonies[0].label).toBe("Synthetic private occasion");
    queries.length = 0;
    expect(await s.service.clearLabel(scope(s))).toMatchObject({
      ok: true,
      cleared: true,
    });
    expect(queries.filter((q) => /^select\b/i.test(q)).join("\n")).not.toMatch(
      /"bindings"|"entered_forms"|"rituals"/,
    );
    expect(
      (
        await fixture.client.query<{ bindings: unknown; label: null }>(
          "select bindings,label from public.temple_ceremonies where id=$1",
          [s.create.ceremonyId],
        )
      ).rows,
    ).toEqual([{ bindings: unknown, label: null }]);
  });
  it("fires the actual label CHECK for every excluded non-NUL display class and preserves the head on refusal", async () => {
    const s = await seed();
    ok(await s.service.create(s.create));
    for (const value of [
      "",
      "x".repeat(121),
      "\u0001",
      "\u001F",
      "\u007F",
      "\u0085",
      "\u009F",
      "\u2028",
      "\u2029",
      "\u202A",
      "\u202E",
      "\u2066",
      "\u2069",
      "a\nb",
      "a\rb",
      "a\tb",
    ])
      await expect(
        fixture.client.query(
          "update public.temple_ceremonies set label=$1,head_version=head_version+1 where id=$2",
          [value, s.create.ceremonyId],
        ),
      ).rejects.toMatchObject({
        code: "23514",
        constraint: "temple_ceremonies_label",
      });
    await expect(
      fixture.client.query(
        "update public.temple_ceremonies set label=$1,head_version=head_version+1 where id=$2",
        ["a\0b", s.create.ceremonyId],
      ),
    ).rejects.toMatchObject({ code: "22021" });
    await expect(
      fixture.client.query(
        "update public.temple_ceremonies set label='Synthetic' where id=$1",
        [s.create.ceremonyId],
      ),
    ).rejects.toMatchObject({ code: "MH001" });
    const head = await s.service.head({ ...scope(s), afterRevision: 0 });
    ok(head);
    expect(head.snapshot).toMatchObject({ headVersion: 1, label: null });
  });
  it("projects a safe raw code-point label without wrongly reparsing it as UTF16 request input", async () => {
    const s = await seed(),
      raw = "😀".repeat(120);
    ok(await s.service.create(s.create));
    expect(isCeremonyLabel(raw)).toBe(false);
    await fixture.client.query(
      "update public.temple_ceremonies set label=$1,head_version=head_version+1 where id=$2",
      [raw, s.create.ceremonyId],
    );
    const listed = await s.service.list(listing(s));
    ok(listed);
    expect(listed.ceremonies[0].label).toBe(raw);
    expect(await s.service.saveDraft(draft(s, raw, 2))).toEqual({
      ok: false,
      code: "INVALID_REQUEST",
    });
    expect(await s.service.clearLabel(scope(s))).toMatchObject({
      ok: true,
      cleared: true,
      headVersion: 3,
    });
  });
  it("returns authorized manual forms with a closed unavailable state for an uncompiled artifact", async () => {
    const s = await seed(),
      entry = await manual(s);
    await db
      .update(schema.rituals)
      .set({ currentCompiledArtifactId: null })
      .where(and(eq(schema.rituals.id, s.ritualId), liveRitual));
    const full = await s.service.draft(scope(s));
    ok(full);
    expect(full.current).toEqual({
      kind: "unavailable",
      code: "UNSUPPORTED_CONTENT",
    });
    keys(full.current, ["kind", "code"]);
    expect(full.enteredForms).toEqual({ [entry.entryId]: entry.settings });
  });
  it("keeps invalid content distinct from SQL faults while restoring the fixture's hash constraint", async () => {
    const s = await seed(),
      entry = await manual(s);
    const [constraint] = (
      await fixture.client.query<{ definition: string }>(
        "select pg_get_constraintdef(oid) as definition from pg_constraint where conrelid='public.ritual_compiled_artifacts'::regclass and conname='ritual_compiled_artifact_hash_matches'",
      )
    ).rows;
    expect(constraint.definition).toMatch(/^CHECK /);
    await fixture.client.exec(
      "alter table public.ritual_compiled_artifacts drop constraint ritual_compiled_artifact_hash_matches",
    );
    try {
      await db
        .update(schema.ritualCompiledArtifacts)
        .set({ contentSha256: "f".repeat(64) })
        .where(eq(schema.ritualCompiledArtifacts.id, s.artifactId));
      const full = await s.service.draft(scope(s));
      ok(full);
      expect(full.current).toEqual({
        kind: "unavailable",
        code: "INVALID_CONTENT",
      });
      keys(full.current, ["kind", "code"]);
      expect(full.enteredForms).toEqual({ [entry.entryId]: entry.settings });
    } finally {
      await db
        .update(schema.ritualCompiledArtifacts)
        .set({ contentSha256: s.create.expectedContentSha256 })
        .where(eq(schema.ritualCompiledArtifacts.id, s.artifactId));
      await fixture.client.exec(
        `alter table public.ritual_compiled_artifacts add constraint ritual_compiled_artifact_hash_matches ${constraint.definition}`,
      );
    }
    expect(
      (
        await fixture.client.query<{ convalidated: boolean }>(
          "select convalidated from pg_constraint where conrelid='public.ritual_compiled_artifacts'::regclass and conname='ritual_compiled_artifact_hash_matches'",
        )
      ).rows,
    ).toEqual([{ convalidated: true }]);
    await fixture.client.exec(
      "alter table public.ritual_compiled_artifacts rename to ceremony_admin_fault_artifacts",
    );
    try {
      queries.length = 0;
      expect(await s.service.draft(scope(s))).toEqual({
        ok: false,
        code: "UNAVAILABLE",
      });
      expect(
        queries.some((q) =>
          /(?:from|join) "ritual_compiled_artifacts"/i.test(q),
        ),
      ).toBe(true);
    } finally {
      await fixture.client.exec(
        "alter table public.ceremony_admin_fault_artifacts rename to ritual_compiled_artifacts",
      );
    }
    const retry = await s.service.draft(scope(s));
    ok(retry);
    expect(retry.current.kind).toBe("ready");
  });
  it("does not emit unbounded current-role overhead when an artifact has65 roles", async () => {
    const s = await seed(),
      entry = await manual(s),
      content = template(Array.from({ length: 65 }, (_, i) => `role${i}`));
    await db
      .update(schema.ritualCompiledArtifacts)
      .set({ contentJson: content, contentSha256: sha(content) })
      .where(eq(schema.ritualCompiledArtifacts.id, s.artifactId));
    const full = await s.service.draft(scope(s));
    ok(full);
    expect(full.current).toEqual({
      kind: "unavailable",
      code: "UNSUPPORTED_CONTENT",
    });
    expect(full.enteredForms).toEqual({ [entry.entryId]: entry.settings });
  });
  it("retains the full two-million-character current and saved role identities within the documented envelope", async () => {
    const role = "r" + "x".repeat((4 * 1024 * 1024 - 4096) / 2),
      s = await seed(template([role]));
    ok(await s.service.create(s.create));
    const full = await s.service.draft(scope(s));
    ok(full);
    expect(full.current.kind).toBe("ready");
    if (full.current.kind === "ready") {
      expect(full.current.roles[0].role === role).toBe(true);
      keys(full.current.roles[0], [
        "role",
        "title",
        "grammar",
        "officeBindable",
      ]);
    }
    expect(full.snapshot.draft.bindings[0].role === role).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(full), "utf8")).toBeLessThan(
      13 * 1024 * 1024 + 65536,
    );
  });
});

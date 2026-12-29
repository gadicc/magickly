// @vitest-environment node

import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTempleContextFixture } from "../../tests/templeContextFixture";
import * as schema from "../db/schema";
import { createUuidV7 } from "../lib/ids";
import type {
  OfficerBatchRequest,
  OfficerOperation,
  OfficerTermCommand,
} from "./officerCommands";
import { createSqlOfficerReader, type OfficerSqlDatabase } from "./officerRead";
import { createSqlOfficerWriter } from "./officerWrite";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));

let fixture: Awaited<ReturnType<typeof createTempleContextFixture>>;
let database: ReturnType<typeof drizzle<typeof schema>>;
const queries: string[] = [];
beforeAll(async () => {
  fixture = await createTempleContextFixture();
  database = drizzle(fixture.client, {
    schema,
    logger: {
      logQuery(query) {
        queries.push(query);
      },
    },
  });
});
afterAll(async () => {
  await fixture?.close();
});

async function seed() {
  const adminId = createUuidV7(),
    holderId = createUuidV7(),
    templeId = createUuidV7();
  const adminMembershipId = createUuidV7(),
    membershipId = createUuidV7();
  await database.insert(schema.user).values([
    {
      id: adminId,
      name: "Synthetic admin",
      email: `${adminId}@example.invalid`,
    },
    {
      id: holderId,
      name: "Synthetic officer",
      email: `${holderId}@example.invalid`,
    },
  ]);
  await database.insert(schema.temples).values({
    id: templeId,
    name: "Synthetic roster",
    slug: `officer-write-${templeId}`,
  });
  await database.insert(schema.templeMemberships).values([
    {
      id: adminMembershipId,
      userId: adminId,
      templeId,
      grade: 0,
      admin: true,
      addedAt: new Date(),
    },
    {
      id: membershipId,
      userId: holderId,
      templeId,
      grade: 0,
      admin: false,
      addedAt: new Date(),
    },
  ]);
  return {
    adminId,
    holderId,
    templeId,
    membershipId,
    adminMembershipId,
    termId: createUuidV7(),
    appointmentId: createUuidV7(),
  };
}
type Seed = Awaited<ReturnType<typeof seed>>;
function term(s: Seed): OfficerTermCommand {
  return {
    kind: "addTerm",
    id: s.termId,
    label: "Synthetic installation",
    timeZone: "Asia/Jerusalem",
    startsAt: "2020-01-01T00:00:00.000Z",
    endsAt: null,
  };
}
function appoint(s: Seed): Extract<OfficerOperation, { kind: "appoint" }> {
  return {
    kind: "appoint",
    id: s.appointmentId,
    termId: s.termId,
    membershipId: s.membershipId,
    office: "stolistes",
    startsAt: null,
    endsAt: null,
  };
}
function request(
  s: Seed,
  operations: readonly OfficerOperation[] = [term(s), appoint(s)],
  expectedRevision = 0,
): OfficerBatchRequest {
  return {
    version: 1,
    operationId: createUuidV7(),
    expectedActorId: s.adminId,
    templeId: s.templeId,
    expectedRevision,
    note: null,
    operations,
  };
}
function writer(s: Seed, db: OfficerSqlDatabase = database) {
  return createSqlOfficerWriter(db, async () => s.adminId);
}
async function read(s: Seed) {
  return createSqlOfficerReader(database)(s.adminId, s.templeId);
}
async function events(s: Seed) {
  return database
    .select()
    .from(schema.templeOfficerHistoryEvents)
    .where(eq(schema.templeOfficerHistoryEvents.templeId, s.templeId));
}
async function counters(s: Seed) {
  return database
    .select({
      templeId: schema.templeOfficerHistories.templeId,
      revision: schema.templeOfficerHistories.revision,
    })
    .from(schema.templeOfficerHistories)
    .where(eq(schema.templeOfficerHistories.templeId, s.templeId));
}

describe("actual migrated officer batch publication", () => {
  it("reports corrupt open enrollment history instead of suggesting an endless revision refresh", async () => {
    const s = await seed(),
      write = writer(s);
    expect(await write(request(s))).toMatchObject({ ok: true });
    // Owned-fixture maintenance models a bypassed capture invariant.
    await fixture.client.exec(
      "ALTER TABLE public.temple_memberships DISABLE TRIGGER temple_membership_period_capture",
    );
    try {
      await database
        .delete(schema.templeMemberships)
        .where(eq(schema.templeMemberships.id, s.membershipId));
    } finally {
      await fixture.client.exec(
        "ALTER TABLE public.temple_memberships ENABLE TRIGGER temple_membership_period_capture",
      );
    }
    expect(
      await write(request(s, [{ ...term(s), kind: "correctTerm" }], 1)),
    ).toEqual({ ok: false, code: "INVALID_HISTORY" });
    expect(await read(s)).toEqual({ ok: false, code: "INVALID_HISTORY" });
    expect(await events(s)).toHaveLength(1);
  });

  it("closes writer-created service on departure and permits only bounded corrections or audited voids", async () => {
    const s = await seed(),
      write = writer(s);
    expect(await write(request(s))).toMatchObject({
      ok: true,
      afterRevision: 1,
    });
    await database
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    const [period] = await database
      .select()
      .from(schema.templeMembershipPeriods)
      .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
    const [appointment] = await database
      .select()
      .from(schema.templeOfficerAppointments)
      .where(eq(schema.templeOfficerAppointments.id, s.appointmentId));
    expect(period.leftAt).toBeInstanceOf(Date);
    expect(appointment.endsAt).toEqual(period.leftAt);
    expect(
      (await events(s)).filter((row) => row.kind === "departure"),
    ).toHaveLength(1);
    expect(await counters(s)).toEqual([{ templeId: s.templeId, revision: 2 }]);
    const correction: OfficerOperation = {
      kind: "correctAppointment",
      id: s.appointmentId,
      startsAt: null,
      endsAt: null,
    };
    expect(await write(request(s, [correction], 1))).toEqual({
      ok: false,
      code: "REVISION_CHANGED",
    });
    expect(await write(request(s, [correction], 2))).toEqual({
      ok: false,
      code: "INVALID_CHANGE",
    });
    expect(await events(s)).toHaveLength(2);
    expect(
      await write(
        request(
          s,
          [
            {
              ...correction,
              startsAt: "2021-01-01T00:00:00.000Z",
              endsAt: period.leftAt!.toISOString(),
            },
          ],
          2,
        ),
      ),
    ).toMatchObject({ ok: true, afterRevision: 3 });
    expect(
      await write(
        request(
          s,
          [
            {
              kind: "voidAppointment",
              id: s.appointmentId,
              reason: "Synthetic historical correction",
            },
          ],
          3,
        ),
      ),
    ).toMatchObject({ ok: true, afterRevision: 4 });
    expect(await read(s)).toMatchObject({
      ok: true,
      snapshot: {
        revision: 4,
        current: [],
        history: {
          appointments: [
            {
              membershipId: s.membershipId,
              userId: s.holderId,
              endsAtMs: period.leftAt!.getTime(),
              voidReason: "Synthetic historical correction",
            },
          ],
        },
      },
    });
  });

  it("prevents a term correction from reviving inherited service after an ended appointment's later departure", async () => {
    const s = await seed(),
      write = writer(s);
    expect(
      await write(
        request(s, [
          { ...term(s), endsAt: "2021-01-01T00:00:00.000Z" },
          appoint(s),
        ]),
      ),
    ).toMatchObject({ ok: true, afterRevision: 1 });
    await database
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    // Service had already ended; departure must not manufacture a revision/event.
    expect(await events(s)).toHaveLength(1);
    expect(
      await write(
        request(s, [{ ...term(s), kind: "correctTerm", endsAt: null }], 1),
      ),
    ).toEqual({ ok: false, code: "INVALID_CHANGE" });
    expect(await events(s)).toHaveLength(1);
    expect(await read(s)).toMatchObject({
      ok: true,
      snapshot: {
        revision: 1,
        current: [],
        history: {
          terms: [{ endsAtMs: Date.parse("2021-01-01T00:00:00.000Z") }],
        },
      },
    });
  });

  it("authorizes a global admin without a temple membership", async () => {
    const s = await seed();
    await database
      .insert(schema.userAccess)
      .values({ userId: s.adminId, admin: true });
    await database
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.adminMembershipId));
    expect(await writer(s)(request(s))).toMatchObject({
      ok: true,
      afterRevision: 1,
    });
    expect(await read(s)).toMatchObject({
      ok: true,
      snapshot: { revision: 1 },
    });
  });

  it("rejects cross-temple operation reuse before creating a second counter or event", async () => {
    const s = await seed(),
      other = await seed(),
      original = request(s),
      write = writer(s);
    await database
      .insert(schema.userAccess)
      .values({ userId: s.adminId, admin: true });
    expect(await write(original)).toMatchObject({ ok: true });
    expect(await write({ ...original, templeId: other.templeId })).toEqual({
      ok: false,
      code: "OPERATION_CONFLICT",
    });
    expect(await counters(other)).toEqual([]);
    expect(await events(other)).toEqual([]);
    expect(await events(s)).toHaveLength(1);
  });

  it("rejects cross-actor operation reuse even when the second actor is a current global admin", async () => {
    const s = await seed(),
      other = await seed(),
      original = request(s);
    expect(await writer(s)(original)).toMatchObject({ ok: true });
    await database
      .insert(schema.userAccess)
      .values({ userId: other.adminId, admin: true });
    expect(
      await writer(other)({ ...original, expectedActorId: other.adminId }),
    ).toEqual({ ok: false, code: "OPERATION_CONFLICT" });
    expect(await events(s)).toHaveLength(1);
    expect(await counters(s)).toEqual([{ templeId: s.templeId, revision: 1 }]);
  });

  it("refuses withdrawal after service starts without changing facts or audit", async () => {
    const s = await seed(),
      write = writer(s);
    expect(await write(request(s))).toMatchObject({ ok: true });
    expect(
      await write(
        request(s, [{ kind: "withdrawAppointment", id: s.appointmentId }], 1),
      ),
    ).toEqual({ ok: false, code: "INVALID_CHANGE" });
    expect(await events(s)).toHaveLength(1);
    expect(await read(s)).toMatchObject({
      ok: true,
      snapshot: { revision: 1, current: [{ appointmentId: s.appointmentId }] },
    });
  });

  it("hashes exact temple aliases as their canonical temple identity for retries", async () => {
    const s = await seed(),
      write = writer(s),
      original = request(s);
    const alias = `Synthetic temple alias ${s.templeId}`;
    await database.insert(schema.legacyIdAliases).values({
      sourceSystem: "mongodb",
      entityType: "temples",
      legacyIdType: "string",
      legacyIdValue: alias,
      canonicalId: s.templeId,
    });
    const result = await write({ ...original, templeId: alias });
    expect(result).toMatchObject({ ok: true, replayed: false });
    expect(await write(original)).toEqual({ ...result, replayed: true });
  });

  it("rolls back SQL faults after header and parent insertion, then allows an unchanged retry", async () => {
    const s = await seed(),
      write = writer(s),
      original = request(s);
    await fixture.client.exec(`
      CREATE FUNCTION public.synthetic_officer_failure() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Synthetic appointment fault'; END $$;
      CREATE TRIGGER synthetic_officer_failure BEFORE INSERT ON public.temple_officer_appointments
      FOR EACH ROW EXECUTE FUNCTION public.synthetic_officer_failure();
    `);
    try {
      expect(await write(original)).toEqual({ ok: false, code: "UNAVAILABLE" });
    } finally {
      await fixture.client.exec(`DROP TRIGGER synthetic_officer_failure ON public.temple_officer_appointments;
        DROP FUNCTION public.synthetic_officer_failure();`);
    }
    expect(await counters(s)).toEqual([]);
    expect(await events(s)).toEqual([]);
    expect(
      await database
        .select()
        .from(schema.templeOfficerTerms)
        .where(eq(schema.templeOfficerTerms.id, s.termId)),
    ).toEqual([]);
    expect(await write(original)).toMatchObject({ ok: true, afterRevision: 1 });
  });

  it("forces the deferred completion check before returning success", async () => {
    const s = await seed(),
      original = request(s, [term(s)]);
    let workReturned = false;
    const boundary: OfficerSqlDatabase = {
      async transaction(work, config) {
        return database.transaction(async (tx) => {
          const result = await work(tx);
          workReturned = true;
          return result;
        }, config);
      },
    };
    const write = writer(s, boundary);
    await fixture.client.exec(
      "ALTER TABLE public.temple_officer_terms DISABLE TRIGGER temple_officer_terms_audit",
    );
    try {
      expect(await write(original)).toEqual({ ok: false, code: "UNAVAILABLE" });
      // A failure deferred to COMMIT would let the service callback return first.
      expect(workReturned).toBe(false);
    } finally {
      await fixture.client.exec(
        "ALTER TABLE public.temple_officer_terms ENABLE TRIGGER temple_officer_terms_audit",
      );
    }
    expect(await counters(s)).toEqual([]);
    expect(await events(s)).toEqual([]);
    expect(await write(original)).toMatchObject({ ok: true });
    expect(workReturned).toBe(true);
  });

  it("permits no-op receipts at the revision ceiling and refuses changed facts there", async () => {
    const s = await seed(),
      write = writer(s);
    expect(await write(request(s))).toMatchObject({ ok: true });
    // Owned fixture maintenance establishes a safe-integer boundary state.
    await fixture.client.exec(
      "ALTER TABLE public.temple_officer_histories DISABLE TRIGGER temple_officer_counter_guard",
    );
    try {
      await database
        .update(schema.templeOfficerHistories)
        .set({ revision: Number.MAX_SAFE_INTEGER })
        .where(eq(schema.templeOfficerHistories.templeId, s.templeId));
    } finally {
      await fixture.client.exec(
        "ALTER TABLE public.temple_officer_histories ENABLE TRIGGER temple_officer_counter_guard",
      );
    }
    expect(
      await write(
        request(
          s,
          [{ ...term(s), kind: "correctTerm" }],
          Number.MAX_SAFE_INTEGER,
        ),
      ),
    ).toMatchObject({
      ok: true,
      beforeRevision: Number.MAX_SAFE_INTEGER,
      afterRevision: Number.MAX_SAFE_INTEGER,
    });
    expect(
      await write(
        request(
          s,
          [{ ...term(s), kind: "correctTerm", label: "New label" }],
          Number.MAX_SAFE_INTEGER,
        ),
      ),
    ).toEqual({ ok: false, code: "REVISION_EXHAUSTED" });
    expect(await events(s)).toHaveLength(2);
  });

  it("publishes an unordered complete batch with database-time metadata and trigger audit", async () => {
    const s = await seed(),
      write = writer(s);
    const result = await write(request(s, [appoint(s), term(s)]));
    expect(result).toMatchObject({
      ok: true,
      templeId: s.templeId,
      beforeRevision: 0,
      afterRevision: 1,
      replayed: false,
    });
    if (!result.ok) throw new Error(result.code);
    const snapshot = await read(s);
    expect(snapshot).toMatchObject({
      ok: true,
      snapshot: {
        revision: 1,
        history: {
          terms: [{ id: s.termId, templeId: s.templeId }],
          appointments: [
            {
              id: s.appointmentId,
              membershipId: s.membershipId,
              userId: s.holderId,
              office: "stolistes",
            },
          ],
        },
        current: [{ appointmentId: s.appointmentId }],
      },
    });
    const [event] = await events(s);
    expect(event.requestHash).toMatch(/^[0-9a-f]{64}$/);
    const [termRow] = await database
      .select()
      .from(schema.templeOfficerTerms)
      .where(eq(schema.templeOfficerTerms.id, s.termId));
    const [appRow] = await database
      .select()
      .from(schema.templeOfficerAppointments)
      .where(eq(schema.templeOfficerAppointments.id, s.appointmentId));
    expect([
      termRow.createdAt,
      termRow.updatedAt,
      appRow.createdAt,
      appRow.updatedAt,
    ]).toEqual(Array(4).fill(event.observedAt));
    const children = await database
      .select()
      .from(schema.templeOfficerHistoryEventChanges)
      .where(eq(schema.templeOfficerHistoryEventChanges.eventId, event.id));
    expect(children).toHaveLength(2);
    expect(children.map((row) => row.after)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: s.termId,
          startsAtMs: Date.parse("2020-01-01T00:00:00.000Z"),
        }),
        expect.objectContaining({
          id: s.appointmentId,
          membershipId: s.membershipId,
        }),
      ]),
    );
  });

  it("clears existing SQL overrides when a correction restores inheritance", async () => {
    const s = await seed(),
      write = writer(s);
    expect(
      await write(
        request(s, [
          term(s),
          {
            ...appoint(s),
            startsAt: "2021-01-01T00:00:00.000Z",
            endsAt: "2030-01-01T00:00:00.000Z",
          },
        ]),
      ),
    ).toMatchObject({ ok: true });
    expect(
      await write(
        request(
          s,
          [
            {
              kind: "correctAppointment",
              id: s.appointmentId,
              startsAt: null,
              endsAt: null,
            },
          ],
          1,
        ),
      ),
    ).toMatchObject({ ok: true, afterRevision: 2 });
    const [row] = await database
      .select()
      .from(schema.templeOfficerAppointments)
      .where(eq(schema.templeOfficerAppointments.id, s.appointmentId));
    expect(row.startsAt).toBeNull();
    expect(row.endsAt).toBeNull();
    expect(await read(s)).toMatchObject({
      ok: true,
      snapshot: {
        current: [
          {
            startsAtMs: Date.parse("2020-01-01T00:00:00.000Z"),
            endsAtMs: null,
          },
        ],
      },
    });
  });

  it("records a no-op receipt without changing facts, metadata, revision or audit children", async () => {
    const s = await seed(),
      write = writer(s);
    expect(await write(request(s))).toMatchObject({ ok: true });
    const before = await database
      .select()
      .from(schema.templeOfficerTerms)
      .where(eq(schema.templeOfficerTerms.id, s.termId));
    const outcome = await write(
      request(s, [{ ...term(s), kind: "correctTerm" }], 1),
    );
    expect(outcome).toMatchObject({
      ok: true,
      beforeRevision: 1,
      afterRevision: 1,
      replayed: false,
    });
    if (!outcome.ok) throw new Error(outcome.code);
    expect(
      await database
        .select()
        .from(schema.templeOfficerTerms)
        .where(eq(schema.templeOfficerTerms.id, s.termId)),
    ).toEqual(before);
    expect(
      await database
        .select()
        .from(schema.templeOfficerHistoryEventChanges)
        .where(
          eq(schema.templeOfficerHistoryEventChanges.eventId, outcome.eventId),
        ),
    ).toEqual([]);
    expect(await counters(s)).toEqual([{ templeId: s.templeId, revision: 1 }]);
    expect(await events(s)).toHaveLength(2);
  });

  it("rejects stale revisions atomically, including a newly created zero counter", async () => {
    const s = await seed(),
      write = writer(s);
    expect(await write(request(s, undefined, 1))).toEqual({
      ok: false,
      code: "REVISION_CHANGED",
    });
    expect(await counters(s)).toEqual([]);
    expect(await events(s)).toEqual([]);
    expect(await write(request(s))).toMatchObject({ ok: true });
    expect(
      await write(
        request(s, [
          { ...term(s), kind: "correctTerm", label: "Stale correction" },
        ]),
      ),
    ).toEqual({ ok: false, code: "REVISION_CHANGED" });
    expect(await events(s)).toHaveLength(1);
  });

  it("replays an immutable original outcome after later edits without restoring old facts", async () => {
    const s = await seed(),
      write = writer(s),
      original = request(s);
    const result = await write(original);
    expect(
      await write(
        request(
          s,
          [
            {
              ...term(s),
              kind: "correctTerm",
              label: "Corrected installation",
            },
          ],
          1,
        ),
      ),
    ).toMatchObject({ ok: true, afterRevision: 2 });
    expect(await write(original)).toEqual({ ...result, replayed: true });
    expect(await read(s)).toMatchObject({
      ok: true,
      snapshot: {
        revision: 2,
        history: { terms: [{ label: "Corrected installation" }] },
      },
    });
    expect(await events(s)).toHaveLength(2);
  });

  it("refuses changed-body operation reuse with no private error data", async () => {
    const s = await seed(),
      write = writer(s),
      original = request(s);
    expect(await write(original)).toMatchObject({ ok: true });
    expect(await write({ ...original, note: "Changed private note" })).toEqual({
      ok: false,
      code: "OPERATION_CONFLICT",
    });
    expect(await events(s)).toHaveLength(1);
  });

  it("authorizes before reading private officer facts and hides missing temples", async () => {
    const s = await seed();
    const unprivileged = createSqlOfficerWriter(
      database,
      async () => s.holderId,
    );
    queries.length = 0;
    expect(
      await unprivileged({ ...request(s), expectedActorId: s.holderId }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      queries.some((query) =>
        /temple_officer_(?:terms|appointments|histories|history_events)/.test(
          query,
        ),
      ),
    ).toBe(false);
    queries.length = 0;
    expect(
      await writer(s)({ ...request(s), templeId: createUuidV7() }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(
      queries.some((query) =>
        /temple_officer_(?:terms|appointments|histories|history_events)/.test(
          query,
        ),
      ),
    ).toBe(false);
  });

  it("checks the server actor and account switch before starting a transaction", async () => {
    const s = await seed();
    const transaction = vi.fn(async () => {
      throw new Error("Must not access SQL");
    });
    const db = { transaction } as OfficerSqlDatabase;
    expect(
      await createSqlOfficerWriter(db, async () => null)(request(s)),
    ).toEqual({ ok: false, code: "NOT_AUTHENTICATED" });
    expect(
      await createSqlOfficerWriter(db, async () => s.holderId)(request(s)),
    ).toEqual({ ok: false, code: "ACCOUNT_CHANGED" });
    expect(
      await createSqlOfficerWriter(
        db,
        async () => s.adminId,
      )({ ...request(s), nowMs: Date.now() }),
    ).toEqual({ ok: false, code: "INVALID_REQUEST" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rechecks current admin access before confirming a saved receipt", async () => {
    const s = await seed(),
      original = request(s),
      write = writer(s);
    expect(await write(original)).toMatchObject({ ok: true });
    await database
      .update(schema.templeMemberships)
      .set({ admin: false })
      .where(eq(schema.templeMemberships.id, s.adminMembershipId));
    expect(await write(original)).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(await events(s)).toHaveLength(1);
  });

  it("does not overwrite a term ID belonging to another temple or retain a partial counter", async () => {
    const other = await seed(),
      s = await seed();
    expect(await writer(other)(request(other))).toMatchObject({ ok: true });
    expect(
      await writer(s)(request(s, [{ ...term(s), id: other.termId }])),
    ).toEqual({ ok: false, code: "TARGET_EXISTS" });
    expect(await events(s)).toEqual([]);
    expect(await counters(s)).toEqual([]);
    expect(await read(other)).toMatchObject({
      ok: true,
      snapshot: { revision: 1, history: { terms: [{ id: other.termId }] } },
    });
  });

  it("rolls back a newly inserted term/header on an appointment ID collision", async () => {
    const other = await seed(),
      s = await seed();
    expect(await writer(other)(request(other))).toMatchObject({ ok: true });
    expect(
      await writer(s)(
        request(s, [term(s), { ...appoint(s), id: other.appointmentId }]),
      ),
    ).toEqual({ ok: false, code: "TARGET_EXISTS" });
    expect(await events(s)).toEqual([]);
    expect(await counters(s)).toEqual([]);
    expect(
      await database
        .select()
        .from(schema.templeOfficerTerms)
        .where(eq(schema.templeOfficerTerms.id, s.termId)),
    ).toEqual([]);
  });

  it("resolves a lost commit acknowledgement by retrying the identical operation", async () => {
    const s = await seed(),
      original = request(s);
    let first = true;
    const ambiguous: OfficerSqlDatabase = {
      async transaction(work, config) {
        const result = await database.transaction(work, config);
        if (first) {
          first = false;
          throw new Error("Synthetic lost acknowledgement");
        }
        return result;
      },
    };
    const write = writer(s, ambiguous);
    expect(await write(original)).toEqual({ ok: false, code: "UNAVAILABLE" });
    expect(await write(original)).toMatchObject({
      ok: true,
      replayed: true,
      beforeRevision: 0,
      afterRevision: 1,
    });
    expect(await events(s)).toHaveLength(1);
    expect(await counters(s)).toEqual([{ templeId: s.templeId, revision: 1 }]);
  });

  it("retains a past appointment against its closed original enrollment without reviving a grant", async () => {
    const s = await seed();
    await database
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    expect(
      await writer(s)(
        request(s, [
          { ...term(s), endsAt: "2021-01-01T00:00:00.000Z" },
          appoint(s),
        ]),
      ),
    ).toMatchObject({ ok: true });
    expect(await read(s)).toMatchObject({
      ok: true,
      snapshot: {
        current: [],
        history: {
          appointments: [{ membershipId: s.membershipId, userId: s.holderId }],
        },
      },
    });
    expect(
      await database
        .select()
        .from(schema.templeMemberships)
        .where(eq(schema.templeMemberships.id, s.membershipId)),
    ).toEqual([]);
  });

  it("rejects live service against a departed original enrollment, including after rejoin", async () => {
    const s = await seed();
    await database
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    await database.insert(schema.templeMemberships).values({
      id: createUuidV7(),
      userId: s.holderId,
      templeId: s.templeId,
      grade: 0,
      admin: false,
      addedAt: new Date(),
    });
    expect(await writer(s)(request(s))).toEqual({
      ok: false,
      code: "INVALID_CHANGE",
    });
    expect(await events(s)).toEqual([]);
  });

  it("uses the one sampled database clock to withdraw an unstarted appointment", async () => {
    const s = await seed(),
      write = writer(s);
    expect(
      await write(
        request(s, [
          { ...term(s), startsAt: "2090-01-01T00:00:00.000Z" },
          appoint(s),
        ]),
      ),
    ).toMatchObject({ ok: true });
    expect(
      await write(
        request(s, [{ kind: "withdrawAppointment", id: s.appointmentId }], 1),
      ),
    ).toMatchObject({ ok: true, afterRevision: 2 });
    const [row] = await database
      .select()
      .from(schema.templeOfficerAppointments)
      .where(eq(schema.templeOfficerAppointments.id, s.appointmentId));
    const [event] = (await events(s)).filter((row) => row.beforeRevision === 1);
    expect(row.cancelledAt).toEqual(event.observedAt);
    expect(row.updatedAt).toEqual(event.observedAt);
    expect(await read(s)).toMatchObject({
      ok: true,
      snapshot: {
        current: [],
        history: {
          appointments: [{ cancelledAtMs: event.observedAt.getTime() }],
        },
      },
    });
  });

  it("voids a term and its child appointments with retained facts and a common audited clock", async () => {
    const s = await seed(),
      write = writer(s);
    expect(await write(request(s))).toMatchObject({ ok: true });
    expect(
      await write(
        request(
          s,
          [{ kind: "voidTerm", id: s.termId, reason: "Synthetic correction" }],
          1,
        ),
      ),
    ).toMatchObject({ ok: true, afterRevision: 2 });
    const [event] = (await events(s)).filter((row) => row.beforeRevision === 1);
    expect(await read(s)).toMatchObject({
      ok: true,
      snapshot: {
        current: [],
        history: {
          terms: [
            {
              id: s.termId,
              startsAtMs: Date.parse("2020-01-01T00:00:00.000Z"),
              voidedAtMs: event.observedAt.getTime(),
              voidReason: "Synthetic correction",
            },
          ],
          appointments: [
            {
              id: s.appointmentId,
              membershipId: s.membershipId,
              voidedAtMs: event.observedAt.getTime(),
              voidReason: "Synthetic correction",
            },
          ],
        },
      },
    });
  });

  it("rejects a different-temple target without exposing its person identity", async () => {
    const other = await seed(),
      s = await seed();
    expect(
      await writer(s)(
        request(s, [
          term(s),
          { ...appoint(s), membershipId: other.membershipId },
        ]),
      ),
    ).toEqual({ ok: false, code: "TARGET_NOT_FOUND" });
    expect(await events(s)).toEqual([]);
    expect(await counters(s)).toEqual([]);
  });

  it("restores a prior event context and leaves a no-op context untouched", async () => {
    const s = await seed();
    const marker = createUuidV7();
    const wrapped: OfficerSqlDatabase = {
      async transaction(work, config) {
        return database.transaction(async (tx) => {
          await tx.execute(
            sql`select set_config('magickli.officer_event_id',${marker},true)`,
          );
          const result = await work(tx);
          const [context] = await tx
            .select({
              value: sql<string>`current_setting('magickli.officer_event_id',true)`,
            })
            .from(schema.temples)
            .where(eq(schema.temples.id, s.templeId));
          expect(context.value).toBe(marker);
          return result;
        }, config);
      },
    };
    expect(await writer(s, wrapped)(request(s))).toMatchObject({ ok: true });
    expect(
      await writer(
        s,
        wrapped,
      )(request(s, [{ ...term(s), kind: "correctTerm" }], 1)),
    ).toMatchObject({ ok: true, afterRevision: 1 });
  });
});

it("atomically voids an installation and every live appointment with retained audit evidence", async () => {
  const subject = await seed(),
    execute = writer(subject);
  expect((await execute(request(subject))).ok).toBe(true);
  const correction = request(
    subject,
    [
      {
        kind: "voidTerm",
        id: subject.termId,
        reason: "Synthetic mistaken installation",
      },
    ],
    1,
  );
  const outcome = await execute(correction);
  expect(outcome).toMatchObject({
    ok: true,
    beforeRevision: 1,
    afterRevision: 2,
    replayed: false,
  });
  if (!outcome.ok) throw new Error("Expected synthetic correction");
  const result = await read(subject);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("Expected synthetic history");
  expect(result.snapshot.current).toEqual([]);
  expect(result.snapshot.history.terms).toEqual([
    expect.objectContaining({
      id: subject.termId,
      voidedAtMs: expect.any(Number),
      voidReason: "Synthetic mistaken installation",
    }),
  ]);
  expect(result.snapshot.history.appointments).toEqual([
    expect.objectContaining({
      id: subject.appointmentId,
      termId: subject.termId,
      membershipId: subject.membershipId,
      userId: subject.holderId,
      office: "stolistes",
      voidedAtMs: expect.any(Number),
      voidReason: "Synthetic mistaken installation",
    }),
  ]);
  const changes = await fixture.client.query<{
    entity_kind: string;
    entity_id: string;
  }>(
    "select entity_kind,entity_id from public.temple_officer_history_event_changes where event_id=$1 order by entity_kind",
    [outcome.eventId],
  );
  expect(changes.rows).toEqual([
    { entity_kind: "appointment", entity_id: subject.appointmentId },
    { entity_kind: "term", entity_id: subject.termId },
  ]);
  expect(await execute(correction)).toEqual({ ...outcome, replayed: true });
});

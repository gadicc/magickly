// @vitest-environment node
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTempleContextFixture } from "../../tests/templeContextFixture";
import * as schema from "../db/schema";
import { createUuidV7 } from "../lib/ids";
import { createSqlOfficerWriter } from "./officerWrite";
import { createSqlTempleContextWithdrawalService } from "./templeContextWithdrawalSql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));
let fixture: Awaited<ReturnType<typeof createTempleContextFixture>>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const queries: string[] = [];
beforeAll(async () => {
  fixture = await createTempleContextFixture();
  db = drizzle(fixture.client, {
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
async function seed(counter = true) {
  const admin = createUuidV7(),
    member = createUuidV7(),
    outsider = createUuidV7(),
    templeId = createUuidV7();
  await db.insert(schema.user).values(
    [admin, member, outsider].map((id) => ({
      id,
      name: "Synthetic",
      email: `${id}@example.invalid`,
    })),
  );
  await db.insert(schema.temples).values({
    id: templeId,
    name: "Synthetic withdrawal temple",
    slug: templeId,
  });
  const adminMembership = createUuidV7();
  await db.insert(schema.templeMemberships).values([
    {
      id: adminMembership,
      userId: admin,
      templeId,
      admin: true,
      grade: 0,
      addedAt: new Date(),
    },
    {
      id: createUuidV7(),
      userId: member,
      templeId,
      grade: 0,
      addedAt: new Date(),
    },
  ]);
  if (counter)
    await db.insert(schema.templeOfficerHistories).values({ templeId });
  let actor: string | null = admin;
  const service = createSqlTempleContextWithdrawalService(
    db,
    async () => actor,
  );
  const scope = { version: 1, expectedActorId: admin, templeId };
  const request = { ...scope, expectedGeneration: 0 };
  return {
    admin,
    member,
    outsider,
    templeId,
    adminMembership,
    service,
    scope,
    request,
    setActor(value: string | null) {
      actor = value;
    },
  };
}
async function counter(templeId: string) {
  return db
    .select()
    .from(schema.templeOfficerHistories)
    .where(eq(schema.templeOfficerHistories.templeId, templeId));
}
describe("actual migrated superseded-context withdrawal", () => {
  it("opens private metadata, advances independently, and confirms lost acknowledgments without incrementing twice", async () => {
    const s = await seed();
    expect(await s.service.open(s.scope)).toEqual({
      ok: true,
      snapshot: { version: 1, templeId: s.templeId, generation: 0 },
      unchanged: true,
    });
    expect(await s.service.withdraw(s.request)).toMatchObject({
      ok: true,
      snapshot: { generation: 1 },
      unchanged: false,
    });
    expect(await s.service.withdraw(s.request)).toMatchObject({
      ok: true,
      snapshot: { generation: 1 },
      unchanged: true,
    });
    expect(await counter(s.templeId)).toEqual([
      { templeId: s.templeId, revision: 0, contextWithdrawalGeneration: 1 },
    ]);
    expect(await db.select().from(schema.templeOfficerHistoryEvents)).toEqual(
      [],
    );
    expect(
      await s.service.withdraw({ ...s.request, expectedGeneration: 2 }),
    ).toEqual({ ok: false, code: "GENERATION_CHANGED" });
    expect(
      await s.service.withdraw({ ...s.request, expectedGeneration: 1 }),
    ).toMatchObject({
      ok: true,
      snapshot: { generation: 2 },
      unchanged: false,
    });
  });
  it("no-ops without manufacturing an unused counter", async () => {
    const s = await seed(false);
    expect(await s.service.withdraw(s.request)).toMatchObject({
      ok: true,
      snapshot: { generation: 0 },
      unchanged: true,
    });
    expect(await counter(s.templeId)).toEqual([]);
  });
  it("freshly rejects unauthenticated, changed-account, ordinary-member and nonmember calls", async () => {
    const s = await seed();
    s.setActor(null);
    expect(await s.service.withdraw(s.request)).toEqual({
      ok: false,
      code: "NOT_AUTHENTICATED",
    });
    s.setActor(s.member);
    expect(await s.service.withdraw(s.request)).toEqual({
      ok: false,
      code: "ACCOUNT_CHANGED",
    });
    expect(
      await s.service.withdraw({ ...s.request, expectedActorId: s.member }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    s.setActor(s.outsider);
    expect(
      await s.service.open({ ...s.scope, expectedActorId: s.outsider }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect((await counter(s.templeId))[0].contextWithdrawalGeneration).toBe(0);
  });
  it("rechecks global-admin membership and original open period", async () => {
    const s = await seed();
    await db
      .insert(schema.userAccess)
      .values({ userId: s.outsider, admin: true });
    s.setActor(s.outsider);
    expect(
      await s.service.withdraw({ ...s.request, expectedActorId: s.outsider }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    await db
      .insert(schema.userAccess)
      .values({ userId: s.member, admin: true });
    s.setActor(s.member);
    expect(
      await s.service.withdraw({ ...s.request, expectedActorId: s.member }),
    ).toMatchObject({ ok: true, snapshot: { generation: 1 } });
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.adminMembership));
    s.setActor(s.admin);
    expect(
      await s.service.withdraw({ ...s.request, expectedGeneration: 1 }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
  });
  it("retains the existing event-backed revision path and leaves withdrawal unchanged", async () => {
    const s = await seed();
    await s.service.withdraw(s.request);
    const write = createSqlOfficerWriter(db, async () => s.admin);
    const result = await write({
      version: 1,
      operationId: createUuidV7(),
      expectedActorId: s.admin,
      templeId: s.templeId,
      expectedRevision: 0,
      note: null,
      operations: [
        {
          kind: "addTerm",
          id: createUuidV7(),
          label: "Synthetic",
          timeZone: "UTC",
          startsAt: new Date(Date.now() - 1000).toISOString(),
          endsAt: null,
        },
      ],
    });
    expect(result).toMatchObject({ ok: true });
    expect((await counter(s.templeId))[0]).toMatchObject({
      revision: 1,
      contextWithdrawalGeneration: 1,
    });
  });
  it("uses parent/principal/counter order with no holder or ritual locks", async () => {
    const s = await seed();
    queries.length = 0;
    expect(await s.service.withdraw(s.request)).toMatchObject({ ok: true });
    const locked = queries.filter((q) => q.includes("for "));
    expect(locked[0]).toContain('from "temples"');
    expect(locked[0]).toContain("for no key update");
    expect(locked.at(-1)).toContain('from "temple_officer_histories"');
    expect(locked.at(-1)).toContain("for update");
    expect(queries.join("\n")).not.toMatch(
      /from "(?:rituals|temple_participant_settings|temple_officer_appointments)"/,
    );
  });
  it.each([
    "set context_withdrawal_generation = 2",
    "set context_withdrawal_generation = -1",
    "set context_withdrawal_generation = 1, revision = 1",
    "set revision = 1",
  ])("refuses invalid raw counter mutation %s", async (clause) => {
    const s = await seed();
    await expect(
      db.execute(
        sql.raw(
          `update public.temple_officer_histories ${clause} where temple_id='${s.templeId}'`,
        ),
      ),
    ).rejects.toMatchObject({ cause: { code: "MH001" } });
    expect((await counter(s.templeId))[0]).toMatchObject({
      revision: 0,
      contextWithdrawalGeneration: 0,
    });
  });
  it("refuses reset, erase, nonzero insertion and exhausted advance", async () => {
    const s = await seed();
    await s.service.withdraw(s.request);
    await expect(
      db.execute(
        sql`update public.temple_officer_histories set context_withdrawal_generation=0 where temple_id=${s.templeId}`,
      ),
    ).rejects.toThrow();
    await expect(
      db
        .delete(schema.templeOfficerHistories)
        .where(eq(schema.templeOfficerHistories.templeId, s.templeId)),
    ).rejects.toThrow();
    const empty = await seed(false);
    await expect(
      db
        .insert(schema.templeOfficerHistories)
        .values({ templeId: empty.templeId, contextWithdrawalGeneration: 1 }),
    ).rejects.toThrow();
    // Owner-only corruption control exercises the otherwise unreachable int ceiling.
    await fixture.client.exec(
      "alter table public.temple_officer_histories disable trigger temple_officer_counter_guard",
    );
    try {
      await db
        .update(schema.templeOfficerHistories)
        .set({ contextWithdrawalGeneration: 2147483647 })
        .where(eq(schema.templeOfficerHistories.templeId, s.templeId));
    } finally {
      await fixture.client.exec(
        "alter table public.temple_officer_histories enable trigger temple_officer_counter_guard",
      );
    }
    expect(
      await s.service.withdraw({
        ...s.request,
        expectedGeneration: 2147483647,
      }),
    ).toEqual({ ok: false, code: "GENERATION_EXHAUSTED" });
    expect(await s.service.withdraw(s.request)).toMatchObject({
      ok: true,
      unchanged: true,
    });
  });
});

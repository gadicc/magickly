// @vitest-environment node

import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTempleOfficerAdminFixture } from "../../tests/templeOfficerAdminFixture";
import * as schema from "../db/schema";
import { createUuidV7 } from "../lib/ids";
import { createSqlOfficerReader, type OfficerSqlDatabase } from "./officerRead";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));

let fixture: Awaited<ReturnType<typeof createTempleOfficerAdminFixture>>;
const queries: string[] = [];
let read: ReturnType<typeof createSqlOfficerReader>;
beforeAll(async () => {
  fixture = await createTempleOfficerAdminFixture();
  const db = drizzle(fixture.client, {
    schema,
    logger: {
      logQuery(query) {
        queries.push(query);
      },
    },
  });
  read = createSqlOfficerReader(db);
});
afterAll(async () => {
  await fixture?.close();
});
type Transaction = Parameters<
  Parameters<typeof fixture.client.transaction>[0]
>[0];

async function seed(target = fixture) {
  const adminId = createUuidV7(),
    holderId = createUuidV7(),
    templeId = createUuidV7();
  const adminMembershipId = createUuidV7(),
    membershipId = createUuidV7();
  await target.db.insert(schema.user).values([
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
  await target.db.insert(schema.temples).values({
    id: templeId,
    name: "Synthetic officer read",
    slug: `officer-read-${templeId}`,
  });
  await target.db.insert(schema.templeMemberships).values([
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
    adminMembershipId,
    membershipId,
    termId: createUuidV7(),
    appointmentId: createUuidV7(),
  };
}
type Seed = Awaited<ReturnType<typeof seed>>;
async function publish(
  s: Seed,
  write: (tx: Transaction) => Promise<void>,
  target = fixture,
) {
  await target.client.transaction(async (tx) => {
    await tx.query(
      "insert into public.temple_officer_histories(temple_id) values($1) on conflict do nothing",
      [s.templeId],
    );
    const before = Number(
      (
        await tx.query<{ revision: number }>(
          "select revision from public.temple_officer_histories where temple_id=$1 for update",
          [s.templeId],
        )
      ).rows[0].revision,
    );
    const eventId = createUuidV7();
    await tx.query(
      "insert into public.temple_officer_history_events(id,temple_id,before_revision,after_revision,kind,actor_id,operation_id,request_hash) values($1,$2,$3,$4,'command',$5,$6,$7)",
      [
        eventId,
        s.templeId,
        before,
        before + 1,
        s.adminId,
        createUuidV7(),
        "a".repeat(64),
      ],
    );
    await tx.query("select set_config('magickli.officer_event_id',$1,true)", [
      eventId,
    ]);
    await write(tx);
    await tx.query(
      "update public.temple_officer_histories set revision=$2 where temple_id=$1",
      [s.templeId, before + 1],
    );
  });
}
async function install(
  s: Seed,
  start = "2020-01-01T00:00:00.000Z",
  end: string | null = null,
  target = fixture,
) {
  await publish(
    s,
    async (tx) => {
      await tx.query(
        "insert into public.temple_officer_terms(id,temple_id,label,time_zone,starts_at,ends_at) values($1,$2,'Synthetic installation','Asia/Jerusalem',$3,$4)",
        [s.termId, s.templeId, start, end],
      );
      await tx.query(
        "insert into public.temple_officer_appointments(id,temple_id,term_id,membership_id,user_id,office) values($1,$2,$3,$4,$5,'stolistes')",
        [s.appointmentId, s.templeId, s.termId, s.membershipId, s.holderId],
      );
    },
    target,
  );
}

describe("authorized transactional officer snapshots", () => {
  it("reads a fresh temple as revision zero without creating a counter or receipt", async () => {
    const s = await seed();
    const result = await read(s.adminId, s.templeId);
    expect(result).toMatchObject({
      ok: true,
      snapshot: {
        templeId: s.templeId,
        revision: 0,
        history: { terms: [], appointments: [] },
        current: [],
      },
    });
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_histories where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_history_events where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
  });

  it("authorizes before reading any officer facts and hides missing/unauthorized temples equally", async () => {
    const s = await seed();
    await install(s);
    queries.length = 0;
    expect(await read(s.holderId, s.templeId)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(
      queries.some(
        (query) =>
          query.includes('"temple_officer_') ||
          query.includes('"temple_membership_periods"') ||
          query.includes('"user_profile"') ||
          (query.includes('"auth_user"') && query.includes('"name"')),
      ),
    ).toBe(false);
    expect(await read(s.holderId, createUuidV7())).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    queries.length = 0;
    expect(await read(null, s.templeId)).toEqual({
      ok: false,
      code: "NOT_AUTHENTICATED",
    });
    expect(await read("not-an-actor", s.templeId)).toEqual({
      ok: false,
      code: "NOT_AUTHENTICATED",
    });
    expect(
      await read("019B0850-0000-7000-8000-000000000001", s.templeId),
    ).toEqual({ ok: false, code: "NOT_AUTHENTICATED" });
    expect(queries).toEqual([]);
    expect(await read(createUuidV7(), s.templeId)).toEqual({
      ok: false,
      code: "NOT_AUTHENTICATED",
    });
    expect(queries.some((query) => query.includes('"temple_officer_'))).toBe(
      false,
    );
  });

  it("permits a current global administrator without creating a temple membership", async () => {
    const s = await seed(),
      globalId = createUuidV7();
    await install(s);
    await fixture.db.insert(schema.user).values({
      id: globalId,
      name: "Synthetic global admin",
      email: `${globalId}@example.invalid`,
    });
    await fixture.db
      .insert(schema.userAccess)
      .values({ userId: globalId, admin: true });
    expect(await read(globalId, s.templeId)).toMatchObject({
      ok: true,
      snapshot: { revision: 1 },
    });
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_memberships where user_id=$1",
          [globalId],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
  });

  it("returns private domain facts and a current roster at database time, without copied profiles or SQL metadata", async () => {
    const s = await seed();
    await install(s);
    queries.length = 0;
    const result = await read(s.adminId, s.templeId);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected synthetic snapshot");
    expect(Number.isSafeInteger(result.snapshot.serverTimeMs)).toBe(true);
    expect(queries.some((query) => query.includes("clock_timestamp()"))).toBe(
      true,
    );
    expect(JSON.stringify(result.snapshot)).not.toContain(s.holderId);
    expect(result.snapshot.current).toMatchObject([
      { office: "stolistes", membershipId: s.membershipId },
    ]);
    expect(result.snapshot.history.appointments[0]).toEqual({
      id: s.appointmentId,
      termId: s.termId,
      membershipId: s.membershipId,
      office: "stolistes",
    });
    for (const key of [
      "name",
      "email",
      "grade",
      "admin",
      "motto",
      "createdAt",
      "updatedAt",
      "joinPass",
    ])
      expect(Object.hasOwn(result.snapshot.history.appointments[0], key)).toBe(
        false,
      );
    const templeLock = queries.findIndex(
      (query) =>
        query.includes('from "temples"') && query.includes("for share"),
    );
    const actorLock = queries.findIndex(
      (query) =>
        query.includes('from "auth_user"') && query.includes("for key share"),
    );
    const counterLock = queries.findIndex(
      (query) =>
        query.includes('from "temple_officer_histories"') &&
        query.includes("for share"),
    );
    const accessLock = queries.findIndex(
      (query) =>
        query.includes('from "user_access"') && query.includes("for share"),
    );
    const membershipLock = queries.findIndex(
      (query) =>
        query.includes('from "temple_memberships"') &&
        query.includes("for share"),
    );
    expect(templeLock).toBeGreaterThanOrEqual(0);
    expect(actorLock).toBeGreaterThan(templeLock);
    expect(counterLock).toBeGreaterThan(actorLock);
    expect(accessLock).toBeGreaterThan(actorLock);
    expect(membershipLock).toBeGreaterThan(accessLock);
    expect(counterLock).toBeGreaterThan(membershipLock);
    expect(
      queries.some((query) => /\b(?:insert|update|delete)\b/i.test(query)),
    ).toBe(false);
  });

  it.each([
    ["2020-01-01T00:00:00.000Z", "2021-01-01T00:00:00.000Z"],
    ["2099-01-01T00:00:00.000Z", null],
  ])(
    "retains expired/future service without selecting it (%s)",
    async (start, end) => {
      const s = await seed();
      await install(s, start!, end);
      const result = await read(s.adminId, s.templeId);
      expect(result).toMatchObject({
        ok: true,
        snapshot: { revision: 1, current: [] },
      });
      if (!result.ok) throw new Error("Expected synthetic snapshot");
      expect(result.snapshot.history.terms).toHaveLength(1);
      expect(result.snapshot.history.appointments).toHaveLength(1);
    },
  );

  it.each(["cancel", "void"])(
    "retains %s facts and reasons while excluding them from current service",
    async (operation) => {
      const s = await seed();
      await install(s, "2099-01-01T00:00:00.000Z");
      await publish(s, async (tx) => {
        await tx.query(
          operation === "cancel"
            ? "update public.temple_officer_appointments set cancelled_at=date_trunc('milliseconds',clock_timestamp()) where id=$1"
            : "update public.temple_officer_appointments set voided_at=date_trunc('milliseconds',clock_timestamp()),void_reason='Synthetic correction' where id=$1",
          [s.appointmentId],
        );
      });
      const result = await read(s.adminId, s.templeId);
      expect(result).toMatchObject({
        ok: true,
        snapshot: { revision: 2, current: [] },
      });
      if (!result.ok) throw new Error("Expected synthetic snapshot");
      expect(result.snapshot.history.appointments[0]).toMatchObject(
        operation === "cancel"
          ? { cancelledAtMs: expect.any(Number) }
          : {
              voidedAtMs: expect.any(Number),
              voidReason: "Synthetic correction",
            },
      );
    },
  );

  it("keeps the original enrollment after departure/rejoin and never revives it", async () => {
    const s = await seed();
    await install(s);
    await fixture.db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    await fixture.db.insert(schema.templeMemberships).values({
      id: createUuidV7(),
      userId: s.holderId,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    const result = await read(s.adminId, s.templeId);
    expect(result).toMatchObject({
      ok: true,
      snapshot: { revision: 2, current: [] },
    });
    if (!result.ok) throw new Error("Expected synthetic snapshot");
    expect(result.snapshot.history.appointments[0]).toMatchObject({
      membershipId: s.membershipId,
      endsAtMs: expect.any(Number),
    });
  });

  it("resolves exact collection-scoped legacy routes without changing their spelling", async () => {
    const s = await seed(),
      alias = `legacy ${s.templeId}`;
    await install(s);
    await fixture.db.insert(schema.legacyIdAliases).values({
      sourceSystem: "mongodb",
      entityType: "temples",
      legacyIdType: "string",
      legacyIdValue: alias,
      canonicalId: s.templeId,
    });
    expect(await read(s.adminId, alias)).toMatchObject({
      ok: true,
      snapshot: { templeId: s.templeId },
    });
    expect(await read(s.adminId, alias.toUpperCase())).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    await fixture.db.insert(schema.legacyIdAliases).values({
      sourceSystem: "mongodb",
      entityType: "users",
      legacyIdType: "string",
      legacyIdValue: `wrong-${alias}`,
      canonicalId: s.templeId,
    });
    expect(await read(s.adminId, `wrong-${alias}`)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });

  it.each(["overlap", "reserved-office", "revived-closed-service"])(
    "fails closed on deliberately invalid stored history: %s",
    async (fault) => {
      const s = await seed();
      await install(s);
      if (fault === "revived-closed-service")
        await fixture.client.query(
          "delete from public.temple_memberships where id=$1",
          [s.membershipId],
        );
      await publish(s, async (tx) => {
        if (fault === "overlap")
          await tx.query(
            "insert into public.temple_officer_terms(id,temple_id,label,time_zone,starts_at) values($1,$2,'Synthetic overlap','UTC','2020-01-01T00:00:00Z')",
            [createUuidV7(), s.templeId],
          );
        else if (fault === "reserved-office") {
          // Deliberate owner-only SQL skips the application graph validator.
          await tx.query(
            "insert into public.temple_officer_appointments(id,temple_id,term_id,membership_id,user_id,office) values($1,$2,$3,$4,$5,'all')",
            [createUuidV7(), s.templeId, s.termId, s.membershipId, s.holderId],
          );
        } else
          await tx.query(
            "update public.temple_officer_appointments set ends_at=null where id=$1",
            [s.appointmentId],
          );
      });
      expect(await read(s.adminId, s.templeId)).toEqual({
        ok: false,
        code: "INVALID_HISTORY",
      });
      queries.length = 0;
      expect(await read(s.holderId, s.templeId)).toEqual({
        ok: false,
        code: "NOT_FOUND",
      });
      expect(
        queries.some(
          (query) =>
            query.includes('"temple_officer_') ||
            query.includes('"temple_membership_periods"') ||
            query.includes('"user_profile"') ||
            (query.includes('"auth_user"') && query.includes('"name"')),
        ),
      ).toBe(false);
    },
  );

  it("revalidates current administration instead of using earlier successful reads", async () => {
    const s = await seed();
    await install(s);
    expect(await read(s.adminId, s.templeId)).toMatchObject({ ok: true });
    await fixture.client.query(
      "update public.temple_memberships set admin=false where id=$1",
      [s.adminMembershipId],
    );
    expect(await read(s.adminId, s.templeId)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });

  it("returns no private connection details when the database is unavailable", async () => {
    const broken: OfficerSqlDatabase = {
      async transaction() {
        throw new Error("SYNTHETIC_PRIVATE_CONNECTION_DETAIL");
      },
    };
    expect(
      await createSqlOfficerReader(broken)(createUuidV7(), createUuidV7()),
    ).toEqual({ ok: false, code: "UNAVAILABLE" });
  });

  it("rejects a closed period that still has the same active grant", async () => {
    const s = await seed();
    await install(s);
    await fixture.client.query(
      "update public.temple_membership_periods set left_at=greatest(recorded_at,entered_at,date_trunc('milliseconds',clock_timestamp())) where membership_id=$1",
      [s.membershipId],
    );
    expect(await read(s.adminId, s.templeId)).toEqual({
      ok: false,
      code: "INVALID_HISTORY",
    });
  });

  it("maps a real driver permission error after counter locking to a safe unavailable result", async () => {
    const s = await seed();
    await install(s);
    const role = `officer_read_${createUuidV7().replaceAll("-", "")}`;
    await fixture.client.exec(
      `create role ${role} nologin nosuperuser nobypassrls`,
    );
    await fixture.client.exec(`grant usage on schema public to ${role}`);
    await fixture.client.exec(
      `grant select on public.auth_user,public.user_access,public.temples,public.temple_memberships,public.temple_officer_histories to ${role}`,
    );
    await fixture.client.exec(
      `grant update(name) on public.auth_user,public.temples to ${role}`,
    );
    await fixture.client.exec(
      `grant update(admin) on public.user_access to ${role}`,
    );
    await fixture.client.exec(
      `grant update(grade) on public.temple_memberships to ${role}`,
    );
    await fixture.client.exec(
      `grant update(revision) on public.temple_officer_histories to ${role}`,
    );
    const logged = drizzle(fixture.client, {
      schema,
      logger: {
        logQuery(query) {
          queries.push(query);
        },
      },
    });
    let underlyingFailure: unknown;
    const restricted: OfficerSqlDatabase = {
      transaction(work, config) {
        return logged.transaction(async (tx) => {
          // Role name is locally generated synthetic fixture data, never request text.
          await tx.execute(sql.raw(`set local role ${role}`));
          try {
            return await work(tx);
          } catch (error) {
            underlyingFailure = error;
            throw error;
          }
        }, config);
      },
    };
    queries.length = 0;
    expect(
      await createSqlOfficerReader(restricted)(s.adminId, s.templeId),
    ).toEqual({ ok: false, code: "UNAVAILABLE" });
    expect(underlyingFailure).toMatchObject({ cause: { code: "42501" } });
    expect(
      queries.some(
        (query) =>
          query.includes('from "temple_officer_histories"') &&
          query.includes("for share"),
      ),
    ).toBe(true);
    expect(
      queries.some((query) => query.includes('from "temple_officer_terms"')),
    ).toBe(true);
    expect(await read(s.adminId, s.templeId)).toMatchObject({
      ok: true,
      snapshot: { revision: 1 },
    });
  });

  it("does not classify arbitrary backend code properties as authorization failures", async () => {
    const broken: OfficerSqlDatabase = {
      async transaction() {
        throw Object.assign(new Error("SYNTHETIC_BACKEND_FAILURE"), {
          code: "NOT_AUTHORIZED",
        });
      },
    };
    expect(
      await createSqlOfficerReader(broken)(createUuidV7(), createUuidV7()),
    ).toEqual({ ok: false, code: "UNAVAILABLE" });
  });
});

async function adminSnapshot(s: Seed) {
  const result = await read(s.adminId, s.templeId);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.code);
  return result.snapshot;
}

it("lists current unappointed choices at revision zero with only display fields", async () => {
  const s = await seed();
  queries.length = 0;
  const snapshot = await adminSnapshot(s);
  expect(snapshot.revision).toBe(0);
  expect(snapshot.members).toEqual(
    [
      {
        membershipId: s.adminMembershipId,
        displayName: "Synthetic admin",
        motto: null,
        currentMember: true,
      },
      {
        membershipId: s.membershipId,
        displayName: "Synthetic officer",
        motto: null,
        currentMember: true,
      },
    ].sort((a, b) => (a.membershipId < b.membershipId ? -1 : 1)),
  );
  const metadataQueries = queries.filter(
    (query) => query.startsWith("select ") && query.includes('"user_profile"'),
  );
  expect(metadataQueries).toHaveLength(1);
  for (const query of metadataQueries) {
    expect(query).not.toMatch(/"(?:email|provider|grade|admin)"|\*/i);
    expect(query).not.toMatch(
      /\bfor\s+(?:update|share|key\s+share|no\s+key\s+update)\b/i,
    );
    expect(query).not.toContain('"auth_account"');
    expect(query).not.toContain('"legacy_');
  }
  for (const member of snapshot.members)
    expect(Object.keys(member).sort()).toEqual([
      "currentMember",
      "displayName",
      "membershipId",
      "motto",
    ]);
});

it("uses nonblank current display names and retained-period mottos without refusing blank labels", async () => {
  const s = await seed();
  await fixture.db.insert(schema.userProfile).values([
    { userId: s.adminId, displayName: "  Synthetic profile admin  " },
    { userId: s.holderId, displayName: "   " },
  ]);
  await fixture.db
    .update(schema.templeMemberships)
    .set({ motto: "  Synthetic temple motto  " })
    .where(eq(schema.templeMemberships.id, s.membershipId));
  const snapshot = await adminSnapshot(s);
  expect(
    snapshot.members.find((row) => row.membershipId === s.adminMembershipId),
  ).toMatchObject({ displayName: "Synthetic profile admin", motto: null });
  expect(
    snapshot.members.find((row) => row.membershipId === s.membershipId),
  ).toMatchObject({
    displayName: "Synthetic officer",
    motto: "Synthetic temple motto",
  });
  await fixture.db
    .update(schema.user)
    .set({ name: " \t " })
    .where(eq(schema.user.id, s.holderId));
  await fixture.db
    .update(schema.templeMemberships)
    .set({ motto: "   " })
    .where(eq(schema.templeMemberships.id, s.membershipId));
  expect(
    (await adminSnapshot(s)).members.find(
      (row) => row.membershipId === s.membershipId,
    ),
  ).toMatchObject({ displayName: "", motto: null, currentMember: true });
});

it("includes only this temple's current and referenced former enrollments", async () => {
  const s = await seed(),
    foreign = await seed();
  await install(s);
  await install(foreign);
  await fixture.db.insert(schema.userProfile).values({
    userId: foreign.holderId,
    displayName: "Synthetic foreign hidden profile",
  });
  const formerId = createUuidV7(),
    formerMembership = createUuidV7();
  await fixture.db.insert(schema.user).values({
    id: formerId,
    name: "Synthetic unreferenced former",
    email: `${formerId}@example.invalid`,
  });
  await fixture.db.insert(schema.templeMemberships).values({
    id: formerMembership,
    userId: formerId,
    templeId: s.templeId,
    grade: 0,
    addedAt: new Date(),
  });
  await fixture.db
    .delete(schema.templeMemberships)
    .where(eq(schema.templeMemberships.id, formerMembership));
  const snapshot = await adminSnapshot(s);
  expect(snapshot.members.map((row) => row.membershipId).sort()).toEqual(
    [s.adminMembershipId, s.membershipId].sort(),
  );
  const encoded = JSON.stringify(snapshot.members);
  for (const privateValue of [
    foreign.membershipId,
    foreign.adminMembershipId,
    "Synthetic foreign hidden profile",
    formerMembership,
    "Synthetic unreferenced former",
  ])
    expect(encoded).not.toContain(privateValue);
  const metadataQueries = queries.filter(
    (query) => query.startsWith("select ") && query.includes('"user_profile"'),
  );
  for (const query of metadataQueries) {
    expect(query).not.toMatch(/"(?:email|provider|grade|admin)"|\*/i);
    expect(query).not.toMatch(
      /\bfor\s+(?:update|share|key\s+share|no\s+key\s+update)\b/i,
    );
  }
});

it("keeps old and rejoined labels distinct and offers only the new enrollment", async () => {
  const s = await seed();
  await fixture.db
    .update(schema.templeMemberships)
    .set({ motto: "Synthetic former motto" })
    .where(eq(schema.templeMemberships.id, s.membershipId));
  await install(s);
  await fixture.db
    .delete(schema.templeMemberships)
    .where(eq(schema.templeMemberships.id, s.membershipId));
  const rejoined = createUuidV7();
  await fixture.db.insert(schema.templeMemberships).values({
    id: rejoined,
    userId: s.holderId,
    templeId: s.templeId,
    grade: 0,
    admin: false,
    addedAt: new Date(),
    motto: "Synthetic rejoined motto",
  });
  const snapshot = await adminSnapshot(s);
  expect(snapshot.current).toEqual([]);
  expect(
    snapshot.members.find((row) => row.membershipId === s.membershipId),
  ).toEqual({
    membershipId: s.membershipId,
    displayName: "Synthetic officer",
    motto: "Synthetic former motto",
    currentMember: false,
  });
  expect(snapshot.members.find((row) => row.membershipId === rejoined)).toEqual(
    {
      membershipId: rejoined,
      displayName: "Synthetic officer",
      motto: "Synthetic rejoined motto",
      currentMember: true,
    },
  );
  expect(
    snapshot.members
      .filter(
        (row) =>
          row.currentMember &&
          [s.membershipId, rejoined].includes(row.membershipId),
      )
      .map((row) => row.membershipId),
  ).toEqual([rejoined]);
});

it.each(["missing", "closed", "wrong-user", "wrong-temple"] as const)(
  "refuses the whole snapshot for an unappointed current member's %s original period",
  async (kind) => {
    const s = await seed(),
      foreign = await seed();
    if (kind === "missing")
      await fixture.client.query(
        "delete from public.temple_membership_periods where membership_id=$1",
        [s.membershipId],
      );
    else if (kind === "closed")
      await fixture.client.query(
        "update public.temple_membership_periods set left_at=greatest(recorded_at,entered_at,date_trunc('milliseconds',clock_timestamp())) where membership_id=$1",
        [s.membershipId],
      );
    else if (kind === "wrong-user")
      await fixture.client.query(
        "update public.temple_membership_periods set user_id=$2 where membership_id=$1",
        [s.membershipId, foreign.holderId],
      );
    else
      await fixture.client.query(
        "update public.temple_membership_periods set temple_id=$2 where membership_id=$1",
        [s.membershipId, foreign.templeId],
      );
    expect(await read(s.adminId, s.templeId)).toEqual({
      ok: false,
      code: "INVALID_HISTORY",
    });
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_histories where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
  },
);

it.each(["current", "referenced former"] as const)(
  "does not silently drop a %s enrollment with a missing auth row in a corrupt fixture",
  async (kind) => {
    const s = await seed();
    if (kind === "referenced former") {
      await install(s);
      await fixture.db
        .delete(schema.templeMemberships)
        .where(eq(schema.templeMemberships.id, s.membershipId));
    }
    // Owner-only invalid-state injection disables all auth_user triggers, then
    // restores them. Membership capture stays on. Repair the synthetic auth row
    // afterwards too, so no orphan can affect a later test in this shared engine.
    await fixture.client.exec(
      "alter table public.auth_user disable trigger all",
    );
    try {
      await fixture.client.query("delete from public.auth_user where id=$1", [
        s.holderId,
      ]);
    } finally {
      await fixture.client.exec(
        "alter table public.auth_user enable trigger all",
      );
    }
    try {
      expect(await read(s.adminId, s.templeId)).toEqual({
        ok: false,
        code: "INVALID_HISTORY",
      });
    } finally {
      await fixture.db.insert(schema.user).values({
        id: s.holderId,
        name: "Synthetic officer",
        email: `${s.holderId}@example.invalid`,
      });
    }
  },
);

it("does not read or reveal later profile names for a departed referenced member", async () => {
  const s = await seed();
  await fixture.db.insert(schema.userProfile).values({
    userId: s.holderId,
    displayName: "Synthetic departure-time name",
  });
  await fixture.db
    .update(schema.templeMemberships)
    .set({ motto: "Synthetic retained historical motto" })
    .where(eq(schema.templeMemberships.id, s.membershipId));
  await install(s);
  await fixture.db
    .delete(schema.templeMemberships)
    .where(eq(schema.templeMemberships.id, s.membershipId));
  await fixture.db
    .update(schema.userProfile)
    .set({ displayName: "Synthetic later private name" })
    .where(eq(schema.userProfile.userId, s.holderId));
  await fixture.db
    .update(schema.user)
    .set({ name: "Synthetic later private auth name" })
    .where(eq(schema.user.id, s.holderId));
  queries.length = 0;
  const snapshot = await adminSnapshot(s);
  expect(
    snapshot.members.find((row) => row.membershipId === s.membershipId),
  ).toEqual({
    membershipId: s.membershipId,
    displayName: "Synthetic departure-time name",
    motto: "Synthetic retained historical motto",
    currentMember: false,
  });
  expect(JSON.stringify(snapshot.members)).not.toContain(
    "Synthetic later private",
  );
  const historicalQueries = queries.filter((query) =>
    query.includes('from "temple_membership_periods"'),
  );
  expect(historicalQueries).toHaveLength(1);
  for (const query of historicalQueries) {
    expect(query).not.toContain('"user_profile"');
    expect(query).not.toContain('"auth_user"."name"');
  }
});

it("keeps a pre0035 departed officer name unknown after migration and late profile edits", async () => {
  let subject: Seed | undefined;
  const upgraded = await createTempleOfficerAdminFixture(async (old) => {
    subject = await seed(old);
    await old.db
      .update(schema.templeMemberships)
      .set({ motto: "Synthetic old unknown motto" })
      .where(eq(schema.templeMemberships.id, subject.membershipId));
    await install(subject, "2020-01-01T00:00:00.000Z", null, old);
    await old.db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, subject.membershipId));
  });
  try {
    if (!subject) throw new Error("Missing synthetic legacy subject");
    await upgraded.db.insert(schema.userProfile).values({
      userId: subject.holderId,
      displayName: "Synthetic later private profile",
    });
    const result = await createSqlOfficerReader(upgraded.db)(
      subject.adminId,
      subject.templeId,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected upgraded snapshot");
    expect(
      result.snapshot.members.find(
        (row) => row.membershipId === subject!.membershipId,
      ),
    ).toEqual({
      membershipId: subject.membershipId,
      displayName: "",
      motto: "Synthetic old unknown motto",
      currentMember: false,
    });
  } finally {
    await upgraded.close();
  }
});

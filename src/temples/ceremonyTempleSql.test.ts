// @vitest-environment node
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createCeremonyServiceSubject } from "../../tests/ceremonyServiceFixtures";
import { createTempleCeremonyFixture } from "../../tests/templeCeremonyFixture";
import * as schema from "../db/schema";
import { createUuidV7 as id } from "../lib/ids";
import { createSqlCeremonyTempleDirectory } from "./ceremonyTempleSql";
import type { OfficerSqlDatabase } from "./officerRead";

vi.mock("server-only", () => ({}));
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
const request = (actor: string) => ({
  version: 1,
  requestId: id(),
  expectedActorId: actor,
});
it("projects only current own temple IDs/names, with no artifact query or privileged fields", async () => {
  const s = await seed();
  queries.length = 0;
  const reply = await createSqlCeremonyTempleDirectory(
    db,
    async () => s.member,
  )(request(s.member));
  expect(reply).toMatchObject({
    kind: "available",
    temples: [{ templeId: s.templeId, name: "Synthetic ceremony temple" }],
  });
  if (reply?.kind !== "available") throw Error("Synthetic directory refused");
  expect(Object.keys(reply.temples[0]).sort()).toEqual(["name", "templeId"]);
  const query = queries.find((q) => q.includes('"temple_membership_periods"'))!;
  expect(query).toBeDefined();
  expect(query).toContain('"left_at" is null');
  expect(query).toContain('case when octet_length("temples"."name")');
  expect(query).toContain("else null end");
  expect(query.slice(0, query.indexOf(" from "))).not.toMatch(
    /slug|grade|admin|motto|source|artifact/,
  );
  expect(queries.join(" ")).not.toMatch(
    /rituals|compiled_artifacts|for (?:share|update)/,
  );
});
it("denies missing and mismatched verified actors, and gives outsiders no global-admin bypass", async () => {
  const s = await seed(),
    input = request(s.member);
  expect(
    await createSqlCeremonyTempleDirectory(db, async () => null)(input),
  ).toMatchObject({ kind: "authentication-required" });
  expect(
    await createSqlCeremonyTempleDirectory(db, async () => s.admin)(input),
  ).toMatchObject({ kind: "authentication-required" });
  await db
    .insert(schema.userAccess)
    .values({ userId: s.outsider, admin: true });
  expect(
    await createSqlCeremonyTempleDirectory(
      db,
      async () => s.outsider,
    )(request(s.outsider)),
  ).toMatchObject({ kind: "available", temples: [] });
  expect(
    await createSqlCeremonyTempleDirectory(
      db,
      async () => s.member,
    )({ ...input, extra: true }),
  ).toBeNull();
});
it("requires a matching open period even while the projection remains", async () => {
  const s = await seed();
  await db
    .update(schema.templeMembershipPeriods)
    .set({ leftAt: sql`greatest(clock_timestamp(), recorded_at)` })
    .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
  expect(
    await createSqlCeremonyTempleDirectory(
      db,
      async () => s.member,
    )(request(s.member)),
  ).toMatchObject({ kind: "available", temples: [] });
});
it("returns unavailable for too many rows, huge raw names or escaped/multibyte whole-wire overflow", async () => {
  const s = await seed();
  const templeRows = Array.from({ length: 127 }, (_, i) => ({
    id: id(),
    name: `Synthetic ${String(i).padStart(3, "0")}`,
    slug: id(),
  }));
  await db.insert(schema.temples).values(templeRows);
  await db.insert(schema.templeMemberships).values(
    templeRows.map((t) => ({
      id: id(),
      userId: s.member,
      templeId: t.id,
      grade: 0,
      addedAt: new Date(),
    })),
  );
  const list = createSqlCeremonyTempleDirectory(db, async () => s.member);
  const valid = await list(request(s.member));
  expect(valid?.kind).toBe("available");
  if (valid?.kind !== "available") throw Error("Synthetic directory refused");
  expect(valid.temples).toHaveLength(128);
  const first = templeRows[0];
  for (const name of [
    "x".repeat(65537),
    "\\".repeat(32768),
    "א".repeat(32768),
  ]) {
    await db
      .update(schema.temples)
      .set({ name })
      .where(eq(schema.temples.id, first.id));
    expect(await list(request(s.member))).toMatchObject({
      kind: "temporarily-unavailable",
    });
  }
  await db
    .update(schema.temples)
    .set({ name: "Synthetic restored" })
    .where(eq(schema.temples.id, first.id));
  const extra = { id: id(), name: "Synthetic overflow", slug: id() };
  await db.insert(schema.temples).values(extra);
  await db.insert(schema.templeMemberships).values({
    id: id(),
    userId: s.member,
    templeId: extra.id,
    grade: 0,
    addedAt: new Date(),
  });
  expect(await list(request(s.member))).toMatchObject({
    kind: "temporarily-unavailable",
  });
});

it("observes a period closed earlier in the same outer transaction", async () => {
  const s = await seed();
  await db.transaction(async (tx) => {
    await tx
      .update(schema.templeMembershipPeriods)
      .set({ leftAt: sql`greatest(clock_timestamp(), recorded_at)` })
      .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
    const directory = createSqlCeremonyTempleDirectory(
      tx as unknown as OfficerSqlDatabase,
      async () => s.member,
    );
    expect(await directory(request(s.member))).toMatchObject({
      kind: "available",
      temples: [],
    });
  });
});

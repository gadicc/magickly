// @vitest-environment node
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTempleRitualOfficeMappingFixture } from "../../tests/templeRitualOfficeMappingFixture";
import * as schema from "../db/schema";
import { createUuidV7 } from "../lib/ids";

let fixture: Awaited<ReturnType<typeof createTempleRitualOfficeMappingFixture>>;
let db: ReturnType<typeof drizzle<typeof schema>>;
beforeAll(async () => {
  fixture = await createTempleRitualOfficeMappingFixture();
  db = drizzle(fixture.client, { schema });
});
afterAll(async () => {
  await fixture?.close();
});
async function seed() {
  const templeId = createUuidV7(),
    ritualId = createUuidV7();
  await db.insert(schema.temples).values({
    id: templeId,
    name: "Synthetic mapping temple",
    slug: `mapping-schema-${templeId}`,
  });
  await db.insert(schema.rituals).values({
    id: ritualId,
    title: "Synthetic mapping shell",
    scope: "public",
  });
  return {
    templeId,
    ritualId,
    schemaVersion: 1,
    revision: 1,
    bindingSchemaSha256: null,
    overrides: {},
  };
}
describe("actual0037 current office mapping storage", () => {
  it("upgrades under a locked-down search path and stores reset without a schema hash", async () => {
    const input = await seed();
    await db.insert(schema.templeRitualOfficeMappings).values(input);
    const [row] = await db
      .select()
      .from(schema.templeRitualOfficeMappings)
      .where(eq(schema.templeRitualOfficeMappings.templeId, input.templeId));
    expect(row).toMatchObject(input);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });
  it.each([
    { schemaVersion: 2 },
    { revision: 0 },
    { bindingSchemaSha256: "a".repeat(64) },
    { overrides: { stolistes: null } },
    { overrides: [] },
    { overrides: "value" },
    { overrides: { stolistes: null }, bindingSchemaSha256: "A".repeat(64) },
    {
      overrides: { ["x".repeat(16384)]: "sentinel" },
      bindingSchemaSha256: "a".repeat(64),
    },
  ])("refuses structurally invalid stored state %j", async (change) => {
    const input = await seed();
    await expect(
      db
        .insert(schema.templeRitualOfficeMappings)
        .values({ ...input, ...change }),
    ).rejects.toThrow();
  });
  it("accepts schema-bound overrides and enforces one row per exact temple/ritual", async () => {
    const input = {
      ...(await seed()),
      overrides: { stolistes: null },
      bindingSchemaSha256: "a".repeat(64),
    };
    await db.insert(schema.templeRitualOfficeMappings).values(input);
    await expect(
      db.insert(schema.templeRitualOfficeMappings).values(input),
    ).rejects.toThrow();
  });
  it("cascades current configuration on hard ritual deletion without deleting its temple", async () => {
    const input = await seed();
    await db.insert(schema.templeRitualOfficeMappings).values(input);
    await db
      .delete(schema.rituals)
      .where(eq(schema.rituals.id, input.ritualId));
    expect(
      await db
        .select()
        .from(schema.templeRitualOfficeMappings)
        .where(eq(schema.templeRitualOfficeMappings.templeId, input.templeId)),
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(schema.temples)
        .where(eq(schema.temples.id, input.templeId)),
    ).toHaveLength(1);
  });
  it("cascades current configuration on an otherwise-empty temple's hard deletion", async () => {
    const input = await seed();
    await db.insert(schema.templeRitualOfficeMappings).values(input);
    await db
      .delete(schema.temples)
      .where(eq(schema.temples.id, input.templeId));
    expect(
      await db
        .select()
        .from(schema.templeRitualOfficeMappings)
        .where(eq(schema.templeRitualOfficeMappings.ritualId, input.ritualId)),
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(schema.rituals)
        .where(eq(schema.rituals.id, input.ritualId)),
    ).toHaveLength(1);
  });
});

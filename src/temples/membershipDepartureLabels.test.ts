// @vitest-environment node

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTempleOfficerAdminFixture } from "../../tests/templeOfficerAdminFixture";
import * as schema from "../db/schema";
import { createUuidV7 } from "../lib/ids";

let fixture: Awaited<ReturnType<typeof createTempleOfficerAdminFixture>>;
let olderClosedId: string;
let originalOpenId: string;
beforeAll(async () => {
  fixture = await createTempleOfficerAdminFixture(async (old) => {
    const userId = createUuidV7(),
      templeId = createUuidV7();
    await old.db.insert(schema.user).values({
      id: userId,
      name: "Synthetic current name, never historical",
      email: `${userId}@example.invalid`,
    });
    await old.db.insert(schema.temples).values({
      id: templeId,
      name: "Synthetic old labels",
      slug: `labels-${templeId}`,
    });
    olderClosedId = createUuidV7();
    originalOpenId = createUuidV7();
    await old.db.insert(schema.templeMemberships).values({
      id: olderClosedId,
      userId,
      templeId,
      grade: 0,
      addedAt: new Date(),
      motto: "Synthetic old motto",
    });
    await old.db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, olderClosedId));
    await old.db.insert(schema.templeMemberships).values({
      id: originalOpenId,
      userId,
      templeId,
      grade: 0,
      addedAt: new Date(),
    });
  });
});
afterAll(async () => {
  await fixture?.close();
});
async function seed(name: string, displayName?: string | null) {
  const userId = createUuidV7(),
    templeId = createUuidV7(),
    membershipId = createUuidV7();
  await fixture.db
    .insert(schema.user)
    .values({ id: userId, name, email: `${userId}@example.invalid` });
  if (displayName !== undefined)
    await fixture.db.insert(schema.userProfile).values({ userId, displayName });
  await fixture.db.insert(schema.temples).values({
    id: templeId,
    name: "Synthetic departure labels",
    slug: `labels-${templeId}`,
  });
  await fixture.db.insert(schema.templeMemberships).values({
    id: membershipId,
    userId,
    templeId,
    grade: 0,
    addedAt: new Date(),
    motto: "Synthetic retained motto",
  });
  return { userId, templeId, membershipId };
}
async function period(id: string) {
  return (
    await fixture.db
      .select()
      .from(schema.templeMembershipPeriods)
      .where(eq(schema.templeMembershipPeriods.membershipId, id))
  )[0];
}
async function leave(id: string) {
  await fixture.db
    .delete(schema.templeMemberships)
    .where(eq(schema.templeMemberships.id, id));
  return period(id);
}

describe("departure labels through actual additive migration", () => {
  it("leaves older closed names unknown and captures an already-open enrollment only at future departure", async () => {
    expect(await period(olderClosedId)).toMatchObject({
      departureDisplayName: null,
      motto: "Synthetic old motto",
      leftAt: expect.any(Date),
    });
    expect(await period(originalOpenId)).toMatchObject({
      departureDisplayName: null,
      leftAt: null,
    });
    expect(await leave(originalOpenId)).toMatchObject({
      departureDisplayName: "Synthetic current name, never historical",
      leftAt: expect.any(Date),
    });
    expect((await period(olderClosedId)).departureDisplayName).toBeNull();
  });
  it.each([
    ["Synthetic auth", "  Synthetic profile  ", "Synthetic profile"],
    ["  Synthetic auth  ", null, "Synthetic auth"],
    ["  Synthetic auth  ", undefined, "Synthetic auth"],
    ["  Synthetic auth  ", " \t\r\n ", "Synthetic auth"],
    [" \t ", "\n\r ", ""],
    [
      "Synthetic auth",
      "\u0085Synthetic profile\u0085",
      "\u0085Synthetic profile\u0085",
    ],
  ])(
    "captures the same display fallback as current JavaScript labels (%#)",
    async (name, profile, expected) => {
      const s = await seed(name, profile);
      expect((await period(s.membershipId)).departureDisplayName).toBeNull();
      expect((await leave(s.membershipId)).departureDisplayName).toBe(expected);
    },
  );
  it("matches every ECMAScript trim whitespace without stripping internal text", async () => {
    const spaces =
      "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
    const s = await seed(
      `${spaces}Synthetic auth${spaces}`,
      `${spaces}Synthetic\u00a0profile${spaces}`,
    );
    expect((await leave(s.membershipId)).departureDisplayName).toBe(
      "Synthetic\u00a0profile",
    );
    const blank = await seed(`${spaces}Synthetic auth${spaces}`, spaces);
    expect((await leave(blank.membershipId)).departureDisplayName).toBe(
      "Synthetic auth",
    );
  });
  it("uses the last visible name/motto and preserves them through subsequent profile edits and rejoin", async () => {
    const s = await seed("Synthetic auth", "Synthetic first profile");
    await fixture.db
      .update(schema.userProfile)
      .set({ displayName: "  Synthetic departure profile  " })
      .where(eq(schema.userProfile.userId, s.userId));
    await fixture.db
      .update(schema.templeMemberships)
      .set({ motto: "Synthetic departure motto" })
      .where(eq(schema.templeMemberships.id, s.membershipId));
    const closed = await leave(s.membershipId);
    await fixture.db
      .update(schema.userProfile)
      .set({ displayName: "Synthetic later private profile" })
      .where(eq(schema.userProfile.userId, s.userId));
    await fixture.db
      .update(schema.user)
      .set({ name: "Synthetic later private auth" })
      .where(eq(schema.user.id, s.userId));
    const newId = createUuidV7();
    await fixture.db.insert(schema.templeMemberships).values({
      id: newId,
      userId: s.userId,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
      motto: "Synthetic new motto",
    });
    expect(await period(s.membershipId)).toEqual(closed);
    expect(closed).toMatchObject({
      departureDisplayName: "Synthetic departure profile",
      motto: "Synthetic departure motto",
    });
    expect((await period(newId)).departureDisplayName).toBeNull();
    expect(await leave(newId)).toMatchObject({
      departureDisplayName: "Synthetic later private profile",
      motto: "Synthetic new motto",
    });
  });
  it("rejects direct name injection and closed-label changes, including unknown older labels", async () => {
    const s = await seed("Synthetic auth");
    await expect(
      fixture.client.query(
        "update public.temple_membership_periods set departure_display_name='Synthetic forged' where membership_id=$1",
        [s.membershipId],
      ),
    ).rejects.toMatchObject({ code: "MH001" });
    const closed = await leave(s.membershipId);
    for (const id of [s.membershipId, olderClosedId]) {
      for (const assignment of [
        "departure_display_name='Synthetic forged'",
        "motto='Synthetic changed'",
        "left_at=null",
      ]) {
        await expect(
          fixture.client.query(
            `update public.temple_membership_periods set ${assignment} where membership_id=$1`,
            [id],
          ),
        ).rejects.toMatchObject({ code: "MH001" });
      }
    }
    await expect(
      fixture.client.query(
        "update public.temple_membership_periods set departure_display_name=null where membership_id=$1",
        [s.membershipId],
      ),
    ).rejects.toMatchObject({ code: "MH001" });
    await expect(
      fixture.client.query(
        "insert into public.temple_membership_periods(membership_id,user_id,temple_id,recorded_at,grade,admin,added_at,left_at,departure_display_name) values($1,$2,$3,clock_timestamp(),0,false,clock_timestamp(),clock_timestamp(),'Synthetic forged')",
        [createUuidV7(), s.userId, s.templeId],
      ),
    ).rejects.toMatchObject({ code: "MH001" });
    expect(await period(s.membershipId)).toEqual(closed);
  });
  it("pins the invoker trigger ownership boundary and rejects PUBLIC execution", async () => {
    const result = await fixture.client.query<{
      definer: boolean;
      config: string[];
      public_execute: boolean;
    }>(
      `select prosecdef as definer,proconfig as config,exists(select from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute from pg_proc p where p.oid='public.capture_temple_departure_label()'::regprocedure`,
    );
    expect(result.rows).toEqual([
      {
        definer: false,
        config: ["search_path=pg_catalog, pg_temp"],
        public_execute: false,
      },
    ]);
  });
});

it.each(["\u180e", "\u200b"])(
  "does not trim non-ECMAScript whitespace %j",
  async (character) => {
    const label = `${character}Synthetic profile${character}`;
    const subject = await seed("Synthetic auth", label);
    expect((await leave(subject.membershipId)).departureDisplayName).toBe(
      label,
    );
  },
);

it("allows an explicitly unknown closed insert but refuses forged closure and permits unchanged closed labels", async () => {
  const subject = await seed("Synthetic auth");
  await expect(
    fixture.client.query(
      "update public.temple_membership_periods set left_at=greatest(recorded_at,clock_timestamp()),departure_display_name='Synthetic forged closure' where membership_id=$1",
      [subject.membershipId],
    ),
  ).rejects.toMatchObject({ code: "MH001" });
  expect((await period(subject.membershipId)).leftAt).toBeNull();
  const unknownId = createUuidV7();
  await fixture.client.query(
    "insert into public.temple_membership_periods(membership_id,user_id,temple_id,recorded_at,grade,admin,added_at,left_at,motto) values($1,$2,$3,'2020-01-01Z',0,false,'2020-01-01Z','2020-01-01Z','Synthetic explicit unknown')",
    [unknownId, subject.userId, subject.templeId],
  );
  const unknown = await period(unknownId);
  expect(unknown.departureDisplayName).toBeNull();
  await fixture.client.query(
    "update public.temple_membership_periods set motto=motto,departure_display_name=departure_display_name where membership_id=$1",
    [unknownId],
  );
  expect(await period(unknownId)).toEqual(unknown);
});

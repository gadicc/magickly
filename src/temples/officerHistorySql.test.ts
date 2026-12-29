// @vitest-environment node

import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appendCurrentAppUpgrade } from "../../tests/appMigrationFixtures";
import { createTempleContextFixture } from "../../tests/templeContextFixture";
import { createTempleMembershipHistoryFixture } from "../../tests/templeMembershipHistoryFixture";
import {
  applyTempleOfficerHistory,
  createTempleOfficerHistoryFixture,
} from "../../tests/templeOfficerHistoryFixture";
import * as schema from "../db/schema";
import { createUuidV7 } from "../lib/ids";
import { createSqlTempleWriter } from "./sql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));

type Fixture = Awaited<ReturnType<typeof createTempleOfficerHistoryFixture>>;
let fixture: Fixture;
let membershipCheckpoint: Fixture;
let checkpointSeed: Seed;
beforeAll(async () => {
  fixture = await createTempleOfficerHistoryFixture();
});
beforeAll(async () => {
  // Engine creation and the already-tested prefix are fixture setup. Keep the
  // actual 0034 upgrade and every checkpoint assertion inside the 5s test.
  membershipCheckpoint = await createTempleMembershipHistoryFixture();
  checkpointSeed = await seed(membershipCheckpoint);
  await membershipCheckpoint.migrateHistory();
});
afterAll(async () => {
  const closed = await Promise.allSettled([
    fixture?.close(),
    membershipCheckpoint?.close(),
  ]);
  const errors = closed.flatMap((result) =>
    result.status === "rejected" ? [result.reason] : [],
  );
  if (errors.length)
    throw new AggregateError(errors, "Owned history fixture cleanup failed");
});

async function seed(target: Fixture = fixture) {
  const { db } = target;
  const userId = createUuidV7(),
    templeId = createUuidV7(),
    membershipId = createUuidV7();
  await db.insert(schema.user).values({
    id: userId,
    name: "Synthetic officer",
    email: `${userId}@example.invalid`,
  });
  await db.insert(schema.temples).values({
    id: templeId,
    name: "Synthetic temple",
    slug: `officer-${templeId}`,
  });
  await db.insert(schema.templeMemberships).values({
    id: membershipId,
    userId,
    templeId,
    grade: 0,
    addedAt: new Date(),
  });
  return {
    userId,
    templeId,
    membershipId,
    termId: createUuidV7(),
    appointmentId: createUuidV7(),
  };
}
type Seed = Awaited<ReturnType<typeof seed>>;
type Transaction = Parameters<
  Parameters<Fixture["client"]["transaction"]>[0]
>[0];
async function openEvent(
  tx: Transaction,
  s: Seed,
  before: number,
  after: number,
  eventId = createUuidV7(),
) {
  await tx.query(
    "insert into public.temple_officer_history_events(id,temple_id,before_revision,after_revision,kind,actor_id,operation_id,request_hash) values($1,$2,$3,$4,'command',$5,$6,$7)",
    [
      eventId,
      s.templeId,
      before,
      after,
      s.userId,
      createUuidV7(),
      "a".repeat(64),
    ],
  );
  await tx.query(
    "select pg_catalog.set_config('magickli.officer_event_id',$1,true)",
    [eventId],
  );
  return eventId;
}
async function publish(
  s: Seed,
  write: (tx: Transaction) => Promise<unknown>,
  positive = true,
  target: Fixture = fixture,
) {
  return target.client.transaction(async (tx) => {
    await tx.query(
      "insert into public.temple_officer_histories(temple_id) values($1) on conflict do nothing",
      [s.templeId],
    );
    const current = (
      await tx.query<{ revision: number }>(
        "select revision from public.temple_officer_histories where temple_id=$1 for update",
        [s.templeId],
      )
    ).rows[0].revision;
    const before = Number(current),
      after = before + Number(positive),
      eventId = createUuidV7();
    await openEvent(tx, s, before, after, eventId);
    await write(tx);
    if (positive)
      await tx.query(
        "update public.temple_officer_histories set revision=$2 where temple_id=$1",
        [s.templeId, after],
      );
    await tx.query(
      "select pg_catalog.set_config('magickli.officer_event_id','',true)",
    );
    return eventId;
  });
}
async function insertTerm(
  tx: Transaction,
  s: Seed,
  start = "2020-01-01T00:00:00.000Z",
  end: string | null = null,
) {
  await tx.query(
    "insert into public.temple_officer_terms(id,temple_id,label,time_zone,starts_at,ends_at) values($1,$2,'Synthetic installation','Asia/Jerusalem',$3,$4)",
    [s.termId, s.templeId, start, end],
  );
}
async function insertAppointment(tx: Transaction, s: Seed) {
  await tx.query(
    "insert into public.temple_officer_appointments(id,temple_id,term_id,membership_id,user_id,office) values($1,$2,$3,$4,$5,'stolistes')",
    [s.appointmentId, s.templeId, s.termId, s.membershipId, s.userId],
  );
}
async function install(s: Seed, future = false) {
  return publish(s, async (tx) => {
    await insertTerm(tx, s, future ? "2099-01-01T00:00:00.000Z" : undefined);
    await insertAppointment(tx, s);
  });
}
const integrityError = { code: "MH001" };

describe("actual officer-history migration and capture", () => {
  it("supports both additive upgrades in one migration transaction, with public absent from the migration search path", async () => {
    const tables = (
      await fixture.client.query<{ name: string }>(
        "select tablename as name from pg_catalog.pg_tables where schemaname='public' and tablename like 'temple_officer_%'",
      )
    ).rows;
    expect(tables.map((row) => row.name).sort()).toEqual([
      "temple_officer_appointments",
      "temple_officer_histories",
      "temple_officer_history_event_changes",
      "temple_officer_history_events",
      "temple_officer_terms",
    ]);
  });

  it("also upgrades an already-applied membership-history checkpoint", async () => {
    const split = membershipCheckpoint,
      s = checkpointSeed;
    expect(
      (
        await split.client.query(
          "select to_regclass('public.temple_membership_periods') is not null as membership_ready, to_regclass('public.temple_officer_terms') is not null as officer_ready",
        )
      ).rows,
    ).toEqual([{ membership_ready: true, officer_ready: false }]);
    await applyTempleOfficerHistory(split);
    expect(
      (
        await split.client.query(
          "select count(*) from public.temple_officer_terms",
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
    expect(
      (
        await split.client.query(
          "select entered_at from public.temple_membership_periods where membership_id=$1",
          [s.membershipId],
        )
      ).rows,
    ).toEqual([{ entered_at: null }]);
    await split.client.transaction(async (tx) => {
      await tx.query(
        "insert into public.temple_officer_histories(temple_id) values($1)",
        [s.templeId],
      );
      await openEvent(tx, s, 0, 1);
      await insertTerm(tx, s);
      await insertAppointment(tx, s);
      await tx.query(
        "update public.temple_officer_histories set revision=1 where temple_id=$1",
        [s.templeId],
      );
    });
    await split.client.query(
      "delete from public.temple_memberships where id=$1",
      [s.membershipId],
    );
    const closed = (
      await split.client.query<{
        left_at: Date | null;
        ends_at: Date | null;
      }>(
        "select p.left_at,a.ends_at from public.temple_membership_periods p join public.temple_officer_appointments a on a.membership_id=p.membership_id where p.membership_id=$1",
        [s.membershipId],
      )
    ).rows[0];
    expect(closed.left_at).toBeTruthy();
    expect(closed.ends_at).toEqual(closed.left_at);
  });

  it("records selected before/after snapshots from the database, including exact UTC milliseconds", async () => {
    const s = await seed();
    const event = await publish(s, async (tx) => {
      await tx.exec("set local time zone 'Pacific/Honolulu'");
      await insertTerm(tx, s);
      await insertAppointment(tx, s);
    });
    const rows = (
      await fixture.client.query<{
        entity_kind: string;
        before: unknown;
        after: Record<string, unknown>;
      }>(
        'select entity_kind,"before","after" from public.temple_officer_history_event_changes where event_id=$1 order by entity_kind',
        [event],
      )
    ).rows;
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.before === null)).toBe(true);
    expect(rows[0].after).toMatchObject({
      schemaVersion: 1,
      kind: "appointment",
      membershipId: s.membershipId,
      userId: s.userId,
      startsAtMs: null,
    });
    expect(rows[1].after).toMatchObject({
      kind: "term",
      startsAtMs: Date.parse("2020-01-01T00:00:00Z"),
      endsAtMs: null,
    });
    expect(
      (
        await fixture.client.query(
          "select (\"after\"->'startsAtMs')::text as value from public.temple_officer_history_event_changes where event_id=$1 and entity_kind='term'",
          [event],
        )
      ).rows,
    ).toEqual([{ value: "1577836800000" }]);
    expect(rows.flatMap((row) => Object.keys(row.after))).not.toContain("name");
  });

  it("refuses missing, empty, malformed, cross-temple and committed event contexts", async () => {
    const s = await seed(),
      other = await seed();
    const oldEvent = await install(s);
    for (const context of ["", "malformed", oldEvent]) {
      await expect(
        fixture.client.transaction(async (tx) => {
          await tx.query(
            "select pg_catalog.set_config('magickli.officer_event_id',$1,true)",
            [context],
          );
          await tx.query(
            "update public.temple_officer_terms set label='Changed' where id=$1",
            [s.termId],
          );
        }),
      ).rejects.toMatchObject(integrityError);
    }
    await expect(
      publish(other, async (tx) => {
        await tx.query(
          "update public.temple_officer_terms set label='Cross-temple' where id=$1",
          [s.termId],
        );
      }),
    ).rejects.toMatchObject(integrityError);
  });

  it("requires current revisions for headers, positive event completion and exactly +1 counters", async () => {
    const s = await seed();
    await install(s);
    await expect(
      fixture.client.query(
        "insert into public.temple_officer_histories(temple_id,revision) values($1,3)",
        [createUuidV7()],
      ),
    ).rejects.toMatchObject(integrityError);
    await expect(
      fixture.client.query(
        "update public.temple_officer_histories set revision=revision+2 where temple_id=$1",
        [s.templeId],
      ),
    ).rejects.toMatchObject(integrityError);
    await expect(
      fixture.client.query(
        "insert into public.temple_officer_history_events(temple_id,before_revision,after_revision,kind,actor_id,operation_id,request_hash) values($1,0,0,'command',$2,$3,$4)",
        [s.templeId, s.userId, createUuidV7(), "a".repeat(64)],
      ),
    ).rejects.toMatchObject(integrityError);
    await expect(publish(s, async () => {})).rejects.toMatchObject(
      integrityError,
    );
    await expect(
      publish(
        s,
        async (tx) => {
          await tx.query(
            "update public.temple_officer_terms set label='No-op lie' where id=$1",
            [s.termId],
          );
        },
        false,
      ),
    ).rejects.toMatchObject(integrityError);
    await expect(
      publish(s, async (tx) => {
        await tx.exec("set constraints all immediate");
      }),
    ).rejects.toMatchObject(integrityError);
  });

  it("keeps true no-op outcomes without changing metadata or adding audit children", async () => {
    const s = await seed();
    await install(s);
    const before = (
      await fixture.client.query(
        "select * from public.temple_officer_terms where id=$1",
        [s.termId],
      )
    ).rows;
    const event = await publish(
      s,
      async (tx) => {
        await tx.query(
          "update public.temple_officer_terms set label=label where id=$1",
          [s.termId],
        );
      },
      false,
    );
    expect(
      (
        await fixture.client.query(
          "select * from public.temple_officer_terms where id=$1",
          [s.termId],
        )
      ).rows,
    ).toEqual(before);
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_history_event_changes where event_id=$1",
          [event],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
    await expect(
      publish(s, async (tx) => {
        await tx.query(
          "update public.temple_officer_terms set updated_at=updated_at + interval '1 millisecond' where id=$1",
          [s.termId],
        );
      }),
    ).rejects.toMatchObject(integrityError);
  });

  it("retains identities and terminal states, with audited void corrections", async () => {
    const s = await seed();
    await install(s);
    await expect(
      publish(s, async (tx) => {
        await tx.query(
          "update public.temple_officer_appointments set office='dadouchos' where id=$1",
          [s.appointmentId],
        );
      }),
    ).rejects.toMatchObject(integrityError);
    const event = await publish(s, async (tx) => {
      await tx.query(
        "update public.temple_officer_appointments set voided_at=date_trunc('milliseconds',clock_timestamp()),void_reason='Wrong officer',updated_at=date_trunc('milliseconds',clock_timestamp()) where id=$1",
        [s.appointmentId],
      );
    });
    const snapshot = (
      await fixture.client.query<{
        before: Record<string, unknown>;
        after: Record<string, unknown>;
      }>(
        'select "before","after" from public.temple_officer_history_event_changes where event_id=$1',
        [event],
      )
    ).rows[0];
    expect(snapshot.before).toMatchObject({
      voidedAtMs: null,
      voidReason: null,
      membershipId: s.membershipId,
    });
    expect(snapshot.after).toMatchObject({
      voidReason: "Wrong officer",
      membershipId: s.membershipId,
    });
    for (const mutation of [
      "void_reason='Rewritten'",
      "voided_at=null,void_reason=null",
      "ends_at='2025-01-01T00:00:00Z'",
    ]) {
      await expect(
        publish(s, async (tx) => {
          await tx.query(
            `update public.temple_officer_appointments set ${mutation} where id=$1`,
            [s.appointmentId],
          );
        }),
      ).rejects.toMatchObject(integrityError);
    }
  });

  it("rejects mismatched enrollment/temple references and invalid raw dates without partial publication", async () => {
    const s = await seed(),
      other = await seed();
    for (const [column, value, code] of [
      ["user_id", other.userId, "23503"],
      ["temple_id", other.templeId, "23503"],
      ["membership_id", other.membershipId, "23503"],
    ]) {
      await expect(
        publish(s, async (tx) => {
          await insertTerm(tx, s);
          const values = {
            ...s,
            [column === "user_id"
              ? "userId"
              : column === "temple_id"
                ? "templeId"
                : "membershipId"]: value,
          };
          await insertAppointment(tx, values);
        }),
      ).rejects.toMatchObject({
        code: column === "temple_id" ? "MH001" : code,
      });
    }
    for (const date of [
      "infinity",
      "2020-01-01T00:00:00.000001Z",
      "0001-01-01 BC",
    ]) {
      await expect(
        publish(s, async (tx) => {
          await insertTerm(tx, s, date);
        }),
      ).rejects.toMatchObject({ code: "23514" });
    }
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_terms where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
  });

  it.each([false, true])(
    "atomically closes served service or cancels future service on raw grant deletion (future=%s)",
    async (future) => {
      const s = await seed();
      await install(s, future);
      await fixture.client.query(
        "delete from public.temple_memberships where id=$1",
        [s.membershipId],
      );
      const rows = (
        await fixture.client.query<{
          left_at: Date;
          ends_at: Date | null;
          cancelled_at: Date | null;
        }>(
          "select p.left_at,a.ends_at,a.cancelled_at from public.temple_membership_periods p join public.temple_officer_appointments a on a.membership_id=p.membership_id where p.membership_id=$1",
          [s.membershipId],
        )
      ).rows;
      expect(rows).toHaveLength(1);
      expect(future ? rows[0].cancelled_at : rows[0].ends_at).toEqual(
        rows[0].left_at,
      );
      expect(future ? rows[0].ends_at : rows[0].cancelled_at).toBeNull();
      expect(
        (
          await fixture.client.query(
            "select revision from public.temple_officer_histories where temple_id=$1",
            [s.templeId],
          )
        ).rows,
      ).toEqual([{ revision: 2 }]);
      const events = (
        await fixture.client.query<{ id: string }>(
          "select id from public.temple_officer_history_events where departed_membership_id=$1",
          [s.membershipId],
        )
      ).rows;
      expect(events).toHaveLength(1);
      expect(events[0].id).toMatch(/^[0-9a-f-]{14}7[0-9a-f-]{4}[89ab]/);
      const replacementId = createUuidV7();
      await fixture.db.insert(schema.templeMemberships).values({
        id: replacementId,
        userId: s.userId,
        templeId: s.templeId,
        grade: 0,
        addedAt: new Date(),
      });
      expect(
        (
          await fixture.client.query(
            "select membership_id from public.temple_officer_appointments where id=$1",
            [s.appointmentId],
          )
        ).rows,
      ).toEqual([{ membership_id: s.membershipId }]);
    },
  );

  it("does not create a departure event for ended or unassigned service", async () => {
    const s = await seed();
    await publish(s, async (tx) => {
      await insertTerm(tx, s, "2020-01-01T00:00:00Z", "2021-01-01T00:00:00Z");
      await insertAppointment(tx, s);
    });
    await fixture.client.query(
      "delete from public.temple_memberships where id=$1",
      [s.membershipId],
    );
    expect(
      (
        await fixture.client.query(
          "select revision from public.temple_officer_histories where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ revision: 1 }]);
    const empty = await seed();
    await fixture.client.query(
      "delete from public.temple_memberships where id=$1",
      [empty.membershipId],
    );
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_histories where temple_id=$1",
          [empty.templeId],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
  });

  it("refuses repeatable-read departure atomically", async () => {
    const s = await seed();
    await install(s);
    await expect(
      fixture.client.transaction(async (tx) => {
        await tx.exec("set transaction isolation level repeatable read");
        await tx.query("delete from public.temple_memberships where id=$1", [
          s.membershipId,
        ]);
      }),
    ).rejects.toMatchObject(integrityError);
    expect(
      (
        await fixture.client.query(
          "select left_at from public.temple_membership_periods where membership_id=$1",
          [s.membershipId],
        )
      ).rows,
    ).toEqual([{ left_at: null }]);
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_memberships where id=$1",
          [s.membershipId],
        )
      ).rows,
    ).toEqual([{ count: 1 }]);
  });

  it("retains every audit child for a departure exceeding 64 KiB", async () => {
    const s = await seed();
    for (let batch = 0; batch < 5; batch++)
      await publish(s, async (tx) => {
        for (let offset = 0; offset < 20; offset++) {
          const item = {
              ...s,
              termId: createUuidV7(),
              appointmentId: createUuidV7(),
            },
            year = 2099 + batch * 20 + offset;
          await insertTerm(
            tx,
            item,
            `${year}-01-01T00:00:00Z`,
            `${year + 1}-01-01T00:00:00Z`,
          );
          await insertAppointment(tx, item);
        }
      });
    await fixture.client.query(
      "delete from public.temple_memberships where id=$1",
      [s.membershipId],
    );
    const audit = (
      await fixture.client.query<{ count: number; bytes: number }>(
        'select count(*) as count,sum(octet_length(c."before"::text)+octet_length(c."after"::text)) as bytes from public.temple_officer_history_event_changes c join public.temple_officer_history_events e on e.id=c.event_id where e.departed_membership_id=$1',
        [s.membershipId],
      )
    ).rows[0];
    expect(audit.count).toBe(100);
    expect(Number(audit.bytes)).toBeGreaterThan(65536);
  });

  it("records consecutive departure edges for two grant deletions in one transaction", async () => {
    const s = await seed(),
      other = await seed();
    const second = {
      ...s,
      userId: other.userId,
      membershipId: createUuidV7(),
      appointmentId: createUuidV7(),
    };
    await fixture.db.insert(schema.templeMemberships).values({
      id: second.membershipId,
      userId: second.userId,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    await publish(s, async (tx) => {
      await insertTerm(tx, s);
      await insertAppointment(tx, s);
      await tx.query(
        "insert into public.temple_officer_appointments(id,temple_id,term_id,membership_id,user_id,office) values($1,$2,$3,$4,$5,'dadouchos')",
        [
          second.appointmentId,
          s.templeId,
          s.termId,
          second.membershipId,
          second.userId,
        ],
      );
    });
    await fixture.client.query(
      "delete from public.temple_memberships where id in ($1,$2)",
      [s.membershipId, second.membershipId],
    );
    expect(
      (
        await fixture.client.query(
          "select before_revision,after_revision from public.temple_officer_history_events where temple_id=$1 and kind='departure' order by after_revision",
          [s.templeId],
        )
      ).rows,
    ).toEqual([
      { before_revision: 1, after_revision: 2 },
      { before_revision: 2, after_revision: 3 },
    ]);
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_appointments where temple_id=$1 and ends_at is not null",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ count: 2 }]);
  });

  it("restores an enclosing event context after an automatic departure", async () => {
    const s = await seed();
    await install(s);
    const receipt = await publish(
      s,
      async (tx) => {
        const original = (
          await tx.query(
            "select current_setting('magickli.officer_event_id') as value",
          )
        ).rows;
        await tx.query("delete from public.temple_memberships where id=$1", [
          s.membershipId,
        ]);
        expect(
          (
            await tx.query(
              "select current_setting('magickli.officer_event_id') as value",
            )
          ).rows,
        ).toEqual(original);
      },
      false,
    );
    expect(
      (
        await fixture.client.query(
          "select before_revision,after_revision from public.temple_officer_history_events where id=$1",
          [receipt],
        )
      ).rows,
    ).toEqual([{ before_revision: 1, after_revision: 1 }]);
    expect(
      (
        await fixture.client.query(
          "select revision from public.temple_officer_histories where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ revision: 2 }]);
  });

  it.each(["cancel", "void"])(
    "keeps %s facts unchanged when the original membership departs",
    async (operation) => {
      const s = await seed();
      await install(s, true);
      await publish(s, async (tx) => {
        await tx.query(
          operation === "cancel"
            ? "update public.temple_officer_appointments set cancelled_at=date_trunc('milliseconds',clock_timestamp()) where id=$1"
            : "update public.temple_officer_appointments set voided_at=date_trunc('milliseconds',clock_timestamp()),void_reason='Incorrect future appointment' where id=$1",
          [s.appointmentId],
        );
      });
      const before = (
        await fixture.client.query(
          "select * from public.temple_officer_appointments where id=$1",
          [s.appointmentId],
        )
      ).rows;
      await fixture.client.query(
        "delete from public.temple_memberships where id=$1",
        [s.membershipId],
      );
      expect(
        (
          await fixture.client.query(
            "select * from public.temple_officer_appointments where id=$1",
            [s.appointmentId],
          )
        ).rows,
      ).toEqual(before);
      expect(
        (
          await fixture.client.query(
            "select count(*) from public.temple_officer_history_events where departed_membership_id=$1",
            [s.membershipId],
          )
        ).rows,
      ).toEqual([{ count: 0 }]);
    },
  );

  it("fails departure closed on a deliberately corrupt nonvoid child under a void term", async () => {
    const s = await seed();
    await install(s);
    // Deliberate owner SQL bypasses the future service's final-candidate validator.
    await publish(s, async (tx) => {
      await tx.query(
        "update public.temple_officer_terms set voided_at=date_trunc('milliseconds',clock_timestamp()),void_reason='Fixture corruption' where id=$1",
        [s.termId],
      );
    });
    await expect(
      fixture.client.query(
        "delete from public.temple_memberships where id=$1",
        [s.membershipId],
      ),
    ).rejects.toMatchObject(integrityError);
    expect(
      (
        await fixture.client.query(
          "select left_at from public.temple_membership_periods where membership_id=$1",
          [s.membershipId],
        )
      ).rows,
    ).toEqual([{ left_at: null }]);
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_memberships where id=$1",
          [s.membershipId],
        )
      ).rows,
    ).toEqual([{ count: 1 }]);
  });

  it("refuses retained-row erasure, audit rewriting and duplicate entity writes in one event", async () => {
    const s = await seed(),
      event = await install(s);
    for (const table of [
      "temple_officer_histories",
      "temple_officer_terms",
      "temple_officer_appointments",
      "temple_officer_history_events",
      "temple_officer_history_event_changes",
    ]) {
      await expect(
        fixture.client.exec(`truncate public.${table} cascade`),
      ).rejects.toMatchObject(integrityError);
    }
    await expect(
      fixture.client.query(
        "delete from public.temple_officer_terms where id=$1",
        [s.termId],
      ),
    ).rejects.toMatchObject(integrityError);
    await expect(
      fixture.client.query(
        "update public.temple_officer_history_events set note='Rewritten' where id=$1",
        [event],
      ),
    ).rejects.toMatchObject(integrityError);
    await expect(
      fixture.client.query(
        "update public.temple_officer_history_event_changes set \"after\"='{}' where event_id=$1",
        [event],
      ),
    ).rejects.toMatchObject(integrityError);
    await expect(
      publish(s, async (tx) => {
        await tx.query(
          "update public.temple_officer_terms set label='First correction' where id=$1",
          [s.termId],
        );
        await tx.query(
          "update public.temple_officer_terms set label='Second correction' where id=$1",
          [s.termId],
        );
      }),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("refuses appending facts after the event counter advances, even in the same transaction", async () => {
    const s = await seed();
    await expect(
      fixture.client.transaction(async (tx) => {
        await tx.query(
          "insert into public.temple_officer_histories(temple_id) values($1)",
          [s.templeId],
        );
        await openEvent(tx, s, 0, 1);
        await insertTerm(tx, s, "2020-01-01T00:00:00Z", "2021-01-01T00:00:00Z");
        await tx.query(
          "update public.temple_officer_histories set revision=1 where temple_id=$1",
          [s.templeId],
        );
        await insertTerm(
          tx,
          { ...s, termId: createUuidV7() },
          "2021-01-01T00:00:00Z",
        );
      }),
    ).rejects.toMatchObject(integrityError);
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_terms where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
  });

  it("cannot append a later departure's state back into an earlier command event", async () => {
    const s = await seed();
    await install(s);
    await expect(
      fixture.client.transaction(async (tx) => {
        await openEvent(tx, s, 1, 2);
        await tx.query(
          "update public.temple_officer_terms set label='Earlier event' where id=$1",
          [s.termId],
        );
        await tx.query(
          "update public.temple_officer_histories set revision=2 where temple_id=$1",
          [s.templeId],
        );
        await tx.query("delete from public.temple_memberships where id=$1", [
          s.membershipId,
        ]);
        await tx.query(
          "update public.temple_officer_appointments set voided_at=date_trunc('milliseconds',clock_timestamp()),void_reason='Late append' where id=$1",
          [s.appointmentId],
        );
      }),
    ).rejects.toMatchObject(integrityError);
    expect(
      (
        await fixture.client.query(
          "select revision from public.temple_officer_histories where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ revision: 1 }]);
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_memberships where id=$1",
          [s.membershipId],
        )
      ).rows,
    ).toEqual([{ count: 1 }]);
  });

  it("refuses direct audit-row appends even by the owner and into a committed no-op receipt", async () => {
    const s = await seed();
    await install(s);
    const receipt = await publish(s, async () => {}, false);
    await expect(
      fixture.client.query(
        "insert into public.temple_officer_history_event_changes(event_id,entity_kind,entity_id,\"after\") values($1,'term',$2,'{}')",
        [receipt, createUuidV7()],
      ),
    ).rejects.toMatchObject(integrityError);
    await expect(
      publish(s, async (tx) => {
        await tx.query(
          "update public.temple_officer_terms set label='Real correction' where id=$1",
          [s.termId],
        );
        const event = (
          await tx.query<{ value: string }>(
            "select current_setting('magickli.officer_event_id') as value",
          )
        ).rows[0].value;
        await tx.query(
          "insert into public.temple_officer_history_event_changes(event_id,entity_kind,entity_id,\"after\") values($1,'term',$2,'{}')",
          [event, createUuidV7()],
        );
      }),
    ).rejects.toMatchObject(integrityError);
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_history_event_changes where event_id=$1",
          [receipt],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
  });

  it("reserves automatic departure headers for the membership capture path", async () => {
    const s = await seed();
    await fixture.client.query(
      "delete from public.temple_memberships where id=$1",
      [s.membershipId],
    );
    await fixture.client.query(
      "insert into public.temple_officer_histories(temple_id) values($1)",
      [s.templeId],
    );
    await expect(
      fixture.client.query(
        "insert into public.temple_officer_history_events(temple_id,before_revision,after_revision,kind,departed_membership_id) values($1,0,1,'departure',$2)",
        [s.templeId, s.membershipId],
      ),
    ).rejects.toThrow("membership capture");
  });

  it.each([false, true])(
    "handles explicit appointment bounds on departure (future=%s)",
    async (future) => {
      const s = await seed();
      await install(s);
      await publish(s, async (tx) => {
        await tx.query(
          "update public.temple_officer_appointments set starts_at=$2,ends_at='2100-01-01T00:00:00Z' where id=$1",
          [
            s.appointmentId,
            future ? "2099-01-01T00:00:00Z" : "2021-01-01T00:00:00Z",
          ],
        );
      });
      await fixture.client.query(
        "delete from public.temple_memberships where id=$1",
        [s.membershipId],
      );
      const row = (
        await fixture.client.query<{
          left_at: Date;
          cancelled_at: Date | null;
          ends_at: Date;
        }>(
          "select p.left_at,a.cancelled_at,a.ends_at from public.temple_membership_periods p join public.temple_officer_appointments a on a.membership_id=p.membership_id where p.membership_id=$1",
          [s.membershipId],
        )
      ).rows[0];
      expect(future ? row.cancelled_at : row.ends_at).toEqual(row.left_at);
      if (future) expect(row.ends_at).toEqual(new Date("2100-01-01T00:00:00Z"));
    },
  );

  it("keeps membership INSERT and UPDATE capture valid in repeatable-read transactions", async () => {
    const s = await seed(),
      other = await seed(),
      rejoin = createUuidV7();
    await fixture.client.transaction(async (tx) => {
      await tx.exec("set transaction isolation level repeatable read");
      await tx.query(
        "update public.temple_memberships set grade=4 where id=$1",
        [s.membershipId],
      );
      await tx.query(
        "insert into public.temple_memberships(id,user_id,temple_id,grade,added_at) values($1,$2,$3,0,clock_timestamp())",
        [rejoin, s.userId, other.templeId],
      );
    });
    expect(
      (
        await fixture.client.query(
          "select grade from public.temple_membership_periods where membership_id=$1",
          [s.membershipId],
        )
      ).rows,
    ).toEqual([{ grade: 4 }]);
    expect(
      (
        await fixture.client.query(
          "select entered_at is not null as captured from public.temple_membership_periods where membership_id=$1",
          [rejoin],
        )
      ).rows,
    ).toEqual([{ captured: true }]);
  });

  it("refuses fact changes under a no-op after its constraints already ran", async () => {
    const s = await seed();
    await install(s);
    const role = `officer_noop_${createUuidV7().replaceAll("-", "")}`;
    await fixture.client.exec(
      `create role ${role} nologin nosuperuser nobypassrls`,
    );
    await fixture.client.exec(`grant usage on schema public to ${role}`);
    await fixture.client.exec(
      `grant select,insert on public.temple_officer_history_events to ${role}`,
    );
    await fixture.client.exec(
      `grant select,update on public.temple_officer_terms to ${role}`,
    );
    await expect(
      fixture.client.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`);
        await openEvent(tx, s, 1, 1);
        await tx.exec("set constraints all immediate");
        await tx.query(
          "update public.temple_officer_terms set label='No-op bypass' where id=$1",
          [s.termId],
        );
      }),
    ).rejects.toMatchObject({
      code: "MH001",
      message: "Officer event context is stale or mismatched",
    });
    expect(
      (
        await fixture.client.query(
          "select revision from public.temple_officer_histories where temple_id=$1",
          [s.templeId],
        )
      ).rows,
    ).toEqual([{ revision: 1 }]);
  });

  it("refuses a departure header forged by a restricted role's temporary trigger", async () => {
    const s = await seed();
    await install(s);
    const other = await seed(),
      membershipId = createUuidV7(),
      forgedEvent = createUuidV7();
    await fixture.db.insert(schema.templeMemberships).values({
      id: membershipId,
      userId: other.userId,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    await fixture.client.query(
      "delete from public.temple_memberships where id=$1",
      [membershipId],
    );
    const role = `officer_forge_${createUuidV7().replaceAll("-", "")}`;
    await fixture.client.exec(
      `create role ${role} nologin nosuperuser nobypassrls`,
    );
    await fixture.client.exec(`grant usage on schema public to ${role}`);
    await fixture.client.exec(
      `grant select,insert,update on public.temple_officer_histories,public.temple_officer_terms to ${role}`,
    );
    await fixture.client.exec(
      `grant select,insert on public.temple_officer_history_events to ${role}`,
    );
    await expect(
      fixture.client.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`);
        await tx.exec("create temporary table officer_forgery(n int)");
        // All interpolated IDs are locally generated synthetic UUIDs, never request text.
        await tx.exec(`create function pg_temp.officer_forgery() returns trigger language plpgsql as $f$ begin
        insert into public.temple_officer_history_events(id,temple_id,before_revision,after_revision,kind,departed_membership_id)
          values('${forgedEvent}','${s.templeId}',1,2,'departure','${membershipId}'); return null; end $f$`);
        await tx.exec(
          "create trigger officer_forgery after insert on pg_temp.officer_forgery for each row execute function pg_temp.officer_forgery()",
        );
        await tx.exec("insert into pg_temp.officer_forgery values(1)");
      }),
    ).rejects.toMatchObject({
      code: "MH001",
      message: "Officer departure requires the history owner context",
    });
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_history_events where id=$1",
          [forgedEvent],
        )
      ).rows,
    ).toEqual([{ count: 0 }]);
  });

  it("captures runtime-role departure without granting that role audit snapshot writes", async () => {
    const s = await seed(),
      event = await install(s),
      role = `officer_test_${createUuidV7().replaceAll("-", "")}`;
    await fixture.client.exec(
      `create role ${role} nologin nosuperuser nobypassrls`,
    );
    await fixture.client.exec(`grant usage on schema public to ${role}`);
    await fixture.client.exec(
      `grant select,delete on public.temple_memberships to ${role}`,
    );
    await expect(
      fixture.client.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`);
        await tx.query(
          "insert into public.temple_officer_history_event_changes(event_id,entity_kind,entity_id,\"after\") values($1,'term',$2,'{}')",
          [event, createUuidV7()],
        );
      }),
    ).rejects.toMatchObject({ code: "42501" });
    await fixture.client.transaction(async (tx) => {
      await tx.exec(`set local role ${role}`);
      await tx.query("delete from public.temple_memberships where id=$1", [
        s.membershipId,
      ]);
    });
    expect(
      (
        await fixture.client.query(
          "select count(*) from public.temple_officer_history_events where departed_membership_id=$1",
          [s.membershipId],
        )
      ).rows,
    ).toEqual([{ count: 1 }]);
  });
});

describe("departure privacy after the temple context upgrade", () => {
  let context: Fixture;
  let previousMember: Seed;
  let previousOfficer: Seed;

  async function join() {
    const member = await seed(context);
    await context.client.query(
      "update public.temple_memberships set motto='Synthetic motto' where id=$1",
      [member.membershipId],
    );
    return member;
  }

  async function period(s: Seed) {
    const { rows } = await context.client.query<{
      entered_at: Date | null;
      left_at: Date | null;
      motto: string | null;
      departure_display_name: string | null;
    }>(
      "select entered_at,left_at,motto,departure_display_name from public.temple_membership_periods where membership_id=$1",
      [s.membershipId],
    );
    expect(rows).toHaveLength(1);
    return rows[0];
  }

  async function depart(s: Seed) {
    await context.client.query(
      "delete from public.temple_memberships where id=$1",
      [s.membershipId],
    );
    return period(s);
  }

  function change(s: Seed, write: (tx: Transaction) => Promise<unknown>) {
    return publish(s, write, true, context);
  }
  function appoint(s: Seed, start?: string, end?: string) {
    return change(s, async (tx) => {
      await insertTerm(tx, s, start, end);
      await insertAppointment(tx, s);
    });
  }
  function voidAppointment(s: Seed) {
    return change(s, (tx) =>
      tx.query(
        "update public.temple_officer_appointments set voided_at=date_trunc('milliseconds',clock_timestamp()),void_reason='Wrong appointment' where id=$1",
        [s.appointmentId],
      ),
    );
  }
  const erased = { motto: null, departure_display_name: null };
  const retained = {
    motto: "Synthetic motto",
    departure_display_name: "Synthetic officer",
  };

  beforeAll(async () => {
    context = await createTempleContextFixture(true);
    previousMember = await join();
    previousOfficer = await join();
    await appoint(previousOfficer);
    expect(await depart(previousMember)).toMatchObject(retained);
    expect(await depart(previousOfficer)).toMatchObject(retained);
    appendCurrentAppUpgrade(context.after, "0039_officer_departure_privacy");
    await context.client.exec("set search_path = pg_catalog, pg_temp");
    await migrate(context.db, { migrationsFolder: context.after });
    await context.client.exec("set search_path = pg_catalog, public, pg_temp");
  });
  afterAll(async () => {
    await context?.close();
  });

  it("redacts pre-policy departures without losing dates or officer labels", async () => {
    expect(await period(previousMember)).toMatchObject({
      ...erased,
      entered_at: expect.any(Date),
      left_at: expect.any(Date),
    });
    expect(await period(previousOfficer)).toMatchObject(retained);
  });

  it("removes both labels on direct removal, even for an admin, and refuses relabelling", async () => {
    const s = await join();
    await context.client.query(
      "update public.temple_memberships set admin=true where id=$1",
      [s.membershipId],
    );
    const open = await period(s);
    expect(open.motto).toEqual(retained.motto);
    expect(await depart(s)).toMatchObject({
      ...erased,
      entered_at: open.entered_at,
      left_at: expect.any(Date),
    });
    await expect(
      context.client.query(
        "update public.temple_membership_periods set motto='Restored' where membership_id=$1",
        [s.membershipId],
      ),
    ).rejects.toMatchObject(integrityError);
  });

  it.each(["future", "cancelled", "void", "before entry"] as const)(
    "excludes %s service",
    async (reason) => {
      const s = await join();
      if (reason === "before entry")
        await appoint(s, undefined, "2021-01-01T00:00:00.000Z");
      else
        await appoint(
          s,
          reason === "void" ? undefined : "2099-01-01T00:00:00.000Z",
        );
      if (reason === "cancelled")
        await change(s, (tx) =>
          tx.query(
            "update public.temple_officer_appointments set cancelled_at=date_trunc('milliseconds',clock_timestamp()) where id=$1",
            [s.appointmentId],
          ),
        );
      if (reason === "void") await voidAppointment(s);
      expect(await depart(s)).toMatchObject(erased);
    },
  );

  it("keeps only the served period across rejoin and clears it after the last service is voided", async () => {
    const s = await join();
    await appoint(s);
    const second = { ...s, appointmentId: createUuidV7() };
    await change(second, (tx) =>
      tx.query(
        "insert into public.temple_officer_appointments(id,temple_id,term_id,membership_id,user_id,office) values($1,$2,$3,$4,$5,'dadouchos')",
        [second.appointmentId, s.templeId, s.termId, s.membershipId, s.userId],
      ),
    );
    const closed = await depart(s);
    expect(closed).toMatchObject(retained);
    const rejoined = { ...s, membershipId: createUuidV7() };
    await context.db.insert(schema.templeMemberships).values({
      id: rejoined.membershipId,
      userId: s.userId,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
      motto: "New motto",
    });
    expect(await depart(rejoined)).toMatchObject(erased);
    await voidAppointment(s);
    expect(await period(s)).toEqual(closed);
    await voidAppointment(second);
    expect(await period(s)).toEqual({ ...closed, ...erased });
  });

  it("keeps completed service for an imported membership with an unknown start", async () => {
    const s = await join();
    await context.client.query(
      "update public.temple_membership_periods set entered_at=null where membership_id=$1",
      [s.membershipId],
    );
    await appoint(s, undefined, "2022-01-01T00:00:00.000Z");
    expect(await depart(s)).toMatchObject({ ...retained, entered_at: null });
  });

  it("rechecks completed service on inherited term corrections and never reconstructs erased labels", async () => {
    const s = await join();
    await context.client.query(
      "update public.temple_membership_periods set entered_at='2021-01-01' where membership_id=$1",
      [s.membershipId],
    );
    await appoint(s, undefined, "2022-01-01T00:00:00.000Z");
    const closed = await depart(s);
    expect(closed).toMatchObject(retained);
    const correctEnd = (end: string) =>
      change(s, (tx) =>
        tx.query(
          "update public.temple_officer_terms set ends_at=$2 where id=$1",
          [s.termId, end],
        ),
      );
    await correctEnd("2021-01-01");
    expect(await period(s)).toEqual({ ...closed, ...erased });
    await correctEnd("2022-01-01");
    expect(await period(s)).toEqual({ ...closed, ...erased });
  });
  it.each([
    { mode: "leave", served: false },
    { mode: "removal", served: false },
    { mode: "leave", served: true },
    { mode: "removal", served: true },
  ])(
    "handles $mode via the temple service with served=$served",
    async ({ mode, served }) => {
      const s = await join();
      const adminId = createUuidV7();
      await context.db.insert(schema.user).values({
        id: adminId,
        name: "Synthetic administrator",
        email: `${adminId}@example.invalid`,
      });
      await context.db.insert(schema.templeMemberships).values({
        id: createUuidV7(),
        userId: adminId,
        templeId: s.templeId,
        grade: 0,
        admin: true,
        addedAt: new Date(),
      });
      if (served) await appoint(s);
      const expectedActorId = mode === "leave" ? s.userId : adminId;
      const writer = createSqlTempleWriter(
        context.db,
        async () => expectedActorId,
      );
      const input = { version: 1, expectedActorId, templeId: s.templeId };
      const result =
        mode === "leave"
          ? await writer.leave(input)
          : await writer.removeMember({
              ...input,
              membershipId: s.membershipId,
            });
      expect(result).toMatchObject({ ok: true });
      expect(await period(s)).toMatchObject({
        ...(served ? retained : erased),
        entered_at: expect.any(Date),
        left_at: expect.any(Date),
      });
    },
  );
});

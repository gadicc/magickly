import assert from "node:assert/strict";
import type { CeremonyUpgradeQuery } from "./ceremonyRetainedUpgradeFixture";

/** Direct migrated-engine controls on one privileged connection, outside any transaction. No command parser can short-circuit these CHECKs. */
export async function exerciseCeremonyEnteredChecks(
  query: CeremonyUpgradeQuery,
  ceremonyId: string,
  ids: readonly string[],
) {
  assert.equal(ids.length, 65);
  const max = 2_147_483_647;
  const entries = (count: number) =>
    Object.fromEntries(
      ids.slice(0, count).map((id) => [id, { title: "Soror", pronouns: null }]),
    );
  const pointers = (count: number) =>
    ids.slice(0, count).map((entryId, i) => ({
      role: `testRole${i}`,
      kind: "entered",
      entryId,
    }));
  const [original] = await query(
    "select head_version,bindings,entered_forms,label from public.temple_ceremonies where id=$1",
    [ceremonyId],
  );
  assert(original);
  const originalLabel = original.label;
  assert(originalLabel === null || typeof originalLabel === "string");
  let controls = 0;
  const update = (
    head: number,
    bindings: unknown,
    forms: unknown,
    label: string | null = null,
  ) =>
    query(
      "update public.temple_ceremonies set head_version=$1,bindings=$2::jsonb,entered_forms=$3::jsonb,label=$4 where id=$5 returning head_version",
      [
        head,
        JSON.stringify(bindings),
        JSON.stringify(forms),
        label,
        ceremonyId,
      ],
    );
  async function refuses(
    head: number,
    bindings: unknown,
    forms: unknown,
    constraint: string,
    label: string | null = null,
  ) {
    let fact: { code?: string; constraint?: string } | undefined;
    try {
      await update(head, bindings, forms, label);
    } catch (error) {
      let current: unknown = error;
      for (let i = 0; i < 5 && current && typeof current === "object"; i++) {
        const row = current as {
          code?: string;
          constraint?: string;
          constraint_name?: string;
          cause?: unknown;
        };
        if (row.code) {
          fact = {
            code: row.code,
            constraint: row.constraint ?? row.constraint_name,
          };
          break;
        }
        current = row.cause;
      }
    }
    assert.deepEqual(fact, { code: "23514", constraint });
    controls++;
  }
  // Test-only privileged bypass of the transition guard, while the actual CHECKs stay active.
  await query(
    "alter table public.temple_ceremonies disable trigger temple_ceremony_head_guard",
  );
  try {
    assert.deepEqual(await update(max - 64, pointers(64), entries(64)), [
      { head_version: max - 64 },
    ]);
    await refuses(
      max - 63,
      pointers(64),
      entries(64),
      "temple_ceremonies_privacy_capacity",
    );
    await refuses(
      max,
      pointers(1),
      entries(1),
      "temple_ceremonies_privacy_capacity",
    );
    assert.deepEqual(await update(max, [], {}), [{ head_version: max }]);
    assert.deepEqual(
      await update(max - 65, pointers(64), entries(64), "Synthetic label"),
      [{ head_version: max - 65 }],
    );
    await refuses(
      max - 64,
      pointers(64),
      entries(64),
      "temple_ceremonies_privacy_capacity",
      "Synthetic label",
    );
    await refuses(
      max,
      [],
      {},
      "temple_ceremonies_privacy_capacity",
      "Synthetic label",
    );
    await refuses(
      1,
      pointers(1),
      {},
      "temple_ceremonies_entered_correspondence",
    );
    await refuses(
      1,
      [],
      entries(1),
      "temple_ceremonies_entered_correspondence",
    );
    const sameEntry = pointers(1)[0];
    assert.deepEqual(
      await update(
        1,
        [sameEntry, { ...sameEntry, role: "secondRole" }],
        entries(1),
      ),
      [{ head_version: 1 }],
    );

    // 65 distinct map keys cannot correspond to <=64 pointers. Isolate the map
    // count CHECK from that overlapping constraint in a rolled-back fixture DDL
    // transaction, then prove the correspondence constraint is still installed.
    await query("begin");
    try {
      await query(
        "alter table public.temple_ceremonies drop constraint temple_ceremonies_entered_correspondence",
      );
      await refuses(
        1,
        pointers(64),
        entries(65),
        "temple_ceremonies_entered_forms",
      );
    } finally {
      await query("rollback");
    }
    const restored = await query(
      "select convalidated from pg_constraint where conrelid='public.temple_ceremonies'::regclass and conname='temple_ceremonies_entered_correspondence'",
    );
    assert.deepEqual(restored, [{ convalidated: true }]);
    await refuses(
      1,
      [],
      entries(1),
      "temple_ceremonies_entered_correspondence",
    );
  } finally {
    try {
      assert.deepEqual(
        await update(
          Number(original.head_version),
          original.bindings,
          original.entered_forms,
          originalLabel,
        ),
        [{ head_version: Number(original.head_version) }],
      );
      const [restoredRow] = await query(
        "select head_version,bindings,entered_forms,label from public.temple_ceremonies where id=$1",
        [ceremonyId],
      );
      assert.deepEqual(restoredRow, original);
    } finally {
      await query(
        "alter table public.temple_ceremonies enable trigger temple_ceremony_head_guard",
      );
    }
  }
  const [guard] = await query(
    "select tgenabled from pg_trigger where tgrelid='public.temple_ceremonies'::regclass and tgname='temple_ceremony_head_guard'",
  );
  assert.equal(guard.tgenabled, "O");
  return {
    refusals: controls,
    acceptedBoundaryStates: 4,
    overlappingConstraintRestored: true,
  };
}

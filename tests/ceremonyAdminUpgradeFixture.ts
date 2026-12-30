import assert from "node:assert/strict";
import type { CreateCeremony } from "../src/temples/ceremonyCommands";
import { ceremonyCreateRequestHash } from "../src/temples/ceremonyRequestIdentity";
import type { CeremonyUpgradeQuery } from "./ceremonyRetainedUpgradeFixture";

/** Exact pre0043 function/trigger catalog, including privilege and source preservation. */
export async function ceremonyHeadGuardMetadata(query: CeremonyUpgradeQuery) {
  const [row] =
    await query(`select p.prosecdef,p.proconfig,coalesce(p.proacl::text,'') as acl,
    pg_get_userbyid(p.proowner) as owner,
    encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') as definition_sha256,
    t.tgenabled,
    (select pg_get_userbyid(c.relowner) from pg_class c where c.oid=t.tgrelid) as head_owner,
    (select coalesce(c.relacl::text,'') from pg_class c where c.oid=t.tgrelid) as head_acl,
    (select jsonb_agg(jsonb_build_object('name',c.conname,'definition',pg_get_constraintdef(c.oid)) order by c.conname)
      from pg_constraint c where c.conrelid=t.tgrelid
      and c.conname not in ('temple_ceremonies_label','temple_ceremonies_privacy_capacity')) as preserved_constraints
    from pg_proc p join pg_trigger t on t.tgfoid=p.oid
    where p.oid='public.guard_temple_ceremony_record()'::regprocedure
      and t.tgrelid='public.temple_ceremonies'::regclass and t.tgname='temple_ceremony_head_guard'`);
  assert(row);
  assert.equal(row.prosecdef, true);
  assert.deepEqual(row.proconfig, ["search_path=pg_catalog, pg_temp"]);
  assert.equal(row.tgenabled, "O");
  return row;
}

/** Assert the actual replacement index, including old-name absence and column order. */
export async function assertCeremonyAdminIndexUpgrade(
  query: CeremonyUpgradeQuery,
) {
  const rows = await query(
    "select indexname,indexdef from pg_indexes where schemaname='public' and tablename='temple_ceremonies' and indexname in ('temple_ceremonies_temple_idx','temple_ceremonies_temple_date_idx') order by indexname",
  );
  assert.deepEqual(rows, [
    {
      indexname: "temple_ceremonies_temple_date_idx",
      indexdef:
        "CREATE INDEX temple_ceremonies_temple_date_idx ON public.temple_ceremonies USING btree (temple_id, performance_instant_ms, id)",
    },
  ]);
}

/** Labelled historical head fixture: a canonical unpublished fallback head, then a privileged version-edge control. */
export async function seedMaximumCeremonyHead(
  query: CeremonyUpgradeQuery,
  base: CreateCeremony,
  role: string,
  ceremonyId: string,
) {
  const create: CreateCeremony = { ...base, ceremonyId };
  await query(
    "insert into public.temple_ceremonies(id,temple_id,ritual_id,create_request_hash,head_version,latest_revision,draft_content_sha256,performance_instant_ms,time_zone,bindings) values($1,$2,$3,$4,1,0,$5,$6,$7,$8::jsonb)",
    [
      ceremonyId,
      create.templeId,
      create.ritualId,
      ceremonyCreateRequestHash(create),
      create.expectedContentSha256,
      create.performanceInstantMs,
      create.timeZone,
      JSON.stringify([{ role, kind: "fallback" }]),
    ],
  );
  await query(
    "alter table public.temple_ceremonies disable trigger temple_ceremony_head_guard",
  );
  try {
    const changed = await query(
      "update public.temple_ceremonies set head_version=2147483647 where id=$1 returning head_version",
      [ceremonyId],
    );
    assert.deepEqual(changed, [{ head_version: 2147483647 }]);
  } finally {
    await query(
      "alter table public.temple_ceremonies enable trigger temple_ceremony_head_guard",
    );
  }
  return create;
}

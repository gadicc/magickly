import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../../src/db/schema";
import type {
  OfficerBatchRequest,
  OfficerOperation,
} from "../../src/temples/officerCommands";
import { createSqlOfficerWriter } from "../../src/temples/officerWrite";
import {
  appendCurrentAppUpgrade,
  materializeCurrentAppMigrations,
} from "../../tests/appMigrationFixtures";
import { runCeremonyNativeTests } from "./ceremonyService.mts";

// Owned native protocol fixture, not the future officer command service.
const output = process.env.MAGICKLI_UPGRADE_OUTPUT!;
const database = process.env.MAGICKLI_UPGRADE_DATABASE!;
const marker = process.env.MAGICKLI_UPGRADE_MARKER!;
const url = new URL(process.env.DATABASE_URL_DIRECT!);
assert(output && marker && /^magickli_upgrade_[a-f0-9]+$/.test(database));
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "native_fixture");
assert.equal(url.pathname, `/${database}`);
assert(/^[a-f0-9]{48}$/.test(url.password));
const clients: ReturnType<typeof postgres>[] = [];
function connection(name: string, role = "native_fixture") {
  const target = new URL(url);
  target.username = role;
  const client = postgres(target.href, {
    max: 1,
    connection: {
      application_name: name,
      TimeZone: "Pacific/Auckland",
      lock_timeout: 5000,
      statement_timeout: 15000,
    },
    onnotice: () => {},
  });
  clients.push(client);
  return client;
}
type SQL = postgres.Sql | postgres.TransactionSql;
const observer = connection("officer-observer"),
  monitor = connection("officer-monitor");
const owner = connection("officer-owner", "officer_owner");
const first = connection("officer-first", "officer_runtime"),
  second = connection("officer-second", "officer_runtime");
const repeatable = connection("officer-repeatable", "officer_runtime");
const gates: { name: string }[] = [];
let phase = "owned-database",
  sequence = 5000;
const id = () =>
  `019b0850-0000-7000-8000-${String(sequence++).padStart(12, "0")}`;
const safe = (value: string) =>
  [url.password, marker].reduce(
    (text, secret) => text.replaceAll(secret, "[ephemeral-redacted]"),
    value,
  );
function artifact(name: string, value: unknown) {
  writeFileSync(join(output, name), safe(JSON.stringify(value, null, 2)), {
    mode: 0o600,
  });
}
function stage(value: string) {
  phase = value;
  artifact("native-progress.json", { status: "RUNNING", phase, gates });
}
function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const releases: (() => void)[] = [];
async function waiting(
  pid: number,
  blocker: number,
  deadline: number,
  kind?: string,
) {
  let state;
  do {
    [state] =
      await monitor`select pg_blocking_pids(${pid}) as blockers,wait_event_type as type,wait_event as event from pg_stat_activity where pid=${pid}`;
    if (
      state?.type === "Lock" &&
      state.blockers.includes(blocker) &&
      (!kind || state.event === kind)
    ) {
      assert(
        performance.now() < deadline,
        "Shared officer lock deadline expired",
      );
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  } while (performance.now() < deadline);
  assert.fail(
    `Required officer lock wait not observed: ${JSON.stringify(state)}`,
  );
}
const isCode = (code: string, message?: RegExp) => (error: unknown) =>
  (error as { code: string }).code === code &&
  (!message || message.test((error as Error).message));
async function hasRelationLock(pid: number, name: string, granted?: boolean) {
  const [row] =
    await monitor`select exists(select 1 from pg_locks where pid=${pid} and relation=${`public.${name}`}::regclass and (${granted === undefined} or granted=${granted ?? false})) as present`;
  return row.present as boolean;
}
async function parent() {
  const userId = id(),
    templeId = id(),
    membershipId = id();
  await owner`insert into public.auth_user(id,name,email) values(${userId},'Synthetic officer',${`${userId}@example.invalid`})`;
  await owner`insert into public.temples(id,name,slug) values(${templeId},'Synthetic officer',${`officer-${templeId}`})`;
  return { userId, templeId, membershipId, termId: id(), appointmentId: id() };
}
type Subject = Awaited<ReturnType<typeof parent>>;
async function grant(client: SQL, s: Subject) {
  await client`insert into public.temple_memberships(id,user_id,temple_id,grade,admin,added_at) values(${s.membershipId},${s.userId},${s.templeId},0,false,'2020-01-01T00:00:00Z')`;
}
async function revision(templeId: string) {
  const [row] =
    await owner`select revision::int as revision from public.temple_officer_histories where temple_id=${templeId}`;
  return row.revision as number;
}
async function publish(
  client: postgres.Sql,
  s: Subject,
  write: (tx: postgres.TransactionSql) => Promise<void>,
) {
  return client.begin(async (tx) => {
    // The concrete service will lock its complete grant union, actor and temple.
    // This bounded fixture tests one exact holder before counter publication.
    const holders =
      await tx`select id from public.temple_memberships where id=${s.membershipId} and user_id=${s.userId} and temple_id=${s.templeId} for key share`;
    if (holders.length !== 1) throw new TypeError("Missing locked enrollment");
    await tx`insert into public.temple_officer_histories(temple_id) values(${s.templeId}) on conflict do nothing`;
    const [counter] =
      await tx`select revision::int as revision from public.temple_officer_histories where temple_id=${s.templeId} for update`;
    const event = id();
    await tx`insert into public.temple_officer_history_events(id,temple_id,before_revision,after_revision,kind,actor_id,operation_id,request_hash) values(${event},${s.templeId},${counter.revision},${counter.revision + 1},'command',${s.userId},${id()},${"a".repeat(64)})`;
    await tx`select set_config('magickli.officer_event_id',${event},true)`;
    await write(tx);
    await tx`update public.temple_officer_histories set revision=${counter.revision + 1} where temple_id=${s.templeId}`;
    await tx`select set_config('magickli.officer_event_id','',true)`;
    return event;
  });
}
async function install(s: Subject) {
  await grant(owner, s);
  return publish(first, s, async (tx) => {
    await tx`insert into public.temple_officer_terms(id,temple_id,label,time_zone,starts_at) values(${s.termId},${s.templeId},'Synthetic installation','Asia/Jerusalem','2020-01-01T00:00:00Z')`;
    await tx`insert into public.temple_officer_appointments(id,temple_id,term_id,membership_id,user_id,office) values(${s.appointmentId},${s.templeId},${s.termId},${s.membershipId},${s.userId},'stolistes')`;
  });
}
async function closed(s: Subject) {
  const [row] =
    await owner`select p.left_at::text,a.ends_at::text,a.cancelled_at::text from public.temple_membership_periods p join public.temple_officer_appointments a on a.membership_id=p.membership_id where a.id=${s.appointmentId}`;
  assert(row.left_at);
  assert.equal(row.ends_at, row.left_at);
  assert.equal(row.cancelled_at, null);
}
try {
  const [identity] =
    await observer`select current_database() as database,current_user as role,current_setting('magickli.upgrade_marker') as marker,current_setting('server_version_num')::int as version`;
  assert.equal(identity.database, database);
  assert.equal(identity.role, "native_fixture");
  assert.equal(identity.marker, marker);
  assert(identity.version >= 180000 && identity.version < 190000);
  const [empty] =
    await observer`select count(*)::int as count from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'`;
  assert.equal(empty.count, 0);
  const control = `${String(new assert.AssertionError({ actual: marker, expected: "synthetic", operator: "strictEqual" }))};password=${url.password}`;
  assert(control.includes(marker) && control.includes(url.password));
  artifact("redaction-control.json", { error: control });
  const redacted = readFileSync(join(output, "redaction-control.json"));
  assert(
    !redacted.includes(Buffer.from(marker)) &&
      !redacted.includes(Buffer.from(url.password)),
  );
  const redactionControlSha256 = createHash("sha256")
    .update(redacted)
    .digest("hex");
  for (const role of ["officer_owner", "officer_runtime"])
    await observer.unsafe(
      `CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${url.password}'`,
    );
  await observer.unsafe(
    `GRANT CREATE ON DATABASE "${database}" TO officer_owner`,
  );
  await observer`grant usage,create on schema public to officer_owner`;
  await observer`grant usage on schema public to officer_runtime`;
  await owner.unsafe(
    "CREATE FUNCTION public.uuid_generate_v7() RETURNS uuid LANGUAGE sql VOLATILE AS 'SELECT pg_catalog.uuidv7()'",
  );
  const omit = ["0000_enable_uuidv7", "0025_chat_research_corpus"];
  const before = materializeCurrentAppMigrations(
    join(output, "officer-before"),
    omit,
    "0032_ritual_reader_v2",
  );
  const after = materializeCurrentAppMigrations(
    join(output, "officer-after"),
    omit,
    "0032_ritual_reader_v2",
  );
  const migrationSha256: Record<string, string> = {};
  const ownerDB = drizzle(owner, { schema });
  await migrate(ownerDB, { migrationsFolder: before });
  const appendMigration = (tag: string) => {
    appendCurrentAppUpgrade(after, tag);
    const bytes = readFileSync(`drizzle/${tag}.sql`);
    migrationSha256[tag] = createHash("sha256").update(bytes).digest("hex");
  };

  await owner`grant select,insert,update,delete on public.temple_memberships to officer_runtime`;
  await owner`grant select on public.auth_user,public.temples to officer_runtime`;
  await owner`grant update(name) on public.auth_user,public.temples to officer_runtime`;
  const [roles] =
    await observer`select count(*)::int as count,bool_and(not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb) as restricted from pg_roles where rolname in ('officer_owner','officer_runtime')`;
  assert.equal(roles.count, 2);
  assert.equal(roles.restricted, true);
  const [login] =
    await first`select current_user as role,session_user as login,pg_backend_pid() as pid`;
  assert.equal(login.role, "officer_runtime");
  assert.equal(login.login, login.role);
  const [{ pid: secondPid }] = await second`select pg_backend_pid() as pid`;
  const [{ pid: ownerPid }] = await owner`select pg_backend_pid() as pid`;
  assert.notEqual(login.pid, secondPid);
  await assert.rejects(first`set role officer_owner`, isCode("42501"));
  const [memberships] =
    await observer`select count(*)::int as count from pg_auth_members where member=(select oid from pg_roles where rolname='officer_runtime')`;
  assert.equal(memberships.count, 0);

  stage("migration-cutover");
  const old = await parent(),
    arriving = await parent(),
    snapshotSubject = await parent();
  await grant(owner, old);
  await grant(owner, snapshotSubject);
  const snapshotReady = signal(),
    snapshotRelease = signal();
  releases.push(snapshotRelease.resolve);
  const snapshot = repeatable.begin(
    "isolation level repeatable read",
    async (tx) => {
      assert.equal(
        (
          await tx`select id from public.temple_memberships where id=${snapshotSubject.membershipId}`
        ).length,
        1,
      );
      snapshotReady.resolve();
      await snapshotRelease.promise;
      await tx`delete from public.temple_memberships where id=${snapshotSubject.membershipId}`;
    },
  );
  snapshot.catch(() => snapshotReady.resolve());
  await snapshotReady.promise;
  const ready = signal(),
    release = signal();
  releases.push(release.resolve);
  const oldWrite = first.begin(async (tx) => {
    await tx`update public.temple_memberships set grade=4 where id=${old.membershipId}`;
    ready.resolve();
    await release.promise;
  });
  oldWrite.catch(() => ready.resolve());
  await ready.promise;
  for (const tag of [
    "0033_membership_history",
    "0034_officer_history",
    "0035_membership_departure_labels",
    "0036_temple_participant_settings",
    "0037_ritual_office_mapping",
    "0038_temple_context_withdrawal",
    "0039_officer_departure_privacy",
  ])
    appendMigration(tag);
  const deadline = performance.now() + 2500;
  const upgrade = migrate(ownerDB, { migrationsFolder: after });
  upgrade.catch(() => {});
  await waiting(ownerPid, login.pid, deadline, "relation");
  assert(await hasRelationLock(ownerPid, "temple_memberships", false));
  const queued = grant(second, arriving);
  queued.catch(() => {});
  await waiting(secondPid, ownerPid, deadline, "relation");
  assert(await hasRelationLock(secondPid, "temple_memberships", false));
  release.resolve();
  await oldWrite;
  await upgrade;
  await queued;
  const applied =
    await owner`select hash, xmin::text as xid from drizzle.__drizzle_migrations order by created_at desc limit 7`;
  assert.deepEqual(
    applied.map((row) => row.hash).reverse(),
    Object.values(migrationSha256),
  );
  assert.equal(
    new Set(applied.map((row) => row.xid)).size,
    1,
    "History and privacy must install in one transaction",
  );
  assert(
    performance.now() < deadline,
    "Migration cutover exceeded shared deadline",
  );
  snapshotRelease.resolve();
  await assert.rejects(
    snapshot,
    isCode("MH001", /Membership departure requires read committed/),
  );
  const [captured] =
    await owner`select grade from public.temple_membership_periods where membership_id=${old.membershipId}`;
  assert.equal(captured.grade, 4);
  assert.equal(
    (
      await owner`select membership_id from public.temple_membership_periods where membership_id=${arriving.membershipId}`
    ).length,
    1,
  );
  assert.equal(
    (
      await owner`select id from public.temple_memberships where id=${snapshotSubject.membershipId}`
    ).length,
    1,
  );
  await owner`grant select on public.temple_membership_periods to officer_runtime`;
  await owner`grant select,insert,update on public.temple_officer_histories,public.temple_officer_terms,public.temple_officer_appointments to officer_runtime`;
  await owner`grant select,insert on public.temple_officer_history_events to officer_runtime`;
  await owner`grant select on public.temple_officer_history_event_changes to officer_runtime`;
  gates.push({
    name: "owned-officer-migration-cutover-and-repeatable-read-refusal",
  });

  stage("restricted-audit");
  const tablePrivileges = Array.from(
    await observer`select grantee,table_name,privilege_type,is_grantable from information_schema.table_privileges where table_schema='public' and grantee in ('officer_runtime','PUBLIC')`,
    (row) =>
      `${row.table_name}:${row.grantee}:${row.privilege_type}:${row.is_grantable}`,
  ).sort();
  const expectedTables: Record<string, string[]> = {
    auth_user: ["SELECT"],
    temples: ["SELECT"],
    temple_memberships: ["SELECT", "INSERT", "UPDATE", "DELETE"],
    temple_membership_periods: ["SELECT"],
    temple_officer_histories: ["SELECT", "INSERT", "UPDATE"],
    temple_officer_terms: ["SELECT", "INSERT", "UPDATE"],
    temple_officer_appointments: ["SELECT", "INSERT", "UPDATE"],
    temple_officer_history_events: ["SELECT", "INSERT"],
    temple_officer_history_event_changes: ["SELECT"],
  };
  assert.deepEqual(
    tablePrivileges,
    Object.entries(expectedTables)
      .flatMap(([table, privileges]) =>
        privileges.map(
          (privilege) => `${table}:officer_runtime:${privilege}:NO`,
        ),
      )
      .sort(),
  );
  // Include PUBLIC table grants; role_table_grants alone omits that exposure.
  const roleTables = Array.from(
    await observer`select table_name,privilege_type,is_grantable from information_schema.role_table_grants where table_schema='public' and grantee='officer_runtime'`,
    (row) =>
      `${row.table_name}:officer_runtime:${row.privilege_type}:${row.is_grantable}`,
  ).sort();
  assert.deepEqual(roleTables, tablePrivileges);
  const columnPrivileges = Array.from(
    await observer`select c.table_name,c.column_name,c.grantee,c.privilege_type,c.is_grantable from information_schema.column_privileges c where c.table_schema='public' and c.grantee in ('officer_runtime','PUBLIC') and not exists (select 1 from information_schema.table_privileges t where t.table_schema=c.table_schema and t.table_name=c.table_name and t.grantee=c.grantee and t.privilege_type=c.privilege_type)`,
    (row) =>
      `${row.table_name}.${row.column_name}:${row.grantee}:${row.privilege_type}:${row.is_grantable}`,
  ).sort();
  assert.deepEqual(columnPrivileges, [
    "auth_user.name:officer_runtime:UPDATE:NO",
    "temples.name:officer_runtime:UPDATE:NO",
  ]);
  const routinePrivileges = Array.from(
    await observer`select distinct routine_name,grantee,privilege_type,is_grantable from information_schema.routine_privileges where routine_schema='public' and grantee in ('officer_runtime','PUBLIC')`,
    (row) =>
      `${row.routine_name}:${row.grantee}:${row.privilege_type}:${row.is_grantable}`,
  ).sort();
  assert.deepEqual(
    routinePrivileges,
    [
      "uuid_generate_v7",
      "chat_research_source_policy_change",
      "chat_research_artifact_change",
      "chat_research_maintenance_change",
      "chat_research_window_change",
    ]
      .map((name) => `${name}:PUBLIC:EXECUTE:NO`)
      .sort(),
  );

  const [ownership] =
    await observer`select count(*)::int as count,bool_and(pg_get_userbyid(relowner)='officer_owner') as owned from pg_class where oid in ('public.temple_officer_histories'::regclass,'public.temple_officer_terms'::regclass,'public.temple_officer_appointments'::regclass,'public.temple_officer_history_events'::regclass,'public.temple_officer_history_event_changes'::regclass)`;
  assert.equal(ownership.count, 5);
  assert.equal(ownership.owned, true);
  const [definers] =
    await observer`select count(*)::int as count,bool_and(pg_get_userbyid(p.proowner)='officer_owner' and p.prosecdef and p.proconfig @> array['search_path=pg_catalog, pg_temp']) as pinned from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('temple_officer_event_context','guard_temple_officer_event','guard_temple_officer_counter','guard_temple_officer_fact','audit_temple_officer_fact','check_temple_officer_event_complete','close_departed_temple_officers','capture_temple_membership_period','guard_temple_officer_change','recheck_departed_officer_labels')`;
  assert.equal(definers.count, 10);
  assert.equal(definers.pinned, true);
  await assert.rejects(
    first`create table public.officer_runtime_denied(id int)`,
    isCode("42501"),
  );
  const auditSubject = await parent(),
    auditEvent = await install(auditSubject);
  await assert.rejects(
    first`insert into public.temple_officer_history_event_changes(event_id,entity_kind,entity_id,"after") values(${auditEvent},'term',${id()},'{}')`,
    isCode("42501"),
  );
  await assert.rejects(
    first`select public.close_departed_temple_officers(${auditSubject.membershipId},${auditSubject.userId},${auditSubject.templeId},clock_timestamp(),clock_timestamp())`,
    isCode("42501"),
  );
  await assert.rejects(
    first.begin(async (tx) => {
      await tx`select set_config('magickli.officer_event_id',${auditEvent},true)`;
      await tx`update public.temple_officer_terms set label='Late append' where id=${auditSubject.termId}`;
    }),
    isCode("MH001", /stale or mismatched/),
  );
  await first`create temporary table temple_officer_history_events(marker text)`;
  await first`create temporary table temple_officer_history_event_changes(marker text)`;
  await first`set search_path=pg_temp,public`;
  await first`delete from public.temple_memberships where id=${auditSubject.membershipId}`;
  await closed(auditSubject);
  const [audit] =
    await owner`select e.id,e.kind,count(c.*)::int as changes from public.temple_officer_history_events e join public.temple_officer_history_event_changes c on c.event_id=e.id where e.departed_membership_id=${auditSubject.membershipId} group by e.id`;
  assert.equal(audit.kind, "departure");
  assert.equal(audit.changes, 1);
  assert.equal(audit.id[14], "7");
  assert(/[89ab]/.test(audit.id[19]));
  assert.equal(
    (
      await first`select count(*)::int as count from pg_temp.temple_officer_history_events`
    )[0].count,
    0,
  );
  const guarded = await parent();
  await install(guarded);
  await assert.rejects(
    first.begin(async (tx) => {
      const [receipt] =
        await tx`insert into public.temple_officer_history_events(id,temple_id,before_revision,after_revision,kind,actor_id,operation_id,request_hash) values(${id()},${guarded.templeId},1,1,'command',${guarded.userId},${id()},${"a".repeat(64)}) returning id`;
      await tx`set constraints all immediate`;
      await tx`select set_config('magickli.officer_event_id',${receipt.id},true)`;
      await tx`update public.temple_officer_terms set label='No-op bypass' where id=${guarded.termId}`;
    }),
    isCode("MH001", /stale or mismatched/),
  );
  assert.equal(await revision(guarded.templeId), 1);
  const pastPerson = await parent(),
    closedEnrollment = {
      ...guarded,
      userId: pastPerson.userId,
      membershipId: id(),
    };
  await grant(owner, closedEnrollment);
  await first`delete from public.temple_memberships where id=${closedEnrollment.membershipId}`;
  const forgedEvent = id();
  await first`create temporary table officer_forgery(n int)`;
  // Locally generated synthetic IDs only; no request text is interpolated into DDL.
  await first.unsafe(`create function pg_temp.officer_forgery() returns trigger language plpgsql as $f$ begin
    insert into public.temple_officer_history_events(id,temple_id,before_revision,after_revision,kind,departed_membership_id)
      values('${forgedEvent}','${guarded.templeId}',1,2,'departure','${closedEnrollment.membershipId}'); return null; end $f$`);
  await first`create trigger officer_forgery after insert on pg_temp.officer_forgery for each row execute function pg_temp.officer_forgery()`;
  await assert.rejects(
    first`insert into pg_temp.officer_forgery values(1)`,
    isCode("MH001", /requires the history owner context/),
  );
  assert.equal(
    (
      await owner`select count(*)::int as count from public.temple_officer_history_events where id=${forgedEvent}`
    )[0].count,
    0,
  );
  gates.push({ name: "restricted-audit-context-and-temp-shadow" });

  stage("officer-label-retention");
  const ordinary = await parent();
  await grant(first, ordinary);
  await first`update public.temple_memberships set motto='Synthetic ordinary' where id=${ordinary.membershipId}`;
  await second`delete from public.temple_memberships where id=${ordinary.membershipId}`;
  const [ordinaryPeriod] =
    await owner`select entered_at,left_at,motto,departure_display_name from public.temple_membership_periods where membership_id=${ordinary.membershipId}`;
  assert(ordinaryPeriod.entered_at && ordinaryPeriod.left_at);
  assert.equal(ordinaryPeriod.motto, null);
  assert.equal(ordinaryPeriod.departure_display_name, null);
  gates.push({ name: "officer-only-departure-labels" });

  stage("publication-before-departure");
  for (const freshCounter of [false, true]) {
    const published = await parent();
    if (freshCounter) await grant(owner, published);
    else await install(published);
    await first`update public.temple_memberships set motto='Synthetic served' where id=${published.membershipId}`;
    const publicationReady = signal(),
      publicationRelease = signal();
    releases.push(publicationRelease.resolve);
    const publication = publish(first, published, async (tx) => {
      if (freshCounter) {
        await tx`insert into public.temple_officer_terms(id,temple_id,label,time_zone,starts_at) values(${published.termId},${published.templeId},'First publication','Asia/Jerusalem','2020-01-01T00:00:00Z')`;
        await tx`insert into public.temple_officer_appointments(id,temple_id,term_id,membership_id,user_id,office) values(${published.appointmentId},${published.templeId},${published.termId},${published.membershipId},${published.userId},'stolistes')`;
      } else {
        await tx`update public.temple_officer_terms set label='Published correction' where id=${published.termId}`;
      }
      publicationReady.resolve();
      await publicationRelease.promise;
    });
    publication.catch(() => publicationReady.resolve());
    await publicationReady.promise;
    const publishDeadline = performance.now() + 2500;
    const departing = second`delete from public.temple_memberships where id=${published.membershipId}`;
    departing.catch(() => {});
    await waiting(secondPid, login.pid, publishDeadline, "transactionid");
    assert.equal(
      await hasRelationLock(secondPid, "temple_membership_periods"),
      false,
    );
    assert.equal(
      await hasRelationLock(secondPid, "temple_officer_histories"),
      false,
    );
    publicationRelease.resolve();
    await publication;
    await departing;
    assert(performance.now() < publishDeadline);
    await closed(published);
    const [labels] =
      await owner`select motto,departure_display_name from public.temple_membership_periods where membership_id=${published.membershipId}`;
    assert.equal(labels.motto, "Synthetic served");
    assert.equal(labels.departure_display_name, "Synthetic officer");
    assert.equal(await revision(published.templeId), freshCounter ? 2 : 3);
    // A restricted writer corrects the last appointment of a former member.
    // It has no permission to update membership history directly.
    const correctingActor = {
      ...(await parent()),
      templeId: published.templeId,
    };
    await grant(owner, correctingActor);
    await publish(first, correctingActor, async (tx) => {
      await tx`update public.temple_officer_appointments set voided_at=date_trunc('milliseconds',clock_timestamp()),void_reason='Synthetic post-departure correction' where id=${published.appointmentId}`;
    });
    const [erased] =
      await owner`select left_at, motto, departure_display_name from public.temple_membership_periods where membership_id=${published.membershipId}`;
    assert(erased.left_at);
    assert.equal(erased.motto, null);
    assert.equal(erased.departure_display_name, null);
  }
  gates.push({ name: "publication-before-departure-observed-lock-order" });

  stage("correction-before-departure");
  const corrected = await parent();
  await install(corrected);
  await first`update public.temple_memberships set motto='Synthetic correction' where id=${corrected.membershipId}`;
  // The correcting actor holds a different grant. Departure can acquire its
  // own grant and period and must wait for the history counter, then see the void.
  const actor = { ...(await parent()), templeId: corrected.templeId };
  await grant(owner, actor);
  const correctedReady = signal(),
    correctionRelease = signal();
  releases.push(correctionRelease.resolve);
  const correction = publish(first, actor, async (tx) => {
    await tx`update public.temple_officer_appointments set voided_at=date_trunc('milliseconds',clock_timestamp()),void_reason='Synthetic correction' where id=${corrected.appointmentId}`;
    correctedReady.resolve();
    await correctionRelease.promise;
  });
  correction.catch(() => correctedReady.resolve());
  await correctedReady.promise;
  const correctionDeadline = performance.now() + 2500;
  const removal = second`delete from public.temple_memberships where id=${corrected.membershipId}`;
  removal.catch(() => {});
  await waiting(secondPid, login.pid, correctionDeadline, "transactionid");
  assert(await hasRelationLock(secondPid, "temple_membership_periods", true));
  assert(await hasRelationLock(secondPid, "temple_officer_histories", true));
  correctionRelease.resolve();
  await correction;
  await removal;
  assert(performance.now() < correctionDeadline);
  const [correctedPeriod] =
    await owner`select left_at,departure_display_name,motto from public.temple_membership_periods where membership_id=${corrected.membershipId}`;
  assert(correctedPeriod.left_at);
  assert.equal(correctedPeriod.departure_display_name, null);
  assert.equal(correctedPeriod.motto, null);
  gates.push({ name: "departure-sees-concurrent-void-after-counter-wait" });

  stage("departure-before-publication");
  const departed = await parent();
  await install(departed);
  const departureReady = signal(),
    departureRelease = signal();
  releases.push(departureRelease.resolve);
  const leaving = first.begin(async (tx) => {
    await tx`delete from public.temple_memberships where id=${departed.membershipId}`;
    departureReady.resolve();
    await departureRelease.promise;
  });
  leaving.catch(() => departureReady.resolve());
  await departureReady.promise;
  const departDeadline = performance.now() + 2500;
  const refused = publish(second, departed, async (tx) => {
    await tx`update public.temple_officer_terms set label='Forbidden revival' where id=${departed.termId}`;
  });
  refused.catch(() => {});
  await waiting(secondPid, login.pid, departDeadline, "transactionid");
  departureRelease.resolve();
  await leaving;
  await assert.rejects(refused, /Missing locked enrollment/);
  assert(performance.now() < departDeadline);
  await closed(departed);
  assert.equal(await revision(departed.templeId), 2);
  gates.push({
    name: "departure-before-publication-refuses-original-enrollment",
  });

  stage("concurrent-departures");
  const holder = await parent(),
    otherParent = await parent();
  await install(holder);
  const other = {
    ...holder,
    userId: otherParent.userId,
    membershipId: id(),
    appointmentId: id(),
  };
  await grant(owner, other);
  await publish(first, holder, async (tx) => {
    await tx`insert into public.temple_officer_appointments(id,temple_id,term_id,membership_id,user_id,office) values(${other.appointmentId},${holder.templeId},${holder.termId},${other.membershipId},${other.userId},'dadouchos')`;
  });
  const firstReady = signal(),
    firstRelease = signal();
  releases.push(firstRelease.resolve);
  const firstLeave = first.begin(async (tx) => {
    await tx`delete from public.temple_memberships where id=${holder.membershipId}`;
    firstReady.resolve();
    await firstRelease.promise;
  });
  firstLeave.catch(() => firstReady.resolve());
  await firstReady.promise;
  const leaveDeadline = performance.now() + 2500;
  const secondLeave = second`delete from public.temple_memberships where id=${other.membershipId}`;
  secondLeave.catch(() => {});
  await waiting(secondPid, login.pid, leaveDeadline, "transactionid");
  assert(await hasRelationLock(secondPid, "temple_membership_periods", true));
  assert(await hasRelationLock(secondPid, "temple_officer_histories", true));
  firstRelease.resolve();
  await firstLeave;
  await secondLeave;
  assert(performance.now() < leaveDeadline);
  await closed(holder);
  await closed(other);
  const edges =
    await owner`select before_revision::int as before,after_revision::int as after from public.temple_officer_history_events where temple_id=${holder.templeId} and kind='departure' order by after_revision`;
  assert.deepEqual(Array.from(edges), [
    { before: 2, after: 3 },
    { before: 3, after: 4 },
  ]);
  assert.equal(await revision(holder.templeId), 4);
  gates.push({
    name: "concurrent-officer-departures-have-consecutive-revisions",
  });
  stage("ceremony-migrations");
  async function seed() {
    const adminId = id(),
      holderId = id(),
      templeId = id(),
      membershipId = id(),
      adminMembershipId = id();
    await owner`insert into public.auth_user(id,name,email) values(${adminId},'Synthetic admin',${`${adminId}@example.invalid`}),(${holderId},'Synthetic officer',${`${holderId}@example.invalid`})`;
    await owner`insert into public.temples(id,name,slug) values(${templeId},'Synthetic roster',${`service-${templeId}`})`;
    await owner`insert into public.temple_memberships(id,user_id,temple_id,grade,admin,added_at) values(${adminMembershipId},${adminId},${templeId},0,true,'2020-01-01T00:00:00Z'),(${membershipId},${holderId},${templeId},0,false,'2020-01-01T00:00:00Z')`;
    return {
      adminId,
      holderId,
      templeId,
      membershipId,
      adminMembershipId,
      termId: id(),
      appointmentId: id(),
    };
  }
  type CeremonySubject = Awaited<ReturnType<typeof seed>>;
  function term(
    s: CeremonySubject,
  ): Extract<OfficerOperation, { kind: "addTerm" | "correctTerm" }> {
    return {
      kind: "addTerm",
      id: s.termId,
      label: "Synthetic installation",
      timeZone: "Asia/Jerusalem",
      startsAt: "2020-01-01T00:00:00.000Z",
      endsAt: null,
    };
  }
  function appoint(
    s: CeremonySubject,
  ): Extract<OfficerOperation, { kind: "appoint" }> {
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
    s: CeremonySubject,
    expectedRevision = 0,
    operations: readonly OfficerOperation[] = [term(s), appoint(s)],
  ): OfficerBatchRequest {
    return {
      version: 1,
      operationId: id(),
      expectedActorId: s.adminId,
      templeId: s.templeId,
      expectedRevision,
      note: null,
      operations,
    };
  }

  for (const tag of [
    "0040_temple_hemisphere",
    "0041_temple_ceremonies",
    "0042_temple_ceremony_entered_forms",
    "0043_temple_ceremony_admin",
    "0044_temple_time_zone",
  ])
    appendMigration(tag);
  await migrate(ownerDB, { migrationsFolder: after });
  const ceremonyApplied =
    await owner`select hash, xmin::text as xid from drizzle.__drizzle_migrations order by created_at desc limit 5`;
  assert.deepEqual(
    ceremonyApplied.map((row) => row.hash).reverse(),
    Object.values(migrationSha256).slice(-5),
  );
  assert.equal(new Set(ceremonyApplied.map((row) => row.xid)).size, 1);
  // The protocol fixture deliberately leaves shadow tables on its first connection.
  // The app service must run on a fresh restricted login, like production.
  const ceremonyFirst = connection("ceremony-first", "officer_runtime");
  const third = connection("ceremony-third", "officer_runtime");
  await owner`grant select on public.auth_user,public.user_access,public.temples,public.legacy_id_aliases,public.temple_membership_periods to officer_runtime`;
  await owner`grant select(user_id,display_name) on public.user_profile to officer_runtime`;
  await owner`grant update(admin) on public.user_access to officer_runtime`;
  await owner`grant select,insert,update on public.temple_settings to officer_runtime`;
  await owner`grant select,insert on public.temple_participant_settings to officer_runtime`;
  await owner`grant update(schema_version,title,pronouns,revision,updated_at) on public.temple_participant_settings to officer_runtime`;
  await owner`grant select,insert on public.temple_ritual_office_mappings to officer_runtime`;
  await owner`grant update(schema_version,revision,binding_schema_sha256,overrides,updated_at) on public.temple_ritual_office_mappings to officer_runtime`;
  await owner`grant select on public.user_group_grants,public.rituals,public.ritual_compiled_artifacts to officer_runtime`;
  await owner`grant update(member) on public.user_group_grants to officer_runtime`;
  await owner`grant update(title) on public.rituals to officer_runtime`;
  await owner`grant select,insert,update,delete on public.temple_ceremonies,public.temple_ceremony_consents,public.temple_ceremony_revisions,public.temple_ceremony_payloads,public.temple_ceremony_lineage to officer_runtime`;
  await owner`grant select,insert,delete on public.temple_ceremony_entered_lineage to officer_runtime`;
  const ceremonyEvidence = await runCeremonyNativeTests({
    owner,
    first: ceremonyFirst,
    second,
    third,
    id,
    stage,
    waiting,
    gates,
    seed,
    async install(subject) {
      const write = createSqlOfficerWriter(
        drizzle(ceremonyFirst, { schema }),
        async () => subject.adminId,
      );
      const result = await write(request(subject));
      assert(result.ok, result.ok ? undefined : result.code);
    },
  });
  artifact("native-result.json", {
    ceremonyEvidence,
    status: "PASS",
    profile: "officer-history",
    gates,
    omittedMigrations: omit,
    migrationSha256,
    redactionControlSha256,
    officerProtocolFixtureOnly: true,
    runtimePrivileges: {
      tables: tablePrivileges,
      columnsBeyondTableGrants: columnPrivileges,
      routines: routinePrivileges,
    },
    scope:
      "Owned PG18 actual additive SQL and restricted LOGIN roles; one-holder officer protocol followed by actual ceremony services. Excludes full extensions, provider ACLs and production activation",
  });
} catch (error) {
  process.exitCode = 1;
  artifact("native-result.json", {
    status: "FAIL",
    profile: "officer-history",
    phase,
    gates,
    error: safe(String(error)).slice(0, 2000),
  });
} finally {
  for (const release of releases) release();
  await Promise.allSettled(clients.map((client) => client.end({ timeout: 2 })));
}

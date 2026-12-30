import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import type postgres from "postgres";
import * as schema from "../../src/db/schema";
import { createEnglishParticipantSettings } from "../../src/doc/ritualParticipants";
import { purgeRitual } from "../../src/doc/sqlPurge";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "../../src/offline/lease";
import { ceremonyCreatedMetadata } from "../../src/temples/ceremonyAdminMetadata";
import { createSqlCeremonyConsentService } from "../../src/temples/ceremonyConsentSql";
import { createSqlCeremonyContextIssuer } from "../../src/temples/ceremonyContextIssuerSql";
import { createSqlCeremonyService } from "../../src/temples/ceremonySql";
import type { OfficerSqlDatabase } from "../../src/temples/officerRead";
import { createSqlOfficerWriter } from "../../src/temples/officerWrite";
import { createSqlParticipantSettingsService } from "../../src/temples/participantSettingsSql";
import { readSelectedTempleRitualTitles } from "../../src/temples/ritualOfficeMappingChooserSql";
import { createSqlTempleWriter } from "../../src/temples/sql";
import { exerciseCeremonyEnteredChecks } from "../../tests/ceremonyEnteredConstraintFixture";

interface Subject {
  adminId: string;
  holderId: string;
  templeId: string;
  membershipId: string;
  adminMembershipId: string;
  termId: string;
  appointmentId: string;
}
interface Context {
  owner: postgres.Sql;
  first: postgres.Sql;
  second: postgres.Sql;
  third: postgres.Sql;
  seed: () => Promise<Subject>;
  install: (subject: Subject) => Promise<void>;
  id: () => string;
  stage: (value: string) => void;
  waiting: (
    pid: number,
    blocker: number,
    deadline: number,
    event?: string,
  ) => Promise<void>;
  gates: { name: string }[];
}
const sha = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
function code(error: unknown): string | undefined {
  for (let i = 0; i < 5 && error && typeof error === "object"; i++) {
    const row = error as { code?: unknown; cause?: unknown };
    if (typeof row.code === "string") return row.code;
    error = row.cause;
  }
}
function signal() {
  let resolve!: () => void, reject!: (error: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  promise.catch(() => {});
  return { promise, resolve, reject };
}
/** Extends the existing owned PG18 harness; never opens a provider/live connection. */
export async function runCeremonyNativeTests(c: Context) {
  const { owner, first, second, third, id } = c;
  const pids = await Promise.all(
    [first, second, third, owner].map(async (client) =>
      Number((await client`select pg_backend_pid() as pid`)[0].pid),
    ),
  );
  const [firstPid, secondPid, thirdPid, ownerPid] = pids;
  assert.equal(new Set(pids).size, 4);
  const releases: (() => void)[] = [];
  const database = (client: postgres.Sql) => drizzle(client, { schema });
  const service = (client: postgres.Sql, actor: string) =>
    createSqlCeremonyService(database(client), async () => actor);
  const consent = (client: postgres.Sql, actor: string) =>
    createSqlCeremonyConsentService(database(client), async () => actor);
  const consentScope = (s: Subject) => ({
    version: 1,
    expectedActorId: s.holderId,
    templeId: s.templeId,
    membershipId: s.membershipId,
  });
  async function rawHeld(
    client: postgres.Sql,
    work: (tx: postgres.TransactionSql) => Promise<unknown>,
  ) {
    const ready = signal(),
      release = signal();
    releases.push(release.resolve);
    const result = client.begin(async (tx) => {
      await work(tx);
      ready.resolve();
      await release.promise;
    });
    result.catch(ready.reject);
    await ready.promise;
    return { result, release: release.resolve };
  }
  async function paused<T>(
    client: postgres.Sql,
    work: (db: OfficerSqlDatabase) => Promise<T>,
    pauseAt = 1,
  ) {
    const ready = signal(),
      release = signal();
    releases.push(release.resolve);
    let calls = 0;
    const db = database(client);
    const bounded: OfficerSqlDatabase = {
      transaction: (fn, config) =>
        db.transaction(async (tx) => {
          const result = await fn(tx);
          if (++calls === pauseAt) {
            ready.resolve();
            await release.promise;
          }
          return result;
        }, config),
    };
    const result = work(bounded);
    result.then(
      () => ready.reject(new Error("Ceremony call settled before its barrier")),
      ready.reject,
    );
    await ready.promise;
    return { result, release: release.resolve };
  }
  function check<T extends { ok: boolean }>(
    value: T,
  ): asserts value is T & { ok: true } {
    assert.equal(value.ok, true, JSON.stringify(value));
  }
  async function subject(enabled = true, officerRole = "stolistes") {
    const s = await c.seed();
    const ritualId = id(),
      revisionId = id(),
      artifactId = id(),
      ceremonyId = id(),
      source = "Synthetic native ceremony source.";
    const content = JSON.stringify({
      version: 2,
      locale: "en",
      participantFallbacks: {
        candidate: createEnglishParticipantSettings({
          title: "Frater",
          preset: "he",
        }),
        [officerRole]: createEnglishParticipantSettings({
          title: "Frater",
          preset: "he",
        }),
      },
      children: [
        {
          type: "person",
          referenceId: "Ceremony00000001",
          role: "candidate",
          form: "title",
        },
        {
          type: "person",
          referenceId: "Ceremony00000002",
          role: officerRole,
          form: "subject",
        },
      ],
    });
    await owner`insert into public.rituals(id,title,creator_id,scope,temple_id,min_grade) values(${ritualId},'Synthetic native ceremony',${s.adminId},'temple',${s.templeId},0)`;
    await owner`insert into public.ritual_revisions(id,ritual_id,author_id,source,source_sha256,source_format,source_format_version,created_at,updated_at) values(${revisionId},${ritualId},${s.adminId},${source},${sha(source)},'synthetic','1',clock_timestamp(),clock_timestamp())`;
    await owner`insert into public.ritual_compiled_artifacts(id,revision_id,source_sha256,compiler_version,output_format,output_format_version,transformations,compiled_at,content_json,content_sha256) values(${artifactId},${revisionId},${sha(source)},'synthetic','json-rich-text','2','{}',clock_timestamp(),${content},${sha(content)})`;
    await owner`update public.rituals set current_revision_id=${revisionId},current_compiled_artifact_id=${artifactId} where id=${ritualId}`;
    for (const [actor, membership] of [
      [s.holderId, s.membershipId],
      [s.adminId, s.adminMembershipId],
    ]) {
      const { title: _title, ...pronouns } = createEnglishParticipantSettings({
        title: "Soror",
        preset: "she",
      });
      check(
        await createSqlParticipantSettingsService(
          database(first),
          async () => actor,
        ).save({
          version: 1,
          expectedActorId: actor,
          templeId: s.templeId,
          membershipId: membership,
          locale: "en",
          expectedRevision: 0,
          title: "Soror",
          pronouns,
        }),
      );
      if (enabled)
        check(
          await consent(first, actor).set({
            version: 1,
            expectedActorId: actor,
            templeId: s.templeId,
            membershipId: membership,
            expectedRevision: 0,
            allowed: true,
            noticeVersion: 1,
          }),
        );
    }
    const create = {
      version: 1,
      expectedActorId: s.adminId,
      ceremonyId,
      templeId: s.templeId,
      ritualId,
      expectedContentSha256: sha(content),
      performanceInstantMs: 0,
      timeZone: "Asia/Jerusalem",
    };
    check(await service(first, s.adminId).create(create));
    check(
      await service(first, s.adminId).saveDraft({
        version: 1,
        expectedActorId: s.adminId,
        ceremonyId,
        expectedHeadVersion: 1,
        expectedContentSha256: sha(content),
        performanceInstantMs: 0,
        timeZone: "Asia/Jerusalem",
        bindings: [
          { role: "candidate", kind: "member", membershipId: s.membershipId },
          {
            role: officerRole,
            kind: "member",
            membershipId: s.adminMembershipId,
          },
        ],

        label: null,
      }),
    );
    const publish = {
      version: 1,
      expectedActorId: s.adminId,
      ceremonyId,
      expectedHeadVersion: 2,
      expectedContentSha256: sha(content),
      operationId: id(),
    };
    return {
      ...s,
      ritualId,
      artifactId,
      ceremonyId,
      create,
      publish,
      officerRole,
    };
  }
  type Prepared = Awaited<ReturnType<typeof subject>>;
  function occasionForms() {
    const { title, ...pronouns } = createEnglishParticipantSettings({
      title: "Soror Occasion",
      preset: "they",
    });
    return { title, pronouns };
  }
  async function enteredSubject(mixed = false, officerRole = "stolistes") {
    const s = await subject(mixed, officerRole),
      entryId = id();
    const save = {
      version: 1,
      expectedActorId: s.adminId,
      ceremonyId: s.ceremonyId,
      expectedHeadVersion: 2,
      expectedContentSha256: s.publish.expectedContentSha256,
      performanceInstantMs: 0,
      timeZone: "UTC",
      bindings: [
        { role: "candidate", kind: "entered", entryId },
        mixed
          ? { role: officerRole, kind: "member", membershipId: s.membershipId }
          : { role: officerRole, kind: "entered", entryId },
      ],
      enteredForms: { [entryId]: occasionForms() },

      label: null,
    };
    check(await service(first, s.adminId).saveDraft(save));
    return {
      ...s,
      entryId,
      save,
      publish: { ...s.publish, expectedHeadVersion: 3 },
    };
  }
  type Entered = Awaited<ReturnType<typeof enteredSubject>>;
  const erasure = (s: Prepared & { entryId: string }) => ({
    version: 1,
    expectedActorId: s.adminId,
    ceremonyId: s.ceremonyId,
    entryId: s.entryId,
  });
  async function enteredDraftState(s: Entered, expected: boolean) {
    const [row] =
      await owner`select head_version,entered_forms ? ${s.entryId}::text as has_entry
      from public.temple_ceremonies where id=${s.ceremonyId}`;
    assert(row);
    assert.equal(row.has_entry, expected);
    return row.head_version as number;
  }
  async function enteredPayloadState(
    s: Entered,
    revision: number,
    live: boolean,
    entered: number,
    members = 0,
  ) {
    const [row] =
      await owner`select source from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId} and revision=${revision}`;
    assert(row);
    assert.equal(row.source !== null, live);
    if (live) {
      assert.equal(typeof row.source, "string");
      assert(!row.source.includes(s.entryId));
      assert(!row.source.includes(s.membershipId));
    }
    const [entryRows] =
      await owner`select count(*)::int as n from public.temple_ceremony_entered_lineage where ceremony_id=${s.ceremonyId} and revision=${revision}`;
    const [memberRows] =
      await owner`select count(*)::int as n from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId} and revision=${revision}`;
    assert.equal(entryRows.n, entered);
    assert.equal(memberRows.n, members);
    return row.source as string | null;
  }
  async function scheduled() {
    const s = await subject();
    await c.install(s);
    check(
      await service(first, s.adminId).saveDraft({
        version: 1,
        expectedActorId: s.adminId,
        ceremonyId: s.ceremonyId,
        expectedHeadVersion: 2,
        expectedContentSha256: s.publish.expectedContentSha256,
        performanceInstantMs: Date.parse("2024-03-01T00:00:00Z"),
        timeZone: "UTC",
        bindings: [
          { role: "candidate", kind: "fallback" },
          { role: "stolistes", kind: "office", office: "stolistes" },
        ],

        label: null,
      }),
    );
    return { ...s, publish: { ...s.publish, expectedHeadVersion: 3 } };
  }
  async function scheduledPayload(
    s: Prepared,
    revision: number,
    copied: boolean,
    memberId = s.membershipId,
  ) {
    const [row] =
      await owner`select source from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId} and revision=${revision}`;
    assert.equal(typeof row.source, "string");
    const payload = JSON.parse(row.source);
    assert.deepEqual(payload.roles[0].binding, { kind: "fallback" });
    if (copied) assert.equal(payload.roles[1].binding.pronouns.subject, "she");
    else assert.deepEqual(payload.roles[1].binding, { kind: "fallback" });
    const lines =
      await owner`select role,membership_id,settings_revision::int as settings_revision from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId} and revision=${revision}`;
    assert.deepEqual(
      Array.from(lines),
      copied
        ? [{ role: "stolistes", membership_id: memberId, settings_revision: 1 }]
        : [],
    );
    assert(!row.source.includes(memberId));
    return row.source as string;
  }
  async function scheduledRetired(s: Prepared, revision: number) {
    const [row] =
      await owner`select source from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId} and revision=${revision}`;
    assert.equal(row.source, null);
    const lines =
      await owner`select 1 from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId} and revision=${revision}`;
    assert.equal(lines.length, 0);
  }
  /** These fixtures deliberately copy no values; preserve the stronger existing live helper. */
  async function uncopiedLive(s: Prepared, expectedSha256: string) {
    const rows =
      await owner`select source from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId} order by revision`;
    assert.equal(
      rows.length,
      1,
      "Uncopied context fixture has exactly one publication",
    );
    assert(rows.every((row) => typeof row.source === "string"));
    assert.equal(sha(rows[0].source), expectedSha256);
    const lines =
      await owner`select 1 from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId}`;
    assert.equal(
      lines.length,
      0,
      "Uncopied context fixture retains zero lineage rows",
    );
  }
  async function ordinaryReader(s: Prepared) {
    const rows =
      await owner`select coalesce(m.admin,false) as temple_admin,coalesce(a.admin,false) as global_admin
      from public.temple_memberships m left join public.user_access a on a.user_id=m.user_id
      where m.id=${s.membershipId} and m.user_id=${s.holderId} and m.temple_id=${s.templeId}`;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].temple_admin, false);
    assert.equal(rows[0].global_admin, false);
  }
  async function live(s: Prepared, expected: boolean) {
    const rows =
      await owner`select source is not null as live from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId} order by revision`;
    assert(rows.length > 0);
    assert(rows.every((row) => row.live === expected));
    const [lineage] =
      await owner`select count(*)::int as n from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId}`;
    assert.equal(lineage.n, expected ? rows.length * 2 : 0);
  }
  const revoke = (s: Subject) => ({
    ...consentScope(s),
    expectedRevision: 1,
    allowed: false,
    noticeVersion: null,
  });
  async function appDeparture(
    client: postgres.Sql,
    db: OfficerSqlDatabase,
    s: Subject,
    kind: "leave" | "remove",
  ) {
    const actual = database(client),
      actor = kind === "leave" ? s.holderId : s.adminId;
    const writer = createSqlTempleWriter(
      {
        select: actual.select.bind(actual),
        insert: actual.insert.bind(actual),
        update: actual.update.bind(actual),
        transaction: db.transaction.bind(db),
      },
      async () => actor,
    );
    return kind === "leave"
      ? writer.leave({
          version: 1,
          expectedActorId: actor,
          templeId: s.templeId,
        })
      : writer.removeMember({
          version: 1,
          expectedActorId: actor,
          templeId: s.templeId,
          membershipId: s.membershipId,
        });
  }
  try {
    c.stage("ceremony-restricted-contract-and-first-opt-in");
    const [cap] =
      await first`select current_user as role,has_function_privilege(current_user,'public.retire_temple_ceremony_member(uuid,uuid)','EXECUTE') as helper,has_table_privilege(current_user,'public.temple_ceremony_payloads','UPDATE') as payload_update`;
    assert.equal(cap.role, "officer_runtime");
    assert.equal(cap.helper, false);
    assert.equal(cap.payload_update, true);
    const empty = await c.seed();
    assert.equal(
      (
        await owner`select 1 from public.temple_officer_histories where temple_id=${empty.templeId}`
      ).length,
      0,
    );
    await assert.rejects(
      first`insert into public.temple_ceremony_consents(membership_id,user_id,temple_id,allowed,notice_version,revision)
      values(${empty.membershipId},${empty.holderId},${empty.templeId},true,1,1)`,
      (error) => code(error) === "MH001",
    );
    check(
      await consent(first, empty.holderId).set({
        ...consentScope(empty),
        expectedRevision: 0,
        allowed: true,
        noticeVersion: 1,
      }),
    );
    assert.equal(
      (
        await owner`select 1 from public.temple_officer_histories where temple_id=${empty.templeId}`
      ).length,
      1,
    );
    const triggers =
      await owner`select tgname from pg_trigger where tgrelid='public.temple_membership_periods'::regclass and not tgisinternal order by tgname`;
    assert(triggers.some((row) => row.tgname === "temple_ceremony_departure"));
    assert(
      triggers.some(
        (row) => row.tgname === "temple_membership_departure_label",
      ),
    );
    const owners =
      await owner`select p.proname,pg_get_userbyid(p.proowner) as function_owner,
      pg_get_userbyid(t.relowner) as table_owner from pg_proc p cross join pg_class t
      where p.pronamespace='public'::regnamespace and p.proname in
        ('guard_temple_ceremony_consent','retire_departed_temple_ceremonies','retire_temple_ceremony_member')
        and t.oid='public.temple_ceremony_payloads'::regclass order by p.proname`;
    assert.equal(owners.length, 3);
    assert(owners.every((row) => row.function_owner === row.table_owner));
    await assert.rejects(
      first`select public.retire_temple_ceremony_member(${empty.membershipId}::uuid,${empty.templeId}::uuid)`,
      (error) => code(error) === "42501",
    );
    const triggerInventory =
      await owner`select tgrelid::regclass::text as relation,tgname,pg_get_triggerdef(oid) as definition
      from pg_trigger where tgrelid in ('public.temple_memberships'::regclass,'public.temple_membership_periods'::regclass)
      order by tgrelid::regclass::text,tgname collate "C"`;
    c.gates.push({
      name: "actual-ceremony-restricted-contract-and-first-opt-in",
    });

    c.stage("ceremony-publication-consent-and-departure-races");
    for (const kind of [
      "raw-revoke",
      "app-revoke",
      "raw-departure",
      "raw-close",
      "leave",
      "remove",
    ] as const) {
      for (const publicationFirst of [true, false]) {
        c.stage(
          `ceremony-publication-${kind}-${publicationFirst ? "before" : "after"}`,
        );
        const s = await subject();
        if (kind === "raw-departure") await c.install(s);
        const mutationClient = kind === "raw-close" ? owner : second;
        const mutationPid = kind === "raw-close" ? ownerPid : secondPid;
        const publish = () => service(first, s.adminId).publish(s.publish);
        async function mutation(db: OfficerSqlDatabase) {
          if (kind === "app-revoke")
            return consentFactory(db, s.holderId).set(revoke(s));
          if (kind === "leave" || kind === "remove")
            return appDeparture(second, db, s, kind);
          throw new Error("Raw mutation uses its real SQL connection");
        }
        const raw = async (tx: postgres.TransactionSql) =>
          kind === "raw-revoke"
            ? tx`update public.temple_ceremony_consents set allowed=false,notice_version=null,revision=2 where membership_id=${s.membershipId}`
            : kind === "raw-close"
              ? tx`update public.temple_membership_periods set left_at=greatest(date_trunc('milliseconds',clock_timestamp()),recorded_at) where membership_id=${s.membershipId}`
              : tx`delete from public.temple_memberships where id=${s.membershipId}`;
        const rawKind =
          kind === "raw-revoke" ||
          kind === "raw-departure" ||
          kind === "raw-close";
        if (publicationFirst) {
          const held = await paused(first, (db) =>
            createSqlCeremonyService(db, async () => s.adminId).publish(
              s.publish,
            ),
          );
          const deadline = performance.now() + 2500;
          const changing = rawKind
            ? mutationClient.begin(raw)
            : mutation(database(second));
          changing.catch(() => {});
          await c.waiting(mutationPid, firstPid, deadline);
          held.release();
          const published = await held.result;
          check(published);
          const changed = await changing;
          if (!rawKind) check(changed as { ok: boolean });
          await live(s, false);
        } else {
          const held = rawKind
            ? await rawHeld(mutationClient, raw)
            : await paused(second, mutation);
          const deadline = performance.now() + 2500;
          const publishing = publish();
          publishing.catch(() => {});
          await c.waiting(firstPid, mutationPid, deadline);
          held.release();
          const changed = await held.result;
          if (!rawKind) check(changed as { ok: boolean });
          const published = await publishing;
          if (kind === "raw-revoke" || kind === "app-revoke") {
            check(published);
            const [row] =
              await owner`select source from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId}`;
            assert(!row.source.includes('"title":"Soror"'));
          } else
            assert.deepEqual(published, { ok: false, code: "STALE_BINDING" });
        }
        if (kind === "raw-departure") {
          const [history] =
            await owner`select revision from public.temple_officer_histories where temple_id=${s.templeId}`;
          const [appointment] =
            await owner`select ends_at is not null as ended from public.temple_officer_appointments where id=${s.appointmentId}`;
          assert.equal(Number(history.revision), 2);
          assert.equal(appointment.ended, true);
        }
      }
    }
    c.gates.push({
      name: "actual-ceremony-publication-consent-and-departure-races",
    });

    c.stage("ceremony-first-consent-and-isolation-races");
    for (const insertedFirst of [true, false]) {
      const s = await subject(false);
      if (insertedFirst) {
        const held = await rawHeld(
          first,
          (tx) =>
            tx`insert into public.temple_ceremony_consents(membership_id,user_id,temple_id,allowed,notice_version,revision) values(${s.membershipId},${s.holderId},${s.templeId},true,1,1)`,
        );
        const deadline = performance.now() + 2500;
        const departing = second`delete from public.temple_memberships where id=${s.membershipId}`;
        departing.catch(() => {});
        await c.waiting(secondPid, firstPid, deadline);
        held.release();
        await held.result;
        await departing;
      } else {
        const held = await rawHeld(
          second,
          (tx) =>
            tx`delete from public.temple_memberships where id=${s.membershipId}`,
        );
        const deadline = performance.now() + 2500;
        const inserting = first`insert into public.temple_ceremony_consents(membership_id,user_id,temple_id,allowed,notice_version,revision) values(${s.membershipId},${s.holderId},${s.templeId},true,1,1)`;
        inserting.catch(() => {});
        await c.waiting(firstPid, secondPid, deadline);
        held.release();
        await held.result;
        await assert.rejects(inserting, (error) => code(error) === "MH001");
      }
      assert.deepEqual(await consent(first, s.holderId).read(consentScope(s)), {
        ok: false,
        code: "NOT_FOUND",
      });
    }
    const isolated = await subject();
    await assert.rejects(
      first.begin(
        "isolation level repeatable read",
        (tx) =>
          tx`update public.temple_ceremony_consents set allowed=false,notice_version=null,revision=2 where membership_id=${isolated.membershipId}`,
      ),
      (error) =>
        code(error) === "MH001" &&
        error instanceof Error &&
        error.message.includes("Invalid ceremony consent context"),
    );
    // Restricted direct period writes are refused by existing ACLs; owner-level
    // raw closure must also refuse the non-READ-COMMITTED retirement snapshot.
    await assert.rejects(
      owner.begin(
        "isolation level repeatable read",
        (tx) =>
          tx`update public.temple_membership_periods set left_at=greatest(clock_timestamp(),recorded_at) where membership_id=${isolated.membershipId}`,
      ),
      (error) =>
        code(error) === "MH001" &&
        error instanceof Error &&
        error.message.includes("Invalid ceremony departure context"),
    );
    const rr = await subject(false);
    await assert.rejects(
      first.begin(
        "isolation level repeatable read",
        (
          tx,
        ) => tx`insert into public.temple_ceremony_consents(membership_id,user_id,temple_id,allowed,notice_version,revision)
      values(${rr.membershipId},${rr.holderId},${rr.templeId},true,1,1)`,
      ),
      (error) => code(error) === "MH001",
    );
    const clear = await subject();
    check(await service(first, clear.adminId).publish(clear.publish));
    await first.begin(
      "isolation level repeatable read",
      (tx) =>
        tx`update public.temple_ceremony_payloads set source=null where ceremony_id=${clear.ceremonyId}`,
    );
    await live(clear, false);
    c.gates.push({ name: "actual-ceremony-first-consent-and-isolation-races" });

    c.stage("ceremony-replay-CAS-and-irreversible-retirement");
    const replay = await subject();
    const held = await paused(first, (db) =>
      createSqlCeremonyService(db, async () => replay.adminId).publish(
        replay.publish,
      ),
    );
    const deadline = performance.now() + 2500;
    const retry = service(second, replay.adminId).publish(replay.publish);
    retry.catch(() => {});
    await c.waiting(secondPid, firstPid, deadline);
    held.release();
    check(await held.result);
    const repeated = await retry;
    check(repeated);
    assert.equal(repeated.replayed, true);
    await live(replay, true);
    assert.deepEqual(
      await service(second, replay.adminId).publish({
        ...replay.publish,
        operationId: id(),
      }),
      { ok: false, code: "REVISION_CHANGED" },
    );
    const [original] =
      await owner`select source from public.temple_ceremony_payloads where ceremony_id=${replay.ceremonyId}`;
    await second`update public.temple_ceremony_payloads set source=null where ceremony_id=${replay.ceremonyId}`;
    await live(replay, false);
    await assert.rejects(
      second`update public.temple_ceremony_payloads set source=${original.source} where ceremony_id=${replay.ceremonyId}`,
      (error) => code(error) === "MH001",
    );
    const retired = await service(first, replay.adminId).publish(
      replay.publish,
    );
    check(retired);
    assert.equal(retired.withdrawn, true);
    check(await consent(second, replay.holderId).set(revoke(replay)));
    assert.deepEqual(
      await consent(second, replay.holderId).set({
        ...consentScope(replay),
        expectedRevision: 1,
        allowed: true,
        noticeVersion: 1,
      }),
      { ok: false, code: "REVISION_CHANGED" },
    );
    check(
      await consent(second, replay.holderId).set({
        ...consentScope(replay),
        expectedRevision: 2,
        allowed: true,
        noticeVersion: 1,
      }),
    );
    await live(replay, false);
    // Real commit followed by a synthetic lost acknowledgement: retry must
    // confirm the stored revision/nonce, not resolve and publish another copy.
    const uncertain = await subject();
    const real = database(first);
    const lostAck: OfficerSqlDatabase = {
      async transaction(work, config) {
        await real.transaction(work, config);
        throw new Error("Synthetic acknowledgement unavailable after COMMIT");
      },
    };
    assert.deepEqual(
      await createSqlCeremonyService(
        lostAck,
        async () => uncertain.adminId,
      ).publish(uncertain.publish),
      { ok: false, code: "UNAVAILABLE" },
    );
    const [committed] =
      await owner`select payload_sha256 from public.temple_ceremony_revisions where ceremony_id=${uncertain.ceremonyId}`;
    const recovered = await service(second, uncertain.adminId).publish(
      uncertain.publish,
    );
    check(recovered);
    assert.equal(recovered.replayed, true);
    assert.equal(recovered.payloadSha256, committed.payload_sha256);
    assert.equal(
      (
        await owner`select 1 from public.temple_ceremony_revisions where ceremony_id=${uncertain.ceremonyId}`
      ).length,
      1,
    );
    for (const reversed of [false, true]) {
      const a = await subject(),
        b = await subject();
      b.publish.operationId = a.publish.operationId;
      const winner = reversed ? b : a,
        loser = reversed ? a : b;
      const won = await paused(first, (db) =>
        createSqlCeremonyService(db, async () => winner.adminId).publish(
          winner.publish,
        ),
      );
      const until = performance.now() + 2500;
      const losing = service(second, loser.adminId).publish(loser.publish);
      losing.catch(() => {});
      await c.waiting(secondPid, firstPid, until);
      won.release();
      check(await won.result);
      assert.deepEqual(await losing, { ok: false, code: "OPERATION_CONFLICT" });
      assert.equal(
        (
          await owner`select 1 from public.temple_ceremony_revisions where ceremony_id=${loser.ceremonyId}`
        ).length,
        0,
      );
    }
    for (const publishFirst of [true, false]) {
      const s = await subject();
      const save = {
        version: 1,
        expectedActorId: s.adminId,
        ceremonyId: s.ceremonyId,
        expectedHeadVersion: 2,
        expectedContentSha256: s.publish.expectedContentSha256,
        performanceInstantMs: 1,
        timeZone: "Asia/Jerusalem",
        bindings: [
          { role: "candidate", kind: "member", membershipId: s.membershipId },
          {
            role: "stolistes",
            kind: "member",
            membershipId: s.adminMembershipId,
          },
        ],

        label: null,
      };
      const pausedWrite = await paused<{ ok: boolean }>(first, (db) => {
        const api = createSqlCeremonyService(db, async () => s.adminId);
        return publishFirst ? api.publish(s.publish) : api.saveDraft(save);
      });
      const until = performance.now() + 2500;
      const losing = publishFirst
        ? service(second, s.adminId).saveDraft(save)
        : service(second, s.adminId).publish(s.publish);
      losing.catch(() => {});
      await c.waiting(secondPid, firstPid, until);
      pausedWrite.release();
      check(await pausedWrite.result);
      assert.deepEqual(await losing, { ok: false, code: "REVISION_CHANGED" });
    }
    c.gates.push({
      name: "actual-ceremony-replay-CAS-and-irreversible-retirement",
    });

    c.stage("ceremony-context-runtime-privileges");
    const [periodPrivileges] = await first`select current_user as role,
      has_any_column_privilege(current_user,'public.temple_membership_periods','UPDATE') as any_update,
      has_column_privilege(current_user,'public.temple_membership_periods','left_at','UPDATE') as left_at_update`;
    assert.equal(periodPrivileges.role, "officer_runtime");
    assert.equal(typeof periodPrivileges.any_update, "boolean");
    assert.equal(periodPrivileges.left_at_update, false);
    const privilegeEvidence = {
      name: "actual-ceremony-context-runtime-privileges",
      runtimeRole: String(periodPrivileges.role),
      anyPeriodUpdate: periodPrivileges.any_update as boolean,
      leftAtUpdate: periodPrivileges.left_at_update as boolean,
    };
    c.gates.push(privilegeEvidence);

    c.stage("ceremony-context-closure-committed-during-payload-wait");
    for (const operation of ["issue", "old-read"] as const) {
      c.stage(
        `ceremony-context-closure-committed-during-payload-wait-${operation}`,
      );
      const s = await subject(false),
        pub = await service(first, s.adminId).publish(s.publish);
      check(pub);
      await ordinaryReader(s);
      const lines =
        await owner`select 1 from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId} and membership_id=${s.membershipId}`;
      assert.equal(
        lines.length,
        0,
        "The ordinary reader must have no copied-value lineage",
      );
      const request = {
        version: 1 as const,
        requestId: id(),
        expectedActorId: s.holderId,
        pin: pub.pin,
        expectedPayloadSha256: pub.payloadSha256,
      };
      const held = await rawHeld(
        second,
        (tx) =>
          tx`select 1 from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId} and revision=${pub.pin.revision} for update`,
      );
      const deadline = performance.now() + 2500;
      const result =
        operation === "issue"
          ? createSqlCeremonyContextIssuer(
              database(first),
              async () => s.holderId,
            )(request)
          : service(first, s.holderId).read({
              version: 1,
              expectedActorId: s.holderId,
              pin: pub.pin,
            });
      result.catch(() => {});
      await c.waiting(firstPid, secondPid, deadline);
      // This owner-only closure commits while issuance waits. No reader lineage
      // means retirement never waits on the independently held payload row.
      await owner`update public.temple_membership_periods set left_at=greatest(date_trunc('milliseconds',clock_timestamp()),recorded_at) where membership_id=${s.membershipId}`;
      const [closed] =
        await owner`select left_at is not null as closed from public.temple_membership_periods where membership_id=${s.membershipId}`;
      assert.equal(closed.closed, true);
      held.release();
      await held.result;
      const value = await result;
      if (operation === "issue") {
        assert(value && "kind" in value);
        assert.equal(
          value.kind,
          "denied",
          "Issuance must recheck enrollment after the payload wait and clock",
        );
        assert(!("source" in value));
        assert(!("authorization" in value));
      } else {
        assert(value && "ok" in value);
        check(value);
        assert.equal(
          typeof value.source,
          "string",
          "The original non-issuing read must remain unchanged",
        );
        assert.equal(sha(value.source!), pub.payloadSha256);
      }
      await uncopiedLive(s, pub.payloadSha256);
      // Do not delete a still-present grant after direct owner period closure:
      // app teardown correctly refuses that inconsistent history. Container owns it.
    }
    c.gates.push({
      name: "actual-ceremony-context-fresh-enrollment-after-payload-wait",
    });

    c.stage("ceremony-context-closure-uncommitted-during-issuance");
    {
      const s = await subject(false),
        pub = await service(first, s.adminId).publish(s.publish);
      check(pub);
      await ordinaryReader(s);
      const lines =
        await owner`select 1 from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId} and membership_id=${s.membershipId}`;
      assert.equal(lines.length, 0);
      const request = {
        version: 1 as const,
        requestId: id(),
        expectedActorId: s.holderId,
        pin: pub.pin,
        expectedPayloadSha256: pub.payloadSha256,
      };
      const held = await rawHeld(
        owner,
        (tx) =>
          tx`update public.temple_membership_periods set left_at=greatest(date_trunc('milliseconds',clock_timestamp()),recorded_at) where membership_id=${s.membershipId}`,
      );
      const issue = createSqlCeremonyContextIssuer(
        database(first),
        async () => s.holderId,
      );
      const value = await issue(request);
      assert.equal(
        value?.kind,
        "available",
        "An uncommitted period close must not add a period-lock wait",
      );
      assert(value?.kind === "available");
      assert.equal(sha(value.source), pub.payloadSha256);
      assert(Number.isSafeInteger(value.authorization.checkedAtMs));
      assert(Number.isSafeInteger(value.authorization.respondedAtMs));
      assert(
        value.authorization.respondedAtMs >= value.authorization.checkedAtMs,
      );
      assert(
        value.authorization.respondedAtMs < value.authorization.expiresAtMs,
      );
      assert.equal(
        value.authorization.expiresAtMs - value.authorization.checkedAtMs,
        OFFLINE_AUTHORIZATION_WINDOW_MS,
      );
      assert.equal(value.authorization.ownerId, s.holderId);
      assert.deepEqual(value.authorization.pin, pub.pin);
      // Commit visibility is the invariant; left_at's SET expression may have
      // been evaluated before checkedAt even though this close is uncommitted.
      held.release();
      await held.result;
      assert.equal(
        (await issue({ ...request, requestId: id() }))?.kind,
        "denied",
      );
      await uncopiedLive(s, pub.payloadSha256);
    }
    c.gates.push({
      name: "actual-ceremony-context-uncommitted-enrollment-visibility",
    });

    c.stage("ceremony-read-withdraw-and-purge-races");
    for (const readFirst of [true, false]) {
      const s = await subject(),
        pub = await service(first, s.adminId).publish(s.publish);
      check(pub);
      const read = { version: 1, expectedActorId: s.adminId, pin: pub.pin },
        withdraw = { ...read, payloadSha256: pub.payloadSha256 };
      const held = await paused<{ ok: boolean }>(first, (db) => {
        const api = createSqlCeremonyService(db, async () => s.adminId);
        return readFirst ? api.read(read) : api.withdraw(withdraw);
      });
      const deadline = performance.now() + 2500;
      const later = readFirst
        ? service(second, s.adminId).withdraw(withdraw)
        : service(second, s.adminId).read(read);
      later.catch(() => {});
      await c.waiting(secondPid, firstPid, deadline);
      held.release();
      const before = await held.result,
        after = await later;
      check(before);
      check(after);
      if (readFirst) {
        assert("source" in before);
        assert.equal(typeof before.source, "string");
        assert("withdrawn" in after);
        assert.equal(after.withdrawn, true);
      } else {
        assert("withdrawn" in before);
        assert.equal(before.withdrawn, true);
        assert("source" in after);
        assert.equal(after.source, null);
      }
      await live(s, false);
    }
    for (const purgeFirst of [true, false]) {
      const s = await subject();
      check(await service(first, s.adminId).publish(s.publish));
      check(
        await service(first, s.adminId).publish({
          ...s.publish,
          expectedHeadVersion: 3,
          operationId: id(),
        }),
      );
      await live(s, true);
      await owner`update public.rituals set deleted_at=clock_timestamp(),deleted_by_id=${s.adminId},purge_after=clock_timestamp() where id=${s.ritualId}`;
      // Hold the actual purge's final row transaction, after payload/metadata
      // deletion but before COMMIT; the owner login models this maintenance job.
      const purge = (db: OfficerSqlDatabase) =>
        purgeRitual({
          db,
          ritualId: s.ritualId,
          now: () => new Date(),
          storage: {
            bucket: "synthetic-empty",
            deleteObject: async () => {},
            listPrefix: async () => [],
          },
          log: () => {},
        });
      if (purgeFirst) {
        const held = await paused(owner, purge, 3),
          deadline = performance.now() + 2500;
        const retiring = consent(second, s.holderId).set(revoke(s));
        retiring.catch(() => {});
        await c.waiting(secondPid, ownerPid, deadline);
        held.release();
        assert.equal((await held.result).kind, "purged");
        check(await retiring);
      } else {
        const held = await paused(second, (db) =>
            consentFactory(db, s.holderId).set(revoke(s)),
          ),
          deadline = performance.now() + 2500;
        const purging = purge(database(owner));
        purging.catch(() => {});
        await c.waiting(ownerPid, secondPid, deadline);
        held.release();
        check(await held.result);
        assert.equal((await purging).kind, "purged");
      }
      assert.equal(
        (
          await owner`select 1 from public.temple_ceremonies where id=${s.ceremonyId}`
        ).length,
        0,
      );
    }
    for (const purgeFirst of [true, false]) {
      c.stage(`ceremony-purge-withdraw-${purgeFirst ? "before" : "after"}`);
      const s = await subject(),
        published = await service(first, s.adminId).publish(s.publish);
      check(published);
      check(
        await service(first, s.adminId).publish({
          ...s.publish,
          expectedHeadVersion: 3,
          operationId: id(),
        }),
      );
      await owner`update public.rituals set deleted_at=clock_timestamp(),deleted_by_id=${s.adminId},purge_after=clock_timestamp() where id=${s.ritualId}`;
      const request = {
        version: 1,
        expectedActorId: s.adminId,
        pin: published.pin,
        payloadSha256: published.payloadSha256,
      };
      const purge = (db: OfficerSqlDatabase) =>
        purgeRitual({
          db,
          ritualId: s.ritualId,
          now: () => new Date(),
          storage: {
            bucket: "synthetic-empty",
            deleteObject: async () => {},
            listPrefix: async () => [],
          },
          log: () => {},
        });
      if (purgeFirst) {
        const held = await paused(owner, purge, 3),
          until = performance.now() + 2500;
        const withdrawing = service(second, s.adminId).withdraw(request);
        withdrawing.catch(() => {});
        await c.waiting(secondPid, ownerPid, until);
        held.release();
        assert.equal((await held.result).kind, "purged");
        assert.deepEqual(await withdrawing, { ok: false, code: "NOT_FOUND" });
      } else {
        const held = await paused(first, (db) =>
            createSqlCeremonyService(db, async () => s.adminId).withdraw(
              request,
            ),
          ),
          until = performance.now() + 2500;
        const purging = purge(database(owner));
        purging.catch(() => {});
        await c.waiting(ownerPid, firstPid, until);
        held.release();
        const outcome = await held.result;
        check(outcome);
        assert.equal(outcome.withdrawn, true);
        assert.equal((await purging).kind, "purged");
      }
      assert.equal(
        (
          await owner`select 1 from public.temple_ceremonies where id=${s.ceremonyId}`
        ).length,
        0,
      );
    }
    c.gates.push({ name: "actual-ceremony-read-withdraw-and-purge-races" });

    c.stage("ceremony-raw-revoke-departure-and-withdrawal-ordering");
    for (const kind of [
      "raw-departure",
      "app-departure",
      "withdraw",
    ] as const) {
      for (const revokeFirst of [true, false]) {
        c.stage(`ceremony-revoke-${kind}-${revokeFirst ? "before" : "after"}`);
        const s = await subject(),
          published = await service(first, s.adminId).publish(s.publish);
        check(published);
        check(
          await service(first, s.adminId).publish({
            ...s.publish,
            expectedHeadVersion: 3,
            operationId: id(),
          }),
        );
        await live(s, true);
        const withdraw = {
          version: 1,
          expectedActorId: s.adminId,
          pin: published.pin,
          payloadSha256: published.payloadSha256,
        };
        const rawRevoke = (tx: postgres.TransactionSql) =>
          tx`update public.temple_ceremony_consents set allowed=false,notice_version=null,revision=2 where membership_id=${s.membershipId}`;
        if (revokeFirst) {
          const held = await rawHeld(first, rawRevoke),
            until = performance.now() + 2500;
          const changing =
            kind === "raw-departure"
              ? second`delete from public.temple_memberships where id=${s.membershipId}`
              : kind === "app-departure"
                ? appDeparture(second, database(second), s, "remove")
                : service(second, s.adminId).withdraw(withdraw);
          changing.catch(() => {});
          await c.waiting(secondPid, firstPid, until);
          held.release();
          await held.result;
          const changed = await changing;
          if (kind !== "raw-departure") {
            check(changed as { ok: boolean });
            if (kind === "withdraw")
              assert.equal(
                (changed as { withdrawn?: unknown }).withdrawn,
                true,
              );
          }
        } else {
          const held =
            kind === "raw-departure"
              ? await rawHeld(
                  second,
                  (tx) =>
                    tx`delete from public.temple_memberships where id=${s.membershipId}`,
                )
              : await paused<{ ok: boolean }>(second, (db) =>
                  kind === "app-departure"
                    ? appDeparture(second, db, s, "remove")
                    : createSqlCeremonyService(
                        db,
                        async () => s.adminId,
                      ).withdraw(withdraw),
                );
          const until = performance.now() + 2500;
          const revoking = first.begin(rawRevoke);
          revoking.catch(() => {});
          await c.waiting(firstPid, secondPid, until);
          held.release();
          const changed = await held.result;
          if (kind !== "raw-departure") {
            check(changed as { ok: boolean });
            if (kind === "withdraw")
              assert.equal(
                (changed as { withdrawn?: unknown }).withdrawn,
                true,
              );
          }
          await revoking;
        }
        const [permission] =
          await owner`select allowed,revision from public.temple_ceremony_consents where membership_id=${s.membershipId}`;
        assert.equal(permission.allowed, false);
        assert.equal(permission.revision, 2);
        if (kind !== "withdraw") {
          const [departure] =
            await owner`select not exists(select 1 from public.temple_memberships where id=${s.membershipId}) as gone,
            left_at is not null as closed from public.temple_membership_periods where membership_id=${s.membershipId}`;
          assert.equal(departure.gone, true);
          assert.equal(departure.closed, true);
        }
        await live(s, false);
      }
    }
    c.gates.push({
      name: "actual-ceremony-raw-revoke-departure-and-withdrawal-ordering",
    });

    c.stage("ceremony-read-versus-consent-and-departure");
    for (const kind of ["revoke", "departure"] as const) {
      for (const readFirst of [true, false]) {
        c.stage(`ceremony-read-${kind}-${readFirst ? "before" : "after"}`);
        const s = await subject(),
          published = await service(first, s.adminId).publish(s.publish);
        check(published);
        const request = {
          version: 1,
          expectedActorId: s.adminId,
          pin: published.pin,
        };
        const mutate = (tx: postgres.TransactionSql) =>
          kind === "revoke"
            ? tx`update public.temple_ceremony_consents set allowed=false,notice_version=null,revision=2 where membership_id=${s.membershipId}`
            : tx`delete from public.temple_memberships where id=${s.membershipId}`;
        if (readFirst) {
          const held = await paused(first, (db) =>
              createSqlCeremonyService(db, async () => s.adminId).read(request),
            ),
            until = performance.now() + 2500;
          const changing = second.begin(mutate);
          changing.catch(() => {});
          await c.waiting(secondPid, firstPid, until);
          held.release();
          const before = await held.result;
          check(before);
          assert.equal(typeof before.source, "string");
          await changing;
        } else {
          const held = await rawHeld(second, mutate),
            until = performance.now() + 2500;
          const reading = service(first, s.adminId).read(request);
          reading.catch(() => {});
          await c.waiting(firstPid, secondPid, until);
          held.release();
          await held.result;
          const after = await reading;
          check(after);
          assert.equal(after.source, null);
        }
        await live(s, false);
      }
    }
    c.gates.push({ name: "actual-ceremony-read-versus-consent-and-departure" });

    c.stage("ceremony-concurrent-create-identities");
    for (const variant of [
      "same-temple",
      "A-before-B",
      "B-before-A",
    ] as const) {
      c.stage(`ceremony-concurrent-create-${variant}`);
      const a = await subject(),
        b = variant === "same-temple" ? a : await subject();
      const creation = { ...a.create, ceremonyId: id() },
        otherCreation =
          variant === "same-temple"
            ? creation
            : { ...b.create, ceremonyId: creation.ceremonyId };
      const reversed = variant === "B-before-A",
        winner = reversed ? b : a,
        loser = reversed ? a : b;
      const firstRequest = reversed ? otherCreation : creation,
        secondRequest = reversed ? creation : otherCreation;
      const held = await paused(first, (db) =>
          createSqlCeremonyService(db, async () => winner.adminId).create(
            firstRequest,
          ),
        ),
        until = performance.now() + 2500;
      const creating = service(second, loser.adminId).create(secondRequest);
      creating.catch(() => {});
      await c.waiting(secondPid, firstPid, until);
      held.release();
      check(await held.result);
      const result = await creating;
      if (variant === "same-temple") {
        check(result);
        assert.equal(result.replayed, true);
      } else
        assert.deepEqual(result, { ok: false, code: "OPERATION_CONFLICT" });
    }
    c.gates.push({ name: "actual-ceremony-concurrent-create-identities" });

    c.stage("ceremony-current-authority-and-old-pin-lifecycle");
    const history = await subject(),
      pub = await service(first, history.adminId).publish(history.publish);
    check(pub);
    await owner`update public.rituals set current_compiled_artifact_id=null where id=${history.ritualId}`;
    check(
      await service(first, history.adminId).read({
        version: 1,
        expectedActorId: history.adminId,
        pin: pub.pin,
      }),
    );
    const confirmed = await service(first, history.adminId).publish(
      history.publish,
    );
    check(confirmed);
    assert.equal(confirmed.replayed, true);
    await first`delete from public.temple_memberships where id=${history.membershipId}`;
    await live(history, false);
    const rejoined = id();
    await owner`insert into public.temple_memberships(id,user_id,temple_id,grade,added_at) values(${rejoined},${history.holderId},${history.templeId},0,clock_timestamp())`;
    const newConsent = await consent(first, history.holderId).read({
      ...consentScope(history),
      membershipId: rejoined,
    });
    check(newConsent);
    assert.equal(newConsent.snapshot.allowed, false);
    assert.equal(newConsent.snapshot.revision, 0);
    c.gates.push({
      name: "actual-ceremony-current-authority-and-old-pin-lifecycle",
    });

    c.stage("ceremony-scheduled-roster-update-both-orders");
    for (const publicationFirst of [true, false]) {
      const s = await scheduled();
      const mutation = (db: OfficerSqlDatabase) =>
        createSqlOfficerWriter(
          db,
          async () => s.adminId,
        )({
          version: 1,
          operationId: id(),
          expectedActorId: s.adminId,
          templeId: s.templeId,
          expectedRevision: 1,
          note: null,
          operations: [
            {
              kind: "voidAppointment",
              id: s.appointmentId,
              reason: "Synthetic correction",
            },
          ],
        });
      if (publicationFirst) {
        const held = await paused(first, (db) =>
          createSqlCeremonyService(db, async () => s.adminId).publish(
            s.publish,
          ),
        );
        const changing = mutation(database(second));
        changing.catch(() => {});
        await c.waiting(secondPid, firstPid, performance.now() + 2500);
        held.release();
        check(await held.result);
        check(await changing);
      } else {
        const held = await paused(second, mutation);
        const publishing = service(first, s.adminId).publish(s.publish);
        publishing.catch(() => {});
        await c.waiting(firstPid, secondPid, performance.now() + 2500);
        held.release();
        check(await held.result);
        check(await publishing);
      }
      const [fact] =
        await owner`select voided_at from public.temple_officer_appointments where id=${s.appointmentId}`;
      assert(fact.voided_at);
      const [counter] =
        await owner`select revision from public.temple_officer_histories where temple_id=${s.templeId}`;
      assert.equal(Number(counter.revision), 2);
      const original = await scheduledPayload(s, 1, publicationFirst);
      const replay = await service(first, s.adminId).publish(s.publish);
      check(replay);
      assert.equal(replay.replayed, true);
      assert.equal(await scheduledPayload(s, 1, publicationFirst), original);
    }
    c.gates.push({
      name: "actual-ceremony-scheduled-roster-update-both-orders",
    });

    c.stage("ceremony-scheduled-consent-departure-both-orders");
    for (const kind of ["raw-revoke", "raw-departure"] as const)
      for (const publicationFirst of [true, false]) {
        const s = await scheduled();
        check(await service(first, s.adminId).publish(s.publish));
        await scheduledPayload(s, 1, true);
        const command = {
          ...s.publish,
          expectedHeadVersion: 4,
          operationId: id(),
        };
        const mutate = (tx: postgres.TransactionSql) =>
          kind === "raw-revoke"
            ? tx`update public.temple_ceremony_consents set allowed=false,notice_version=null,revision=2 where membership_id=${s.membershipId}`
            : tx`delete from public.temple_memberships where id=${s.membershipId}`;
        if (publicationFirst) {
          const held = await paused(first, (db) =>
            createSqlCeremonyService(db, async () => s.adminId).publish(
              command,
            ),
          );
          const changing = second.begin(mutate);
          changing.catch(() => {});
          await c.waiting(secondPid, firstPid, performance.now() + 2500);
          held.release();
          check(await held.result);
          await changing;
        } else {
          const held = await rawHeld(second, mutate);
          const publishing = service(first, s.adminId).publish(command);
          publishing.catch(() => {});
          await c.waiting(firstPid, secondPid, performance.now() + 2500);
          held.release();
          await held.result;
          check(await publishing);
        }
        if (kind === "raw-revoke") {
          const [fact] =
            await owner`select allowed,revision from public.temple_ceremony_consents where membership_id=${s.membershipId}`;
          assert.equal(fact.allowed, false);
          assert.equal(Number(fact.revision), 2);
          assert.equal(
            (
              await owner`select 1 from public.temple_memberships where id=${s.membershipId}`
            ).length,
            1,
          );
        } else {
          assert.equal(
            (
              await owner`select 1 from public.temple_memberships where id=${s.membershipId}`
            ).length,
            0,
          );
          const [fact] =
            await owner`select p.left_at::text,a.ends_at::text from public.temple_membership_periods p join public.temple_officer_appointments a on a.membership_id=p.membership_id where a.id=${s.appointmentId}`;
          assert(fact.left_at);
          assert.equal(fact.ends_at, fact.left_at);
        }
        await scheduledRetired(s, 1);
        if (publicationFirst) await scheduledRetired(s, 2);
        else await scheduledPayload(s, 2, false);
        const replay = await service(first, s.adminId).publish(s.publish);
        check(replay);
        assert.equal(replay.replayed, true);
        assert.equal(replay.withdrawn, true);
        const tombstone = await service(first, s.adminId).read({
          version: 1,
          expectedActorId: s.adminId,
          pin: replay.pin,
        });
        check(tombstone);
        assert.equal(tombstone.source, null);
      }
    c.gates.push({
      name: "actual-ceremony-scheduled-consent-departure-both-orders",
    });

    c.stage("ceremony-scheduled-closed-holder-and-rejoin");
    const historic = await scheduled();
    await first`delete from public.temple_memberships where id=${historic.membershipId}`;
    const newMembership = id();
    await owner`insert into public.temple_memberships(id,user_id,temple_id,grade,added_at) values(${newMembership},${historic.holderId},${historic.templeId},0,clock_timestamp())`;
    const newScope = { ...consentScope(historic), membershipId: newMembership };
    const disabled = await consent(first, historic.holderId).read(newScope);
    check(disabled);
    assert.equal(disabled.snapshot.allowed, false);
    assert.equal(disabled.snapshot.revision, 0);
    const { title: _title, ...newPronouns } = createEnglishParticipantSettings({
      title: "Soror",
      preset: "she",
    });
    check(
      await createSqlParticipantSettingsService(
        database(first),
        async () => historic.holderId,
      ).save({
        ...newScope,
        locale: "en",
        expectedRevision: 0,
        title: "Soror",
        pronouns: newPronouns,
      }),
    );
    check(
      await consent(first, historic.holderId).set({
        ...newScope,
        expectedRevision: 0,
        allowed: true,
        noticeVersion: 1,
      }),
    );
    check(await service(first, historic.adminId).publish(historic.publish));
    await scheduledPayload(historic, 1, false);
    const nextTerm = id();
    check(
      await createSqlOfficerWriter(
        database(first),
        async () => historic.adminId,
      )({
        version: 1,
        operationId: id(),
        expectedActorId: historic.adminId,
        templeId: historic.templeId,
        expectedRevision: 2,
        note: null,
        operations: [
          {
            kind: "correctTerm",
            id: historic.termId,
            label: "Synthetic installation",
            timeZone: "Asia/Jerusalem",
            startsAt: "2020-01-01T00:00:00.000Z",
            endsAt: "2030-01-01T00:00:00.000Z",
          },
          {
            kind: "addTerm",
            id: nextTerm,
            label: "Synthetic next term",
            timeZone: "UTC",
            startsAt: "2030-01-01T00:00:00.000Z",
            endsAt: "2030-07-01T00:00:00.000Z",
          },
          {
            kind: "appoint",
            id: id(),
            termId: nextTerm,
            membershipId: newMembership,
            office: "stolistes",
            startsAt: null,
            endsAt: null,
          },
        ],
      }),
    );
    check(
      await service(first, historic.adminId).saveDraft({
        version: 1,
        expectedActorId: historic.adminId,
        ceremonyId: historic.ceremonyId,
        expectedHeadVersion: 4,
        expectedContentSha256: historic.publish.expectedContentSha256,
        performanceInstantMs: Date.parse("2030-03-01T00:00:00Z"),
        timeZone: "UTC",
        bindings: [
          { role: "candidate", kind: "fallback" },
          { role: "stolistes", kind: "office", office: "stolistes" },
        ],

        label: null,
      }),
    );
    check(
      await service(first, historic.adminId).publish({
        ...historic.publish,
        expectedHeadVersion: 5,
        operationId: id(),
      }),
    );
    await scheduledPayload(historic, 2, true, newMembership);
    check(
      await consent(first, historic.holderId).set({
        ...newScope,
        expectedRevision: 1,
        allowed: false,
        noticeVersion: null,
      }),
    );
    await scheduledPayload(historic, 1, false);
    await scheduledRetired(historic, 2);
    c.gates.push({
      name: "actual-ceremony-scheduled-closed-holder-and-rejoin",
    });

    c.stage("ceremony-entered-private-draft-and-projections");
    const privateDraft = await enteredSubject(),
      seenQueries: string[] = [];
    const projectedDb = drizzle(first, {
      schema,
      logger: { logQuery: (q) => seenQueries.push(q) },
    });
    const projected = createSqlCeremonyService(
      projectedDb,
      async () => privateDraft.adminId,
    );
    const draftScope = {
      version: 1,
      expectedActorId: privateDraft.adminId,
      ceremonyId: privateDraft.ceremonyId,
    };
    const full = await projected.draft(draftScope);
    check(full);
    assert.deepEqual(full.enteredForms, {
      [privateDraft.entryId]: occasionForms(),
    });
    const publishedEntered = await projected.publish(privateDraft.publish);
    check(publishedEntered);
    await enteredPayloadState(privateDraft, 1, true, 2);
    seenQueries.length = 0;
    const meta = await projected.head({ ...draftScope, afterRevision: 0 });
    check(meta);
    assert(!JSON.stringify(meta).includes("Soror Occasion"));
    assert.equal(meta.revisions[0].enteredCopies.length, 2);
    check(await projected.create(privateDraft.create));
    const replayedEntered = await projected.publish(privateDraft.publish);
    check(replayedEntered);
    assert.equal(replayedEntered.replayed, true);
    const valueEntered = await projected.read({
      version: 1,
      expectedActorId: privateDraft.adminId,
      pin: publishedEntered.pin,
    });
    check(valueEntered);
    assert.equal(typeof valueEntered.source, "string");
    assert(
      !seenQueries.some(
        (q) => /^select\b/i.test(q) && q.includes('"entered_forms"'),
      ),
    );
    assert(!seenQueries.some((q) => /returning.*"entered_forms"/is.test(q)));
    seenQueries.length = 0;
    assert.deepEqual(
      await createSqlCeremonyService(
        projectedDb,
        async () => privateDraft.holderId,
      ).draft({ ...draftScope, expectedActorId: privateDraft.holderId }),
      { ok: false, code: "NOT_FOUND" },
    );
    assert(
      !seenQueries.some(
        (q) => /^select\b/i.test(q) && q.includes('"entered_forms"'),
      ),
    );
    check(
      await projected.withdraw({
        version: 1,
        expectedActorId: privateDraft.adminId,
        pin: publishedEntered.pin,
        payloadSha256: publishedEntered.payloadSha256,
      }),
    );
    await enteredPayloadState(privateDraft, 1, false, 0);
    await enteredDraftState(privateDraft, true);
    c.gates.push({
      name: "actual-ceremony-entered-private-draft-and-projections",
    });

    c.stage("ceremony-entered-redaction-publish-and-stale-save");
    for (const kind of ["publish", "save"] as const)
      for (const redactionFirst of [true, false]) {
        c.stage(
          `ceremony-entered-${kind}-${redactionFirst ? "redaction-first" : "write-first"}`,
        );
        const s = await enteredSubject();
        check(await service(first, s.adminId).publish(s.publish));
        const nextPublish = {
          ...s.publish,
          expectedHeadVersion: 4,
          operationId: id(),
        };
        const save = {
          ...s.save,
          expectedHeadVersion: 4,
          enteredForms: {
            [s.entryId]: { ...occasionForms(), title: "Soror Corrected" },
          },
        };
        const write = (db: OfficerSqlDatabase): Promise<{ ok: boolean }> =>
          kind === "publish"
            ? createSqlCeremonyService(db, async () => s.adminId).publish(
                nextPublish,
              )
            : createSqlCeremonyService(db, async () => s.adminId).saveDraft(
                save,
              );
        if (redactionFirst) {
          const held = await paused(first, (db) =>
            createSqlCeremonyService(
              db,
              async () => s.adminId,
            ).redactEnteredParticipant(erasure(s)),
          );
          const writing = write(database(second));
          writing.catch(() => {});
          await c.waiting(secondPid, firstPid, performance.now() + 2500);
          held.release();
          const erased = await held.result;
          check(erased);
          assert.equal(erased.draftChanged, true);
          assert.equal(erased.retiredRevisions, 1);
          assert.deepEqual(await writing, {
            ok: false,
            code: "REVISION_CHANGED",
          });
        } else {
          const held = await paused(second, write);
          const erasing = service(first, s.adminId).redactEnteredParticipant(
            erasure(s),
          );
          erasing.catch(() => {});
          await c.waiting(firstPid, secondPid, performance.now() + 2500);
          held.release();
          check(await held.result);
          const erased = await erasing;
          check(erased);
          assert.equal(erased.draftChanged, true);
          assert.equal(erased.retiredRevisions, kind === "publish" ? 2 : 1);
        }
        assert.equal(await enteredDraftState(s, false), redactionFirst ? 5 : 6);
        await enteredPayloadState(s, 1, false, 0);
        const revisions =
          await owner`select revision from public.temple_ceremony_revisions where ceremony_id=${s.ceremonyId} order by revision`;
        assert.equal(
          revisions.length,
          !redactionFirst && kind === "publish" ? 2 : 1,
        );
        if (revisions.length === 2) await enteredPayloadState(s, 2, false, 0);
        const retry = await service(first, s.adminId).redactEnteredParticipant(
          erasure(s),
        );
        check(retry);
        assert.equal(retry.draftChanged, false);
        assert.equal(retry.retiredRevisions, 0);
      }
    c.gates.push({
      name: "actual-ceremony-entered-redaction-publish-and-stale-save",
    });

    c.stage("ceremony-entered-redaction-versus-member-retirement");
    for (const kind of [
      "raw-revoke",
      "app-revoke",
      "raw-departure",
      "leave",
      "remove",
    ] as const)
      for (const redactionFirst of [true, false]) {
        c.stage(
          `ceremony-entered-${kind}-${redactionFirst ? "redaction-first" : "retirement-first"}`,
        );
        const s = await enteredSubject(true);
        if (kind === "raw-departure" || kind === "leave" || kind === "remove")
          await c.install(s);
        check(await service(first, s.adminId).publish(s.publish));
        await enteredPayloadState(s, 1, true, 1, 1);
        const isRaw = kind === "raw-revoke" || kind === "raw-departure";
        const raw = (tx: postgres.TransactionSql) =>
          kind === "raw-revoke"
            ? tx`update public.temple_ceremony_consents set allowed=false,notice_version=null,revision=2 where membership_id=${s.membershipId}`
            : tx`delete from public.temple_memberships where id=${s.membershipId}`;
        const mutate = (db: OfficerSqlDatabase): Promise<{ ok: boolean }> =>
          kind === "app-revoke"
            ? consentFactory(db, s.holderId).set(revoke(s))
            : kind === "leave" || kind === "remove"
              ? appDeparture(second, db, s, kind)
              : Promise.reject(
                  new Error("Raw work requires its own connection"),
                );
        if (redactionFirst) {
          const held = await paused(first, (db) =>
            createSqlCeremonyService(
              db,
              async () => s.adminId,
            ).redactEnteredParticipant(erasure(s)),
          );
          const changing = isRaw ? second.begin(raw) : mutate(database(second));
          changing.catch(() => {});
          await c.waiting(secondPid, firstPid, performance.now() + 2500);
          held.release();
          const erased = await held.result;
          check(erased);
          assert.equal(erased.retiredRevisions, 1);
          const changed = await changing;
          if (!isRaw) check(changed as { ok: boolean });
        } else {
          const held = isRaw
            ? await rawHeld(second, raw)
            : await paused(second, mutate);
          const erasing = service(first, s.adminId).redactEnteredParticipant(
            erasure(s),
          );
          erasing.catch(() => {});
          await c.waiting(firstPid, secondPid, performance.now() + 2500);
          held.release();
          const changed = await held.result;
          if (!isRaw) check(changed as { ok: boolean });
          const erased = await erasing;
          check(erased);
          assert.equal(erased.retiredRevisions, 0);
        }
        await enteredPayloadState(s, 1, false, 0, 0);
        await enteredDraftState(s, false);
        if (kind === "raw-revoke" || kind === "app-revoke") {
          const [state] =
            await owner`select allowed,revision from public.temple_ceremony_consents where membership_id=${s.membershipId}`;
          assert.equal(state.allowed, false);
          assert.equal(Number(state.revision), 2);
          assert.equal(
            (
              await owner`select 1 from public.temple_memberships where id=${s.membershipId}`
            ).length,
            1,
          );
        } else {
          assert.equal(
            (
              await owner`select 1 from public.temple_memberships where id=${s.membershipId}`
            ).length,
            0,
          );
          assert.equal(
            (
              await owner`select 1 from public.temple_participant_settings where membership_id=${s.membershipId}`
            ).length,
            0,
          );
          const [state] =
            await owner`select p.left_at::text,a.ends_at::text from public.temple_membership_periods p join public.temple_officer_appointments a on a.membership_id=p.membership_id where a.id=${s.appointmentId}`;
          assert(state.left_at);
          assert.equal(state.ends_at, state.left_at);
        }
      }
    c.gates.push({
      name: "actual-ceremony-entered-redaction-versus-member-retirement",
    });

    c.stage("ceremony-entered-redaction-versus-actor-departure");
    for (const kind of ["raw", "leave"] as const)
      for (const redactionFirst of [true, false]) {
        c.stage(
          `ceremony-entered-actor-${kind}-${redactionFirst ? "redaction-first" : "departure-first"}`,
        );
        const s = await enteredSubject();
        await owner`update public.temple_memberships set admin=true where id=${s.membershipId}`;
        check(await service(first, s.adminId).publish(s.publish));
        const target = {
          ...s,
          holderId: s.adminId,
          membershipId: s.adminMembershipId,
        };
        const depart = (db: OfficerSqlDatabase) =>
          appDeparture(second, db, target, "leave");
        const raw = (tx: postgres.TransactionSql) =>
          tx`delete from public.temple_memberships where id=${s.adminMembershipId}`;
        if (redactionFirst) {
          const held = await paused(first, (db) =>
            createSqlCeremonyService(
              db,
              async () => s.adminId,
            ).redactEnteredParticipant(erasure(s)),
          );
          const leaving =
            kind === "raw" ? second.begin(raw) : depart(database(second));
          leaving.catch(() => {});
          await c.waiting(secondPid, firstPid, performance.now() + 2500);
          held.release();
          check(await held.result);
          const left = await leaving;
          if (kind !== "raw") check(left as { ok: boolean });
          await enteredPayloadState(s, 1, false, 0);
          await enteredDraftState(s, false);
        } else {
          const held =
            kind === "raw"
              ? await rawHeld(second, raw)
              : await paused(second, depart);
          const erasing = service(first, s.adminId).redactEnteredParticipant(
            erasure(s),
          );
          erasing.catch(() => {});
          await c.waiting(firstPid, secondPid, performance.now() + 2500);
          held.release();
          const left = await held.result;
          if (kind !== "raw") check(left as { ok: boolean });
          assert.deepEqual(await erasing, { ok: false, code: "NOT_FOUND" });
          await enteredPayloadState(s, 1, true, 2);
          await enteredDraftState(s, true);
          check(
            await service(first, s.holderId).redactEnteredParticipant({
              ...erasure(s),
              expectedActorId: s.holderId,
            }),
          );
          await enteredPayloadState(s, 1, false, 0);
          await enteredDraftState(s, false);
        }
        assert.equal(
          (
            await owner`select 1 from public.temple_memberships where id=${s.adminMembershipId}`
          ).length,
          0,
        );
        const [period] =
          await owner`select left_at from public.temple_membership_periods where membership_id=${s.adminMembershipId}`;
        assert(period.left_at);
      }
    c.gates.push({
      name: "actual-ceremony-entered-redaction-versus-actor-departure",
    });

    c.stage("ceremony-entered-redaction-versus-withdraw-and-purge");
    for (const kind of ["withdraw", "purge"] as const)
      for (const redactionFirst of [true, false]) {
        c.stage(
          `ceremony-entered-${kind}-${redactionFirst ? "redaction-first" : "other-first"}`,
        );
        const s = await enteredSubject();
        const published = await service(first, s.adminId).publish(s.publish);
        check(published);
        const withdraw = (db: OfficerSqlDatabase) =>
          createSqlCeremonyService(db, async () => s.adminId).withdraw({
            version: 1,
            expectedActorId: s.adminId,
            pin: published.pin,
            payloadSha256: published.payloadSha256,
          });
        const purge = (db: OfficerSqlDatabase) =>
          purgeRitual({
            db,
            ritualId: s.ritualId,
            now: () => new Date(),
            storage: {
              bucket: "synthetic-empty",
              deleteObject: async () => {},
              listPrefix: async () => [],
            },
            log: () => {},
          });
        if (kind === "purge")
          await owner`update public.rituals set deleted_at=clock_timestamp(),deleted_by_id=${s.adminId},purge_after=clock_timestamp() where id=${s.ritualId}`;
        const otherPid = kind === "purge" ? ownerPid : secondPid;
        if (redactionFirst) {
          const held = await paused(first, (db) =>
            createSqlCeremonyService(
              db,
              async () => s.adminId,
            ).redactEnteredParticipant(erasure(s)),
          );
          const changing =
            kind === "purge"
              ? purge(database(owner))
              : withdraw(database(second));
          changing.catch(() => {});
          await c.waiting(otherPid, firstPid, performance.now() + 2500);
          held.release();
          check(await held.result);
          const changed = await changing;
          if (kind === "purge")
            assert.equal((changed as { kind: string }).kind, "purged");
          else check(changed as { ok: boolean });
        } else {
          const held =
            kind === "purge"
              ? await paused(owner, purge, 3)
              : await paused(second, withdraw);
          const erasing = service(first, s.adminId).redactEnteredParticipant(
            erasure(s),
          );
          erasing.catch(() => {});
          await c.waiting(firstPid, otherPid, performance.now() + 2500);
          held.release();
          const changed = await held.result;
          if (kind === "purge")
            assert.equal((changed as { kind: string }).kind, "purged");
          else check(changed as { ok: boolean });
          const erased = await erasing;
          if (kind === "purge")
            assert.deepEqual(erased, { ok: false, code: "NOT_FOUND" });
          else check(erased);
        }
        if (kind === "purge") {
          assert.equal(
            (
              await owner`select 1 from public.temple_ceremonies where id=${s.ceremonyId}`
            ).length,
            0,
          );
          assert.equal(
            (
              await owner`select 1 from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId}`
            ).length,
            0,
          );
          assert.equal(
            (
              await owner`select 1 from public.temple_ceremony_entered_lineage where ceremony_id=${s.ceremonyId}`
            ).length,
            0,
          );
        } else {
          await enteredPayloadState(s, 1, false, 0);
          await enteredDraftState(s, false);
        }
      }
    c.gates.push({
      name: "actual-ceremony-entered-redaction-versus-withdraw-and-purge",
    });

    c.stage("ceremony-entered-timeout-rollback-and-confirmed-retry");
    const rollbackEntry = await enteredSubject();
    check(
      await service(first, rollbackEntry.adminId).publish(
        rollbackEntry.publish,
      ),
    );
    check(
      await service(first, rollbackEntry.adminId).publish({
        ...rollbackEntry.publish,
        expectedHeadVersion: 4,
        operationId: id(),
      }),
    );
    const sourceOne = await enteredPayloadState(rollbackEntry, 1, true, 2),
      sourceTwo = await enteredPayloadState(rollbackEntry, 2, true, 2);
    const heldEntry = await rawHeld(
      third,
      (tx) =>
        tx`select revision from public.temple_ceremony_payloads where ceremony_id=${rollbackEntry.ceremonyId} and revision=2 for update`,
    );
    const erasingEntry = service(
      first,
      rollbackEntry.adminId,
    ).redactEnteredParticipant(erasure(rollbackEntry));
    erasingEntry.catch(() => {});
    await c.waiting(firstPid, thirdPid, performance.now() + 2500);
    assert.deepEqual(await erasingEntry, { ok: false, code: "UNAVAILABLE" });
    heldEntry.release();
    await heldEntry.result;
    assert.equal(await enteredDraftState(rollbackEntry, true), 5);
    assert.equal(
      await enteredPayloadState(rollbackEntry, 1, true, 2),
      sourceOne,
    );
    assert.equal(
      await enteredPayloadState(rollbackEntry, 2, true, 2),
      sourceTwo,
    );
    const recoveredEntry = await service(
      first,
      rollbackEntry.adminId,
    ).redactEnteredParticipant(erasure(rollbackEntry));
    check(recoveredEntry);
    assert.equal(recoveredEntry.draftChanged, true);
    assert.equal(recoveredEntry.retiredRevisions, 2);
    await enteredPayloadState(rollbackEntry, 1, false, 0);
    await enteredPayloadState(rollbackEntry, 2, false, 0);
    const confirmedEntry = await service(
      first,
      rollbackEntry.adminId,
    ).redactEnteredParticipant(erasure(rollbackEntry));
    check(confirmedEntry);
    assert.equal(confirmedEntry.draftChanged, false);
    assert.equal(confirmedEntry.retiredRevisions, 0);
    c.gates.push({
      name: "actual-ceremony-entered-timeout-rollback-and-confirmed-retry",
    });

    c.stage("ceremony-entered-direct-database-checks");
    const checksSubject = await subject(false);
    const databaseChecks = await exerciseCeremonyEnteredChecks(
      async (text, params = []) => Array.from(await owner.unsafe(text, params)),
      checksSubject.ceremonyId,
      Array.from({ length: 65 }, () => id()),
    );
    assert.deepEqual(databaseChecks, {
      refusals: 8,
      acceptedBoundaryStates: 4,
      overlappingConstraintRestored: true,
    });
    c.gates.push({ name: "actual-ceremony-entered-direct-database-checks" });
    const boundedCreateBytes: number[] = [];
    c.stage("ceremony-generated-role-keys-and-large-identifiers");
    const roleKeyCatalog = await owner`
      select c.relname,a.attgenerated,a.attnotnull,pg_get_expr(d.adbin,d.adrelid) as expression,p.conname,
        array(select x.attname::text from unnest(p.conkey) with ordinality as k(attnum,n)
          join pg_attribute x on x.attrelid=c.oid and x.attnum=k.attnum order by k.n) as key_columns,
        pg_get_constraintdef(r.oid) as role_check,co.collisdeterministic as deterministic
      from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
      join pg_attribute a on a.attrelid=c.oid and a.attname='role_key'
      join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
      join pg_constraint p on p.conrelid=c.oid and p.contype='p'
      join pg_constraint r on r.conrelid=c.oid and r.conname=c.relname||'_role'
      join pg_collation co on co.oid=a.attcollation
      where ns.nspname='public' and c.relname in ('temple_ceremony_lineage','temple_ceremony_entered_lineage') order by c.relname`;
    assert.equal(roleKeyCatalog.length, 2);
    for (const row of roleKeyCatalog) {
      assert.equal(row.attgenerated, "s");
      assert.equal(row.attnotnull, true);
      assert.equal(row.deterministic, true);
      assert.deepEqual(row.key_columns, [
        "ceremony_id",
        "revision",
        "role_key",
      ]);
      assert.equal(row.conname, row.relname + "_role_key_pk");
      assert(row.conname.length < 64);
      assert(row.expression.includes("^[A-Za-z][A-Za-z0-9]*$"));
      assert(row.role_check.includes("^[A-Za-z][A-Za-z0-9]*$"));
    }
    const immutable =
      await owner`select proname,provolatile from pg_proc where pronamespace='pg_catalog'::regnamespace and proname in ('byteain','textout','sha256','encode','textregexeq')`;
    assert.equal(new Set(immutable.map((r) => r.proname)).size, 5);
    assert(immutable.every((r) => r.provolatile === "i"));
    let randomRole = "r",
      state = 37129;
    const alphabet =
      "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    for (let i = 0; i < 16384; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      randomRole += alphabet[(state >>> 16) % alphabet.length];
    }
    for (const role of [
      "r" + "x".repeat((4 * 1024 * 1024 - 4096) / 2),
      randomRole,
    ])
      for (const kind of ["member", "entered"] as const) {
        const s =
          kind === "member"
            ? await subject(true, role)
            : await enteredSubject(false, role);
        const pub = await service(first, s.adminId).publish(s.publish);
        check(pub);
        const createReplay = await service(first, s.adminId).create(s.create);
        check(createReplay);
        assert.equal(createReplay.replayed, true);
        const createMetadata = ceremonyCreatedMetadata(createReplay),
          metadataBytes = Buffer.byteLength(JSON.stringify(createMetadata));
        assert(metadataBytes < 1024);
        boundedCreateBytes.push(metadataBytes);
        const privacy = await service(first, s.adminId).privacy({
          version: 1,
          expectedActorId: s.adminId,
          ceremonyId: s.ceremonyId,
          afterRevision: 0,
        });
        check(privacy);
        assert(Buffer.byteLength(JSON.stringify(privacy)) < 16384);
        if (kind === "entered")
          assert(
            privacy.snapshot.enteredDraftEntries.some((entry) =>
              entry.roles.some(
                (r) =>
                  r.rolePreview === role.slice(0, 128) &&
                  r.roleTruncated === role.length > 128,
              ),
            ),
          );
        const currentDraft = await service(first, s.adminId).draft({
          version: 1,
          expectedActorId: s.adminId,
          ceremonyId: s.ceremonyId,
        });
        check(currentDraft);
        assert.equal(currentDraft.current.kind, "ready");
        if (currentDraft.current.kind === "ready")
          assert(
            currentDraft.current.roles.some((entry) => entry.role === role),
          );
        assert(
          currentDraft.snapshot.draft.bindings.some(
            (entry) => entry.role === role,
          ),
        );
        assert(
          Buffer.byteLength(JSON.stringify(currentDraft)) <
            13 * 1024 * 1024 + 64 * 4096,
        );
        const read = await service(first, s.adminId).read({
          version: 1,
          expectedActorId: s.adminId,
          pin: pub.pin,
        });
        check(read);
        assert(
          read.source &&
            JSON.parse(read.source).roles.some(
              (r: { role: string }) => r.role === role,
            ),
        );
        const rows =
          kind === "member"
            ? await first`select role,role_key from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId} and role=${role}`
            : await first`select role,role_key from public.temple_ceremony_entered_lineage where ceremony_id=${s.ceremonyId} and role=${role}`;
        assert.equal(rows.length, 1);
        assert.equal(rows[0].role, role);
        assert.equal(rows[0].role_key, sha(role));
        if (kind === "member")
          check(
            await consent(first, s.adminId).set({
              version: 1,
              expectedActorId: s.adminId,
              templeId: s.templeId,
              membershipId: s.adminMembershipId,
              expectedRevision: 1,
              allowed: false,
              noticeVersion: null,
            }),
          );
        else {
          assert("entryId" in s && typeof s.entryId === "string");
          check(
            await service(first, s.adminId).redactEnteredParticipant(
              erasure({ ...s, entryId: s.entryId }),
            ),
          );
        }
        await live(s, false);
        assert.equal(
          (
            await first`select role from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId}`
          ).length,
          0,
        );
        assert.equal(
          (
            await first`select role from public.temple_ceremony_entered_lineage where ceremony_id=${s.ceremonyId}`
          ).length,
          0,
        );
      }
    for (const kind of ["member", "entered"] as const)
      for (const input of [
        "a\\",
        String.raw`\x41`,
        String.raw`a\\b`,
        "1a",
        "a-b",
        "aé",
        "a\n",
        "",
        null,
        "candidate",
        "supplied-key",
        "cross-source",
        "cross-source-long",
      ] as const) {
        const crossSource =
          input === "cross-source" || input === "cross-source-long";
        const officerRole =
          input === "cross-source-long" ? randomRole : "stolistes";
        const s =
          kind === "member"
            ? await subject(true, officerRole)
            : await enteredSubject(false, officerRole);
        const targetKind = crossSource
          ? kind === "member"
            ? "entered"
            : "member"
          : kind;
        const targetRole =
          input === "cross-source-long"
            ? officerRole
            : crossSource
              ? "candidate"
              : input;
        let fact: { code?: string; constraint?: string; column?: string } = {};
        const injected: OfficerSqlDatabase = {
          transaction: (work, config) =>
            database(first).transaction(async (tx) => {
              const result = await work(tx);
              try {
                if (input === "supplied-key") {
                  if (kind === "entered")
                    await tx.execute(
                      sql`insert into public.temple_ceremony_entered_lineage(ceremony_id,revision,role,entry_id,role_key) values(${s.ceremonyId}::uuid,1,'other',${id()}::uuid,'fake')`,
                    );
                  else
                    await tx.execute(
                      sql`insert into public.temple_ceremony_lineage(ceremony_id,revision,role,membership_id,settings_revision,role_key) values(${s.ceremonyId}::uuid,1,'other',${s.membershipId}::uuid,1,'fake')`,
                    );
                } else if (targetKind === "entered")
                  await tx.execute(
                    sql`insert into public.temple_ceremony_entered_lineage(ceremony_id,revision,role,entry_id) values(${s.ceremonyId}::uuid,1,${targetRole},${id()}::uuid)`,
                  );
                else
                  await tx.execute(
                    sql`insert into public.temple_ceremony_lineage(ceremony_id,revision,role,membership_id,settings_revision) values(${s.ceremonyId}::uuid,1,${targetRole},${s.membershipId}::uuid,1)`,
                  );
              } catch (error) {
                let cause: unknown = error;
                for (
                  let i = 0;
                  i < 5 && cause && typeof cause === "object";
                  i++
                ) {
                  const row = cause as {
                    code?: string;
                    constraint_name?: string;
                    column_name?: string;
                    cause?: unknown;
                  };
                  if (row.code) {
                    fact = {
                      code: row.code,
                      constraint: row.constraint_name,
                      column: row.column_name,
                    };
                    break;
                  }
                  cause = row.cause;
                }
                throw error;
              }
              return result;
            }, config),
        };
        assert.deepEqual(
          await createSqlCeremonyService(
            injected,
            async () => s.adminId,
          ).publish(s.publish),
          { ok: false, code: "UNAVAILABLE" },
        );
        const expected =
          input === null
            ? "23502"
            : input === "candidate"
              ? "23505"
              : input === "supplied-key"
                ? "428C9"
                : crossSource
                  ? "MH001"
                  : "23514";
        assert.equal(
          fact.code,
          expected,
          JSON.stringify({ kind, input, fact }),
        );
        if (expected === "23514")
          assert.equal(
            fact.constraint,
            kind === "entered"
              ? "temple_ceremony_entered_lineage_role"
              : "temple_ceremony_lineage_role",
          );
        if (expected === "23502") assert.equal(fact.column, "role");
        const [head] =
          await owner`select head_version,latest_revision from public.temple_ceremonies where id=${s.ceremonyId}`;
        assert.equal(head.head_version, s.publish.expectedHeadVersion);
        assert.equal(head.latest_revision, 0);
        assert.equal(
          (
            await owner`select 1 from public.temple_ceremony_revisions where ceremony_id=${s.ceremonyId}`
          ).length,
          0,
        );
        assert.equal(
          (
            await owner`select 1 from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId}`
          ).length,
          0,
        );
        assert.equal(
          (
            await owner`select 1 from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId}`
          ).length,
          0,
        );
        assert.equal(
          (
            await owner`select 1 from public.temple_ceremony_entered_lineage where ceremony_id=${s.ceremonyId}`
          ).length,
          0,
        );
      }
    c.gates.push({
      name: "actual-ceremony-generated-role-keys-and-large-identifiers",
    });

    async function labelledSubject() {
      const s = await enteredSubject(true);
      const saved = {
        ...s.save,
        expectedHeadVersion: 3,
        label: "Synthetic label",
      };
      check(await service(first, s.adminId).saveDraft(saved));
      const publish = { ...s.publish, expectedHeadVersion: 4 };
      check(await service(first, s.adminId).publish(publish));
      await enteredPayloadState(s, 1, true, 1, 1);
      return {
        ...s,
        saved,
        publish: { ...publish, expectedHeadVersion: 5, operationId: id() },
      };
    }
    let privacyReaderOrders = 0;
    c.stage("ceremony-admin-privacy-reader-and-writer-ordering");
    for (const kind of ["clear", "redact"] as const)
      for (const readerFirst of [true, false]) {
        const s = await labelledSubject();
        type PrivacyView = Awaited<
          ReturnType<ReturnType<typeof createSqlCeremonyService>["privacy"]>
        >;
        const observations: PrivacyView[] = [];
        const read = async (db: OfficerSqlDatabase) => {
          const result = await createSqlCeremonyService(
            db,
            async () => s.adminId,
          ).privacy({
            version: 1,
            expectedActorId: s.adminId,
            ceremonyId: s.ceremonyId,
            afterRevision: 0,
          });
          check(result);
          observations.push(result);
          return result;
        };
        const write = async (
          db: OfficerSqlDatabase,
        ): Promise<{ ok: boolean }> => {
          const api = createSqlCeremonyService(db, async () => s.adminId);
          const result =
            kind === "clear"
              ? await api.clearLabel({
                  version: 1,
                  expectedActorId: s.adminId,
                  ceremonyId: s.ceremonyId,
                })
              : await api.redactEnteredParticipant(erasure(s));
          check(result);
          assert.equal(result.headVersion, 6);
          if (kind === "clear") assert("cleared" in result && result.cleared);
          else
            assert(
              "draftChanged" in result &&
                result.draftChanged &&
                "retiredRevisions" in result &&
                result.retiredRevisions === 1,
            );
          return result;
        };
        const held = await paused<{ ok: boolean }>(first, (db) =>
          readerFirst ? read(db) : write(db),
        );
        const pending = readerFirst
          ? write(database(second))
          : read(database(second));
        pending.catch(() => {});
        await c.waiting(
          secondPid,
          firstPid,
          performance.now() + 2500,
          "transactionid",
        );
        held.release();
        check(await held.result);
        check(await pending);
        assert.equal(observations.length, 1);
        const view = observations[0];
        check(view);
        assert.equal(view.snapshot.headVersion, readerFirst ? 5 : 6);
        assert.equal(
          view.snapshot.label,
          !readerFirst && kind === "clear" ? null : "Synthetic label",
        );
        assert.equal(
          view.snapshot.enteredDraftEntries.length,
          !readerFirst && kind === "redact" ? 0 : 1,
        );
        assert.equal(
          view.revisions[0].withdrawn,
          !readerFirst && kind === "redact",
        );
        assert(!JSON.stringify(view).includes("Soror Occasion"));
        await enteredPayloadState(
          s,
          1,
          kind === "clear",
          kind === "clear" ? 1 : 0,
          kind === "clear" ? 1 : 0,
        );
        const final = await service(first, s.adminId).privacy({
          version: 1,
          expectedActorId: s.adminId,
          ceremonyId: s.ceremonyId,
          afterRevision: 0,
        });
        check(final);
        assert.equal(final.snapshot.headVersion, 6);
        assert.equal(
          final.snapshot.enteredDraftEntries.length,
          kind === "redact" ? 0 : 1,
        );
        privacyReaderOrders++;
      }
    const unsupportedPrivacy = await labelledSubject();
    const titles = await readSelectedTempleRitualTitles(
      database(first),
      async () => unsupportedPrivacy.adminId,
      {
        version: 1,
        expectedActorId: unsupportedPrivacy.adminId,
        templeId: unsupportedPrivacy.templeId,
        ritualIds: [unsupportedPrivacy.ritualId],
      },
    );
    assert.deepEqual(
      titles.rituals.map((r) => r.id),
      [unsupportedPrivacy.ritualId],
    );
    await owner`update public.temple_ceremonies set bindings=(select jsonb_agg(case when b.item->>'kind'='entered' then b.item else b.item||'{"kind":"future"}'::jsonb end order by b.ordinal) from jsonb_array_elements(bindings) with ordinality as b(item,ordinal)),head_version=head_version+1 where id=${unsupportedPrivacy.ceremonyId}`;
    const unknownView = await service(
      first,
      unsupportedPrivacy.adminId,
    ).privacy({
      version: 1,
      expectedActorId: unsupportedPrivacy.adminId,
      ceremonyId: unsupportedPrivacy.ceremonyId,
      afterRevision: 0,
    });
    check(unknownView);
    assert(unknownView.snapshot.unmanagedDraftChoices);
    assert.equal(
      unknownView.snapshot.enteredDraftEntries[0].entryId,
      unsupportedPrivacy.entryId,
    );
    assert.deepEqual(
      await service(first, unsupportedPrivacy.adminId).head({
        version: 1,
        expectedActorId: unsupportedPrivacy.adminId,
        ceremonyId: unsupportedPrivacy.ceremonyId,
        afterRevision: 0,
      }),
      { ok: false, code: "INVALID_CONTENT" },
    );
    const unknownClear = await service(
      first,
      unsupportedPrivacy.adminId,
    ).clearLabel({
      version: 1,
      expectedActorId: unsupportedPrivacy.adminId,
      ceremonyId: unsupportedPrivacy.ceremonyId,
    });
    check(unknownClear);
    assert(unknownClear.cleared);
    const unknownErase = await service(
      first,
      unsupportedPrivacy.adminId,
    ).redactEnteredParticipant(erasure(unsupportedPrivacy));
    check(unknownErase);
    assert.equal(unknownErase.retiredRevisions, 1);
    await enteredPayloadState(unsupportedPrivacy, 1, false, 0, 0);
    c.gates.push({
      name: "actual-ceremony-admin-privacy-reader-and-writer-ordering",
    });
    c.stage("ceremony-admin-label-clear-writer-races");
    for (const kind of ["save", "publish", "redact", "purge"] as const)
      for (const clearFirst of [true, false]) {
        c.stage(
          `ceremony-admin-${kind}-${clearFirst ? "clear-first" : "writer-first"}`,
        );
        const s = await labelledSubject();
        const otherClient = kind === "purge" ? owner : second,
          otherPid = kind === "purge" ? ownerPid : secondPid;
        const change = async (
          db: OfficerSqlDatabase,
        ): Promise<{ ok: boolean }> => {
          if (kind === "purge") {
            const result = await purgeRitual({
              db,
              ritualId: s.ritualId,
              now: () => new Date(),
              storage: {
                bucket: "synthetic-empty",
                deleteObject: async () => {},
                listPrefix: async () => [],
              },
              log: () => {},
            });
            assert.equal(result.kind, "purged");
            return { ok: true };
          }
          const api = createSqlCeremonyService(db, async () => s.adminId);
          if (kind === "save")
            return api.saveDraft({
              ...s.saved,
              expectedHeadVersion: 5,
              label: "Synthetic updated label",
            });
          if (kind === "publish") return api.publish(s.publish);
          return api.redactEnteredParticipant(erasure(s));
        };
        if (kind === "purge")
          await owner`update public.rituals set deleted_at=clock_timestamp(),deleted_by_id=${s.adminId},purge_after=clock_timestamp() where id=${s.ritualId}`;
        if (clearFirst) {
          const held = await paused(first, (db) =>
            createSqlCeremonyService(db, async () => s.adminId).clearLabel({
              version: 1,
              expectedActorId: s.adminId,
              ceremonyId: s.ceremonyId,
            }),
          );
          const writing = change(database(otherClient));
          await c.waiting(
            otherPid,
            firstPid,
            performance.now() + 15000,
            "transactionid",
          );
          held.release();
          check(await held.result);
          const result = await writing;
          if (kind === "save" || kind === "publish")
            assert.deepEqual(result, { ok: false, code: "REVISION_CHANGED" });
          else check(result);
        } else {
          const held = await paused(
            otherClient,
            change,
            kind === "purge" ? 3 : 1,
          );
          const clearing = service(first, s.adminId).clearLabel({
            version: 1,
            expectedActorId: s.adminId,
            ceremonyId: s.ceremonyId,
          });
          await c.waiting(
            firstPid,
            otherPid,
            performance.now() + 15000,
            "transactionid",
          );
          held.release();
          check(await held.result);
          const result = await clearing;
          if (kind === "purge")
            assert.deepEqual(result, { ok: false, code: "NOT_FOUND" });
          else check(result);
        }
        if (kind === "purge") {
          for (const rows of [
            await owner`select 1 from public.temple_ceremonies where id=${s.ceremonyId}`,
            await owner`select 1 from public.temple_ceremony_payloads where ceremony_id=${s.ceremonyId}`,
            await owner`select 1 from public.temple_ceremony_lineage where ceremony_id=${s.ceremonyId}`,
            await owner`select 1 from public.temple_ceremony_entered_lineage where ceremony_id=${s.ceremonyId}`,
          ])
            assert.equal(rows.length, 0);
        } else {
          const [head] =
            await owner`select head_version,label from public.temple_ceremonies where id=${s.ceremonyId}`;
          assert.equal(head.label, null);
          assert.equal(
            head.head_version,
            clearFirst && (kind === "save" || kind === "publish") ? 6 : 7,
          );
          if (kind === "redact") await enteredPayloadState(s, 1, false, 0, 0);
          else {
            const source = await enteredPayloadState(s, 1, true, 1, 1);
            assert(source !== null);
            assert(!source.includes("Synthetic label"));
            if (kind === "publish" && !clearFirst)
              await enteredPayloadState(s, 2, true, 1, 1);
          }
        }
      }
    c.gates.push({ name: "actual-ceremony-admin-label-clear-writer-races" });

    c.stage("ceremony-admin-list-lock-prefix-and-fresh-snapshot");
    for (const kind of ["clear", "redact", "publish", "save"] as const) {
      const s = await labelledSubject();
      const held = await paused(first, async (db): Promise<{ ok: boolean }> => {
        const api = createSqlCeremonyService(db, async () => s.adminId);
        if (kind === "clear")
          return api.clearLabel({
            version: 1,
            expectedActorId: s.adminId,
            ceremonyId: s.ceremonyId,
          });
        if (kind === "redact") return api.redactEnteredParticipant(erasure(s));
        if (kind === "publish") return api.publish(s.publish);
        return api.saveDraft({
          ...s.saved,
          expectedHeadVersion: 5,
          label: "Synthetic updated label",
        });
      });
      const reading = service(second, s.adminId).list({
        version: 1,
        expectedActorId: s.adminId,
        templeId: s.templeId,
        before: null,
      });
      if (kind === "save") {
        await c.waiting(
          secondPid,
          firstPid,
          performance.now() + 15000,
          "transactionid",
        );
        held.release();
        check(await held.result);
      }
      const listed = await reading;
      check(listed);
      assert.equal(listed.ceremonies.length, 1);
      assert.equal(listed.ceremonies[0].ceremonyId, s.ceremonyId);
      assert.equal(listed.ceremonies[0].headVersion, kind === "save" ? 6 : 5);
      assert.equal(
        listed.ceremonies[0].label,
        kind === "save" ? "Synthetic updated label" : "Synthetic label",
      );
      assert.equal(listed.ceremonies[0].retainedCopies, true);
      if (kind !== "save") {
        held.release();
        check(await held.result);
      }
    }
    c.gates.push({
      name: "actual-ceremony-admin-list-lock-prefix-and-fresh-snapshot",
    });

    c.stage("ceremony-admin-label-checks-and-sixty-five-privacy-actions");
    const privacyHeads: number[] = [];
    for (const labelFirst of [true, false]) {
      const s = await subject(false);
      const roles = Array.from({ length: 64 }, (_, i) => `role${i}`),
        entries = roles.map(() => id());
      const fallback = createEnglishParticipantSettings({
        title: "Frater",
        preset: "he",
      });
      const content = JSON.stringify({
        version: 2,
        locale: "en",
        participantFallbacks: Object.fromEntries(
          roles.map((role) => [role, fallback]),
        ),
        children: roles.map((role, i) => ({
          type: "person",
          role,
          form: "title",
          referenceId: `AdminRef${String(i).padStart(8, "0")}`,
        })),
      });
      await owner`update public.ritual_compiled_artifacts set content_json=${content},content_sha256=${sha(content)} where id=${s.artifactId}`;
      check(
        await service(first, s.adminId).saveDraft({
          version: 1,
          expectedActorId: s.adminId,
          ceremonyId: s.ceremonyId,
          expectedHeadVersion: 2,
          expectedContentSha256: sha(content),
          performanceInstantMs: 0,
          timeZone: "UTC",
          label: "Synthetic boundary",
          bindings: roles.map((role, i) => ({
            role,
            kind: "entered",
            entryId: entries[i],
          })),
          enteredForms: Object.fromEntries(
            entries.map((entry) => [
              entry,
              { title: "Soror Occasion", pronouns: null },
            ]),
          ),
        }),
      );
      if (labelFirst) {
        for (const value of [
          "",
          "x".repeat(121),
          "\u0001",
          "\u001F",
          "\u007F",
          "\u0085",
          "\u009F",
          "\u2028",
          "\u2029",
          "\u202A",
          "\u202E",
          "\u2066",
          "\u2069",
          "a\nb",
          "a\rb",
          "a\tb",
        ]) {
          let observed: { code: string; constraint?: string } | undefined;
          try {
            await owner`update public.temple_ceremonies set label=${value},head_version=head_version+1 where id=${s.ceremonyId}`;
          } catch (error) {
            const row = error as { code: string; constraint_name?: string };
            observed = { code: row.code, constraint: row.constraint_name };
          }
          assert.deepEqual(observed, {
            code: "23514",
            constraint: "temple_ceremonies_label",
          });
        }
      }
      await owner`alter table public.temple_ceremonies disable trigger temple_ceremony_head_guard`;
      try {
        await owner`update public.temple_ceremonies set head_version=${2147483647 - 65} where id=${s.ceremonyId}`;
      } finally {
        await owner`alter table public.temple_ceremonies enable trigger temple_ceremony_head_guard`;
      }
      const clear = () =>
        service(first, s.adminId).clearLabel({
          version: 1,
          expectedActorId: s.adminId,
          ceremonyId: s.ceremonyId,
        });
      if (labelFirst) check(await clear());
      for (const entryId of entries)
        check(
          await service(first, s.adminId).redactEnteredParticipant({
            version: 1,
            expectedActorId: s.adminId,
            ceremonyId: s.ceremonyId,
            entryId,
          }),
        );
      if (!labelFirst) check(await clear());
      const full = await service(first, s.adminId).draft({
        version: 1,
        expectedActorId: s.adminId,
        ceremonyId: s.ceremonyId,
      });
      check(full);
      assert.equal(full.snapshot.headVersion, 2147483647);
      privacyHeads.push(full.snapshot.headVersion);
      assert.equal(full.snapshot.label, null);
      assert.deepEqual(full.enteredForms, {});
      assert(
        full.snapshot.draft.bindings.every(
          (binding) => binding.kind === "fallback",
        ),
      );
      assert.deepEqual(await clear(), {
        ok: true,
        ceremonyId: s.ceremonyId,
        headVersion: 2147483647,
        cleared: false,
      });
    }
    c.gates.push({
      name: "actual-ceremony-admin-label-checks-and-sixty-five-privacy-actions",
    });

    c.stage("ceremony-admin-artifact-lock-without-head-and-rollback");
    const blockedDraft = await enteredSubject();
    check(
      await service(first, blockedDraft.adminId).saveDraft({
        ...blockedDraft.save,
        expectedHeadVersion: 3,
        label: "Synthetic blocked draft",
      }),
    );
    const artifactLock = await rawHeld(owner, async (tx) => {
      await tx`lock table public.ritual_compiled_artifacts in access exclusive mode`;
    });
    const draftQueries: string[] = [];
    const draftDb = drizzle(first, {
      schema,
      logger: { logQuery: (query) => draftQueries.push(query) },
    });
    let artifactFault: string | undefined,
      draftSettled = false;
    const observedDb: OfficerSqlDatabase = {
      transaction: async (work, config) => {
        try {
          return await draftDb.transaction(work, config);
        } catch (error) {
          artifactFault = code(error);
          throw error;
        }
      },
    };
    const loading = createSqlCeremonyService(
      observedDb,
      async () => blockedDraft.adminId,
    ).draft({
      version: 1,
      expectedActorId: blockedDraft.adminId,
      ceremonyId: blockedDraft.ceremonyId,
    });
    loading.then(() => {
      draftSettled = true;
    });
    await c.waiting(firstPid, ownerPid, performance.now() + 15000, "relation");
    assert(
      !draftQueries.some(
        (q) => /^select\b/is.test(q) && q.includes('"entered_forms"'),
      ),
    );
    check(
      await service(second, blockedDraft.adminId).clearLabel({
        version: 1,
        expectedActorId: blockedDraft.adminId,
        ceremonyId: blockedDraft.ceremonyId,
      }),
    );
    assert.equal(draftSettled, false);
    await c.waiting(firstPid, ownerPid, performance.now() + 1500, "relation");
    assert.deepEqual(await loading, { ok: false, code: "UNAVAILABLE" });
    assert.equal(artifactFault, "55P03");
    artifactLock.release();
    await artifactLock.result;
    const retryDraft = await service(first, blockedDraft.adminId).draft({
      version: 1,
      expectedActorId: blockedDraft.adminId,
      ceremonyId: blockedDraft.ceremonyId,
    });
    check(retryDraft);
    assert.equal(retryDraft.current.kind, "ready");
    assert.equal(retryDraft.snapshot.label, null);
    assert.equal(Object.keys(retryDraft.enteredForms).length, 1);
    c.gates.push({
      name: "actual-ceremony-admin-artifact-lock-without-head-and-rollback",
    });

    c.stage("ceremony-lock-timeout-rollback-and-identical-retry");
    const timeout = await subject();
    const blocked = await rawHeld(
      third,
      (tx) =>
        tx`select temple_id from public.temple_officer_histories where temple_id=${timeout.templeId} for update`,
    );
    const deadline2 = performance.now() + 2500,
      publishing = service(first, timeout.adminId).publish(timeout.publish);
    publishing.catch(() => {});
    await c.waiting(firstPid, thirdPid, deadline2);
    assert.deepEqual(await publishing, { ok: false, code: "UNAVAILABLE" });
    blocked.release();
    await blocked.result;
    assert.equal(
      (
        await owner`select 1 from public.temple_ceremony_revisions where ceremony_id=${timeout.ceremonyId}`
      ).length,
      0,
    );
    check(await service(first, timeout.adminId).publish(timeout.publish));
    await live(timeout, true);
    c.gates.push({
      name: "actual-ceremony-lock-timeout-rollback-and-identical-retry",
    });
    return {
      triggerInventory,
      owners,
      runtime: cap,
      roleKeyCatalog,
      databaseChecks,
      admin: {
        artifactFault,
        privacyHeads,
        privacyReaderOrders,
        boundedCreateBytes,
      },
    };
  } finally {
    for (const release of releases) release();
  }
}
function consentFactory(db: OfficerSqlDatabase, actor: string) {
  return createSqlCeremonyConsentService(db, async () => actor);
}

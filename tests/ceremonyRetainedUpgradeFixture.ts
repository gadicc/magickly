import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readRitualParticipantBindingSchema } from "../src/doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../src/doc/ritualParticipants";
import type {
  CreateCeremony,
  PublishCeremony,
} from "../src/temples/ceremonyCommands";
import {
  type CeremonyPin,
  createCeremonyPayload,
  serializeCeremonyPayload,
} from "../src/temples/ceremonyPayload";
import {
  ceremonyCreateRequestHash,
  ceremonyPublishRequestHash,
} from "../src/temples/ceremonyRequestIdentity";
import { resolveCeremonyRoles } from "../src/temples/ceremonyResolution";

/** Real-engine adapter, used only for a labelled populated-0041 migration fixture. */
export type CeremonyUpgradeQuery = (
  text: string,
  parameters?: (string | number | null)[],
) => Promise<Record<string, unknown>[]>;
const sha = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
interface RetainedUpgradePublication {
  request: PublishCeremony;
  pin: CeremonyPin;
  source: string;
  payloadSha256: string;
}
interface RetainedUpgradeSubject {
  adminId: string;
  holderId: string;
  templeId: string;
  membershipId: string;
  ceremonyId: string;
  role: string;
  create: CreateCeremony;
  publications: RetainedUpgradePublication[];
}

/** Raw historical rows exercise DDL preservation, not acceptance of an old publisher build. Caller owns the transaction. */
export async function seedRetainedCeremonyUpgrade(
  query: CeremonyUpgradeQuery,
  id: () => string,
) {
  const fixtures: RetainedUpgradeSubject[] = [];
  for (const role of ["retained" + "x".repeat(4096), "customRole"]) {
    const adminId = id(),
      holderId = id(),
      templeId = id(),
      membershipId = id(),
      adminMembershipId = id(),
      ritualId = id(),
      revisionId = id(),
      artifactId = id(),
      ceremonyId = id();
    const content = JSON.stringify({
      version: 2,
      locale: "en",
      participantFallbacks: {
        [role]: createEnglishParticipantSettings({
          title: "Frater",
          preset: "he",
        }),
      },
      children: [
        {
          type: "person",
          referenceId: "Upgrade000000001",
          role,
          form: "title",
        },
      ],
    });
    const bindingSchema = readRitualParticipantBindingSchema(content);
    assert(bindingSchema);
    const { title, ...pronouns } = createEnglishParticipantSettings({
      title: "Soror",
      preset: "she",
    });
    await query(
      "insert into public.auth_user(id,name,email) values($1,'Synthetic upgrade admin',$2),($3,'Synthetic upgrade officer',$4)",
      [
        adminId,
        `${adminId}@example.invalid`,
        holderId,
        `${holderId}@example.invalid`,
      ],
    );
    await query(
      "insert into public.temples(id,name,slug) values($1,'Synthetic upgrade temple',$2)",
      [templeId, `upgrade-${templeId}`],
    );
    await query(
      "insert into public.temple_memberships(id,user_id,temple_id,grade,admin,added_at) values($1,$2,$3,0,true,'2020-01-01T00:00:00Z'),($4,$5,$3,0,false,'2020-01-01T00:00:00Z')",
      [adminMembershipId, adminId, templeId, membershipId, holderId],
    );
    await query(
      "insert into public.temple_officer_histories(temple_id) values($1)",
      [templeId],
    );
    await query(
      "insert into public.temple_participant_settings(membership_id,locale,title,pronouns,revision) values($1,'en',$2,$3::jsonb,1)",
      [membershipId, title, JSON.stringify(pronouns)],
    );
    await query(
      "insert into public.temple_ceremony_consents(membership_id,user_id,temple_id,allowed,notice_version,revision) values($1,$2,$3,true,1,1)",
      [membershipId, holderId, templeId],
    );
    await query(
      "insert into public.rituals(id,title,creator_id,scope,temple_id,min_grade) values($1,'Synthetic upgrade ceremony',$2,'temple',$3,0)",
      [ritualId, adminId, templeId],
    );
    const source = "Synthetic migration fixture.";
    await query(
      "insert into public.ritual_revisions(id,ritual_id,author_id,source,source_sha256,source_format,source_format_version,created_at,updated_at) values($1,$2,$3,$4,$5,'synthetic','1',clock_timestamp(),clock_timestamp())",
      [revisionId, ritualId, adminId, source, sha(source)],
    );
    await query(
      "insert into public.ritual_compiled_artifacts(id,revision_id,source_sha256,compiler_version,output_format,output_format_version,transformations,compiled_at,content_json,content_sha256) values($1,$2,$3,'synthetic','json-rich-text','2','{}',clock_timestamp(),$4,$5)",
      [artifactId, revisionId, sha(source), content, sha(content)],
    );
    await query(
      "update public.rituals set current_revision_id=$1,current_compiled_artifact_id=$2 where id=$3 and deleted_at is null and purge_started_at is null",
      [revisionId, artifactId, ritualId],
    );
    const create: CreateCeremony = {
      version: 1,
      expectedActorId: adminId,
      ceremonyId,
      templeId,
      ritualId,
      expectedContentSha256: sha(content),
      performanceInstantMs: 0,
      timeZone: "UTC",
    };
    await query(
      "insert into public.temple_ceremonies(id,temple_id,ritual_id,create_request_hash,head_version,latest_revision,draft_content_sha256,performance_instant_ms,time_zone,bindings) values($1,$2,$3,$4,1,0,$5,0,'UTC',$6::jsonb)",
      [
        ceremonyId,
        templeId,
        ritualId,
        ceremonyCreateRequestHash(create),
        sha(content),
        JSON.stringify([{ role, kind: "member", membershipId }]),
      ],
    );
    const publications: RetainedUpgradePublication[] = [];
    const resolved = resolveCeremonyRoles(bindingSchema, [
      {
        role,
        entered: null,
        member: {
          membershipId,
          settingsRevision: 1,
          settings: { title, pronouns },
        },
      },
    ]);
    assert(resolved);
    for (const revision of [1, 2]) {
      const request: PublishCeremony = {
        version: 1,
        expectedActorId: adminId,
        ceremonyId,
        expectedHeadVersion: revision,
        expectedContentSha256: sha(content),
        operationId: id(),
      };
      const pin = {
        templeId,
        ceremonyId,
        revision,
        ritualId,
        contentSha256: sha(content),
        locale: "en" as const,
      };
      const payload = createCeremonyPayload(
        {
          version: 1,
          pin,
          performanceInstantMs: 0,
          timeZone: "UTC",
          nonce: randomBytes(32).toString("hex"),
          roles: resolved.roles,
        },
        bindingSchema,
      );
      assert(payload);
      const bytes = serializeCeremonyPayload(payload);
      await query(
        "insert into public.temple_ceremony_revisions(ceremony_id,revision,operation_id,request_hash,content_sha256,artifact_id,payload_sha256,performance_instant_ms,time_zone) values($1,$2,$3,$4,$5,$6,$7,0,'UTC')",
        [
          ceremonyId,
          revision,
          request.operationId,
          ceremonyPublishRequestHash(request),
          sha(content),
          artifactId,
          sha(bytes),
        ],
      );
      await query(
        "insert into public.temple_ceremony_payloads(ceremony_id,revision,source) values($1,$2,$3)",
        [ceremonyId, revision, bytes],
      );
      await query(
        "insert into public.temple_ceremony_lineage(ceremony_id,revision,role,membership_id,settings_revision) values($1,$2,$3,$4,1)",
        [ceremonyId, revision, role, membershipId],
      );
      await query(
        "update public.temple_ceremonies set head_version=head_version+1,latest_revision=$2 where id=$1",
        [ceremonyId, revision],
      );
      publications.push({
        request,
        pin,
        source: bytes,
        payloadSha256: sha(bytes),
      });
    }
    fixtures.push({
      adminId,
      holderId,
      templeId,
      membershipId,
      ceremonyId,
      role,
      create,
      publications,
    });
  }
  return fixtures;
}

/** Preserve all pre-existing member-lineage protections; the new source-exclusion trigger is additive. */
export async function retainedCeremonyCatalog(query: CeremonyUpgradeQuery) {
  const [table] = await query(
    "select pg_get_userbyid(relowner) as owner,coalesce(relacl::text,'') as acl from pg_class where oid='public.temple_ceremony_lineage'::regclass",
  );
  const triggers = await query(
    "select tgname,pg_get_triggerdef(oid) as definition from pg_trigger where tgrelid='public.temple_ceremony_lineage'::regclass and not tgisinternal order by tgname",
  );
  const constraints = await query(
    "select conname,pg_get_constraintdef(oid) as definition from pg_constraint where conrelid='public.temple_ceremony_lineage'::regclass and contype='f' order by conname",
  );
  const indexes = await query(
    "select indexname,indexdef from pg_indexes where schemaname='public' and tablename='temple_ceremony_lineage' and indexname='temple_ceremony_lineage_member_idx'",
  );
  return { table, triggers, constraints, indexes };
}

/** Both engines must preserve byte-for-byte receipts and values while backfilling keys. */
export async function assertRetainedCeremonyUpgrade(
  query: CeremonyUpgradeQuery,
  fixtures: Awaited<ReturnType<typeof seedRetainedCeremonyUpgrade>>,
  before: Awaited<ReturnType<typeof retainedCeremonyCatalog>>,
) {
  const after = await retainedCeremonyCatalog(query);
  assert.deepEqual(after.table, before.table);
  assert.deepEqual(after.constraints, before.constraints);
  assert.deepEqual(after.indexes, before.indexes);
  assert.equal(before.indexes.length, 1);
  for (const trigger of before.triggers)
    assert.deepEqual(
      after.triggers.find((row) => row.tgname === trigger.tgname),
      trigger,
    );
  assert.equal(after.triggers.length, before.triggers.length + 1);
  assert(
    after.triggers.some(
      (row) => row.tgname === "temple_ceremony_member_source_guard",
    ),
  );
  const primary = await query(
    "select conname from pg_constraint where conrelid='public.temple_ceremony_lineage'::regclass and contype='p'",
  );
  assert.deepEqual(primary, [
    { conname: "temple_ceremony_lineage_role_key_pk" },
  ]);
  for (const s of fixtures) {
    const head = await query(
      "select head_version,latest_revision,entered_forms from public.temple_ceremonies where id=$1",
      [s.ceremonyId],
    );
    assert.deepEqual(head, [
      { head_version: 3, latest_revision: 2, entered_forms: {} },
    ]);
    for (const pub of s.publications) {
      const rows = await query(
        "select p.source,r.payload_sha256,r.request_hash,l.role,l.role_key,l.membership_id,l.settings_revision from public.temple_ceremony_payloads p join public.temple_ceremony_revisions r using(ceremony_id,revision) join public.temple_ceremony_lineage l using(ceremony_id,revision) where p.ceremony_id=$1 and p.revision=$2",
        [s.ceremonyId, pub.pin.revision],
      );
      assert.deepEqual(rows, [
        {
          source: pub.source,
          payload_sha256: pub.payloadSha256,
          request_hash: ceremonyPublishRequestHash(pub.request),
          role: s.role,
          role_key: sha(s.role),
          membership_id: s.membershipId,
          settings_revision: 1,
        },
      ]);
    }
  }
  return {
    ceremonies: fixtures.length,
    revisions: fixtures.reduce((n, s) => n + s.publications.length, 0),
    retainedTriggers: before.triggers.length,
    roleLengths: fixtures.map((s) => s.role.length),
  };
}

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pushSchema } from "drizzle-kit/api";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { db } from "../../src/db/neonFull";
import * as schema from "../../src/db/schema";
import goldens from "../../src/doc/fixtures/sqlUpgradeRequestHashes.json";
import {
  confirmRitualUpgradeOperationV2,
  prepareRitualUpgradeOperationV2,
  readRitualUpgradeOperationV2,
} from "../../src/doc/ritualUpgradeOperationV2";
import { prepareRitualUpgradeV2 } from "../../src/doc/ritualUpgradeV2";
import type { SqlRitualWriteRequest } from "../../src/doc/sqlWriteContract";
import { createSqlRitualWriter } from "../../src/doc/sqlWrites";

const output = process.env.MAGICKLI_UPGRADE_OUTPUT!;
const database = process.env.MAGICKLI_UPGRADE_DATABASE!;
const marker = process.env.MAGICKLI_UPGRADE_MARKER!;
const url = new URL(process.env.DATABASE_URL_DIRECT!);
assert(output && database && marker);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.username, "native_fixture");
assert.equal(url.pathname, `/${database}`);
for (const key of [
  "DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "POSTGRES_URL_NON_POOLING",
])
  assert.equal(process.env[key], url.href);
assert.equal(process.env.TZ, "Pacific/Auckland");
const clients: ReturnType<typeof postgres>[] = [];
function connection(name: string) {
  const sql = postgres(url.href, {
    max: 1,
    connection: { application_name: name, TimeZone: "Pacific/Auckland" },
    onnotice: () => {},
  });
  clients.push(sql);
  return sql;
}
const observer = connection("upgrade-observer");
const first = connection("upgrade-first");
const second = connection("upgrade-second");
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const actorId = goldens.actorId;
const when = new Date("2026-11-23T12:34:56.789Z");
const oldSource = JSON.stringify({
  format: "magickli-ritual",
  version: 1,
  nodes: [{ kind: "text", text: "Synthetic שלום 🌍" }],
});
const candidate = prepareRitualUpgradeV2(oldSource);
assert.equal(candidate.status, "prepared");
assert(candidate.status === "prepared");
const newSource = candidate.documentJson;
const pug = "p Synthetic legacy positive control\n";
const writer = (client: typeof first, enabled = true) =>
  createSqlRitualWriter(drizzle(client), async () => actorId, {
    enableSemanticV2: enabled,
    now: () => when,
  });
const writeFirst = writer(first);
const writeSecond = writer(second);
const gates: object[] = [];
const ids = (n: number) =>
  `019a0851-0000-7000-8000-${String(n).padStart(12, "0")}`;
let sequence = 1000;
async function seed(ritualId = ids(sequence++), revisionId = ids(sequence++)) {
  await db.insert(schema.rituals).values({
    id: ritualId,
    creatorId: actorId,
    title: "Synthetic native upgrade",
    scope: "public",
    version: 7,
    updatedAt: when,
  });
  const source = oldSource;
  await db.insert(schema.ritualRevisions).values({
    id: revisionId,
    ritualId,
    authorId: actorId,
    source,
    sourceSha256: hash(source),
    sourceFormat: "magickli-semantic-json",
    sourceFormatVersion: "1",
    createdAt: when,
    updatedAt: when,
  });
  await db
    .update(schema.rituals)
    .set({ currentRevisionId: revisionId })
    .where(eq(schema.rituals.id, ritualId));
  return { ritualId, expectedRevisionId: revisionId, expectedVersion: 7 };
}
function request(
  base: Awaited<ReturnType<typeof seed>>,
  version: 2 | 3 | 4 = 4,
): SqlRitualWriteRequest {
  return {
    version,
    kind: "save",
    operationId: ids(sequence++),
    expectedActorId: actorId,
    ...base,
    source: version === 4 ? newSource : version === 3 ? oldSource : pug,
  };
}
async function counts() {
  const [row] =
    await observer`SELECT (SELECT count(*)::int FROM ritual_revisions) AS revisions, (SELECT count(*)::int FROM ritual_compiled_artifacts) AS artifacts, (SELECT count(*)::int FROM ritual_write_receipts_v2) AS receipts`;
  return {
    revisions: row.revisions as number,
    artifacts: row.artifacts as number,
    receipts: row.receipts as number,
  };
}
function delta(
  after: Awaited<ReturnType<typeof counts>>,
  before: Awaited<ReturnType<typeof counts>>,
) {
  return Object.fromEntries(
    Object.keys(before).map((key) => [
      key,
      after[key as keyof typeof after] - before[key as keyof typeof before],
    ]),
  );
}
const writerLockTimeoutMs = 5000;
const fenceDeadlineMs = writerLockTimeoutMs / 2;
let fenceDeadline: number | null = null;
async function blocked(
  pid: number,
  blocker: number,
  exact = true,
  event: "advisory" | "parent" = "advisory",
) {
  let observed: unknown;
  assert(
    fenceDeadline !== null,
    "A lock witness must belong to the current held fence",
  );
  const deadline = fenceDeadline;
  do {
    const [row] =
      await observer`SELECT pg_blocking_pids(${pid}) AS blockers, wait_event_type, wait_event FROM pg_stat_activity WHERE pid=${pid}`;
    if (
      row?.wait_event_type === "Lock" &&
      (event === "advisory"
        ? row.wait_event === "advisory"
        : ["transactionid", "tuple"].includes(row.wait_event)) &&
      row.blockers.includes(blocker) &&
      (!exact || row.blockers.length === 1)
    )
      return row.blockers as number[];
    observed = row;
    await new Promise((resolve) => setTimeout(resolve, 10));
  } while (performance.now() < deadline);
  assert.fail(
    `Required independent-connection lock wait not observed within half the writer lock timeout: ${JSON.stringify(observed)}`,
  );
}
let heldKey: string | null = null;
async function hold(key: string) {
  assert.equal(heldKey, null);
  await observer`SELECT pg_advisory_lock(hashtextextended(${key},0))`;
  heldKey = key;
  fenceDeadline = performance.now() + fenceDeadlineMs;
}
async function release() {
  if (heldKey === null) return;
  const [row] =
    await observer`SELECT pg_advisory_unlock(hashtextextended(${heldKey},0)) AS unlocked`;
  assert.equal(row.unlocked, true);
  heldKey = null;
  fenceDeadline = null;
}
let phase = "owned-database";
try {
  const [identity] =
    await observer`SELECT current_database() AS db, current_user AS role, current_setting('magickli.upgrade_marker') AS marker, pg_get_userbyid(datdba) AS owner, current_setting('server_version_num') AS version FROM pg_database WHERE datname=current_database()`;
  assert.equal(identity.db, database);
  assert.equal(identity.role, "native_fixture");
  assert.equal(identity.owner, identity.role);
  assert.equal(identity.marker, marker);
  assert(
    Number(identity.version) >= 180000 && Number(identity.version) < 190000,
  );
  assert.deepEqual(
    (
      await observer`SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' ORDER BY nspname`
    ).map((row) => row.nspname),
    ["public"],
  );
  const [empty] =
    await observer`SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`;
  assert.equal(empty.count, 0);
  await observer`SET lock_timeout = 0`;
  await observer.unsafe(
    "CREATE FUNCTION public.uuid_generate_v7() RETURNS uuid LANGUAGE sql VOLATILE AS 'SELECT pg_catalog.uuidv7()'",
  );
  const pushed = await pushSchema(schema, {
    execute: async (query: Parameters<typeof db.execute>[0]) => ({
      rows: await db.execute(query),
    }),
  } as unknown as Parameters<typeof pushSchema>[1]);
  assert.equal(pushed.hasDataLoss, false);
  assert.deepEqual(pushed.warnings, []);
  await pushed.apply();
  const driverVersion = process.env.MAGICKLI_UPGRADE_DRIVER_VERSION!;
  assert(/^3\./.test(driverVersion));
  gates.push({
    gate: phase,
    serverVersion: identity.version,
    driver: `postgres-js ${driverVersion}; drizzle-orm/postgres-js`,
    independentConnections: true,
    schemaStatements: pushed.statementsToExecute.length,
  });
  await db.insert(schema.user).values({
    id: actorId,
    name: "Synthetic upgrade admin",
    email: "upgrade-native@example.test",
  });
  await db.insert(schema.userAccess).values({ userId: actorId, admin: true });
  await db
    .insert(schema.userGroups)
    .values({ id: goldens.groupId, name: "Synthetic upgrade group" });
  await db.insert(schema.temples).values({
    id: goldens.templeId,
    name: "Synthetic upgrade temple",
    slug: "synthetic-upgrade",
  });
  const [{ pid: observerPid }] = await observer`SELECT pg_backend_pid() AS pid`;
  const [{ pid: firstPid }] = await first`SELECT pg_backend_pid() AS pid`;
  const [{ pid: secondPid }] = await second`SELECT pg_backend_pid() AS pid`;
  assert.equal(new Set([observerPid, firstPid, secondPid]).size, 3);
  for (const client of [first, second]) {
    const [row] = await client`SHOW TimeZone`;
    assert.equal(row.TimeZone, "Pacific/Auckland");
  }

  phase = "retained-request-hashes";
  for (const golden of goldens.cases) {
    const parsed = JSON.parse(golden.canonicalRequestJson);
    const [independent] =
      await observer`SELECT encode(sha256(convert_to(${golden.canonicalRequestJson},'UTF8')),'hex') AS hash`;
    assert.equal(independent.hash, golden.sha256);
    if (parsed.kind !== "create")
      await seed(parsed.ritualId, parsed.expectedRevisionId);
    // Deliberately reverse transport property order; the server must own canonical order.
    const input = Object.fromEntries(Object.entries(parsed).reverse());
    const saved = await writeFirst(input);
    assert(saved.ok, `${golden.name}: ${JSON.stringify(saved)}`);
    assert.equal(saved.replayed, false);
    const [receipt] = await db
      .select()
      .from(schema.ritualWriteReceipts)
      .where(eq(schema.ritualWriteReceipts.operationId, parsed.operationId));
    assert.equal(receipt.requestHash, golden.sha256, golden.name);
    const replay = await writeSecond(parsed);
    assert.deepEqual(replay, { ...saved, replayed: true });
    assert.equal(saved.updatedAt, when.toISOString());
  }
  gates.push({
    gate: phase,
    cases: goldens.cases.length,
    independentHash: "PostgreSQL sha256 of committed literal",
    processTZ: process.env.TZ,
    sessionTimeZone: "Pacific/Auckland",
    exactReplay: true,
  });

  phase = "identical-operation-race";
  {
    const base = await seed();
    const input = request(base);
    const before = await counts();
    await hold(`magickli:ritual-write:v2:${input.operationId}`);
    const one = writeFirst(input);
    const two = writeSecond(input);
    let waits: number[][] = [];
    try {
      waits = [
        await blocked(firstPid, observerPid, false),
        await blocked(secondPid, observerPid, false),
      ];
    } finally {
      await release();
    }
    const results = await Promise.all([one, two]);
    assert(
      results.every((result) => result.ok),
      JSON.stringify(results),
    );
    assert.deepEqual(
      results.map((result) => result.ok && result.replayed).sort(),
      [false, true],
    );
    const [accepted] = results.filter(
      (result) => result.ok && !result.replayed,
    );
    assert.deepEqual(
      results.find((result) => result.ok && result.replayed),
      { ...accepted, replayed: true },
    );
    assert.deepEqual(delta(await counts(), before), {
      revisions: 1,
      artifacts: 1,
      receipts: 1,
    });
    gates.push({
      gate: phase,
      bothAdvisoryWaitsObserved: true,
      blockerCounts: waits.map((wait) => wait.length),
      results: "one accepted, one identical replay",
      delta: delta(await counts(), before),
    });
  }

  // Pause only the chosen winner, after it already holds the parent FOR UPDATE.
  // The trigger exists solely in this owned fixture, never in app migrations.
  await observer.unsafe(
    `CREATE FUNCTION upgrade_pause() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF current_setting('application_name') = 'upgrade-first' THEN PERFORM pg_advisory_xact_lock_shared(hashtextextended('magickli-upgrade-native:cas',0)); END IF; RETURN NEW; END $$`,
  );
  await observer.unsafe(
    "CREATE TRIGGER upgrade_pause BEFORE UPDATE ON rituals FOR EACH ROW EXECUTE FUNCTION upgrade_pause()",
  );
  for (const winnerVersion of [2, 4] as const) {
    phase = `cas-${winnerVersion}-wins`;
    const base = await seed();
    const before = await counts();
    const winner = request(base, winnerVersion);
    const loser = request(base, winnerVersion === 2 ? 4 : 2);
    await hold("magickli-upgrade-native:cas");
    const one = writeFirst(winner);
    let two: ReturnType<typeof writeSecond> | undefined;
    try {
      await blocked(firstPid, observerPid);
      two = writeSecond(loser);
      await blocked(secondPid, firstPid, true, "parent");
    } finally {
      await release();
    }
    const accepted = await one;
    assert(accepted.ok && !accepted.replayed, JSON.stringify(accepted));
    assert(two);
    const conflict = await two;
    assert(
      !conflict.ok && conflict.code === "CONFLICT",
      JSON.stringify(conflict),
    );
    assert.deepEqual(delta(await counts(), before), {
      revisions: 1,
      artifacts: 1,
      receipts: 1,
    });
    const [head] = await db
      .select()
      .from(schema.ritualRevisions)
      .where(eq(schema.ritualRevisions.id, accepted.revisionId));
    assert.equal(head.sourceFormatVersion, winnerVersion === 4 ? "2" : "1");
    gates.push({
      gate: phase,
      winnerPauseObserved: true,
      loserParentWaitObserved: true,
      exactConflict: true,
      noOrphans: true,
    });
  }
  await observer.unsafe("DROP TRIGGER upgrade_pause ON rituals");
  await observer.unsafe("DROP FUNCTION upgrade_pause()");

  phase = "fresh-cas-downgrade-refusal";
  {
    const base = await seed();
    const legacyRequest = request(base, 2);
    const legacy = await writeFirst(legacyRequest);
    assert(legacy.ok);
    const upgrade = request({
      ritualId: legacy.ritualId,
      expectedRevisionId: legacy.revisionId,
      expectedVersion: legacy.version,
    });
    const accepted = await writeFirst(upgrade);
    assert(accepted.ok);
    const current = {
      ritualId: accepted.ritualId,
      expectedRevisionId: accepted.revisionId,
      expectedVersion: accepted.version,
    };
    const before = await counts();
    for (const enabled of [true, false])
      for (const version of [2, 3] as const) {
        const refusal = await writer(
          second,
          enabled,
        )(request(current, version));
        assert(
          !refusal.ok && refusal.code === "UPGRADE_REQUIRED",
          JSON.stringify(refusal),
        );
      }
    assert.deepEqual(await counts(), before);
    const next = await writeSecond(request(current));
    assert(next.ok);
    // Deliberate metadata fault: consulting the old expected revision before
    // replay would now reject the already accepted protocol2 operation.
    await db
      .update(schema.ritualRevisions)
      .set({ sourceFormat: "magickli-semantic-json", sourceFormatVersion: "2" })
      .where(eq(schema.ritualRevisions.id, base.expectedRevisionId));
    assert.deepEqual(await writer(second, false)(legacyRequest), {
      ...legacy,
      replayed: true,
    });
    // The first upgrade acknowledgement remains a stable receipt after another save.
    assert.deepEqual(await writeFirst(upgrade), {
      ...accepted,
      replayed: true,
    });
    gates.push({
      gate: phase,
      validLegacySources: true,
      flagRollbackProtected: true,
      semantic2PositiveControl: true,
      oldReceiptStillReplays: true,
      legacyReceiptAfterUpgradeAndGateRollback: true,
    });
  }

  phase = "operation-timeout-and-identical-retry";
  {
    const base = await seed();
    const input = request(base);
    const before = await counts();
    await hold(`magickli:ritual-write:v2:${input.operationId}`);
    const started = performance.now();
    const pending = writeFirst(input);
    await blocked(firstPid, observerPid);
    const refused = await pending;
    const elapsed = performance.now() - started;
    assert(
      !refused.ok && refused.code === "RETRYABLE" && refused.retryable,
      JSON.stringify(refused),
    );
    assert(
      elapsed >= writerLockTimeoutMs - 100,
      "Actual production lock_timeout elapsed",
    );
    assert.deepEqual(await counts(), before);
    await release();
    const accepted = await writeSecond(input);
    assert(accepted.ok && !accepted.replayed);
    const operation = prepareRitualUpgradeOperationV2({
      ownerId: actorId,
      ritualId: base.ritualId,
      baseRevisionId: base.expectedRevisionId,
      baseVersion: base.expectedVersion,
      originalSource: oldSource,
      candidateSource: newSource,
      operationId: input.operationId,
      createdAt: 123,
    });
    assert(operation);
    const confirmed = confirmRitualUpgradeOperationV2(operation, accepted);
    assert(confirmed);
    assert.deepEqual(
      readRitualUpgradeOperationV2(confirmed, actorId, base.ritualId),
      confirmed,
    );
    const replay = await writeFirst(input);
    assert.deepEqual(replay, { ...accepted, replayed: true });
    gates.push({
      gate: phase,
      observedWait: true,
      timeoutMs: Math.round(elapsed),
      retryAccepted: true,
      durableConfirmationRoundTrip: true,
      timestamp: accepted.updatedAt,
    });
  }
  writeFileSync(
    `${output}/native-result.json`,
    JSON.stringify({ status: "PASS", gates }, null, 2),
  );
} catch (error) {
  const message = String(error)
    .replaceAll(url.password, "[ephemeral-redacted]")
    .replaceAll(marker, "[ephemeral-redacted]");
  writeFileSync(
    `${output}/native-result.json`,
    JSON.stringify(
      { status: "FAIL", phase, error: message.slice(0, 2000), gates },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} finally {
  await release().catch(() => {});
  await Promise.all(clients.map((client) => client.end({ timeout: 1 })));
  await db.$client.end({ timeout: 1 });
}

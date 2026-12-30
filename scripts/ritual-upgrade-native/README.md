# SQL upgrade compatibility gate

From an isolated worktree with dependencies installed and only the committed `.env.ci` placeholders:

```sh
pnpm exec loom slots run --label ritual-upgrade-native --max 3 -- node --import tsx scripts/ritual-upgrade-native/run.mts
```

This command requires Linux, the local Docker socket and an already cached
`postgres:18-bookworm` image. It never pulls an image, adopts a running service,
loads app env files, or uses development/member data. Missing prerequisites fail
rather than skip. Its fresh container has a random ownership label, numeric
loopback publication, inherited CPU affinity, one-CPU quota, bounded memory and
volatile storage. The child receives only explicit synthetic connection variables.
The parent removes its exact container ID on completion/interruption and requires
both a no-such-object inspection and a successful empty ID-filtered list before PASS.
SIGKILL or machine failure cannot execute finally cleanup; the ownership receipt
records the created ID for explicit recovery. Never delete containers by prefix.

The SSR bundle executes the production SQL writer, schema and Loom transactional
driver, using separate one-connection postgres-js/Drizzle writers and an observer.
The native database proves its marker, name, role/owner, PostgreSQL18 version and
empty public schema before DDL. A test-only alias maps uuid_generate_v7 to PG18's
uuidv7; schema push is fixture setup and does not certify deployed migrations.
No browser, MinIO, RLS, auth UI or Neon transport is certified by this gate.

Seven gates cover owned schema/driver identity, nine retained request hashes,
simultaneous identical-operation serialization/replay, each CAS race winner,
fresh-CAS downgrade refusal (including flag rollback and old receipt replay), and
an actual production advisory-lock timeout followed by identical retry and frozen
operation confirmation. Fences use observed pg_blocking_pids before release and
must be observed within half the writer's five-second lock timeout. For two
exclusive advisory waiters, the second may also list the first as a soft blocker;
both must include the observer. The CAS loser must list only the paused winner.
The pause trigger exists only in this owned fixture and is never an app migration.
Both process TZ and session TimeZone are Pacific/Auckland; accepted/replayed ISO
strings must match exactly. Zero-row deltas prove refusal; exact one-row deltas
prove races do not leave additional revisions, artifacts or receipts.

`src/doc/fixtures/sqlUpgradeRequestHashes.json` commits independent canonical JSON
literals and precomputed SHA-256 values, authored without importing the production
parser/hash. The native test cross-checks each literal with PostgreSQL sha256, then
requires the actual SQL receipt hash to match after reversing transport key order.
This pins the private parser's serialized preimage through its cryptographic hash
without exporting a production-only parser for tests. Cases cover SQL2 publish,
saves with/without title, public/group/temple creation, SQL3 and SQL4, with Hebrew,
emoji, U+2028, quotes and backslashes. Do not regenerate expectations from the writer.

Artifacts are ignored under `output/ritual-upgrade-native/<nonce>/`: the exact
source hashes, immutable image ID, CPU constraints, bundle hash, bounded redacted
runner log, native result and ownership/cleanup result. A failed or interrupted
run never becomes PASS. These are isolated SQL-step evidence; full application,
ordinary dual builds and editor/offline adoption remain separate final gates.

The parent also checks and fingerprints the current runtime chain:
`src/doc/sqlEditorRuntime.ts` → `src/db/neonFull.ts` → installed Loom
`db/neonFull.js`, which imports postgres-js and drizzle-orm/postgres-js. Timestamp
evidence is specific to that driver. A changed production driver must establish
its own round-trip gate. The same hash literals also run in the normal PGlite SQL
suite, so ordinary CI does not depend on remembering this manual native command.

Deployment gate: FOR SHARE requires UPDATE privilege (at least one column) and
compatible UPDATE USING policy if RLS applies. Committed ritual migrations create
the table without RLS or restrictive grants; that does not prove a deployed
role's current ACLs. Before merge/activation, verify the actual application role's
privileges and row-lock visibility, or establish a documented immutable-role
alternative. This owner-scoped native fixture does not certify deployed ACLs.
The lock observation deadline is shared from hold() across each complete fence;
observer waits must be advisory and CAS loser waits must be transactionid/tuple.

The Save barrier is in the existing SQL writer: merging it affects ordinary SQL2/3
saves immediately. Its role/visibility check must pass before merge; there is no
separate later feature flag that defers this prerequisite.

## Temple history and ceremonies

Pass `officer-history` as the argument after `run.mts` to exercise the temple
upgrade. The test starts at the reader schema (0032) and checks twelve
migration hashes from 0033 through 0044, including a single transaction
for the release suffix 0040 through 0044. The test
substitutes PostgreSQL 18's uuidv7 function and omits the vector extension
migration. It checks the fixture's restricted roles, departure and publication
lock order, erasure after a correction and concurrent departures. Its
one-holder SQL protocol does not exercise the full application writer or
establish provider permissions.

After those seven history checks, a fresh restricted connection runs 29
ceremony service checks. This keeps the history fixture’s temporary tables
out of the ceremony queries. The checks cover concurrent publication,
consent and departures, manual entries, withdrawal, access, metadata and
purge. They exercise the application services against synthetic data.

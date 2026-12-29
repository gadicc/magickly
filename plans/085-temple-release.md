# Plan 085 temple defaults and officer terms

## Local checkpoint, 29 December 2026

The base is the English reader at `4dc23a78`. The first 26 files are the
officer, mapping and default models and their tests from
`e7359840d87d76ddec62f4a9f5af096435a6f3c5` on the combined development
branch. The translation context snapshot adds three file hashes. No schema,
routes, new grants, switches or changes to existing rituals. The models are
not connected to the running app yet.

The twelve model test files plus `src/doc/semanticV2.test.ts` and
`src/migration/legacyImportRows.pure.test.ts` passed 600 tests on this
base. The quick gate passed. This verifies isolated rules and compatibility,
not database concurrency or authorization.

## Release boundary

The first useful release lets an authorized administrator maintain dated
terms, with vacancies and mid-term changes. Two authorized members should
see the same English title and agreement for the person in an office.
Changing the term should change the next reading without changing the ritual
revision or downloading its assets again. Keep a reading's defaults local
to its session. A role assignment never grants ritual access.

Extract the remaining services and screens on this base. Start with
membership and officer authorization, then personal settings, mapping and
the online reader. Keep the shipping editor, reader, offline permissions
and publication recovery. Do not bring across ceremony records, shared
offline context, translation delivery or their administration and cleanup
paths. The combined branch's flags do not guard those paths.

## Retention decision, 29 December 2026

The references below are files at `e7359840`, not migrations in this cut.

- `0033_membership_history.sql` backfills current membership and retains
  periods with an account link, dates, grade, admin status and motto. The
  trigger keeps running even if the app rolls back.
- `0034_officer_history.sql` records officer changes, including notes and
  reasons for corrections. The service locks relevant membership rows
  before the history counter (`src/temples/officerWrite.ts`). Voiding a
  term voids all its remaining appointments, including cancelled ones
  (`src/temples/officerCandidate.ts`).
- `0035_membership_departure_labels.sql` captures a display name at
  departure, falling back to the account name. It prevents subsequent
  changes to closed names and mottos. The following rule restricts which
  labels survive and allows only erasure on correction.
- `0036` removes personal settings when membership ends. `0037` maps
  ritual roles to offices. `0038` adds withdrawal of shared defaults.
  Check the migration numbers against the journal, since older design
  notes use earlier numbers.

The owner chose membership dates for everyone and departed names and
mottos only for officers. Apply this per enrollment to both leaving and
admin removal. Require an appointment that actually overlapped the period.
A future, cancelled or void appointment does not count. Neither does admin
status. An imported enrollment can have an unknown entry date. Voiding the
last service or correcting it out of the period erases both labels. A rejoin
or retrospective assignment cannot recover them. Use “Former member” for a
missing label. Never substitute a later profile.

This is label minimization. The account reference, grade and admin flag
remain internal. Existing notes and reasons may contain free text. Review
their audience, avoid personal details in them and explain retention before
joining, leaving and removal, including to existing members. Keep the
participant-sharing disclosure with personal settings.

### Rehearsal only

The isolated `codex/085-officer-retention` commit `4204e64f71f9c1c7bfbbc3710b8d14bdbe680779` is
based on the full development tree to reuse its real migration fixtures.
Its `scripts/temple-history/retainOfficerLabels.sql` is a candidate outside
the application journal. Extract that file and the tests when integrating
the temple release. Never merge or deploy that branch as a release.

The focused Opus 5.6 High review approved the SQL. The 42 tests in
`src/temples/officerHistorySql.test.ts` cover the raw and command paths,
rejoining, old rows and correction. The disposable PostgreSQL 18
`officer-history` profile passed seven gates including the first appointment
race and a departure that waited for a void on the same counter. The
profile verifies migration and SQL hashes and removes its owned container.
It uses synthetic restricted roles, two explicit extension substitutions
and a one-holder protocol. Actual provider permissions, a single atomic
migration with the final journal and the integrated service remain unproven.

## Checks before a release

1. The 33 journal entries, SQL files and snapshots through `0032` match the
   combined branch byte for byte for SQL and snapshots, with identical
   journal records. Preserve the frozen importer's 30 migrations and
   48-table inventory. Keep its checks separate from the current schema
   and explicitly exclude later tables. Never deploy a partial journal.
2. Assign the policy migration number after checking each database history.
   Keep existing migration files intact. Account for the combined branch's
   unpublished ceremony and localization suffix at `0039` through `0044`.
   Reconcile only unpublished work, with a check of applied timestamps on
   each target. Do not start capturing history with a temporary policy.
3. On a disposable database with synthetic memberships, rehearse the
   project migration runner and role grants with a finite lock timeout.
   Check migration isolation, first appointment against simultaneous
   departure, rejoin without restored privileges, removal, voided terms,
   withdrawal, profile changes and deletion. Verify the historical label
   policy after every path, including raw removal. Run native PostgreSQL
   concurrency tests in addition to PGlite tests.
4. Verify the two-member reading, revocation and access separation across
   the editor, reader and administration pages. Review the exact integrated
   diff and run the full gate before landing.

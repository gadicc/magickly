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

## Decision before storage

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
  changes to closed names and mottos. Decide who needs to be identifiable
  after leaving or removal, and who may see or redact that information.
  Dates alone would require more than dropping the two display fields.
- `0036` removes personal settings when membership ends. `0037` maps
  ritual roles to offices. `0038` adds withdrawal of shared defaults.
  Check the migration numbers against the journal, since older design
  notes use earlier numbers.

Recommend keeping names and mottos only for historical officers. Decide how
to handle void or entirely cancelled appointments and people whose service
is recorded after departure. Never reconstruct a missing label from a
later profile. Tell current members and explain the policy before joining,
leaving and administrative removal. Review deletion paths and redaction of
retained history before enabling capture.

## Checks before a release

1. The 33 journal entries, SQL files and snapshots through `0032` match the
   combined branch byte for byte for SQL and snapshots, with identical
   journal records. Preserve the frozen importer's 30 migrations and
   48-table inventory. Keep its checks separate from the current schema
   and explicitly exclude later tables. Never deploy a partial journal.
2. Determine the policy migration and order before extracting any SQL.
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

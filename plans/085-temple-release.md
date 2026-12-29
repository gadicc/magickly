# Plan 085 temple defaults and officer terms

## Temple guide and installation names

The English guide uses Thoth-Asteria for the local screenshots. It covers
officer appointments, participant settings, reading defaults, withdrawal
and what remains after departure. The admin controls work in English
and Hebrew. Suggested names are editable English labels in either UI.

Apply `0040_temple_hemisphere` before serving this admin page. It adds
`public.temple_settings` separately from the frozen import tables. A
missing row means Northern Hemisphere. An admin can change the setting
without editing existing terms, appointments or dates. The form follows
a current equinox label, allowing a late installation, or takes the next
equinox from the server clock. It never fills a ceremony date.

Local development now includes index 40 at `1798559659579`. Future
ceremony and localization work must start after that index and timestamp
and link to the 0040 snapshot. Verify applied history on each target
before adapting the older unpublished migrations.

## Local integration on the temple branch

The database checkpoint `28c2eb5c` takes the original `0033` through
`0038` from the combined branch and adds `0039_officer_departure_privacy`.
Ship those seven in one Drizzle transaction. A partial rollout could start
capturing names without the officer rule. The importer still uses its
30 migrations and 48 tables. The reader release at `57179dc1` contains
none of the temple changes.

**Migration ordering matters.** This branch owns journal index 39 and
timestamp `1798533657211` in local development. The old combined branch's
unpublished ceremony and localization migrations at indexes 39 through
44 predate this timestamp. Do not point that runner at this database.
Before reusing those changes, verify every target's applied history.
Rebase only unapplied work, with later timestamps, new indexes, a linked
snapshot chain and replay tests. Never edit an applied migration.

The UI adds admin officer terms and ritual mappings, personal sharing
settings and withdrawal. A reading requests English defaults for its
verified content. This check cannot grant access to a ritual. Shared
forms stay in memory for the reading, subject to withdrawal on a successful
check and a maximum 14-day lifetime. Changes are offered for explicit
adoption. So is the first reply if local edits already exist. Discarding
paused settings preserves a newer unfinished draft. Choosing document
defaults stops automatic checks. No ceremony records, reusable offline
shared copy or translated ritual delivery are included.


### Local evidence, 29 December 2026

The full gate for `28c2eb5c` passed both builds, both package smokes
and 20,163 tests with six skipped. The database and UI source reviews
used Opus 5.6 Xhigh. Opus 5.6 High checked the reader integration,
including reconnect, paused drafts and explicit adoption. The focused
reader, temple and offline suite passed 962 tests. The issuer tests
exercise two members, reauthorization, withdrawal and separation from
ritual access. The native PostgreSQL 18 `officer-history` rehearsal
passed on this journal, including erasure after corrections. It uses a
one-holder protocol for the race and synthetic restricted roles.

A separate disposable PostgreSQL 18 rehearsal of `d09bd998` used
`createSqlOfficerWriter` on a fresh runtime connection after the
temporary-table tests. Its synthetic role also had SELECT and one
column UPDATE privilege for the lock on `user_access`. This is a test
fixture, not a provider grant recommendation. With the command paused
before commit, removal waited, closed the appointment and preserved
the officer labels. Replaying the command did not add a second event.
Voiding the term after rejoin erased the old labels. With removal
paused before commit, the writer waited and then returned
`INVALID_CHANGE` for the open-ended appointment against the closed
period, without adding a command event. The supplemental patch and
results are local only, in the ignored native output directory
`9f24303a03525d5505c27617`. The committed native profile still tests
the synthetic protocol.

After the database checkpoint checks, the project runner applied the seven
migrations only on the shared development PostgreSQL 15 container. The
local database verifier, loopback binding, database, owner and internal
container address all matched. All 33 preflight and 40 resulting journal
rows matched by timestamp and SQL hash. The last seven had one transaction
ID. The membership count was unchanged. The open periods matched the
original membership, account and temple keys with unknown previous entry
dates. All three label-policy triggers were enabled.

The local screenshot fixture regenerated nine help shots. The
administration page, ritual picker, participant settings and reader
were checked in English and Hebrew, light and dark, at 320, 375, 768
and 1,440 CSS pixels. The document width matched the viewport in all
64 cases. These checks cover layout, not a live two-member session.
Only the project-generated help images belong in the repository.

## Initial model checkpoint, 29 December 2026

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

## Retention decision, 29 December 2026

The first three migrations here retain the SQL from `e7359840`.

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

### Earlier isolated rehearsal

The isolated `codex/085-officer-retention` commit `4204e64f71f9c1c7bfbbc3710b8d14bdbe680779` is
based on the full development tree to reuse its real migration fixtures.
Its `scripts/temple-history/retainOfficerLabels.sql` was the candidate
for the policy now in migration 0039. Never merge or deploy that branch as a release.

The focused Opus 5.6 High review approved the SQL. The 42 tests in
`src/temples/officerHistorySql.test.ts` cover the raw and command paths,
rejoining, old rows and correction. The disposable PostgreSQL 18
`officer-history` profile passed seven gates including the first appointment
race and a departure that waited for a void on the same counter. The
profile verifies migration and SQL hashes and removes its owned container.
It uses synthetic restricted roles, two explicit extension substitutions
and a one-holder protocol. The integrated local run above supersedes this migration proof.

## Remaining release checks

1. Verify the target journal and grants before rollout. Rehearse the
   application writer under concurrent publication and departure using
   production-equivalent restricted roles. Check rejoin, term corrections,
   withdrawal and removal. No production migration has been authorized.
2. Rehearse the two-member workflow in the browser with synthetic data,
   including loss of access. Check preservation of the reading and editor
   drafts separately. Use the SQL and component tests as a baseline.
3. Review the exact release diff against the deployed reader, excluding
   unrelated research and deferred migrations. Run the full gate again
   for that tree before release. A rollback of the application alone
   leaves the database triggers active.

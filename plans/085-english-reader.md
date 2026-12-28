# Plan 085 English participants

## English authoring release, 28 December 2026

This release follows the streamed reader asset fix in `e57d6f85`. The owner
approved switching on English participant editing and SQL4 saves after the
reader release passes production verification. `SEMANTIC_SOURCE_V2_ENABLED`
now enables the editor, source delivery and writes together. No environment
or query override. Existing rituals remain unchanged until an authorized
editor reviews and saves a conversion. The steps below still apply.

Before release, the production migration journal matched all 33 entries.
Read-only checks covered the app role, privileges and publication policies.
A protected Vercel rehearsal used two synthetic accounts on a disposable
child of the separate Preview project. An ordinary group editor converted,
saved, published and reopened a ritual. The second account could download
it and could not retrieve the source. The hosted routes accepted the
2,101,176-byte envelope, rejected the extra byte and returned all 4 MiB of
escaped recovery source. Installed desktop Chromium upgrades and rollback
were checked locally. On Preview, the private image required the streamed
length fix in the test browser. The worker needed Preview access for its
four anonymous public shell requests. The signed upload used an HTTP
client because the temporary origin was outside the bucket CORS policy.

For rollback revert the activation commit and redeploy, keeping the
reader fix and both reading profiles. Leave saved revisions and recovery records in
place. This release adds no migrations or importer changes.

## Earlier English authoring candidate, 28 December 2026

Built on `cb8b9d7e` after the reader release `c97c6b84`. No migrations,
changes to the frozen importer or changes to existing rituals. This candidate
preceded the separate activation approval.

- The browser offers both reading profiles across the catalog, individual
  and bulk downloads and checks. Old wire bodies keep the original offer.
  Only an explicit compatible request can receive participant output.
- `SEMANTIC_SOURCE_V2_ENABLED` was false for this candidate. It controls the
  editor entry, verified source, write transport and SQL4 writer together.
  Sessions, edit permission and revision checks remain mandatory. The query string
  alone cannot enable editing. No ceremony, roster or translation switches
  are included.
- With the switch enabled, a saved semantic-1 ritual opens as usual.
  After saving any edits, choose **More editor actions → Review ritual
  upgrade → Prepare upgrade candidate → Save reviewed upgrade**. Imported
  Pug first goes through the existing checked conversion and save. Reopen
  the saved ritual before reviewing its upgrade. Neither opening nor
  preparing rewrites the source.
- **Continue to the editor** or reopen after confirmation. The editor
  verifies the current saved revision and queues its publication before
  clearing the matching upgrade record. Subsequent saves retain their
  publication requests in the participant draft store. An uncertain
  publication retries with the same ID. A successful save alone does not
  make a private download available.
- Both editors keep the existing access and deletion menu. Finish saving
  participant edits before changing access or deleting the ritual. For a
  stale draft or rejected save, export recovery before choosing **Discard
  local draft**, then verify and reopen. Discard checks the exact stored
  copy under the writer lock. Even a saved draft can retain original
  source spelling or visual recovery, so document equality alone never
  authorizes deletion.
- On rollback, stop new upgrades and SQL4 saves. Keep both reader
  profiles, publication and the guard against downgrading saved heads.
  Turning off the switch also closes the participant editor. Keep local
  recovery records for reopening on a compatible build. Do not clear site
  storage to troubleshoot a failed save.

Local checks cover a reviewed conversion, a route refresh during an edit,
save replay, publication retry and download by a different authorized
reader. SQL tests use synthetic data and a simulated storage transport.
The native PostgreSQL runner checks transaction races separately. In
Chromium, the candidate Webpack reader and the earlier `c97c6b84` Turbopack
build each passed the 17 private reader checks with the candidate's
synthetic IndexedDB seed. These runs used isolated profiles and loopback
services with service workers disabled. Changing
local forms from “Frater Stolistes. He is ready.” to “Soror Stolistes.
They are ready.” leaves the saved English source unchanged.

Before enabling authoring, confirm the actual app role and policies,
storage and provider limits, and an installed app upgrade with a cached
service worker. The request cap is 2,101,176 bytes (1 MiB source plus JSON
escaping and title overhead). The streamed source response permits up to
24 MiB plus 16 KiB for escaped source. Verify both ends through the target
deployment. Browser checks with a fresh profile do not test an installed
service worker update. Keep the switch until rollback is safe for every
supported reader.

## Reader release, 25 December 2026

The following records the earlier cut based on main `44263c36`. The
authoring candidate above supersedes its wiring and offer defaults.

### Scope

The English reader handles the existing output and the participant
format, with local forms for one visit and emphasis on spoken variables.
No changes to existing stored documents. The public reader, private
downloads, catalog and hall projections, publication dispatch and image
access all need to agree on the selected output. Legacy clients must
continue receiving only output they support. The Hebrew interface for
the ritual list is independent of the language of stored text.

The English source, compiler, upgrade and recovery code and their tests
come from the pre-roster UI checkpoint `5fc977e4`. The verified editor is
not mounted. The spoken emphasis fix comes from `cfb9d44d`. Main's
dependencies, routes and shared tools are preserved. The full development
line also has temple administration, retention triggers, ceremony and
Hebrew edition routes, device storage and new purge dependencies. Keeping
its five switches off would still expose those temple features. They
are excluded here. Do not substitute that branch for this candidate.

### Before release

- Require the full gate for this tree, role and storage checks, and
  synthetic public and private reader acceptance. Confirm that the
  current target matches main through 0031 before applying anything.
  Check current source formats and versions against the writer guards.
  Verify the app role can lock revisions with SELECT FOR SHARE and
  that the legacy import is complete. This checkout cannot run it.
- The only new SQL is `0032_ritual_reader_v2`. It replaces the publication
  intent CHECK to admit profile 2 while retaining profile 1. Review lock
  time and validation cost against the target. Both development lines use
  the same bytes, timestamp and snapshot. Discarded test databases with
  older numbering cannot be reused. The [frozen v1 importer](../tests/fixtures/legacyImportPrefixV1/README.md)
  still requires its original 30 migrations and 48-table inventory.
  Check every pending timestamp against the last applied timestamp
  before a future merge. Reconcile the unpublished suffix again if
  main adds a migration before 0032 lands.
- Keep the ceremony and membership tables out of this cut, including
  indirect reads in administration and purge. The later schema changes
  retention even for existing members.
- Deletion ends online access immediately. The app locks a downloaded
  copy on learning of the loss or at lease expiry, at most 14 days after
  the last confirmation. The online catalog skips confirmations less
  than six hours old. The dialogs and help explain these limits.
  The 30-day restore window is independent of offline access.
- Keep the default client offer at version 1 and semantic source v2 off.
  Neither the SQL4 transport authorization nor the writer opt-in is wired.
  A compatible server or a caller's capability header is never a grant.
  The previous build can read existing data with the widened CHECK while
  new writers remain off.

### Conditions for the first usable English release

First verify the reader offer together across catalog, download, bulk
fetch and recheck, including an older cached app opening a newer
download in the shared IndexedDB store. Then verify
the editor route, source delivery, both SQL4 checks, request and response
budgets, explicit conversion, retry and recovery. Check the source
version before mounting an editor. Reject v4 bodies missing the v4
transport declaration before calling the writer. Demonstrate that a saved
English participant reference follows local title and agreement changes
without editing the source. After the first such save, rollback must stop
new writes while retaining compatible readers and downgrade protection.
Never silently convert a document back or drop saved recovery data.

## Retiring the switches

Keep the source switch through the first authoring rollout. Retire it
once all supported readers handle saved documents and the rollback
build can preserve them. Keep authorization, format checks and recovery.
The other four switches exist only on the development branch. Review
each with the feature it controls, then remove it after that feature
has shipped and the fallback is no longer needed. Do not bring those
switches into the English reader just to turn them off.

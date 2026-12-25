# Plan 085 English reader compatibility

Based on main `44263c36`, updated 25 December 2026. No production
activation, live migration or push is authorized. This is the reader-first
step. An author cannot yet create a participant document in the live app.

## Scope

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

## Before release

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

## Separate approval for the first usable English release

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

# Ritual participant feasibility (plan 085)

Worktree: `/tmp/magickli-ritual-participants-20261117`, branch
`codex/ritual-participants`, base `fa7cba06`. All examples are synthetic.

This is an isolated Stage 0 package, not an enabled ritual format or production
renderer. It does not edit existing ritual source, SQL data or public/offline
artifacts. Stage 1C separately adopted the same exact package in the root app
for the production message contract; the prototype is not imported there.
The independent officer-term core lives in
[`src/temples/officerTerms.ts`](../../src/temples/officerTerms.ts).

## Reproduce

Use Node 24 and the repository's pnpm 11.28.2. First install the root's locked
dependencies, then install this isolated package:

```sh
pnpm install --frozen-lockfile
pnpm --dir scripts/ritual-participants-feasibility install --ignore-workspace --frozen-lockfile --ignore-scripts
node --conditions=import --import tsx scripts/ritual-participants-feasibility/probe.mjs
node scripts/ritual-participants-feasibility/browser-build.mjs
```

The import condition is required because the app's `.ts` modules are loaded by
tsx from a package without `type: module`, while Loom 2 publishes ESM import
exports. No env files or DB connection are needed by the probe. The browser
build uses the root's existing esbuild through tsx; it writes only to ignored
`output/playwright/ritual-participants-probe/`. Serve that directory with an
ordinary loopback static server to inspect the page. It sets
`document.documentElement.dataset.probe` to `passed` after checking the cases.
The second entry imports the actual production adapter and sets
`document.documentElement.dataset.productionProbe` to `passed` after eight
additional browser cases. Both entries use synthetic language settings only.

## Candidate and measured results

Candidate: **messageformat 4.1.0**, Apache-2.0, no package dependencies. Its
Node requirement is `^20.19 || ^22.12 || >=24`; this run used Node 24.21.0.
Source reference: [release commit
439fb0c](https://github.com/messageformat/messageformat/commit/439fb0c), under
`mf2/messageformat`; the exact npm tarball is pinned by the isolated lockfile's
integrity. The stable subset is evaluated against [UTS #35 revision 79,
MessageFormat](https://www.unicode.org/reports/tr35/tr35-79/tr35-messageFormat.html).
The package documents LDML 48.2 support; this proof uses only stable common
string-selection/markup/data-model features, not draft functions.

The complete minified browser proof, including parser, CST helpers, validation,
runtime, vocabulary, test cases and the app adapter, measures **31,116 bytes**,
**10,422 bytes gzipped**. This is the proof entry's size, not an estimate of an
optimized production reader. English string selection needs no additional
locale-data bundle. Future number/date/plural formatting still depends on the
host's Intl implementation and the selected locale contract.

The separate Stage 1C entry exercises the **production** message/participant
adapter, including JSON/source identity and eight rendered cases. It measures
**37,645 bytes minified / 12,583 bytes gzip**, including the standard runtime
and synthetic harness. Both entries pass in Chromium after the final Opus
review fixes. Neither measurement represents an optimized application chunk.

22 executable Node checks pass, including:

- JSON serialization and normalized MF2 source retain all options and IDs.
- `u:id` survives formatted parts and CST-owned spans can fold the exact ID
  without recognizing literal lookalikes.
- he/she/they, all five pronoun forms, independent title choice and explicit
  reflexive choice; a partial they/them set falls back atomically.
- Only the address's title is emphasized. Resolving a different participant
  leaves the source/reference bytes unchanged.
- Invalid syntax/model/function/markup, duplicate IDs, arbitrary paths,
  dynamic markup options and excessive input do not produce partial messages.
- A prototype ProseMirror message atom survives a variant edit, JSON storage,
  source printing and Undo with its message/inline IDs unchanged.
- Canonical address suffixes preserve the surviving occurrence's ID after an
  earlier repeated phrase is removed. Exact authored title and role alias
  remain available; fuzzy/plural/possessive/multiline matches are rejected.
- Existing v1 source, semantic, permission and manifest boundaries reject new
  versions. The existing JRT fallback itself silently drops unknown nodes,
  making delivery capability negotiation mandatory before v2 publication.

A Chromium run through the Playwright CLI also passed the eight rendered
cases, including independent title/pronoun fallback, different roles, address
emphasis and each message's own fallback. It asserts actual DOM text and the
expected variable emphasis for each case. The
initial console's sole resource error was an irrelevant favicon 404; the
review rerun serves a 204 favicon and passes the same eight cases.

## Raw message envelope decision

An unmodified Pug dot block interprets `#{expression}` and `#[markup]` inside
its body. This is parsing, not execution, but would corrupt or reject valid
message payloads. Passing the payload as a JSON literal attribute shields it.

The preferred readable `message.` surface is also feasible: the prototype
lexer temporarily disables Pug interpolation while consuming that tag's
pipeless text. It preserves internal blank lines and resets ordinary Pug
behavior afterward, including with multiline JSON attributes. Production
integration must apply this mode in both bounded lexer passes and prevent
grade/variable shortcuts and annotation processing from touching the payload.
Terminal envelope newlines follow canonical source normalization. The probe
does not modify the existing v1 lexer.

## Candidate contracts for Stage 1

- Semantic format `magickli-ritual/2`, source `magickli-ritual-pug/2`, and a
  distinct `json-rich-text/2` output profile. Retain the v1 paths.
- A complete role/locale fallback declaration is authoritative for reference
  forms and selector agreement. Context layers replace a participant binding as a whole. Within that
  selected person, title fallback is independent while the coupled pronoun
  and agreement fields fall back together against document defaults.
- Typed `person` references and MF2 standalone markup share option names.
  Literal `u:id` is the MF2 identity carrier; source address shortcuts carry
  an explicit folded `#ID` suffix. Normalized printing preserves JSON meaning
  and identities, not arbitrary original spacing.
- Message bindings are explicit typed attributes, not arbitrary object-path
  access. Store the standard JSON message data model once, with bindings and
  a full-message fallback; derive source from it.
- The Pug v2 dictionary is fixed by `vocabulary.json`. Source labels do not
  depend on temple data. Dictionary changes require an explicit dialect
  revision. Its SHA-256 is
  `9cf06232c9ac45e381717685a3366a3771befbbaf2642beb33239ef9fdf715d0`.
- Runtime capability is the versioned app subset/parts contract. Pin exact
  package versions separately in compiler/build fingerprints.
- Deliver profile 2 only to a client declaring that capability. Absent
  declarations mean v1. Neither an old renderer nor a permissive raw JSON path
  is a safe downgrade. Keep new authoring disabled until every delivery and
  publication path enforces the capability check.

These proofs establish feasibility. Actual source/visual input rules, clipboard
identity repair, source diagnostics, persistence/version dispatch and delivery
negotiation remain Stage 1 work; the prototype must not be imported as a
production renderer.

## Officer-history amendment and foundation

The owner withdrew the proposed automatic 30-day context retirement. A term
ending changes default selection, not historical retention. Named terms use
actual installation dates around the equinox, with optional open ends until
the next installation is scheduled. Appointments refer to a term, office and
member, with bounds for mid-term replacements. No copied name/pronoun history
is needed for service-duration/count statistics. Ceremony performance and
substitution records remain distinct.

The pure officer-term core selects half-open intervals at an explicit instant,
retains ended appointments, rejects overlapping holders for an office and
computes clipped tenure by office/member. Eleven focused Vitest tests pass, including overlap between otherwise empty
terms, canonical office identifiers and an explicit cutoff for elapsed tenure.
It has no DB/auth/UI imports and confers no access. Persistence constraints,
admin/member-screen controls, history views and audit/redaction remain in the
later temple integration stage.

## Repository verification

- Before adding the officer core: full recorded local baseline,
  **12,130 passed, 18 skipped**, 612 passing files, 3 skipped files.
- New officer core: **7 tests passed** separately; this is additional coverage,
  not a claim that the preceding baseline discovered the new test file.
- Repository typecheck passed. Biome passed with 28 existing warnings;
  touched files passed without warnings.
- Loom wiring and adopted-skill checks passed with existing advisory messages.
- Production build passed on an unchanged retry. The first run compiled and
  generated pages, then the existing pinned Next.js security upgrade nudge
  stopped the command and explicitly allowed a retry. No dependency upgrade
  or security-check override was made; the existing advisory remains follow-up
  work outside this feature.

Stage 0 verdict: the restricted MF2/JSON/parts design is feasible. Stage 1 must
implement the production adapters and capability rollout before exposing the
new source format. This package remains an evaluation dependency; the separate
Stage 1C production adapter uses the same root-pinned version.

## Opus 5.5 high implementation review

The independent review found eight actionable issues, all addressed here: title
fallback independence; actual per-role references and selector bindings; each
message's own fallback plus diagnostics; canonical office keys and deterministic
overlap ordering; overlap validation for terms themselves; an explicit `asOfMs`
cutoff for actual tenure; correct ownership of raw Pug message blocks; and
Unicode possessive/combining-mark shortcut boundaries. Additional regressions
cover quoted ID spans, invalid declaration failures and v1-headed new tags.
The original baseline/build record above is historical; review-fix validation
is recorded in plan 085's latest implementation entry.

The production adapter also has a frozen synthetic JSON/parts fixture in
[`src/doc/fixtures`](../../src/doc/fixtures/README.md). Its Opus closure review
found no remaining code blockers; the requested final Chromium rerun passed.
Profile-2 authoring and reader delivery remain disabled pending document,
editor, compiler and versioned-wire integration.

## Source worker and editing history proof

The root-pinned browser build now includes `source-worker-browser.mjs` and a
dedicated source worker. It uses the existing Next browser assert/process shims
for the Pug stack. This standalone esbuild proof does not establish that Next's
actual worker-factory chunk works; that remains an editor integration check.

The 15 source cases run a real CodeMirror `EditorView` with UIW's `basicSetup`.
They cover incomplete input recovery, participant shortcuts, syntax-owned folds,
Undo/Redo and a negative control without retained ownership, all MF2 variants,
coalesced stale requests and main-thread timer progress during worker parsing.
The page leaves the synthetic editor mounted so folded IDs can be revealed.
The separate unit tests cover raw draft bytes and IndexedDB recovery; the browser
proof does not claim a persisted-metadata round trip.

Build from the repository root with Node 24:

```sh
node scripts/ritual-participants-feasibility/browser-build.mjs
python3 -m http.server 4187 --bind 127.0.0.1 \
  --directory output/playwright/ritual-participants-probe
```

Open the loopback page in a supported browser and check every result block.
The build reports measured worker/host bundle sizes, including the harness and
complete editor dependencies, and rejects any Pug/MF2 parser input in the host
metafile. These are not incremental application chunk sizes. Source authoring
still requires the modern-browser capability gate before activation; the reader
has its own portable Unicode contract.


## Native public-reader acceptance (A11)

This later harness executes the actual production app, app/Loom SQL/auth and
private file read path against owned synthetic services. It is separate from
the Stage0 browser prototype above. In an isolated worktree with only the tracked .env.ci placeholders,
using the repository's Node24/pnpm11 and already installed dependencies:

```sh
pnpm build
pnpm exec node --import tsx scripts/ritual-participants-feasibility/public-reader-app.mts webpack
# After the first run has completely exited:
pnpm check:turbopack
pnpm exec node --import tsx scripts/ritual-participants-feasibility/public-reader-app.mts turbopack
```

Requires a working local Docker daemon with postgres:18-bookworm already
installed, /usr/bin/minio matching the explicitly pinned hash/release in
public-reader-minio.mts, and Chromium (or CHROMIUM). It never pulls an image,
loads app env files, adopts developer services or contacts production storage.
The engine argument names the build just produced; never overwrite .next while
its acceptance server is running. Follow the active Loom resource-gate guidance
when running builds/tests on a shared machine; do not run the two matrices together.

Each invocation creates and proves an empty owned PostgreSQL database, an owned
loopback MinIO instance and a short browser TMPDIR. Auth sessions and fixtures
are synthetic; the separate test auth instance does not enable a production
login endpoint. Credentials never go in argv or printable evidence. Services,
profiles and scratch directories are removed through captured ownership, with
cleanup evidence. A SIGKILL of the controller can orphan services; a later run
always uses fresh nonces and never adopts them.

Evidence goes under ignored output/ritual-public-reader/<engine>/<nonce>/;
latest.json identifies that invocation. HTTP HTML, navigation/prefetch Flight,
image metadata, browser gates, failure phase/DOM and cleanup are separate files.
The checks distinguish local deployment-analytics404s and deliberately revoked
image/preload failures from unexpected app resource or runtime errors. A shell
prefetch is not full-content proof. The independent browser image fetch hash is
not a capture of the original IMG response body. Read plan085's A11 Stage B
record for exact cases, policy deviations and remaining activation/browser gates.

Parent evidence also records Git HEAD, binary diff and untracked input hashes
with an end-of-run comparison, plus the bundled native runner hash. This is a
procedural build/run link, not a reproducible source-to-build attestation.
`latest.json` reports PASS only after native success and verified cleanup.
The owned PostgreSQL fixture checks PID 1 affinity and its cgroup v2 CPU quota
against the parent grant; a different or unavailable enforcement path fails.

The owned public-acceptance CDP page disables HTTP cache before its first
navigation. This lets strict font checks observe full response bytes; a loaded
font revalidated through ETag can otherwise report zero decoded body bytes.
This is cold-HTTP-cache acceptance, not certification of warm-cache behavior.
The failed-font fault probe must still reach the strict font assertion.

On Linux, the shared browser helper captures the spawned root's PID/start time
and its observed descendants, and waits for those identities to stop before
removing its profile. Root exit alone does not stop late child writers. It
keeps the caller's process group so parent timeout containment still works.
This covers captured descendants, not all possible out-of-tree Crashpad daemons.
See `scripts/docs-screenshots/browser.test.ts` for the delayed-writer and unrelated
sibling regressions; the root identity comes from the spawn handle, not argv
formatting (Chromium can flatten its process title).

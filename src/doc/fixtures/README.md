# Ritual message compatibility fixture

`ritualMessageV1.json` is synthetic app-authored data produced once with
`messageformat@4.1.0`. It freezes the standard MF2 JSON model, literal inline
identities and exact English he/she/they display parts for the version-1 app
subset. It contains no temple or member data.

Dependency upgrades must pass this fixture unchanged. Do not regenerate it to
make an upgrade pass: a changed model or observable parts contract requires a
compatibility decision, an explicit adapter or a new contract version. Package
provenance and the pinned specification are recorded in
[`scripts/ritual-participants-feasibility/README.md`](../../../scripts/ritual-participants-feasibility/README.md).

## V2 browser-floor compiler and receipt fixtures

`semanticV2BrowserFloor.json` freezes nine app-authored synthetic sources and
actual compiler results from commit `2f868a32ea3335f3cd00d399f6a32c6677c6615b`,
before the version-owned Unicode correction. Its source hashes identify that
baseline. The corpus covers text/Unicode, base tasks, annotations, hall-owned
names, opaque legacy data, participant references, MF2, addresses and custom
fallback titles. It contains no outside prose or real member/temple data.

`semanticV2BrowserFloorReceipts.json` records the actual enabled SQL-v4 writer's
commands, outcomes, receipts, parent/revision/artifact rows and synthetic
principal/grant for those nine cases on that same code revision, in isolated
PGlite. Its IDs and timestamp values are synthetic fixture history. The replay
regression restores the original rows, including their request hashes, without
rewriting identities or hashing requests with current code to fabricate receipts.
It then checks current replay/selection authority and exact immutable rows.

Do not regenerate either file to make a compiler change pass. A change to V2
compiler identity must explain its exact input/runtime differences; it does not
invalidate compatible old output or authorize recompiling historical artifacts.
The golden output tuple must remain byte-identical. For a future intended output
change, make an explicit compatibility decision and retain these old fixtures.

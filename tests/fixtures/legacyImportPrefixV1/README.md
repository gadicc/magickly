# Frozen import target

These are our original migration SQL files and journal from
`1bbc6a281de837ee3449a746864d6101c3a36591`, preserved byte-for-byte against
the existing adjacent `../legacyImportPrefixV1.json` witness. This is the
closed v1 import baseline, including its original reader CHECK update.

Do not regenerate this fixture from the current app schema or journal. Current
app migrations have continued independently. `tests/legacyImportPrefix.ts`
verifies every SQL hash, timestamp, journal hash and complete manifest hash
before materializing the baseline in an owned test directory. No Git history
or external database is required at test runtime.

Operational imports still use the separately approved original checkout and
target/catalog/artifact set. This fixture is not authorization to import into
the current schema. Main's later join-code upgrade intentionally regenerates
imported codes; full-row reconciliation belongs before that upgrade. Compare
upgraded schema definitions separately, without reinterpreting an old receipt.

The journal preserves its original formatting and terminal byte because its
SHA-256 is part of the witness. A narrow Biome override disables formatting and
assists for that one file; JSON parsing and linting remain enabled.

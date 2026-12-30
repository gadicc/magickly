# Plan 085 ceremony release

## Release scope

This continues the [temple release](085-temple-release.md). The admin and
member interface has English and Hebrew text. Participant wording and
rituals are still English. There is no new activation flag.

- **Temple time zone and hemisphere** saves defaults for a temple.
  Before the first save, the admin page can suggest the zone and season
  from the administrator’s IP-derived time zone and latitude. Check both
  when travelling. The application saves neither coordinates nor country.
  A temple without saved settings still uses northern seasons. Without
  a saved zone, a new installation starts blank and a new ceremony uses
  UTC. Each event keeps its own zone when defaults change.
- In temple administration, choose **Ceremonies**, create a draft for an
  eligible ritual and set the performance time and time zone. A draft
  starts with ritual fallbacks. Review office defaults for the scheduled
  time, make substitutions, save, then confirm publication. A member
  assignment never grants ritual access.
- In participant settings, permission to keep copies in ceremonies starts
  off for each enrollment, including a rejoin. Only the member can enable
  it. Changing saved settings leaves published versions alone. Revoking
  that permission or ending the membership withdraws whole versions
  containing copies linked to it.
- Wording entered directly by an admin is independent of permission to
  copy member settings. Erase it using **Manage ceremony privacy**.
  Erasure can withdraw multiple versions. Keep personal details out of
  event labels. Label edits affect discovery immediately.
- On the matching participant-enabled ritual, **Choose a ceremony**
  lists the latest published version per ceremony for an eligible
  member. A withdrawn latest version hides the ceremony even if older
  copies remain. Switching is explicit. It leaves the reader's own
  settings and unfinished edits under their control.
- The choice belongs to this reading. The reader checks access and
  matches the exact artifact, revision and payload. A disconnected
  reading can keep a copy until the next check or authorization expiry
  (at most 14 days). There is no persistent ceremony cache. Withdrawal
  cannot recall exported or printed copies.

## Migration history

The reader flow comes from the work through `94a6ef65`. Preserve the SQL
bytes from the combined tree at `e7359840` and append only the ceremony
changes to the shipped history and local hemisphere migration.

| Earlier number | Integrated migration | Journal timestamp |
| --- | --- | --- |
| 0039 | 0041_temple_ceremonies | 1798618578080 |
| 0040 | 0042_temple_ceremony_entered_forms | 1798618578081 |
| 0041 | 0043_temple_ceremony_admin | 1798618578082 |

Migration `0044_temple_time_zone` (1798631790598) adds the nullable zone
to the settings table without backfilling any temple.

The [migration fixture](../tests/fixtures/mainMigrationPrefix20261224.json)
pins the SQL hashes. Snapshots continue from 0040. The importer stays
frozen at 30 migrations and 48 tables. Before integrating translation
work, verify each applied journal and move only unpublished migrations
to indices starting at 45 after the last timestamp above.

## Checks before deployment

Local dev has all 45 journal entries. The upgrade created no ceremonies
or consents. A synthetic local ceremony was added later for browser
checks. The disposable PostgreSQL 18 `officer-history` profile covers
the history upgrade and the ceremony services using restricted roles.
See the [native rehearsal](../scripts/ritual-upgrade-native/README.md).

Before a push, review the exact release tree against the deployed
commit, excluding unrelated changes. Verify the target journal and
privileges separately. Apply all pending changes through 0044 before
serving this code. Rolling back application code leaves the consent and
departure triggers installed. The release workflow handles migrations before promotion.

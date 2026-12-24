import { isolateHistory, redoDepth } from "@codemirror/commands";
import type { EditorState, TransactionSpec } from "@codemirror/state";
import type { RitualPugV2IdentityProjection } from "./ritualPugV2IdentityEdits";
import {
  type captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityRevision,
  seedRitualSourceIdentities,
} from "./ritualSourceIdentities";

/** The synchronous editor boundary; account/composition/pending guards live in the host. */
export interface RitualSourceProjectionHost {
  readonly state: EditorState;
  readonly composing: boolean;
  readonly compositionStarted?: boolean;
  dispatch(spec: TransactionSpec): void;
}

/**
 * Apply a same-origin worker result only to its exact editable buffer. Seed the
 * pre-insertion ownership separately so Undo can remove ID text without losing
 * its identity. After Undo/Redo, use writeIds=false: parsing must preserve Redo.
 * Check current() again before adopting the returned semantic model in the host.
 */
export function applyRitualSourceV2Projection(
  host: RitualSourceProjectionHost,
  projection: Omit<RitualPugV2IdentityProjection, "document">,
  requested: Pick<
    ReturnType<typeof captureRitualSourceIdentitySnapshot>,
    "document" | "ownership"
  >,
  current: () => boolean,
  writeIds: boolean,
): boolean {
  const matches = (source: string) =>
    current() &&
    !host.composing &&
    !host.compositionStarted &&
    !host.state.readOnly &&
    host.state.doc.toString() === source;
  if (
    host.state.doc !== requested.document ||
    ritualSourceIdentityRevision(host.state) !== requested.ownership ||
    !matches(projection.baseSource)
  )
    return false;
  // Metadata-only transactions do not create an Undo event or clear Redo.
  const base = seedRitualSourceIdentities(
    projection.baseIdentities,
    projection.baseSource.length,
  );
  host.dispatch({ effects: base });
  if (
    host.state.doc !== requested.document ||
    ritualSourceIdentityRevision(host.state) !== base.value ||
    !matches(projection.baseSource)
  )
    return false;
  const touchesSelection = projection.changes.some((change) =>
    host.state.selection.ranges.some(
      (range) => range.from <= change.from && change.from <= range.to,
    ),
  );
  if (
    writeIds &&
    projection.changes.length &&
    redoDepth(host.state) === 0 &&
    !touchesSelection
  ) {
    const written = seedRitualSourceIdentities(
      projection.identities,
      projection.source.length,
    );
    host.dispatch({
      changes: projection.changes,
      effects: written,
      annotations: isolateHistory.of("full"),
    });
    return (
      ritualSourceIdentityRevision(host.state) === written.value &&
      matches(projection.source)
    );
  }
  return matches(projection.baseSource);
}

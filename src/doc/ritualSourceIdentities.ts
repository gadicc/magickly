import { invertedEffects } from "@codemirror/commands";
import {
  type EditorState,
  type Extension,
  MapMode,
  type Range,
  RangeSet,
  RangeValue,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state";
import {
  type RitualSourceIdentity,
  readRitualSourceIdentities,
} from "./ritualSourceIdentityContract";

export type { RitualSourceIdentity } from "./ritualSourceIdentityContract";

class IdentityPoint extends RangeValue {
  override point = true;
  override startSide = -1;
  override endSide = -1;
  override mapMode = MapMode.TrackBefore;
  constructor(readonly id: string) {
    super();
    Object.freeze(this);
  }
  override eq(other: RangeValue) {
    return other instanceof IdentityPoint && other.id === this.id;
  }
}

const restore = StateEffect.define<RangeSet<IdentityPoint>>({
  map: (value, changes) => value.map(changes),
});
const seed = StateEffect.define<RangeSet<IdentityPoint>>({
  map: (value, changes) => value.map(changes),
});
const ownership = StateField.define<RangeSet<IdentityPoint>>({
  create: () => RangeSet.empty,
  update(value, transaction) {
    // A grouped history event can contain many snapshots. Only the last one
    // determines the result; scanning every snapshot costs O(nodes * keystrokes).
    for (let index = transaction.effects.length - 1; index >= 0; index--) {
      const effect = transaction.effects[index];
      if (effect.is(restore) || effect.is(seed)) {
        if (effect.value.iter(transaction.newDoc.length + 1).value)
          throw new TypeError(
            "Source identity snapshot does not match this buffer",
          );
        // Both runtime effect types carry the same TypeScript payload type.
        const historical = effect.value;
        if (effect.is(seed)) return historical;
        // A worker may have assigned IDs after this history event was created.
        // Keep surviving late ownership that the older snapshot cannot know.
        // Historical identity/position wins on either kind of collision.
        const points: Range<IdentityPoint>[] = [];
        const ids = new Set<string>(),
          positions = new Set<number>();
        for (const cursor = historical.iter(); cursor.value; cursor.next()) {
          points.push(cursor.value.range(cursor.from));
          ids.add(cursor.value.id);
          positions.add(cursor.from);
        }
        const mapped = value.map(transaction.changes);
        for (const cursor = mapped.iter(); cursor.value; cursor.next()) {
          if (ids.has(cursor.value.id) || positions.has(cursor.from)) continue;
          points.push(cursor.value.range(cursor.from));
          ids.add(cursor.value.id);
          positions.add(cursor.from);
        }
        return RangeSet.of(points, true);
      }
    }
    return value.map(transaction.changes);
  },
});

/**
 * Include beside CodeMirror's history. Public inverted effects preserve ownership
 * through grouped/separate identity edits, Undo, Redo and mapped non-history edits.
 */
export const ritualSourceIdentityHistory: Extension = [
  ownership,
  invertedEffects.of((transaction) =>
    transaction.docChanged
      ? [restore.of(transaction.startState.field(ownership))]
      : [],
  ),
];

/** Own a checked snapshot effect for the document length at which it will apply. */
export function seedRitualSourceIdentities(
  identities: readonly RitualSourceIdentity[],
  documentLength: number,
) {
  const owned = readRitualSourceIdentities(identities, documentLength);
  if (!owned) throw new TypeError("Invalid source identity snapshot");
  const points = owned.map((entry) =>
    new IdentityPoint(entry.id).range(entry.at),
  );
  return seed.of(RangeSet.of(points, true));
}

/** Seed a fresh editor state before plugins/ready callbacks can read its ownership. */
export function initializeRitualSourceIdentities(
  initial: () => {
    readonly source: string;
    readonly identities: readonly RitualSourceIdentity[];
  },
): Extension {
  return ownership.init((state) => {
    const snapshot = initial();
    if (state.doc.toString() !== snapshot.source.replace(/\r\n?/g, "\n"))
      return RangeSet.empty;
    return seedRitualSourceIdentities(snapshot.identities, state.doc.length)
      .value;
  });
}

/** Serialize owned current-buffer metadata for an account-scoped draft snapshot. */
export function ritualSourceIdentities(
  state: EditorState,
): readonly RitualSourceIdentity[] {
  const values = state.field(ownership, false);
  if (!values) throw new TypeError("Source identity history is unavailable");
  const result: RitualSourceIdentity[] = [];
  for (const cursor = values.iter(); cursor.value; cursor.next())
    result.push(Object.freeze({ at: cursor.from, id: cursor.value.id }));
  return Object.freeze(result);
}

/** Opaque, immutable host-only token; metadata-only changes invalidate older work too. */
export function ritualSourceIdentityRevision(state: EditorState): object {
  return state.field(ownership);
}

/**
 * Capture buffer, revision and ownership from ONE immutable CodeMirror state.
 * Use this on edits for worker requests and draft writes; do not pair separately
 * read React state with newer ownership offsets. The editor uses CM's default
 * line separator, so offsets are LF/UTF16. An untouched recovered raw buffer
 * remains in its draft until a real edit, rather than being replaced on mount.
 * document/ownership are host-only revision handles: never post or persist them.
 */
export function captureRitualSourceIdentitySnapshot(state: EditorState): {
  readonly document: Text;
  readonly ownership: object;
  readonly sourceBuffer: string;
  readonly sourceIdentities: readonly RitualSourceIdentity[];
} {
  return Object.freeze({
    document: state.doc,
    ownership: ritualSourceIdentityRevision(state),
    sourceBuffer: state.doc.toString(),
    sourceIdentities: ritualSourceIdentities(state),
  });
}

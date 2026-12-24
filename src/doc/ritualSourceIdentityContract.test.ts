import { EditorState } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentityHistory,
  seedRitualSourceIdentities,
} from "./ritualSourceIdentities";
import {
  isBoundedRitualSourceV2,
  RITUAL_SOURCE_MAX_IDENTITIES,
  RITUAL_SOURCE_V2_MAX_BYTES,
  readRitualSourceIdentities,
} from "./ritualSourceIdentityContract";

const id = "Person0000000001",
  other = "Person0000000002";
describe("source ownership snapshot boundary", () => {
  it("rejects malformed hints without invoking accessors", () => {
    const getter = vi.fn(() => ({ at: 0, id }));
    const indexGetter = [];
    Object.defineProperty(indexGetter, "0", { enumerable: true, get: getter });
    const extra = [{ at: 0, id }];
    Object.assign(extra, { extra: true });
    class Entry {
      at = 0;
      id = id;
    }
    const malformed = [
      [{ at: -0, id }],
      [{ at: -1, id }],
      [{ at: 0.5, id }],
      [
        { at: 1, id },
        { at: 0, id: other },
      ],
      [
        { at: 0, id },
        { at: 1, id },
      ],
      [
        { at: 0, id },
        { at: 0, id: other },
      ],
      [{ at: 0, id, extra: true }],
      [new Entry()],
      [
        {
          get at() {
            getter();
            return 0;
          },
          id,
        },
      ],
      indexGetter,
      Array(1),
      extra,
      Array(RITUAL_SOURCE_MAX_IDENTITIES + 1).fill({ at: 0, id }),
    ];
    for (const value of malformed)
      expect(readRitualSourceIdentities(value, 10)).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });

  it("captures revision, normalized source and owned hints from one immutable state", () => {
    let state = EditorState.create({
      doc: "note\r\nwords\rnext",
      extensions: [ritualSourceIdentityHistory],
    });
    state = state.update({
      effects: seedRitualSourceIdentities([{ at: 4, id }], state.doc.length),
    }).state;
    const snapshot = captureRitualSourceIdentitySnapshot(state);
    expect(snapshot.document).toBe(state.doc);
    expect(snapshot.sourceBuffer).toBe("note\nwords\nnext");
    expect(snapshot.sourceIdentities).toStrictEqual([{ at: 4, id }]);
    state = state.update({ changes: { from: 0, insert: "!" } }).state;
    expect(
      captureRitualSourceIdentitySnapshot(state).sourceIdentities,
    ).toStrictEqual([{ at: 5, id }]);
    expect(snapshot.sourceBuffer).toBe("note\nwords\nnext");
    expect(snapshot.sourceIdentities).toStrictEqual([{ at: 4, id }]);
  });

  it("shares the input and projected source byte bound, including multibyte text", () => {
    expect(
      isBoundedRitualSourceV2("x".repeat(RITUAL_SOURCE_V2_MAX_BYTES)),
    ).toBe(true);
    expect(
      isBoundedRitualSourceV2("x".repeat(RITUAL_SOURCE_V2_MAX_BYTES + 1)),
    ).toBe(false);
    expect(
      isBoundedRitualSourceV2("א".repeat(RITUAL_SOURCE_V2_MAX_BYTES / 2)),
    ).toBe(true);
    expect(
      isBoundedRitualSourceV2("א".repeat(RITUAL_SOURCE_V2_MAX_BYTES / 2 + 1)),
    ).toBe(false);
  });
});

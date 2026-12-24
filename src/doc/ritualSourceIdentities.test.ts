import {
  history,
  isolateHistory,
  redo,
  undo,
  undoDepth,
} from "@codemirror/commands";
import { EditorState, Transaction } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { materializeRitualPugV2Ids } from "./ritualPugV2IdentityEdits";
import {
  ritualSourceIdentities,
  ritualSourceIdentityHistory,
  seedRitualSourceIdentities,
} from "./ritualSourceIdentities";

const id = "Person0000000001";
function fixture(source = "note ") {
  let state = EditorState.create({
    doc: source,
    extensions: [history(), ritualSourceIdentityHistory],
  });
  return {
    get state() {
      return state;
    },
    dispatch(transaction: Transaction) {
      state = transaction.state;
    },
  };
}

describe("source identity ownership history", () => {
  it("retains a late seed when Undo changes a different surviving node", () => {
    const head = "//- magickli-ritual-pug 2\n";
    const view = fixture(head + "note#Other00000000001 other\n");
    view.dispatch(
      view.state.update({
        changes: { from: head.length, insert: "note first\n" },
        annotations: isolateHistory.of("full"),
      }),
    );
    const beforeOtherEdit = view.state.doc.toString();
    view.dispatch(
      view.state.update({
        changes: { from: view.state.doc.length - 1, insert: " edit" },
        annotations: isolateHistory.of("full"),
      }),
    );
    const late = materializeRitualPugV2Ids(view.state.doc.toString());
    const first = late.baseIdentities[0];
    view.dispatch(
      view.state.update({
        effects: seedRitualSourceIdentities(
          late.baseIdentities,
          view.state.doc.length,
        ),
      }),
    );
    undo(view);
    expect(view.state.doc.toString()).toBe(beforeOtherEdit);
    const undone = materializeRitualPugV2Ids(
      view.state.doc.toString(),
      ritualSourceIdentities(view.state),
    );
    expect(undone.baseIdentities[0].id).toBe(first.id);
    redo(view);
    const redone = materializeRitualPugV2Ids(
      view.state.doc.toString(),
      ritualSourceIdentities(view.state),
    );
    expect(redone.baseIdentities[0].id).toBe(first.id);
  });

  it("keeps the original token's identity when new content is inserted at its end", () => {
    const head = "//- magickli-ritual-pug 2\n";
    const source = head + "note A\n",
      view = fixture(source);
    const projection = materializeRitualPugV2Ids(source);
    const retained = projection.baseIdentities[0];
    view.dispatch(
      view.state.update({
        effects: seedRitualSourceIdentities(
          projection.baseIdentities,
          source.length,
        ),
      }),
    );
    view.dispatch(
      view.state.update({
        changes: { from: retained.at, insert: " words" },
        userEvent: "input.paste",
      }),
    );
    expect(ritualSourceIdentities(view.state)).toEqual(
      projection.baseIdentities,
    );
    const next = materializeRitualPugV2Ids(
      view.state.doc.toString(),
      ritualSourceIdentities(view.state),
    );
    expect(next.source).toContain(`note#${retained.id} words A`);
  });

  it("preserves real Pug identities after Undo removes their written ID tokens", () => {
    const settings = createEnglishParticipantSettings({
      title: "Frater",
      preset: "he",
    });
    const head = `//- magickli-ritual-pug 2\ndeclareParticipant#Declaration00001(role="stolistes",locale="en",settings=${JSON.stringify(settings)})/\n`;
    const view = fixture(head);
    const initial = materializeRitualPugV2Ids(head);
    view.dispatch(
      view.state.update({
        effects: seedRitualSourceIdentities(initial.identities, head.length),
      }),
    );
    view.dispatch(
      view.state.update({
        changes: { from: head.length, insert: "note Frater Stolistes\n" },
        userEvent: "input.paste",
      }),
    );
    const projection = materializeRitualPugV2Ids(
      view.state.doc.toString(),
      ritualSourceIdentities(view.state),
    );
    view.dispatch(
      view.state.update({
        effects: seedRitualSourceIdentities(
          projection.baseIdentities,
          projection.baseSource.length,
        ),
      }),
    );
    view.dispatch(
      view.state.update({
        changes: projection.changes,
        effects: seedRitualSourceIdentities(
          projection.identities,
          projection.source.length,
        ),
        annotations: isolateHistory.of("before"),
      }),
    );
    undo(view);
    expect(view.state.doc.toString()).toBe(projection.baseSource);
    expect(
      materializeRitualPugV2Ids(
        view.state.doc.toString(),
        ritualSourceIdentities(view.state),
      ).source,
    ).toBe(projection.source);
    undo(view);
    expect(view.state.doc.toString()).toBe(head);
    redo(view);
    expect(
      materializeRitualPugV2Ids(
        view.state.doc.toString(),
        ritualSourceIdentities(view.state),
      ).document,
    ).toEqual(projection.document);
    redo(view);
    expect(view.state.doc.toString()).toBe(projection.source);
    expect(ritualSourceIdentities(view.state)).toEqual(projection.identities);
  });

  it.each([false, true])(
    "restores exact IDs through grouped/separate insertion Undo and Redo (separate=%s)",
    (separate) => {
      const view = fixture();
      view.dispatch(
        view.state.update({
          changes: { from: 5, insert: "Frater Stolistes" },
          userEvent: "input.type",
        }),
      );
      const at = view.state.doc.length;
      view.dispatch(
        view.state.update({
          effects: seedRitualSourceIdentities(
            [{ at, id }],
            view.state.doc.length,
          ),
        }),
      );
      view.dispatch(
        view.state.update({
          changes: { from: at, insert: `#${id}` },
          effects: seedRitualSourceIdentities(
            [{ at, id }],
            view.state.doc.length + id.length + 1,
          ),
          annotations: separate ? isolateHistory.of("before") : [],
        }),
      );
      undo(view);
      if (separate) {
        expect(view.state.doc.toString()).toBe("note Frater Stolistes");
        expect(ritualSourceIdentities(view.state)).toEqual([{ at, id }]);
        undo(view);
      }
      expect(view.state.doc.toString()).toBe("note ");
      expect(ritualSourceIdentities(view.state)).toEqual([]);
      redo(view);
      expect(ritualSourceIdentities(view.state)).toEqual([{ at, id }]);
      if (separate) redo(view);
      expect(view.state.doc.toString()).toBe(`note Frater Stolistes#${id}`);
      expect(ritualSourceIdentities(view.state)).toEqual([{ at, id }]);
    },
  );

  it("maps ownership with edits and restores deleted ownership on Undo", () => {
    const view = fixture("note x");
    view.dispatch(
      view.state.update({
        effects: seedRitualSourceIdentities(
          [{ at: 4, id }],
          view.state.doc.length,
        ),
      }),
    );
    expect(undoDepth(view.state)).toBe(0);
    view.dispatch(view.state.update({ changes: { from: 4, insert: "X" } }));
    expect(ritualSourceIdentities(view.state)).toEqual([{ at: 4, id }]);
    undo(view);
    expect(ritualSourceIdentities(view.state)).toEqual([{ at: 4, id }]);
    view.dispatch(
      view.state.update({
        changes: { from: 0, to: view.state.doc.length },
        annotations: isolateHistory.of("before"),
      }),
    );
    expect(ritualSourceIdentities(view.state)).toEqual([]);
    undo(view);
    expect(ritualSourceIdentities(view.state)).toEqual([{ at: 4, id }]);
    redo(view);
    expect(ritualSourceIdentities(view.state)).toEqual([]);
  });

  it("maps history's ownership effects through non-history changes", () => {
    const view = fixture();
    view.dispatch(
      view.state.update({
        changes: { from: 5, insert: "Frater Stolistes" },
        userEvent: "input.type",
      }),
    );
    const at = view.state.doc.length;
    view.dispatch(
      view.state.update({
        effects: seedRitualSourceIdentities(
          [{ at, id }],
          view.state.doc.length,
        ),
      }),
    );
    view.dispatch(
      view.state.update({
        changes: { from: at, insert: `#${id}` },
        effects: seedRitualSourceIdentities(
          [{ at, id }],
          view.state.doc.length + id.length + 1,
        ),
        annotations: isolateHistory.of("before"),
      }),
    );
    view.dispatch(
      view.state.update({
        changes: { from: 0, insert: "!" },
        annotations: Transaction.addToHistory.of(false),
      }),
    );
    undo(view);
    expect(view.state.doc.toString()).toBe("!note Frater Stolistes");
    expect(ritualSourceIdentities(view.state)).toEqual([{ at: at + 1, id }]);
    undo(view);
    expect(view.state.doc.toString()).toBe("!note ");
    redo(view);
    redo(view);
    expect(view.state.doc.toString()).toBe(`!note Frater Stolistes#${id}`);
    expect(ritualSourceIdentities(view.state)).toEqual([{ at: at + 1, id }]);
  });

  it("owns snapshots and refuses malformed, duplicate or stale positions without getters", () => {
    const view = fixture("note x");
    const input = [{ at: 4, id }];
    const effect = seedRitualSourceIdentities(input, view.state.doc.length);
    input[0].at = 0;
    view.dispatch(view.state.update({ effects: effect }));
    const snapshot = ritualSourceIdentities(view.state);
    expect(snapshot).toEqual([{ at: 4, id }]);
    expect(Object.isFrozen(snapshot[0])).toBe(true);
    for (const entries of [
      [{ at: -1, id }],
      [
        { at: 1, id },
        { at: 2, id },
      ],
      [
        { at: 1, id },
        { at: 1, id: "Person0000000002" },
      ],
      [{ at: 1, id: "invalid" }],
    ])
      expect(() =>
        seedRitualSourceIdentities(entries, view.state.doc.length),
      ).toThrow();
    const getter = vi.fn(() => 1);
    expect(() =>
      seedRitualSourceIdentities(
        [
          {
            get at() {
              return getter();
            },
            id,
          },
        ],
        6,
      ),
    ).toThrow();
    expect(getter).not.toHaveBeenCalled();
    expect(() =>
      view.dispatch(
        view.state.update({
          effects: seedRitualSourceIdentities([{ at: 7, id }], 7),
        }),
      ),
    ).toThrow(/does not match/);
  });
});

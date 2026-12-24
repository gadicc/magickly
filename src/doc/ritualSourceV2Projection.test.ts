import {
  history,
  isolateHistory,
  redo,
  redoDepth,
  undo,
} from "@codemirror/commands";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { materializeRitualPugV2Ids } from "./ritualPugV2IdentityEdits";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentities,
  ritualSourceIdentityHistory,
  seedRitualSourceIdentities,
} from "./ritualSourceIdentities";
import { applyRitualSourceV2Projection } from "./ritualSourceV2Projection";

const head = "//- magickli-ritual-pug 2\n";
function fixture(source = head) {
  return {
    state: EditorState.create({
      doc: source,
      extensions: [history(), ritualSourceIdentityHistory],
    }),
    composing: false,
    afterDispatch: () => {},
    dispatch(spec: TransactionSpec) {
      this.state = this.state.update(spec).state;
      this.afterDispatch();
    },
  };
}

describe("guarded worker projection application", () => {
  it("rejects old results after a metadata-only seed with the same Text object", () => {
    const view = fixture(head + "note words");
    const requested = captureRitualSourceIdentitySnapshot(view.state);
    const older = materializeRitualPugV2Ids(requested.sourceBuffer);
    const newer = materializeRitualPugV2Ids(requested.sourceBuffer);
    expect(
      applyRitualSourceV2Projection(view, newer, requested, () => true, false),
    ).toBe(true);
    expect(view.state.doc).toBe(requested.document);
    expect(
      applyRitualSourceV2Projection(view, older, requested, () => true, true),
    ).toBe(false);
    expect(ritualSourceIdentities(view.state)).toEqual(newer.baseIdentities);
  });

  it("rejects metadata changes made by a callback during the seed dispatch", () => {
    const view = fixture(head + "note words");
    const requested = captureRitualSourceIdentitySnapshot(view.state);
    const projection = materializeRitualPugV2Ids(requested.sourceBuffer);
    view.afterDispatch = () => {
      view.state = view.state.update({
        effects: seedRitualSourceIdentities([], view.state.doc.length),
      }).state;
    };
    expect(
      applyRitualSourceV2Projection(
        view,
        projection,
        requested,
        () => true,
        true,
      ),
    ).toBe(false);
    expect(view.state.doc).toBe(requested.document);
  });

  it("rejects an A-B-A text-equal reply by the captured document revision", () => {
    const view = fixture(head + "note words");
    const requested = captureRitualSourceIdentitySnapshot(view.state);
    const projection = materializeRitualPugV2Ids(requested.sourceBuffer);
    view.dispatch({
      changes: { from: requested.document.length, insert: "!" },
    });
    undo({
      state: view.state,
      dispatch: (tr) => {
        view.state = tr.state;
      },
    });
    expect(view.state.doc.toString()).toBe(projection.baseSource);
    expect(view.state.doc).not.toBe(requested.document);
    const before = redoDepth(view.state);
    expect(
      applyRitualSourceV2Projection(
        view,
        projection,
        requested,
        () => true,
        true,
      ),
    ).toBe(false);
    expect(redoDepth(view.state)).toBe(before);
  });

  it("defers text at selection boundaries and preserves the exact Text object for metadata", () => {
    const view = fixture(head + "note words");
    const projection = materializeRitualPugV2Ids(view.state.doc.toString());
    const at = projection.changes[0].from;
    for (const selection of [
      { anchor: at },
      { anchor: at - 1, head: at + 1 },
    ]) {
      view.dispatch({ selection });
      const requested = captureRitualSourceIdentitySnapshot(view.state);
      expect(
        applyRitualSourceV2Projection(
          view,
          projection,
          requested,
          () => true,
          true,
        ),
      ).toBe(true);
      expect(view.state.doc).toBe(requested.document);
      expect(ritualSourceIdentities(view.state)).toEqual(
        projection.baseIdentities,
      );
    }
  });

  it("retains Redo when a parse follows Undo of written IDs", () => {
    const view = fixture();
    view.dispatch({
      changes: { from: head.length, insert: "note words" },
      annotations: isolateHistory.of("full"),
    });
    const projection = materializeRitualPugV2Ids(view.state.doc.toString());
    expect(
      applyRitualSourceV2Projection(
        view,
        projection,
        captureRitualSourceIdentitySnapshot(view.state),
        () => true,
        true,
      ),
    ).toBe(true);
    undo({
      state: view.state,
      dispatch: (tr) => {
        view.state = tr.state;
      },
    });
    expect(view.state.doc.toString()).toBe(projection.baseSource);
    const before = redoDepth(view.state);
    expect(before).toBeGreaterThan(0);
    const parsed = materializeRitualPugV2Ids(
      view.state.doc.toString(),
      ritualSourceIdentities(view.state),
    );
    expect(parsed.document).toEqual(projection.document);
    expect(
      applyRitualSourceV2Projection(
        view,
        parsed,
        captureRitualSourceIdentitySnapshot(view.state),
        () => true,
        false,
      ),
    ).toBe(true);
    expect(view.state.doc.toString()).toBe(projection.baseSource);
    expect(redoDepth(view.state)).toBe(before);
    redo({
      state: view.state,
      dispatch: (tr) => {
        view.state = tr.state;
      },
    });
    expect(view.state.doc.toString()).toBe(projection.source);
    expect(ritualSourceIdentities(view.state)).toEqual(projection.identities);
  });

  it("refuses stale, composing, locked and wrong-generation results", () => {
    const projection = materializeRitualPugV2Ids(head + "note words");
    const stale = fixture(head + "note newer"),
      composing = fixture(projection.baseSource),
      locked = fixture(projection.baseSource),
      switched = fixture(projection.baseSource);
    composing.composing = true;
    locked.state = EditorState.create({
      doc: projection.baseSource,
      extensions: [ritualSourceIdentityHistory, EditorState.readOnly.of(true)],
    });
    for (const view of [stale, composing, locked, switched]) {
      const state = view.state;
      expect(
        applyRitualSourceV2Projection(
          view,
          projection,
          captureRitualSourceIdentitySnapshot(view.state),
          () => view !== switched,
          true,
        ),
      ).toBe(false);
      expect(view.state).toBe(state);
    }
  });

  it("rechecks account and buffer after the metadata seed before applying text", () => {
    const projection = materializeRitualPugV2Ids(head + "note words");
    const view = fixture(projection.baseSource);
    let current = true;
    view.afterDispatch = () => {
      current = false;
    };
    expect(
      applyRitualSourceV2Projection(
        view,
        projection,
        captureRitualSourceIdentitySnapshot(view.state),
        () => current,
        true,
      ),
    ).toBe(false);
    expect(view.state.doc.toString()).toBe(projection.baseSource);
    current = true;
    view.afterDispatch = () => {
      view.state = view.state.update({
        changes: { from: view.state.doc.length, insert: "!" },
      }).state;
    };
    expect(
      applyRitualSourceV2Projection(
        view,
        projection,
        captureRitualSourceIdentitySnapshot(view.state),
        () => current,
        true,
      ),
    ).toBe(false);
    expect(view.state.doc.toString()).toBe(projection.baseSource + "!");
  });

  it("does not approve semantic adoption if the account changes during insertion", () => {
    const projection = materializeRitualPugV2Ids(head + "note words"),
      view = fixture(projection.baseSource);
    let current = true;
    view.afterDispatch = () => {
      if (view.state.doc.toString() === projection.source) current = false;
    };
    expect(
      applyRitualSourceV2Projection(
        view,
        projection,
        captureRitualSourceIdentitySnapshot(view.state),
        () => current,
        true,
      ),
    ).toBe(false);
  });
});

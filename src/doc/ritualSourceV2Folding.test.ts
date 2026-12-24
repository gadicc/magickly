import { EditorState } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import {
  ritualSourceV2Folding,
  seedRitualSourceV2FoldRanges,
} from "./ritualSourceV2Folding";

describe("worker-owned source identity folding", () => {
  it("checks only affected folds during an ordinary edit in a large source", () => {
    const field = ritualSourceV2Folding();
    const lines = Array.from(
      { length: 1000 },
      (_, index) => `note#${String(index).padStart(16, "0")} words\n`,
    );
    const source = lines.join("");
    let offset = 0;
    const ranges = lines.map((line, index) => {
      const range = {
        from: offset + 4,
        to: offset + 21,
        id: String(index).padStart(16, "0"),
      };
      offset += line.length;
      return range;
    });
    let state = EditorState.create({ doc: source, extensions: [field] });
    state = state.update({
      effects: seedRitualSourceV2FoldRanges(source, ranges),
    }).state;
    const transaction = state.update({ changes: { from: 6, insert: "X" } });
    const slices = vi.spyOn(transaction.newDoc, "sliceString");
    try {
      state = transaction.state;
      expect(state.field(field).decorations.size).toBe(999);
      expect(slices.mock.calls.length).toBeLessThan(10);
    } finally {
      slices.mockRestore();
    }
  });

  it("keeps exact Pug and MF2 spans through edits and rejects stale worker ranges", () => {
    const field = ritualSourceV2Folding();
    const source = "note#Note000000000001 {#person u:id=Person0000000001 /}";
    const ranges = [
      { from: 4, to: 21, id: "Note000000000001" },
      { from: 31, to: 52, id: "Person0000000001" },
    ];
    let state = EditorState.create({ doc: source, extensions: [field] });
    expect(state.field(field).decorations.size).toBe(0);
    const effect = seedRitualSourceV2FoldRanges(source, ranges);
    ranges[0].from = 0;
    state = state.update({ effects: effect }).state;
    expect(state.field(field).decorations.size).toBe(2);
    const widgets: { id: string; literal: string }[] = [];
    state
      .field(field)
      .decorations.between(0, source.length, (_from, _to, decoration) => {
        widgets.push(decoration.spec.widget);
      });
    expect(widgets.map((widget) => widget.literal)).toEqual([
      "#Note000000000001",
      "u:id=Person0000000001",
    ]);
    state = state.update({ changes: { from: 0, insert: "!" } }).state;
    const before = state.field(field).decorations;
    state = state.update({
      effects: seedRitualSourceV2FoldRanges(source, []),
    }).state;
    expect(state.field(field).decorations).toBe(before);
    state = state.update({ changes: { from: 6, insert: "X" } }).state;
    expect(state.field(field).decorations.size).toBe(1);
    expect(state.doc.toString()).toContain("#XNote000000000001");
  });
});

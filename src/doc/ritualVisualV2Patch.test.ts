// @vitest-environment jsdom
import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { expect, it } from "vitest";
import { prepareRitualVisualV2Metadata } from "./ritualVisualV2Metadata";
import { patchRitualVisualV2Metadata } from "./ritualVisualV2Patch";
import {
  ritualVisualV2Schema as schema,
  semanticV2FromTiptap,
} from "./tiptapRitualV2";

const bold = schema.marks.ritualBoldV2;
it("patches atom IDs with AttrSteps and retains the exact NodeSelection", () => {
  const atom = schema.nodes.ritualAtomV2.create({
      id: "Rule000000000001",
      tag: "hr",
      attrs: {},
    }),
    doc = schema.nodes.doc.create(null, [atom, atom]);
  const state = EditorState.create({
      schema,
      doc,
      selection: NodeSelection.create(doc, 1),
    }),
    before = JSON.stringify(doc.toJSON()),
    prepared = prepareRitualVisualV2Metadata(doc.toJSON())!;
  const tr = patchRitualVisualV2Metadata(state, prepared.content)!;
  expect(tr).not.toBeNull();
  expect(tr.steps.every((step) => step.toJSON().stepType === "attr")).toBe(
    true,
  );
  const next = state.apply(tr);
  expect(next.selection).toBeInstanceOf(NodeSelection);
  expect(next.selection.from).toBe(1);
  expect(next.selection.$from.nodeAfter!.attrs.id).not.toBe(atom.attrs.id);
  expect(JSON.stringify(doc.toJSON())).toBe(before);
  expect(prepareRitualVisualV2Metadata(next.doc.toJSON())!.changed).toBe(false);
});
it("updates tracked text marks without replacing text or losing the selection", () => {
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, [
      schema.text("a", [bold.create({ id: null })]),
      schema.text("b", [bold.create({ id: "Bold000000000001" })]),
    ]),
  ]);
  const state = EditorState.create({
      schema,
      doc,
      selection: TextSelection.create(doc, 2),
    }),
    prepared = prepareRitualVisualV2Metadata(doc.toJSON())!;
  const tr = patchRitualVisualV2Metadata(state, prepared.content)!;
  expect(tr).not.toBeNull();
  const next = state.apply(tr);
  expect(next.doc.textContent).toBe("ab");
  expect(next.selection.from).toBe(2);
  expect(
    prepareRitualVisualV2Metadata(next.doc.toJSON(), () => {
      throw Error("No drift");
    })!.changed,
  ).toBe(false);
  expect(semanticV2FromTiptap(next.doc.toJSON()).nodes).toHaveLength(1);
});
it("preserves stored formatting marks when a new paragraph break ID needs patching", () => {
  const doc = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, schema.text("one")),
      schema.nodes.paragraph.create(null, schema.text("two")),
    ]),
    marks = [bold.create({ id: null })];
  const state = EditorState.create({ schema, doc, storedMarks: marks }),
    prepared = prepareRitualVisualV2Metadata(doc.toJSON())!;
  const tr = patchRitualVisualV2Metadata(state, prepared.content)!;
  expect(tr).not.toBeNull();
  expect(tr.storedMarks).toEqual(marks);
  expect(state.apply(tr).storedMarks).toEqual(marks);
});
it("discards a prepared result for a different text tree without touching live state", () => {
  const doc = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, schema.text("Original")),
    ]),
    state = EditorState.create({ schema, doc }),
    prepared = prepareRitualVisualV2Metadata(doc.toJSON())!;
  prepared.content.content![0].content![0].text = "Different";
  expect(patchRitualVisualV2Metadata(state, prepared.content)).toBeNull();
  expect(state.doc.textContent).toBe("Original");
});

// @vitest-environment jsdom
import { Fragment, Slice } from "@tiptap/pm/model";
import { expect, it } from "vitest";
import golden from "./fixtures/ritualMessageV1.json";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { clearRitualVisualV2Slice } from "./ritualVisualV2ClipboardSlice";
import { prepareRitualVisualV2Metadata } from "./ritualVisualV2Metadata";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  ritualVisualV2Schema as schema,
  semanticV2FromTiptap,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const source = () =>
  parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [
        {
          kind: "element",
          id: "Decl000000000001",
          tag: "declareParticipant",
          attrs: {
            role: "candidate",
            locale: "en",
            settings: createEnglishParticipantSettings({
              title: "Soror",
              preset: "she",
            }),
          },
        },
        {
          kind: "element",
          id: "Note000000000001",
          tag: "note",
          attrs: {},
          children: [
            {
              kind: "element",
              id: "Msgg000000000001",
              tag: "message",
              attrs: { message: golden.message },
            },
            { kind: "text", text: " Authored words" },
          ],
        },
      ],
    }),
  )!;
it("pastes before an original without stealing its node, mark or inactive MF2 variant IDs", () => {
  const input = source(),
    json = semanticV2ToTiptap(input);
  for (const piece of json.content![1].content![0].content!) {
    piece.marks = [
      ...(piece.marks ?? []),
      { type: "ritualBoldV2", attrs: { id: "Bold000000000001" } },
    ];
  }
  const prepared = prepareRitualVisualV2Metadata(json)!;
  const doc = schema.nodeFromJSON(prepared.content),
    before = JSON.stringify(doc.toJSON());
  const slice = new Slice(Fragment.from(doc.child(1)), 0, 0),
    cleared = clearRitualVisualV2Slice(slice, schema)!;
  expect(cleared).not.toBeNull();
  expect(JSON.stringify(doc.toJSON())).toBe(before);
  const candidate = doc.copy(
    Fragment.fromArray([
      doc.child(0),
      cleared.content.firstChild!,
      doc.child(1),
    ]),
  );
  const repaired = prepareRitualVisualV2Metadata(candidate.toJSON())!;
  const result = semanticV2FromTiptap(repaired.content),
    original = semanticV2FromTiptap(doc.toJSON());
  expect(result.nodes[2]).toEqual(original.nodes[1]);
  expect(result.nodes[1].kind === "element" && result.nodes[1].id).not.toBe(
    "Note000000000001",
  );
  expect(
    prepareRitualVisualV2Metadata(repaired.content, () => {
      throw Error("No second allocation");
    })!.changed,
  ).toBe(false);
});
it("clears source-only root aliases and nested IDs while leaving opaque legacy raw IDs intact", () => {
  const input = source(),
    note = input.nodes[1];
  const atom = schema.nodes.ritualAtomV2.create({
    id: "Note000000000001",
    tag: "sourceOnly",
    attrs: {},
    raw: JSON.stringify(note),
  });
  const raw = { type: "synthetic-widget", id: "Opaque0000000001" },
    legacy = schema.nodes.ritualAtomV2.create({
      id: "Lega000000000001",
      tag: "legacy",
      attrs: {},
      raw,
    });
  const slice = new Slice(Fragment.fromArray([atom, legacy]), 0, 0),
    before = JSON.stringify(slice.toJSON());
  const cleared = clearRitualVisualV2Slice(slice, schema)!;
  expect(cleared.content.firstChild!.attrs.id).toBeNull();
  expect(JSON.parse(cleared.content.firstChild!.attrs.raw).id).toBeNull();
  expect(cleared.content.lastChild!.attrs.raw).toEqual(raw);
  expect(cleared.content.lastChild!.attrs.id).toBeNull();
  expect(JSON.stringify(slice.toJSON())).toBe(before);
  const content = [
    schema.nodeFromJSON(semanticV2ToTiptap(input)).child(0),
    ...Array.from({ length: cleared.content.childCount }, (_, n) =>
      cleared.content.child(n),
    ),
  ];
  expect(() =>
    semanticV2FromTiptap(schema.nodes.doc.create(null, content).toJSON()),
  ).not.toThrow();
});
it("retains open slice context and rejects corrupt supplied IDs rather than laundering them", () => {
  const input = source(),
    doc = schema.nodeFromJSON(semanticV2ToTiptap(input));
  const slice = doc.slice(3, 6),
    cleared = clearRitualVisualV2Slice(slice, schema)!;
  expect(cleared.openStart).toBe(slice.openStart);
  expect(cleared.openEnd).toBe(slice.openEnd);
  const bad = schema.nodes.ritualInlineV2.create({
    id: "typo",
    tag: "var",
    attrs: { name: "x" },
  });
  expect(
    clearRitualVisualV2Slice(new Slice(Fragment.from(bad), 0, 0), schema),
  ).toBeNull();
});

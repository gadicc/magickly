// @vitest-environment jsdom
import type { JSONContent } from "@tiptap/core";
import { DOMParser, DOMSerializer, Mark as PMMark } from "@tiptap/pm/model";
import { expect, it } from "vitest";
import { prepareRitualVisualV2Metadata } from "./ritualVisualV2Metadata";
import { ritualVisualV2Schema, semanticV2FromTiptap } from "./tiptapRitualV2";

const bold = { type: "ritualBoldV2", attrs: { id: "Bold000000000001" } };
const italic = { type: "ritualItalicV2", attrs: { id: "Ital000000000001" } };
const text = (value: string, marks: JSONContent["marks"] = []) => ({
  type: "text",
  text: value,
  marks,
});
const own = (input: JSONContent) => {
  const result = prepareRitualVisualV2Metadata(
    ritualVisualV2Schema.nodeFromJSON(input).toJSON(),
  );
  expect(result).not.toBeNull();
  return result!.content;
};
it("merges a tracked bold extent across text and inline atoms with stable semantic identity", () => {
  const input = own({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          text("Before ", [bold]),
          {
            type: "ritualInlineV2",
            attrs: {
              id: "Vari000000000001",
              tag: "var",
              attrs: { name: "candidateName" },
            },
            marks: [bold],
          },
          text(" after", [bold]),
        ],
      },
    ],
  });
  const first = semanticV2FromTiptap(input);
  expect(first.nodes).toHaveLength(1);
  expect(first.nodes[0]).toMatchObject({
    kind: "element",
    tag: "b",
    id: "Bold000000000001",
  });
  expect(
    first.nodes[0].kind === "element" && first.nodes[0].children,
  ).toHaveLength(3);
  for (let i = 0; i < 5; i++)
    expect(semanticV2FromTiptap(input)).toEqual(first);
});
it("keeps nested and split toolbar styles uniquely identified and idempotent", () => {
  const input = own({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          text("both", [bold, italic]),
          text("italic", [italic]),
          text("bold", [bold]),
          text("gap"),
          text("bold again", [bold]),
        ],
      },
    ],
  });
  const value = semanticV2FromTiptap(input);
  expect(value.nodes).toHaveLength(4);
  expect(prepareRitualVisualV2Metadata(input)!.changed).toBe(false);
  expect(semanticV2FromTiptap(input)).toEqual(value);
});
it("uses paragraph boundary metadata instead of creating IDs on every decode", () => {
  const input = own({
    type: "doc",
    content: [
      { type: "paragraph", content: [text("one")] },
      { type: "paragraph", content: [text("two")] },
      { type: "paragraph", content: [text("three")] },
    ],
  });
  const first = semanticV2FromTiptap(input);
  expect(first.nodes[1]).toMatchObject({
    tag: "br",
    id: input.content![1].attrs!.ritualBreakId,
  });
  expect(first.nodes[3]).toMatchObject({
    tag: "br",
    id: input.content![2].attrs!.ritualBreakId,
  });
  for (let i = 0; i < 5; i++)
    expect(semanticV2FromTiptap(input)).toEqual(first);
});
it("retains tracked mark IDs through real DOM serialization and parsing", () => {
  const input = own({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [text("one", [bold]), text("both", [bold, italic])],
      },
    ],
  });
  const node = ritualVisualV2Schema.nodeFromJSON(input),
    host = document.createElement("div");
  host.append(
    DOMSerializer.fromSchema(ritualVisualV2Schema).serializeFragment(
      node.content,
    ),
  );
  const parsed = own(
    DOMParser.fromSchema(ritualVisualV2Schema).parse(host).toJSON(),
  );
  expect(semanticV2FromTiptap(parsed)).toEqual(semanticV2FromTiptap(input));
});
it("does not merge independent authored spans just because their copied IDs matched", () => {
  const span = {
    type: "ritualSpanV2",
    attrs: { id: "Span000000000001", tag: "b", attrs: {} },
    content: [text("Authored")],
  };
  const input = own({
    type: "doc",
    content: [{ type: "paragraph", content: [span, structuredClone(span)] }],
  });
  const value = semanticV2FromTiptap(input);
  expect(value.nodes).toHaveLength(2);
  expect(value.nodes[0]).not.toEqual(value.nodes[1]);
});

it("pins the mark rank contract used by metadata normalization", () => {
  const sorted = PMMark.setFrom([
    ritualVisualV2Schema.marks.ritualItalicV2.create(italic.attrs),
    ritualVisualV2Schema.marks.ritualBoldV2.create(bold.attrs),
    ritualVisualV2Schema.marks.ritualSegmentV2.create({ id: "segment" }),
  ]);
  expect(sorted.map((mark) => mark.type.name)).toEqual([
    "ritualSegmentV2",
    "ritualBoldV2",
    "ritualItalicV2",
  ]);
});

it("merges a formerly split bold run after removing its temporary italic context", () => {
  const initial = own({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          text("one", [bold]),
          text("two", [bold, italic]),
          text("three", [bold]),
        ],
      },
    ],
  });
  const changed = structuredClone(initial);
  changed.content![0].content![1].marks =
    changed.content![0].content![1].marks!.filter(
      (mark) => mark.type !== "ritualItalicV2",
    );
  const prepared = own(changed);
  expect(semanticV2FromTiptap(prepared).nodes).toHaveLength(1);
  expect(
    prepareRitualVisualV2Metadata(prepared, () => {
      throw Error("No drift");
    })!.changed,
  ).toBe(false);
});

it.each([
  [
    '<b style="font-weight:normal"><span style="font-weight:700">Bold</span> plain</b>',
    "Bold",
    " plain",
    "ritualBoldV2",
  ],
  [
    '<strong>Bold<span style="font-weight:400"> plain</span></strong>',
    "Bold",
    " plain",
    "ritualBoldV2",
  ],
  [
    '<i style="font-style:normal"><span style="font-style:italic">Italic</span> plain</i>',
    "Italic",
    " plain",
    "ritualItalicV2",
  ],
  [
    '<em>Italic<span style="font-style:normal"> plain</span></em>',
    "Italic",
    " plain",
    "ritualItalicV2",
  ],
])(
  "preserves the existing foreign HTML formatting rules for %s",
  (html, formatted, plain, type) => {
    const host = document.createElement("div");
    host.innerHTML = `<p>${html}</p>`;
    const parsed = DOMParser.fromSchema(ritualVisualV2Schema).parse(host);
    const pieces: { text: string; types: string[] }[] = [];
    parsed.descendants((node) => {
      if (node.isText)
        pieces.push({
          text: node.text!,
          types: node.marks.map((mark) => mark.type.name),
        });
    });
    expect(pieces).toEqual([
      { text: formatted, types: [type] },
      { text: plain, types: [] },
    ]);
    for (const node of parsed.content.content[0].content.content)
      for (const mark of node.marks) expect(mark.attrs.id).toBeNull();
  },
);

it("coalesces typed text inside generated wrappers while preserving authored fragment boundaries", () => {
  const marked = own({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          text("ab", [
            { type: "ritualSegmentV2", attrs: { id: "segment-a" } },
            bold,
          ]),
          text("c", [bold]),
        ],
      },
    ],
  });
  const result = semanticV2FromTiptap(marked);
  expect(
    result.nodes[0].kind === "element" && result.nodes[0].children,
  ).toEqual([{ kind: "text", text: "abc" }]);
  const authored = own({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "ritualSpanV2",
            attrs: { id: "Span000000000001", tag: "b", attrs: {} },
            content: [
              text("ab", [
                { type: "ritualSegmentV2", attrs: { id: "segment-a" } },
              ]),
              text("c", [
                { type: "ritualSegmentV2", attrs: { id: "segment-b" } },
              ]),
            ],
          },
        ],
      },
    ],
  });
  const preserved = semanticV2FromTiptap(authored).nodes[0];
  expect(preserved.kind === "element" && preserved.children).toEqual([
    { kind: "text", text: "ab" },
    { kind: "text", text: "c" },
  ]);
});

it("keeps a marked empty-text fragment valid and stable through source projection", () => {
  const content = own({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "ritualInlineV2",
            attrs: { id: "Empt000000000001", tag: "emptyText", attrs: {} },
            marks: [bold],
          },
        ],
      },
    ],
  });
  const semantic = semanticV2FromTiptap(content);
  expect(semantic.nodes[0]).toMatchObject({
    kind: "element",
    id: "Bold000000000001",
    tag: "b",
    children: [{ kind: "text", text: "" }],
  });
  expect(semanticV2FromTiptap(content)).toEqual(semantic);
});

it.each([false, true])(
  "coalesces repeated segment identities once with tracked formatting %s",
  (formatted) => {
    const parts = [
      text("a", [
        { type: "ritualSegmentV2", attrs: { id: "segment-1" } },
        ...(formatted ? [bold] : []),
      ]),
      text("b", formatted ? [bold] : []),
      text("c", [
        { type: "ritualSegmentV2", attrs: { id: "segment-2" } },
        ...(formatted ? [bold] : []),
      ]),
      text("d", [
        { type: "ritualSegmentV2", attrs: { id: "segment-1" } },
        ...(formatted ? [bold] : []),
      ]),
    ];
    const model = semanticV2FromTiptap(
      own({ type: "doc", content: [{ type: "paragraph", content: parts }] }),
    );
    const first = model.nodes[0];
    expect(
      formatted && first.kind === "element" ? first.children : model.nodes,
    ).toEqual([
      { kind: "text", text: "abc" },
      { kind: "text", text: "d" },
    ]);
  },
);

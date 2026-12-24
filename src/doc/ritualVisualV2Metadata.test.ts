import type { JSONContent } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import golden from "./fixtures/ritualMessageV1.json";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { prepareRitualVisualV2Metadata } from "./ritualVisualV2Metadata";
import { parseRitualSemanticV2Json } from "./semanticV2";
import { semanticV2FromTiptap, semanticV2ToTiptap } from "./tiptapRitualV2";

let sequence = 0;
const id = () => `Meta${String(++sequence).padStart(12, "0")}`;
const bold = id(),
  italic = id();
const text = (
  value: string,
  marks: JSONContent["marks"] = [],
): JSONContent => ({ type: "text", text: value, marks });
const mark = (type = "ritualBoldV2", value: unknown = bold) => ({
  type,
  attrs: { id: value },
});
const doc = (parts: JSONContent[]): JSONContent => ({
  type: "doc",
  content: [{ type: "paragraph", content: parts }],
});
const markId = (value: JSONContent, node: number, index = 0) =>
  value.content![0].content![node].marks![index].attrs!.id;
const fixture = () => {
  const declaration = {
    kind: "element",
    id: id(),
    tag: "declareParticipant",
    attrs: {
      role: "candidate",
      locale: "en",
      settings: createEnglishParticipantSettings({
        title: "Soror",
        preset: "she",
      }),
    },
  };
  const note = {
    kind: "element",
    id: id(),
    tag: "note",
    attrs: {},
    children: [
      {
        kind: "element",
        id: id(),
        tag: "message",
        attrs: { message: golden.message },
      },
      { kind: "text", text: "Authored words" },
    ],
  };
  const checked = parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [declaration, note],
    }),
  )!;
  expect(checked).not.toBeNull();
  return { checked, declaration, note };
};

describe("owned Tiptap v2 metadata preparation", () => {
  it("keeps one ID across continuous text/atom pieces and is idempotent", () => {
    const input = doc([
      text("one", [mark()]),
      {
        type: "ritualInlineV2",
        attrs: {
          id: id(),
          tag: "var",
          attrs: { name: "candidateName" },
          children: null,
        },
        marks: [mark()],
      },
      text("two", [mark()]),
    ]);
    const result = prepareRitualVisualV2Metadata(input)!;
    expect(result.changed).toBe(false);
    expect([0, 1, 2].map((index) => markId(result.content, index))).toEqual([
      bold,
      bold,
      bold,
    ]);
    expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
    expect(result.content).not.toBe(input);
  });

  it("splits disconnected extents and blocks without repeatedly reallocating", () => {
    const input = doc([
      text("one", [mark()]),
      text("gap"),
      text("two", [mark()]),
    ]);
    input.content!.push({
      type: "paragraph",
      content: [text("third", [mark()])],
    });
    const result = prepareRitualVisualV2Metadata(input)!;
    const ids = [
      markId(result.content, 0),
      markId(result.content, 2),
      result.content.content![1].content![0].marks![0].attrs!.id,
    ];
    expect(ids[0]).toBe(bold);
    expect(new Set(ids).size).toBe(3);
    expect(result.changed).toBe(true);
    expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
    expect(markId(input, 2)).toBe(bold);
  });

  it("splits inner mark identities when their outer semantic context changes", () => {
    const input = doc([
      text("both", [mark(), mark("ritualItalicV2", italic)]),
      text("ritualBoldV2", [mark()]),
    ]);
    const result = prepareRitualVisualV2Metadata(input)!;
    expect(markId(result.content, 0)).toBe(bold);
    expect(markId(result.content, 1)).not.toBe(bold);
    expect(markId(result.content, 0, 1)).toBe(italic);
    expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
    const sameOuter = doc([
      text("both", [mark(), mark("ritualItalicV2", italic)]),
      text("ritualItalicV2", [mark("ritualItalicV2", italic)]),
    ]);
    expect(prepareRitualVisualV2Metadata(sameOuter)!.changed).toBe(false);
  });

  it("groups missing and null IDs into one new extent", () => {
    const input = doc([
      text("one", [{ type: "ritualBoldV2" }]),
      text("two", [mark("ritualBoldV2", null)]),
    ]);
    const result = prepareRitualVisualV2Metadata(input)!;
    expect(markId(result.content, 0)).toEqual(markId(result.content, 1));
    expect(markId(result.content, 0)).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
  });

  it("repairs the real MF2 metadata instead of relying on a later derived copy", () => {
    const { checked } = fixture(),
      input = semanticV2ToTiptap(checked);
    input.content!.push(structuredClone(input.content![1]));
    const before = JSON.stringify(input),
      result = prepareRitualVisualV2Metadata(input)!;
    expect(result.changed).toBe(true);
    const canonical = semanticV2FromTiptap(result.content);
    expect(semanticV2FromTiptap(semanticV2ToTiptap(canonical))).toEqual(
      canonical,
    );
    expect(JSON.stringify(input)).toBe(before);
    expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
  });

  it("keeps source-only root aliases and nested MF2 identities in the actual raw payload", () => {
    const { checked, note } = fixture(),
      input = semanticV2ToTiptap(checked);
    const sourceOnly: JSONContent = {
      type: "ritualAtomV2",
      attrs: {
        id: note.id,
        tag: "sourceOnly",
        attrs: {},
        raw: JSON.stringify(note),
      },
    };
    const copy = structuredClone(sourceOnly);
    copy.attrs!.id = null;
    input.content = [input.content![0], sourceOnly, copy];
    const result = prepareRitualVisualV2Metadata(input)!;
    expect(result.changed).toBe(true);
    const copied = result.content.content![2];
    expect(JSON.parse(copied.attrs!.raw).id).toBe(copied.attrs!.id);
    expect(copied.attrs!.id).not.toBe(note.id);
    expect(semanticV2FromTiptap(result.content).nodes[2]).toEqual(
      JSON.parse(copied.attrs!.raw),
    );
    expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
  });

  it("does not allocate semantic IDs for annotation/empty-text bookkeeping or legacy raw fields", () => {
    const original = id(),
      raw = { type: "gdHall", children: [{ type: "person", id: original }] };
    const input: JSONContent = {
      type: "doc",
      content: [
        {
          type: "ritualAtomV2",
          attrs: {
            id: original,
            tag: "sourceAnnotation",
            attrs: { style: "comment", text: "Synthetic" },
          },
        },
        {
          type: "paragraph",
          content: [
            {
              type: "ritualInlineV2",
              attrs: { id: original, tag: "emptyText", attrs: {} },
            },
          ],
        },
        { type: "ritualAtomV2", attrs: { id: original, tag: "legacy", raw } },
      ],
    };
    const result = prepareRitualVisualV2Metadata(input)!;
    expect(result.changed).toBe(false);
    expect(result.content.content![2].attrs!.raw).toEqual(raw);
    expect(result.content.content![2].attrs!.id).toBe(original);
  });

  it("rejects corrupt IDs, repeated/block marks and damaged raw payloads", () => {
    for (const input of [
      doc([text("x", [mark("ritualBoldV2", "typo")])]),
      doc([text("x", [mark(), mark()])]),
      {
        type: "doc",
        content: [{ type: "paragraph", marks: [mark()], content: [text("x")] }],
      },
      {
        type: "doc",
        content: [
          {
            type: "ritualAtomV2",
            attrs: { tag: "sourceOnly", id: id(), raw: "{" },
          },
        ],
      },
    ] as JSONContent[])
      expect(prepareRitualVisualV2Metadata(input)).toBeNull();
    expect(
      prepareRitualVisualV2Metadata(doc([text("x", [mark()])])),
    ).not.toBeNull();
  });
});

it("owns stable paragraph boundary IDs, retaining an inactive original through a move", () => {
  const input: JSONContent = {
    type: "doc",
    content: [
      { type: "paragraph", content: [text("First")] },
      { type: "paragraph", content: [text("Second")] },
      { type: "ritualAtomV2", attrs: { id: id(), tag: "hr", attrs: {} } },
      { type: "paragraph", content: [text("After block")] },
    ],
  };
  const result = prepareRitualVisualV2Metadata(input)!;
  expect(result.content.content![0].attrs).toBeUndefined();
  const boundary = result.content.content![1].attrs!.ritualBreakId;
  expect(boundary).toMatch(/^[A-Za-z0-9]{16}$/);
  expect(result.content.content![3].attrs).toBeUndefined();
  expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
  const moved = structuredClone(result.content);
  moved.content!.unshift(moved.content!.splice(1, 1)[0]);
  const after = prepareRitualVisualV2Metadata(moved)!;
  expect(after.content.content![0].attrs!.ritualBreakId).toBe(boundary);
  expect(after.content.content![1].attrs!.ritualBreakId).not.toBe(boundary);
  expect(prepareRitualVisualV2Metadata(after.content)!.changed).toBe(false);
});

it("reserves later original paragraph IDs before repairing a copied mark", () => {
  const reserved = id(),
    original = id(),
    replacement = id();
  const input = doc([
    text("one", [mark("ritualBoldV2", original)]),
    text("gap"),
    text("copy", [mark("ritualBoldV2", original)]),
  ]);
  input.content!.push({
    type: "paragraph",
    attrs: { ritualBreakId: reserved },
    content: [text("next")],
  });
  const ids = [reserved, replacement];
  const result = prepareRitualVisualV2Metadata(input, () => ids.shift()!)!;
  expect(markId(result.content, 2)).toBe(replacement);
  expect(result.content.content![1].attrs!.ritualBreakId).toBe(reserved);
});

it("removes obsolete editable-title metadata without changing the body", () => {
  const input: JSONContent = {
    type: "doc",
    content: [
      {
        type: "ritualBlockV2",
        attrs: {
          id: id(),
          tag: "title",
          attrs: { text: "Synthetic deleted title" },
        },
        content: [{ type: "paragraph", content: [text("Visible title")] }],
      },
    ],
  };
  const result = prepareRitualVisualV2Metadata(input)!;
  expect(JSON.stringify(result.content)).not.toContain("deleted title");
  expect(result.content.content![0].content![0].content![0].text).toBe(
    "Visible title",
  );
  expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
  expect(JSON.stringify(input)).toContain("deleted title");
});

it("rejects nonfinite values before JSON reserialization, including raw source-only data", () => {
  const input: JSONContent = {
    type: "doc",
    content: [
      {
        type: "ritualAtomV2",
        attrs: {
          id: id(),
          tag: "legacy",
          raw: { type: "legacy", x: Infinity },
        },
      },
    ],
  };
  expect(prepareRitualVisualV2Metadata(input)).toBeNull();
  input.content![0].attrs = {
    id: id(),
    tag: "sourceOnly",
    raw: '{"kind":"legacy","id":"Meta000000000001","raw":{"type":"legacy","x":1e999}}',
  };
  expect(prepareRitualVisualV2Metadata(input)).toBeNull();
});

it("rejects unsorted mark arrays before their nesting differs from schema rank", () => {
  const input = doc([
    text("a", [mark("ritualItalicV2", italic), mark()]),
    text("b", [mark()]),
  ]);
  expect(prepareRitualVisualV2Metadata(input)).toBeNull();
});
it("merges adjacent formatting IDs and pasted null IDs into one continuous same-context extent", () => {
  for (const middle of [id(), null]) {
    const input = doc([
      text("a", [mark()]),
      text("b", [mark("ritualBoldV2", middle)]),
      text("c", [mark()]),
    ]);
    const result = prepareRitualVisualV2Metadata(input, () => {
      throw Error("No allocation needed");
    })!;
    expect(result).not.toBeNull();
    expect([0, 1, 2].map((n) => markId(result.content, n))).toEqual([
      bold,
      bold,
      bold,
    ]);
    expect(
      prepareRitualVisualV2Metadata(result.content, () => {
        throw Error("Must stay stable");
      })!.changed,
    ).toBe(false);
  }
  expect(
    prepareRitualVisualV2Metadata(
      doc([text("a", [mark()]), text("b", [mark("ritualBoldV2", "typo")])]),
    ),
  ).toBeNull();
});
it("never lets ignored prose payloads steal visible identities", () => {
  const shared = id();
  const input: JSONContent = {
    type: "doc",
    content: [
      {
        type: "ritualBlockV2",
        attrs: {
          id: id(),
          tag: "note",
          attrs: {},
          children: [{ kind: "element", id: shared, tag: "hr", attrs: {} }],
        },
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "ritualInlineV2",
                attrs: {
                  id: shared,
                  tag: "var",
                  attrs: { name: "x" },
                  children: null,
                },
              },
            ],
          },
        ],
      },
    ],
  };
  const result = prepareRitualVisualV2Metadata(input)!;
  expect(result.content.content![0].content![0].content![0].attrs!.id).toBe(
    shared,
  );
  expect(result.content.content![0].attrs!.children).toBeUndefined();
  expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
});
it("attaches an active break identity when paragraph attrs is null", () => {
  const input = {
    type: "doc",
    content: [
      { type: "paragraph", content: [text("a")] },
      { type: "paragraph", attrs: null, content: [text("b")] },
    ],
  } as unknown as JSONContent;
  const result = prepareRitualVisualV2Metadata(input)!;
  expect(result.content.content![1].attrs!.ritualBreakId).toMatch(
    /^[A-Za-z0-9]{16}$/,
  );
  expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
});

it("mounts source-authored text, empty fragments and source-only titles without allocating or changing metadata", () => {
  const { checked } = fixture();
  const source = parseRitualSemanticV2Json(
    JSON.stringify({
      ...checked,
      nodes: [
        ...checked.nodes,
        {
          kind: "element",
          id: id(),
          tag: "note",
          attrs: {},
          children: [
            {
              kind: "element",
              id: id(),
              tag: "b",
              attrs: {},
              children: [
                { kind: "text", text: "" },
                { kind: "text", text: "Authored words" },
              ],
            },
            { kind: "text", text: " First fragment" },
            { kind: "text", text: " Second fragment" },
          ],
        },
        {
          kind: "element",
          id: id(),
          tag: "title",
          attrs: { text: "Independent custom anchor" },
          children: [
            {
              kind: "element",
              id: id(),
              tag: "i",
              attrs: {},
              children: [{ kind: "text", text: "Visible heading" }],
            },
          ],
        },
      ],
    }),
  )!;
  expect(source).not.toBeNull();
  const input = semanticV2ToTiptap(source);
  const allocator = () => {
    throw Error("Mount must not allocate");
  };
  const prepared = prepareRitualVisualV2Metadata(input, allocator)!;
  expect(prepared).not.toBeNull();
  expect(prepared.changed).toBe(false);
  expect(semanticV2FromTiptap(prepared.content)).toEqual(source);
});

it("prefers the first existing ID in an extent even when new pieces come first", () => {
  for (const ids of [
    [null, bold],
    [null, bold, id()],
  ]) {
    const input = doc(
      ids.map((value, index) =>
        text(String(index), [mark("ritualBoldV2", value)]),
      ),
    );
    const result = prepareRitualVisualV2Metadata(input, () => {
      throw Error("Existing original must win");
    })!;
    expect(result).not.toBeNull();
    expect(ids.map((_, index) => markId(result.content, index))).toEqual(
      ids.map(() => bold),
    );
  }
  const first = doc([
    text("first", [mark()]),
    text("gap"),
    text("new", [mark("ritualBoldV2", null)]),
    text("old", [mark()]),
  ]);
  const result = prepareRitualVisualV2Metadata(first)!;
  expect(markId(result.content, 0)).toBe(bold);
  expect(markId(result.content, 2)).not.toBe(bold);
  expect(markId(result.content, 3)).toBe(markId(result.content, 2));
  expect(
    prepareRitualVisualV2Metadata(result.content, () => {
      throw Error("No drift");
    })!.changed,
  ).toBe(false);
});

it("resolves a merged extent by its first original before applying global duplicate repair", () => {
  const later = id();
  const input = doc([
    text("first", [mark()]),
    text("gap"),
    text("duplicate", [mark()]),
    text("later", [mark("ritualBoldV2", later)]),
  ]);
  const result = prepareRitualVisualV2Metadata(input)!;
  expect(markId(result.content, 0)).toBe(bold);
  expect(markId(result.content, 2)).not.toBe(bold);
  expect(markId(result.content, 2)).not.toBe(later);
  expect(markId(result.content, 3)).toBe(markId(result.content, 2));
  expect(prepareRitualVisualV2Metadata(result.content)!.changed).toBe(false);
});

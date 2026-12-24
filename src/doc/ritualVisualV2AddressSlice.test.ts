import { Fragment, Schema, Slice } from "@tiptap/pm/model";
import { expect, it } from "vitest";
import { convertRitualVisualV2AddressSlice } from "./ritualVisualV2AddressSlice";
import { RITUAL_V2_LIMITS } from "./semanticV2";
import { ritualVisualV2Schema as schema } from "./tiptapRitualV2";

const outside = { before: "", after: "" };
const slice = (...lines: string[]) =>
  new Slice(
    Fragment.fromArray(
      lines.map((line) =>
        schema.nodes.paragraph.create(null, line ? schema.text(line) : null),
      ),
    ),
    1,
    1,
  );
const convert = (value: Slice, context = outside) =>
  convertRitualVisualV2AddressSlice(value, schema, context);
const persons = (value: Slice) => {
  const nodes: unknown[] = [];
  value.content.descendants((node) => {
    if (node.type.name === "ritualInlineV2" && node.attrs.tag === "person")
      nodes.push(node.toJSON());
  });
  return nodes;
};
it("prospectively converts repeated phrases without mutating the original slice or assigning IDs", () => {
  const value = slice("Before Frater Stolistes, then Soror Kerux."),
    before = value.toJSON();
  const converted = convert(value)!;
  expect(converted).not.toBeNull();
  expect(value.toJSON()).toEqual(before);
  expect(converted.openStart).toBe(1);
  expect(converted.openEnd).toBe(1);
  expect(persons(converted)).toEqual([
    {
      type: "ritualInlineV2",
      attrs: {
        id: null,
        tag: "person",
        attrs: {
          role: "stolistes",
          form: "address",
          label: "Stolistes",
          authoredTitle: "Frater",
          sourceLocale: "en",
        },
        children: [],
      },
    },
    {
      type: "ritualInlineV2",
      attrs: {
        id: null,
        tag: "person",
        attrs: {
          role: "keryx",
          form: "address",
          label: "Kerux",
          authoredTitle: "Soror",
          sourceLocale: "en",
        },
        children: [],
      },
    },
  ]);
});
it("keeps unchanged paragraphs by identity and never matches across line breaks", () => {
  const value = slice("Frater", "Stolistes", "Frater Stolistes");
  const converted = convert(value)!;
  expect(converted.content.child(0)).toBe(value.content.child(0));
  expect(converted.content.child(1)).toBe(value.content.child(1));
  expect(persons(converted)).toHaveLength(1);
});
it.each([
  { text: "Frater Stolistes", before: "x", after: "" },
  { text: "Frater Stolistes", before: "𐐀", after: "" },
  { text: "Frater Stolistes", before: "", after: "s" },
  { text: "Frater Stolistes", before: "", after: "'s" },
  { text: "Frater Stolistes", before: "", after: "#Person0000000001" },
  {
    text: "Frater Stolistes",
    before: "",
    after: "#019a0851-0000-7000-8000-000000000003",
  },
  { text: "Stolistes", before: "Frater ", after: "" },
  { text: "Frater Past", before: "", after: " Hierophant" },
])(
  "refuses a phrase crossing into document context: $before | $text | $after",
  ({ text, before, after }) => {
    expect(convert(slice(text), { before, after })).toBeNull();
  },
);
it("accepts separating document punctuation without consuming it", () => {
  const converted = convert(slice("Frater Stolistes"), {
    before: "Before: ",
    after: ", after",
  })!;
  expect(persons(converted)).toHaveLength(1);
  expect(converted.content.textBetween(0, converted.content.size)).toBe("");
});
it("does not cross marked leaf boundaries and retains whole-phrase formatting", () => {
  const bold = schema.marks.ritualBoldV2.create({ id: null });
  const split = new Slice(
    Fragment.from(
      schema.nodes.paragraph.create(null, [
        schema.text("Frater "),
        schema.text("Stolistes", [bold]),
      ]),
    ),
    1,
    1,
  );
  expect(convert(split)).toBeNull();
  const complete = new Slice(
    Fragment.from(
      schema.nodes.paragraph.create(
        null,
        schema.text("Frater Stolistes", [bold]),
      ),
    ),
    1,
    1,
  );
  const converted = convert(complete)!;
  expect((persons(converted)[0] as { marks: unknown[] }).marks).toEqual([
    { type: "ritualBoldV2", attrs: { id: null } },
  ]);
});
it("leaves explicit IDs literal and supports only exact whole labels", () => {
  expect(
    convert(
      slice(
        "Frater Stolistes#Person0000000001, Frater Stolisties, Frater Stolistes's",
      ),
    ),
  ).toBeNull();
  expect(
    persons(convert(slice("Frater Past Hierophant, Frater Hierophant"))!),
  ).toHaveLength(2);
});
it("falls back for closed and unfamiliar nested slices rather than rewriting them", () => {
  const ordinary = slice("Frater Stolistes");
  expect(convert(new Slice(ordinary.content, 0, 0))).toBeNull();
  const span = schema.nodes.ritualSpanV2.create(
    { id: null, tag: "b", attrs: {} },
    schema.text("Frater Stolistes"),
  );
  const unknown = new Slice(
    Fragment.from(schema.nodes.paragraph.create(null, span)),
    1,
    1,
  );
  const before = unknown.toJSON();
  expect(convert(unknown)).toBeNull();
  expect(unknown.toJSON()).toEqual(before);
});
it("refuses the entire prospective result when a later paragraph has an unsupported atom", () => {
  const first = slice("Frater Stolistes").content.child(0),
    atom = schema.nodes.ritualInlineV2.create({
      id: null,
      tag: "person",
      attrs: { role: "stolistes", form: "object" },
      children: [],
    });
  const value = new Slice(
      Fragment.fromArray([first, schema.nodes.paragraph.create(null, atom)]),
      1,
      1,
    ),
    before = value.toJSON();
  expect(convert(value)).toBeNull();
  expect(value.toJSON()).toEqual(before);
});
it("stops at the existing occurrence budget and refuses oversized UTF8 input", () => {
  expect(
    convert(
      slice("Frater Stolistes ".repeat(RITUAL_V2_LIMITS.semanticNodes + 1)),
    ),
  ).toBeNull();
  expect(
    convert(
      slice("א".repeat(Math.floor(RITUAL_V2_LIMITS.sourceBytes / 2)) + "x"),
    ),
  ).toBeNull();
});
it("refuses a schema that cannot hold references alongside plain text", () => {
  const textOnly = new Schema({
    nodes: {
      doc: { content: "paragraph*" },
      paragraph: { content: "text*" },
      text: {},
      ritualInlineV2: {
        inline: true,
        attrs: {
          id: { default: null },
          tag: { default: "person" },
          attrs: { default: {} },
          children: { default: [] },
        },
      },
    },
  });
  const value = new Slice(
    Fragment.from(
      textOnly.nodes.paragraph.create(null, textOnly.text("Frater Stolistes")),
    ),
    1,
    1,
  );
  expect(
    convertRitualVisualV2AddressSlice(value, textOnly, outside),
  ).toBeNull();
});

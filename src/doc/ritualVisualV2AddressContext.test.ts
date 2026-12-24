import { type Node, Schema } from "@tiptap/pm/model";
import { expect, it } from "vitest";
import {
  RITUAL_VISUAL_V2_ADDRESS_CONTEXT as bound,
  ritualVisualV2AddressContext as context,
} from "./ritualVisualV2AddressContext";
import { RITUAL_V2_LIMITS } from "./semanticV2";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    code: { group: "block", content: "text*", code: true },
    wrapper: { group: "inline", inline: true, content: "inline*" },
    atom: {
      group: "inline",
      inline: true,
      atom: true,
      attrs: { privateBody: { default: "hidden synthetic text" } },
    },
    text: { group: "inline" },
  },
});
const text = (value: string) => schema.text(value);
const wrap = (...children: Node[]) =>
  schema.nodes.wrapper.create(null, children);
const doc = (...children: Node[]) =>
  schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, children));

it("reads both logical directions across nested wrappers without exposing atom attributes", () => {
  const value = doc(
    wrap(text("Left"), wrap(text("!"))),
    schema.nodes.atom.create(),
    text("Middle"),
    wrap(wrap(text("?")), text("Right")),
  );
  let middle = -1;
  value.descendants((node, pos) => {
    if (node.text === "Middle") middle = pos;
  });
  expect(context(value, middle + 3)).toEqual({
    before: "Left!\uFFFCMid",
    after: "dle?Right",
  });
  expect(context(doc(wrap(), text("Tail")), 3)).toEqual({
    before: "\uFFFC",
    after: "Tail",
  });
});

it("keeps bounded windows on code-point boundaries in long inline prose", () => {
  const value = doc(text("😀".repeat(bound) + "|" + "😀".repeat(bound)));
  const result = context(value, 1 + bound * 2)!;
  expect(result.before).toBe("😀".repeat(Math.floor(bound / 2)));
  expect(result.after).toBe("|" + "😀".repeat(Math.floor((bound - 1) / 2)));
  expect(result.before.length).toBeLessThanOrEqual(bound);
  expect(result.after.length).toBeLessThanOrEqual(bound);
});

it("refuses invalid, non-text and code positions instead of interpreting them as prose", () => {
  const value = doc(text("😀"));
  expect(context(value, -1)).toBeNull();
  expect(context(value, value.nodeSize)).toBeNull();
  expect(context(value, 0)).toBeNull();
  expect(context(value, 2)).toBeNull();
  const code = schema.nodes.doc.create(
    null,
    schema.nodes.code.create(null, text("Frater Stolistes")),
  );
  expect(context(code, 1)).toBeNull();
});

it("refuses oversized raw wrapper depth before any context can become authoritative", () => {
  let child = text("x");
  for (let i = 0; i <= RITUAL_V2_LIMITS.jsonDepth; i++) child = wrap(child);
  expect(context(doc(child, text("Tail")), child.nodeSize + 1)).toBeNull();
});

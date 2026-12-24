import { Extension, type JSONContent, Mark } from "@tiptap/core";
import { isRitualNodeId } from "./ritualNodeIds";
import type { RitualSemanticNode } from "./semantic";

const generated = new WeakSet<object>();
const textSegments = new WeakMap<object, string | undefined>();

/** Apply tracked toolbar marks to all inline kinds; the last mark is outermost. */
export function wrapVisualV2Marks(
  node: JSONContent,
  base: RitualSemanticNode,
): RitualSemanticNode {
  if (base.kind === "text") {
    const segment = node.marks?.find((mark) => mark.type === "ritualSegmentV2")
      ?.attrs?.id;
    textSegments.set(base, typeof segment === "string" ? segment : undefined);
  }
  let result = base;
  for (const mark of node.marks ?? []) {
    if (mark.type === "ritualSegmentV2") continue;
    if (
      (mark.type !== "ritualBoldV2" && mark.type !== "ritualItalicV2") ||
      !isRitualNodeId(mark.attrs?.id)
    )
      throw Error("Invalid tracked visual mark");
    result = {
      kind: "element",
      id: mark.attrs.id,
      tag: mark.type === "ritualBoldV2" ? "b" : "i",
      attrs: {},
      children: [result],
    };
    generated.add(result);
  }
  return result;
}

/** Merge only adjacent mark-generated extents; authored spans are never merged. */
export function mergeVisualV2Marks(
  nodes: RitualSemanticNode[],
): RitualSemanticNode[] {
  const result: RitualSemanticNode[] = [];
  for (const node of nodes) {
    const prior = result.at(-1);
    if (
      prior?.kind === "text" &&
      node.kind === "text" &&
      prior.text !== "" &&
      node.text !== "" &&
      (textSegments.get(prior) === undefined ||
        textSegments.get(node) === undefined ||
        textSegments.get(prior) === textSegments.get(node))
    ) {
      prior.text += node.text;
      textSegments.set(prior, textSegments.get(node));
    } else if (
      prior?.kind === "element" &&
      node.kind === "element" &&
      generated.has(prior) &&
      generated.has(node) &&
      prior.id === node.id &&
      prior.tag === node.tag
    ) {
      prior.children = mergeVisualV2Marks([
        ...(prior.children ?? []),
        ...(node.children ?? []),
      ]);
    } else result.push(node);
  }
  return result;
}

function trackedMark(name: string, tag: "b" | "i") {
  const html = tag === "b" ? "strong" : "em";
  return Mark.create({
    name,
    addAttributes: () => ({
      id: { default: null, parseHTML: () => null, rendered: false },
    }),
    parseHTML() {
      // Preserve the installed StarterKit 3.32.0 Bold/Italic foreign-HTML
      // rules (Docs normal-weight wrappers, CSS formatting and mark clearing).
      // https://unpkg.com/@tiptap/extension-bold@3.32.0/src/bold.tsx
      // https://unpkg.com/@tiptap/extension-italic@3.32.0/src/italic.ts
      return [
        {
          tag: `${html}[data-ritual-v2-mark="${tag}"]`,
          getAttrs: (element) => ({
            id: isRitualNodeId(element.getAttribute("data-ritual-v2-mark-id"))
              ? element.getAttribute("data-ritual-v2-mark-id")
              : null,
          }),
        },
        { tag: `${html}:not([data-ritual-v2-mark])` },
        {
          tag,
          getAttrs: (element) =>
            (tag === "b"
              ? element.style.fontWeight
              : element.style.fontStyle) !== "normal" && null,
        },
        ...(tag === "b"
          ? [
              {
                style: "font-weight=400",
                clearMark: (mark: import("@tiptap/pm/model").Mark) =>
                  mark.type.name === this.name,
              },
              {
                style: "font-weight",
                getAttrs: (value: string) =>
                  /^(bold(er)?|[5-9]\d{2,})$/.test(value) && null,
              },
            ]
          : [
              {
                style: "font-style=normal",
                clearMark: (mark: import("@tiptap/pm/model").Mark) =>
                  mark.type.name === this.name,
              },
              { style: "font-style=italic" },
            ]),
      ];
    },
    renderHTML: ({ mark }) => [
      html,
      {
        "data-ritual-v2-mark": tag,
        ...(isRitualNodeId(mark.attrs.id)
          ? { "data-ritual-v2-mark-id": mark.attrs.id }
          : {}),
      },
      0,
    ],
  });
}
export const ritualV2Marks = [
  trackedMark("ritualBoldV2", "b"),
  trackedMark("ritualItalicV2", "i"),
];

/** Paragraph boundaries become semantic br nodes only between consecutive paragraphs. */
export const ritualV2ParagraphBoundary = Extension.create({
  name: "ritualParagraphBoundaryV2",
  addGlobalAttributes: () => [
    {
      types: ["paragraph"],
      attributes: {
        ritualBreakId: {
          default: null,
          parseHTML: () => null,
          rendered: false,
        },
      },
    },
  ],
});

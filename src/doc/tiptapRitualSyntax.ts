import {
  type Editor,
  Extension,
  type Extensions,
  getSchema,
  type JSONContent,
  Mark,
  Node,
} from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { parseRitualFileLocator } from "../files/ritualFileLocator";
import { createRitualNodeId, isRitualNodeId } from "./ritualNodeIds";
import {
  HALL_PARENT_TAGS,
  type JsonValue,
  type RitualSemanticDocument,
  type RitualSemanticNode,
  validateRitualSemantic,
} from "./semantic";
import { hasDirectNestedTask } from "./semanticEditorCompatibility";

/** Mutable visual projection; saved documents still pass their versioned validator. */
export type RitualVisualDocument<Version extends 1 | 2> = Omit<
  RitualSemanticDocument,
  "version"
> & { version: Version };

/** Format policies for an isolated visual schema; legacy behavior is supplied explicitly. */
export interface RitualTiptapSyntaxOptions<Version extends 1 | 2> {
  readonly version: Version;
  validate(input: unknown): string[];
  toReader(input: RitualVisualDocument<Version>): unknown;
  readonly extraInlineAtoms?: readonly string[];
  readonly extraBlockAtoms?: readonly string[];
  readonly extraExtensions?: Extensions;
  /** Own rich-text marks instead of StarterKit's untracked marks. */
  readonly ownMarks?: boolean;
  /** Apply format-owned marks to every inline kind, including atoms. */
  inlineMarks?(node: JSONContent, base: RitualSemanticNode): RitualSemanticNode;
  mergeInline?(nodes: RitualSemanticNode[]): RitualSemanticNode[];
  paragraphBoundaryId?(node: JSONContent): string;
  inlineLabel?(
    tag: string,
    attrs: Record<string, JsonValue>,
  ): string | undefined;
  /** Authored/plain fallback text; decoration labels must not become clipboard prose. */
  inlineFallback?(
    tag: string,
    attrs: Record<string, JsonValue>,
  ): string | undefined;
  atomFallback?(
    tag: string,
    attrs: Record<string, JsonValue>,
    raw: unknown,
    children: unknown,
  ): string;
  blockLabel?(
    tag: string,
    attrs: Record<string, JsonValue>,
  ): string | undefined;
  normalizeDocument?(
    input: RitualVisualDocument<Version>,
  ): RitualVisualDocument<Version> | null;
  validateSourceOnly?(raw: string): boolean;
  /** Strict decoded-key JSON parsing for the format-owned clipboard channel. */
  parseJson?(source: string): unknown;
  standaloneDocument?(
    input: RitualVisualDocument<Version>,
    node: RitualSemanticNode,
  ): RitualVisualDocument<Version>;
}

/**
 * Create an isolated visual schema and its syntax adapters. The legacy facade
 * instantiates this once; format-specific policies are added at this seam.
 */
export function createRitualTiptapSyntax<Version extends 1 | 2>(
  options: RitualTiptapSyntaxOptions<Version>,
) {
  const parseJson = options.parseJson ?? JSON.parse;
  const suffix = options.version === 2 ? "V2" : "";
  const names = Object.freeze({
    block: `ritualBlock${suffix}`,
    task: `ritualTask${suffix}`,
    span: `ritualSpan${suffix}`,
    inline: `ritualInline${suffix}`,
    atom: `ritualAtom${suffix}`,
    segment: `ritualSegment${suffix}`,
  });
  const data = (field: string) =>
    `data-ritual-${options.version === 2 ? "v2-" : ""}${field}`;
  const inlineAtoms = new Set([
    "br",
    "grade",
    "var",
    ...(options.extraInlineAtoms ?? []),
  ]);
  const inlineSpans = new Set(["a", "b", "i"]);
  // A hall is one block, drawn whole; its rows travel in the atom's children.
  const blockAtoms = new Set([
    "declareVar",
    "img",
    "option",
    "hr",
    "gdHall",
    ...(options.extraBlockAtoms ?? []),
  ]);
  const inline = (node: RitualSemanticNode) =>
    node.kind === "text" ||
    (node.kind === "element" &&
      (inlineAtoms.has(node.tag) || inlineSpans.has(node.tag)));

  function label(tag: string, attrs: Record<string, JsonValue>): string {
    const custom = options.blockLabel?.(tag, attrs);
    if (custom !== undefined) return custom;
    if (tag === "task")
      return `${attrs.say === true ? "Say" : "Do"} · ${String(attrs.role ?? "choose role")}`;
    if (tag === "summary")
      return options.version === 2
        ? "Summary"
        : `Summary · ${String(attrs.summary ?? "")}`;
    if (tag === "title")
      return options.version === 2
        ? "Title"
        : `Title · ${String(attrs.text ?? "")}`;
    if (tag === "gdHall") return "Temple hall";
    return tag;
  }

  // These fields belong only to the checked metadata envelope. Tiptap's
  // default injection would otherwise let plain HTML attributes override it.
  const ownedAttribute = (fallback: unknown) => ({
    default: fallback,
    parseHTML: () => null,
    rendered: false,
  });
  const nodeAttrs = {
    id: ownedAttribute(null),
    tag: ownedAttribute(null),
    attrs: ownedAttribute({}),
    children: ownedAttribute(null),
  };

  // Clipboard HTML must carry the semantic identity and attributes. Without this,
  // ProseMirror reparses a copied task as an untyped container and can nest it in
  // the task at the paste position.
  function clipboardAttrs(element: HTMLElement) {
    const value = element.getAttribute(data("meta"));
    if (!value) return false;
    try {
      const parsed: unknown = parseJson(value);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        return false;
      const meta = parsed as Record<string, unknown>;
      const tag =
        element.getAttribute(data("block")) ??
        element.getAttribute(data("span")) ??
        element.getAttribute(data("inline")) ??
        element.getAttribute(data("atom"));
      if (
        (options.version === 2 && meta.version !== 2) ||
        typeof meta.id !== "string" ||
        meta.tag !== tag ||
        !meta.attrs ||
        typeof meta.attrs !== "object" ||
        Array.isArray(meta.attrs)
      )
        return false;
      // A hall must keep the shape the compiler accepts (plan 061, decision
      // 2): crafted HTML could otherwise put text, a reserved tag or another
      // hall in its rows, which only failed when the ritual was saved.
      if (
        tag === "gdHall" &&
        options.validate({
          format: "magickli-ritual",
          version: options.version,
          nodes: [
            {
              kind: "element",
              id: meta.id,
              tag,
              attrs: meta.attrs,
              ...(meta.children === null || meta.children === undefined
                ? {}
                : { children: meta.children }),
            },
          ],
        }).length
      )
        return false;
      // A source-only block must carry one valid semantic node.
      if (
        tag === "sourceOnly" &&
        (typeof meta.raw !== "string" ||
          (options.validateSourceOnly
            ? !options.validateSourceOnly(meta.raw)
            : validateRitualSemantic({
                format: "magickli-ritual",
                version: 1,
                nodes: [parseJson(meta.raw)],
              }).length))
      )
        return false;
      return meta;
    } catch {
      return false;
    }
  }

  function clipboardMeta(node: { attrs: Record<string, unknown> }) {
    return JSON.stringify(
      options.version === 2 ? { ...node.attrs, version: 2 } : node.attrs,
    );
  }

  // A nested section's body must never be mistaken for its parent's. A missing
  // body is an empty fragment, rather than an exception in ProseMirror's parser.
  const blockContent = (element: HTMLElement) =>
    (Array.from(element.children).find((child) =>
      child.classList.contains("ritual-content"),
    ) as HTMLElement | undefined) ?? element.ownerDocument.createElement("div");

  function blockHTML(node: { attrs: Record<string, unknown> }) {
    const attrs = node.attrs.attrs as Record<string, JsonValue>;
    return [
      "section",
      {
        [data("block")]: node.attrs.tag,
        [data("meta")]: clipboardMeta(node),
        class: `ritual-block ritual-${node.attrs.tag}`,
      },
      options.version === 2
        ? [
            "div",
            {
              class: "ritual-label",
              contenteditable: "false",
              [data("label")]: label(String(node.attrs.tag), attrs),
            },
            // The caption is authored reader prose, unlike the decoration.
            // Keep it in foreign HTML fallback; own parsing uses only the body.
            ...(node.attrs.tag === "summary"
              ? [
                  [
                    "span",
                    { class: "ritual-summary-caption" },
                    String(attrs.summary ?? ""),
                  ],
                ]
              : []),
          ]
        : [
            "div",
            { class: "ritual-label", contenteditable: "false" },
            label(String(node.attrs.tag), attrs),
          ],
      ["div", { class: "ritual-content" }, 0],
    ] as const;
  }

  const proseAttrs =
    options.version === 2
      ? { id: nodeAttrs.id, tag: nodeAttrs.tag, attrs: nodeAttrs.attrs }
      : nodeAttrs;

  const RitualBlock = Node.create({
    name: names.block,
    group: "block",
    content: "block*",
    defining: true,
    isolating: true,
    addAttributes: () => proseAttrs,
    parseHTML: () => [
      ...(options.version === 2
        ? [
            {
              tag: 'div.ritual-label[contenteditable="false"]',
              ignore: true as const,
            },
            {
              tag: "div[data-ritual-atom]:not([data-ritual-v2-atom])",
              ignore: true as const,
            },
            {
              tag: "span[data-ritual-inline='br']:not([data-ritual-v2-inline]), span[data-ritual-inline='emptyText']:not([data-ritual-v2-inline])",
              ignore: true as const,
            },
          ]
        : []),
      {
        tag: `section[${data("block")}]:not([${data("block")}='task'])`,
        getAttrs: clipboardAttrs,
        contentElement: blockContent,
      },
    ],
    renderHTML({ node }) {
      return blockHTML(node);
    },
  });

  const RitualTask = Node.create({
    name: names.task,
    group: "block",
    // A task can contain notes and other structural blocks, but never a task.
    // This forces whole-task paste beside the current task, not inside it.
    content: `(paragraph | ${names.block} | ${names.atom})*`,
    defining: true,
    isolating: true,
    addAttributes: () => proseAttrs,
    parseHTML: () => [
      {
        tag: `section[${data("block")}='task']`,
        getAttrs: clipboardAttrs,
        contentElement: blockContent,
      },
    ],
    renderHTML({ node }) {
      return blockHTML(node);
    },
  });

  const RitualSpan = Node.create({
    name: names.span,
    group: "inline",
    inline: true,
    content: "inline*",
    // Span children live in ProseMirror content. Storing an initial duplicate
    // here would retain deleted text in getJSON and data-pm-slice metadata.
    addAttributes: () => ({
      id: nodeAttrs.id,
      tag: nodeAttrs.tag,
      attrs: nodeAttrs.attrs,
    }),
    parseHTML: () => [
      { tag: `span[${data("span")}]`, getAttrs: clipboardAttrs },
    ],
    renderHTML({ node }) {
      const tag = node.attrs.tag as string;
      return [
        "span",
        {
          [data("span")]: tag,
          [data("meta")]: clipboardMeta(node),
          class:
            tag === "b"
              ? "ritual-bold"
              : tag === "i"
                ? "ritual-italic"
                : "ritual-link",
          title: tag === "a" ? String(node.attrs.attrs?.href ?? "") : undefined,
        },
        0,
      ];
    },
  });

  const RitualInline = Node.create({
    name: names.inline,
    group: "inline",
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: () => nodeAttrs,
    parseHTML: () => [
      { tag: `span[${data("inline")}]`, getAttrs: clipboardAttrs },
    ],
    renderHTML({ node }) {
      const tag = node.attrs.tag as string;
      const attrs = node.attrs.attrs as Record<string, JsonValue>;
      const display =
        options.inlineLabel?.(tag, attrs) ??
        (tag === "var"
          ? `⁨${String(attrs.name ?? "")}⁩`
          : tag === "grade"
            ? String(attrs.grade ?? "")
            : "↵");
      const value = options.inlineFallback?.(tag, attrs) ?? display;
      return [
        "span",
        {
          [data("inline")]: tag,
          [data("meta")]: clipboardMeta(node),
          class: "ritual-inline",
          contenteditable: "false",
          ...(options.version === 2 ? { [data("label")]: display } : {}),
        },
        value,
      ];
    },
  });

  const RitualAtom = Node.create({
    name: names.atom,
    group: "block",
    atom: true,
    selectable: true,
    isolating: true,
    addAttributes() {
      return {
        ...nodeAttrs,
        children: ownedAttribute(null),
        raw: ownedAttribute(null),
      };
    },
    parseHTML: () => [
      { tag: `div[${data("atom")}]`, getAttrs: clipboardAttrs },
    ],
    renderHTML({ node }) {
      const tag = node.attrs.tag as string;
      const attrs = node.attrs.attrs as Record<string, JsonValue>;
      const display =
        tag === "sourceAnnotation"
          ? attrs.style === "blank"
            ? "Source separator · omitted from reader"
            : `Author comment · ${String(attrs.text ?? "")}`
          : tag === "legacy"
            ? "Unsupported legacy content · preserved"
            : tag === "sourceOnly"
              ? "Needs source editing · preserved"
              : tag === "img"
                ? `Image · ${String(attrs.alt ?? attrs.src ?? "")}`
                : tag === "declareVar"
                  ? `Variable · ${String(attrs.label ?? attrs.name ?? "")}`
                  : label(tag, attrs);
      const value =
        options.atomFallback?.(
          tag,
          attrs,
          node.attrs.raw,
          node.attrs.children,
        ) ?? display;
      if (tag === "sourceAnnotation")
        return [
          "div",
          {
            [data("atom")]: tag,
            [data("meta")]: clipboardMeta(node),
            class: "ritual-atom",
            contenteditable: "false",
            ...(options.version === 2 ? { [data("label")]: display } : {}),
            style:
              "font-size:0.8em;opacity:0.75;white-space:pre-wrap;padding:0.2rem 0.4rem",
          },
          value,
        ];
      if (tag === "img" && parseRitualFileLocator(attrs.src))
        return [
          "div",
          {
            [data("atom")]: tag,
            [data("meta")]: clipboardMeta(node),
            class: "ritual-atom",
            contenteditable: "false",
            ...(options.version === 2 ? { [data("label")]: display } : {}),
          },
          [
            "img",
            {
              src: String(attrs.src),
              alt: String(attrs.alt || "Attached ritual image"),
              style: "max-width:100%;max-height:360px;object-fit:contain",
            },
          ],
          ["div", {}, value],
        ];
      return [
        "div",
        {
          [data("atom")]: tag,
          [data("meta")]: clipboardMeta(node),
          class: "ritual-atom",
          contenteditable: "false",
          ...(options.version === 2 ? { [data("label")]: display } : {}),
        },
        value,
      ];
    },
  });

  /** Distinct original text fragments must not be coalesced by ProseMirror. */
  const RitualSegment = Mark.create({
    name: names.segment,
    inclusive: false,
    addAttributes: () => ({ id: ownedAttribute(null) }),
    parseHTML: () => [
      {
        tag: `span[${data("segment")}]`,
        getAttrs: (element) => ({
          id: element.getAttribute(data("segment")),
        }),
      },
    ],
    renderHTML: ({ mark }) => ["span", { [data("segment")]: mark.attrs.id }, 0],
  });

  /** Editor-only schema. The saved semantic document never depends on Tiptap JSON. */
  const holdsTask = new Map<string, boolean>();
  /** Whether a source-only payload is, or contains, a task. */
  function sourceOnlyHoldsTask(raw: unknown): boolean {
    if (typeof raw !== "string") return false;
    let found = holdsTask.get(raw);
    if (found === undefined) {
      const walk = (node: RitualSemanticNode): boolean =>
        node.kind === "element" &&
        (node.tag === "task" || (node.children ?? []).some(walk));
      try {
        found = walk(parseJson(raw) as RitualSemanticNode);
      } catch {
        found = false;
      }
      if (holdsTask.size > 500) holdsTask.clear();
      holdsTask.set(raw, found);
    }
    return found;
  }

  /**
   * The task schema already refuses a task inside a task. A source-only block
   * hides its node from the schema, so refuse any change that would put one
   * holding a task inside a task (a paste or drag), keeping that rule.
   */
  const RitualTaskNesting = Extension.create({
    name: "ritualTaskNesting",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction(tr) {
            if (!tr.docChanged) return true;
            let nested = false;
            tr.doc.descendants((node) => {
              if (nested) return false;
              if (node.type.name !== names.task) return true;
              node.descendants((child) => {
                if (
                  child.type.name === names.atom &&
                  child.attrs.tag === "sourceOnly" &&
                  sourceOnlyHoldsTask(child.attrs.raw)
                )
                  nested = true;
                return !nested;
              });
              return false;
            });
            return !nested;
          },
        }),
      ];
    },
  });

  /** Whether a source-only payload is itself a hall. */
  function sourceOnlyIsHall(raw: unknown): boolean {
    if (typeof raw !== "string") return false;
    try {
      const node = parseJson(raw) as RitualSemanticNode | null;
      return node?.kind === "element" && node.tag === "gdHall";
    } catch {
      return false;
    }
  }

  /**
   * A hall may stand only at the top level or directly in a note, summary,
   * list item or todo (`HALL_PARENT_TAGS`), which the validator enforces.
   * Refuse a paste or drag that would put one anywhere else (a task, a
   * title), so the author sees nothing happen rather than a validator error.
   */
  const RitualHallPlacement = Extension.create({
    name: "ritualHallPlacement",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction(tr) {
            if (!tr.docChanged) return true;
            let misplaced = false;
            tr.doc.descendants((node, _pos, parent) => {
              if (misplaced || node.isTextblock) return false;
              if (
                node.type.name === names.atom &&
                (node.attrs.tag === "gdHall" ||
                  (node.attrs.tag === "sourceOnly" &&
                    sourceOnlyIsHall(node.attrs.raw))) &&
                parent &&
                parent.type.name !== "doc" &&
                !(
                  parent.type.name === names.block &&
                  HALL_PARENT_TAGS.has(parent.attrs.tag)
                )
              )
                misplaced = true;
              return !misplaced;
            });
            return !misplaced;
          },
        }),
      ];
    },
  });

  const plainTitleText = (node: ProseMirrorNode): string | null => {
    if (!node.childCount) return "";
    if (node.childCount !== 1 || node.firstChild?.type.name !== "paragraph")
      return null;
    let value = "",
      valid = true;
    node.firstChild.forEach((child) => {
      if (
        child.isText &&
        child.marks.every((mark) => mark.type.name === names.segment)
      )
        value += child.text ?? "";
      else if (
        child.type.name !== names.inline ||
        child.attrs.tag !== "emptyText"
      )
        valid = false;
    });
    return valid ? value : null;
  };
  const RitualTitleMetadata = Extension.create({
    name: "ritualTitleMetadata",
    addProseMirrorPlugins() {
      // V1 properties still read attrs.text. Keep that existing field in sync
      // with the same plain-title rule as its decoder. Append to the author's
      // history event so Undo restores content AND metadata without a loop.
      if (options.version !== 1) return [];
      return [
        new Plugin({
          appendTransaction(transactions, _before, state) {
            if (!transactions.some((transaction) => transaction.docChanged))
              return null;
            const transaction = state.tr;
            state.doc.descendants((node, pos) => {
              if (node.type.name !== names.block || node.attrs.tag !== "title")
                return;
              const value = plainTitleText(node);
              if (value === null || node.attrs.attrs?.text === value) return;
              transaction.setNodeMarkup(
                pos,
                undefined,
                { ...node.attrs, attrs: { ...node.attrs.attrs, text: value } },
                node.marks,
              );
            });
            return transaction.docChanged ? transaction : null;
          },
        }),
      ];
    },
  });

  const ritualTiptapExtensions = [
    StarterKit.configure({
      bold: options.ownMarks ? false : undefined,
      italic: options.ownMarks ? false : undefined,
      code: false,
      link: false,
      strike: false,
      underline: false,
      blockquote: false,
      bulletList: false,
      codeBlock: false,
      hardBreak: false,
      heading: false,
      horizontalRule: false,
      listItem: false,
      orderedList: false,
      trailingNode: false,
    }),
    RitualBlock,
    RitualTask,
    RitualSpan,
    RitualInline,
    RitualAtom,
    RitualSegment,
    ...(options.extraExtensions ?? []),
    RitualTitleMetadata,
    RitualTaskNesting,
    RitualHallPlacement,
  ];

  const ritualSchema = getSchema(ritualTiptapExtensions);

  /** Refuse visual edits when ProseMirror would alter the semantic reader tree. */
  /** Visual content that provably round-trips, or a thrown error. */
  function checkedVisualContent(
    input: RitualVisualDocument<Version>,
    sourceOnly?: ReadonlySet<RitualSemanticNode>,
  ): JSONContent {
    const content = semanticToTiptap(input, sourceOnly);
    const parsed = ritualSchema.nodeFromJSON(content);
    parsed.check();
    if (
      JSON.stringify(options.toReader(input)) !==
      JSON.stringify(options.toReader(semanticFromTiptap(parsed.toJSON())))
    )
      throw new Error(
        "This structure cannot round-trip through visual editing.",
      );
    return content;
  }

  const fails = (
    input: RitualVisualDocument<Version>,
    node: RitualSemanticNode,
  ) => {
    try {
      checkedVisualContent(
        options.standaloneDocument?.(input, node) ?? {
          ...input,
          nodes: [node],
        },
      );
      return false;
    } catch {
      return true;
    }
  };

  /**
   * Visual editor content for a ritual. A top-level node that cannot round-trip
   * on its own becomes one source-only block holding it verbatim, so the rest
   * stays visually editable; only when that still fails is the whole ritual
   * source-only (`issue`).
   */
  function visualRitualState(input: RitualVisualDocument<Version>): {
    content: JSONContent;
    issue: string | null;
  } {
    try {
      return { content: checkedVisualContent(input), issue: null };
    } catch {
      const sourceOnly = new Set(
        input.nodes.filter((node) => "id" in node && fails(input, node)),
      );
      try {
        if (sourceOnly.size)
          return {
            content: checkedVisualContent(input, sourceOnly),
            issue: null,
          };
      } catch {
        // Only the combination fails: keep the whole ritual in source.
      }
      return {
        content: { type: "doc", content: [{ type: "paragraph" }] },
        issue:
          /*i18n*/ "This ritual contains structures that require source editing. Its content is preserved.",
      };
    }
  }

  /**
   * Find the first top-level node that cannot round-trip through visual editing
   * on its own, so authors can be pointed at it. Returns null when only the
   * combination fails.
   */
  function locateVisualIssue(
    input: RitualVisualDocument<Version>,
  ): { index: number; id?: string } | null {
    for (const [index, node] of input.nodes.entries())
      if (fails(input, node))
        return { index, ...("id" in node ? { id: node.id } : {}) };
    return null;
  }

  /** Keep pasted identities stable in ProseMirror, not just in a derived snapshot. */
  function normalizeTiptapNodeIds(editor: Editor): boolean {
    const seen = new Set<string>();
    const nodeTypes = new Set<string>([
      names.block,
      names.task,
      names.span,
      names.inline,
      names.atom,
    ]);
    const tr = editor.state.tr;
    // Nodes an atom carries (a declaration's options, a source-only node) are
    // renamed here too, once, so a pasted copy keeps stable IDs afterwards.
    const freshen = (nodes: RitualSemanticNode[]): boolean => {
      let changed = false;
      for (const node of nodes) {
        if (node.kind === "text" || node.kind === "annotation") continue;
        if (!isRitualNodeId(node.id) || seen.has(node.id)) {
          node.id = createRitualNodeId();
          changed = true;
        }
        seen.add(node.id);
        if (node.kind === "element" && node.children && freshen(node.children))
          changed = true;
      }
      return changed;
    };
    editor.state.doc.descendants((node, pos) => {
      if (!nodeTypes.has(node.type.name)) return;
      let attrs = node.attrs;
      let changed = false;
      const id = attrs.id;
      if (!(typeof id === "string" && isRitualNodeId(id) && !seen.has(id))) {
        attrs = { ...attrs, id: createRitualNodeId() };
        changed = true;
      }
      seen.add(attrs.id);
      if (node.type.name === names.atom && Array.isArray(attrs.children)) {
        const children = structuredClone(attrs.children);
        if (freshen(children)) {
          attrs = { ...attrs, children };
          changed = true;
        }
      }
      if (attrs.tag === "sourceOnly" && typeof attrs.raw === "string") {
        try {
          const inner = parseJson(attrs.raw) as RitualSemanticNode;
          if (inner.kind === "element" || inner.kind === "legacy")
            inner.id = attrs.id;
          if (inner.kind === "element" && inner.children)
            freshen(inner.children);
          const raw = JSON.stringify(inner);
          if (raw !== attrs.raw) {
            attrs = { ...attrs, raw };
            changed = true;
          }
        } catch {
          // Validated at the clipboard boundary; semanticFromTiptap reports it.
        }
      }
      if (changed) tr.setNodeMarkup(pos, undefined, attrs, node.marks);
    });
    if (!tr.docChanged) return false;
    tr.setMeta("addToHistory", false);
    editor.view.dispatch(tr);
    return true;
  }

  function toInline(node: RitualSemanticNode): JSONContent {
    if (node.kind === "text")
      return node.text
        ? {
            type: "text",
            text: node.text,
            marks: [
              { type: names.segment, attrs: { id: createRitualNodeId() } },
            ],
          }
        : {
            type: names.inline,
            attrs: { id: createRitualNodeId(), tag: "emptyText", attrs: {} },
          };
    if (node.kind !== "element")
      throw new Error("Opaque content cannot be inline");
    const attrs = {
      id: node.id,
      tag: node.tag,
      attrs: node.attrs,
    };
    if (inlineAtoms.has(node.tag))
      return {
        type: names.inline,
        attrs: { ...attrs, children: node.children ?? null },
      };
    if (inlineSpans.has(node.tag))
      return {
        type: names.span,
        attrs,
        content: (node.children ?? []).map(toInline),
      };
    throw new Error(`Unsupported inline node ${node.tag}`);
  }

  function toBlocks(
    nodes: RitualSemanticNode[],
    sourceOnly?: ReadonlySet<RitualSemanticNode>,
  ): JSONContent[] {
    const result: JSONContent[] = [];
    let run: JSONContent[] = [];
    const flush = () => {
      if (run.length) result.push({ type: "paragraph", content: run });
      run = [];
    };
    for (const node of nodes) {
      if (sourceOnly?.has(node) && "id" in node) {
        // Kept verbatim; the source panel edits it.
        flush();
        result.push({
          type: names.atom,
          attrs: {
            id: node.id,
            tag: "sourceOnly",
            attrs: {},
            raw: JSON.stringify(node),
          },
        });
        continue;
      }
      if (inline(node)) {
        run.push(toInline(node));
        continue;
      }
      flush();
      if (node.kind === "annotation") {
        result.push({
          type: names.atom,
          attrs: {
            id: createRitualNodeId(),
            tag: "sourceAnnotation",
            attrs: { style: node.style, text: node.text },
          },
        });
        continue;
      }
      if (node.kind === "legacy") {
        result.push({
          type: names.atom,
          attrs: { id: node.id, tag: "legacy", attrs: {}, raw: node.raw },
        });
        continue;
      }
      if (node.kind !== "element") throw new Error("Invalid semantic node");
      const values =
        options.version === 2 && node.tag === "title"
          ? { ...node.attrs }
          : node.attrs;
      if (options.version === 2 && node.tag === "title") delete values.text;
      const attrs = { id: node.id, tag: node.tag, attrs: values };
      if (blockAtoms.has(node.tag))
        result.push({
          type: names.atom,
          attrs: { ...attrs, children: node.children ?? null },
        });
      else {
        const children = toBlocks(node.children ?? []);
        result.push({
          type: node.tag === "task" ? names.task : names.block,
          attrs,
          // An empty task needs a real caret slot. One empty paragraph projects
          // back to no semantic children, so source and reader output stay empty.
          content:
            node.tag === "task" && !children.length
              ? [{ type: "paragraph" }]
              : children,
        });
      }
    }
    flush();
    return result;
  }

  /**
   * Adapt a validated semantic document into a ProseMirror document. Nodes in
   * `sourceOnly` (top level only) become verbatim source-only blocks.
   */
  function semanticToTiptap(
    input: RitualVisualDocument<Version>,
    sourceOnly?: ReadonlySet<RitualSemanticNode>,
  ): JSONContent {
    const errors = options.validate(input);
    if (errors.length) throw new Error(errors[0]);
    if (
      hasDirectNestedTask(input.nodes.filter((node) => !sourceOnly?.has(node)))
    )
      throw new Error("Nested tasks are not supported by the visual editor");
    const content = toBlocks(input.nodes, sourceOnly);
    return {
      type: "doc",
      content: content.length ? content : [{ type: "paragraph" }],
    };
  }

  function fromInline(node: JSONContent): RitualSemanticNode {
    const base = fromInlineBase(node);
    return options.inlineMarks?.(node, base) ?? base;
  }
  function fromInlineBase(node: JSONContent): RitualSemanticNode {
    if (node.type === "text") {
      let result: RitualSemanticNode = { kind: "text", text: node.text ?? "" };
      if (options.inlineMarks) return result;
      for (const mark of node.marks ?? []) {
        if (mark.type === names.segment) continue;
        if (mark.type !== "bold" && mark.type !== "italic")
          throw new Error(`Unsupported text mark ${mark.type}`);
        result = {
          kind: "element",
          id: createRitualNodeId(),
          tag: mark.type === "bold" ? "b" : "i",
          attrs: {},
          children: [result],
        };
      }
      return result;
    }
    if (node.type === names.inline) {
      if (
        options.version === 2 &&
        node.attrs?.tag !== "emptyText" &&
        !inlineAtoms.has(node.attrs?.tag)
      )
        throw new Error("Invalid inline visual tag");
      if (node.attrs?.tag === "emptyText") return { kind: "text", text: "" };
      return {
        kind: "element",
        id: node.attrs?.id,
        tag: node.attrs?.tag,
        attrs: node.attrs?.attrs ?? {},
        ...(node.attrs?.children === null
          ? {}
          : { children: structuredClone(node.attrs?.children) }),
      };
    }
    if (node.type === names.span) {
      if (options.version === 2 && !inlineSpans.has(node.attrs?.tag))
        throw new Error("Invalid span visual tag");
      return {
        kind: "element",
        id: node.attrs?.id,
        tag: node.attrs?.tag,
        attrs: node.attrs?.attrs ?? {},
        children: convertInline(node.content ?? []),
      };
    }
    throw new Error(`Unsupported inline editor node ${node.type}`);
  }

  function convertInline(nodes: JSONContent[]): RitualSemanticNode[] {
    const converted = nodes.map(fromInline);
    return options.mergeInline?.(converted) ?? converted;
  }

  const titleWords = (nodes: RitualSemanticNode[]): string | null => {
    let value = "";
    for (const node of nodes) {
      if (node.kind === "text") {
        value += node.text;
        continue;
      }
      if (node.kind === "annotation") continue;
      if (node.kind !== "element") return null;
      if (node.tag === "br") {
        value += " ";
        continue;
      }
      if (node.tag === "grade") {
        value += String(node.attrs.grade);
        continue;
      }
      if (!inlineSpans.has(node.tag)) return null;
      const inner = titleWords(node.children ?? []);
      if (inner === null) return null;
      value += inner;
    }
    return value;
  };

  function fromBlocks(nodes: JSONContent[]): RitualSemanticNode[] {
    const result: RitualSemanticNode[] = [];
    let previousParagraph = false;
    for (const node of nodes) {
      if (node.type === "paragraph") {
        if (previousParagraph)
          result.push({
            kind: "element",
            id: options.paragraphBoundaryId?.(node) ?? createRitualNodeId(),
            tag: "br",
            attrs: {},
          });
        const start = result.length;
        let previousSegment: string | null = null;
        for (const part of node.content ?? []) {
          const converted = fromInline(part);
          const segment = part.marks?.find(
            (mark) => mark.type === names.segment,
          )?.attrs?.id;
          const last = result.at(-1);
          if (
            !options.mergeInline &&
            converted.kind === "text" &&
            converted.text !== "" &&
            last?.kind === "text" &&
            last.text !== "" &&
            (typeof segment !== "string" ||
              previousSegment === null ||
              segment === previousSegment)
          )
            last.text += converted.text;
          else result.push(converted);
          previousSegment =
            converted.kind === "text" && typeof segment === "string"
              ? segment
              : null;
        }
        if (options.mergeInline)
          result.splice(
            start,
            result.length - start,
            ...options.mergeInline(result.slice(start)),
          );
        previousParagraph = true;
        continue;
      }
      previousParagraph = false;
      if (node.type === names.atom) {
        if (
          options.version === 2 &&
          !blockAtoms.has(node.attrs?.tag) &&
          !["sourceAnnotation", "legacy", "sourceOnly"].includes(
            node.attrs?.tag,
          )
        )
          throw new Error("Invalid atom visual tag");
        if (node.attrs?.tag === "sourceAnnotation")
          result.push({
            kind: "annotation",
            style: node.attrs.attrs?.style,
            text: node.attrs.attrs?.text,
          });
        else if (node.attrs?.tag === "legacy")
          result.push({
            kind: "legacy",
            id: node.attrs?.id,
            raw: node.attrs?.raw,
          });
        else if (node.attrs?.tag === "sourceOnly") {
          let inner: RitualSemanticNode;
          try {
            inner = parseJson(node.attrs.raw) as RitualSemanticNode;
          } catch {
            throw new Error("A source-only block is damaged. Undo the change.");
          }
          // The atom's ID wins: identity normalization may have renamed a copy.
          result.push(
            inner.kind === "element" || inner.kind === "legacy"
              ? { ...inner, id: node.attrs.id }
              : inner,
          );
        } else
          result.push({
            kind: "element",
            id: node.attrs?.id,
            tag: node.attrs?.tag,
            attrs: node.attrs?.attrs ?? {},
            ...(node.attrs?.children === null
              ? {}
              : { children: structuredClone(node.attrs?.children) }),
          });
        continue;
      }
      if (node.type === names.block || node.type === names.task) {
        if (
          options.version === 2 &&
          (node.type === names.task
            ? node.attrs?.tag !== "task"
            : node.attrs?.tag === "task" ||
              inlineAtoms.has(node.attrs?.tag) ||
              inlineSpans.has(node.attrs?.tag) ||
              blockAtoms.has(node.attrs?.tag))
        )
          throw new Error("Invalid block visual tag");
        const children = fromBlocks(node.content ?? []);
        const attrs = { ...(node.attrs?.attrs ?? {}) };
        if (node.attrs?.tag === "title" && options.version === 2) {
          const value = titleWords(children);
          if (value === null)
            throw new Error("This title requires source editing.");
          attrs.text = value;
        } else if (
          node.attrs?.tag === "title" &&
          children.every((child) => child.kind === "text")
        )
          attrs.text = children
            .map((child) => (child.kind === "text" ? child.text : ""))
            .join("");
        result.push({
          kind: "element",
          id: node.attrs?.id,
          tag: node.attrs?.tag,
          attrs,
          children,
        });
        continue;
      }
      throw new Error(`Unsupported block editor node ${node.type}`);
    }
    return result;
  }

  /** Preserve the first copied identity and replace duplicate IDs after paste/split. */
  function semanticFromTiptap(
    input: JSONContent,
  ): RitualVisualDocument<Version> {
    if (input.type !== "doc") throw new Error("Invalid editor root");
    let result: RitualVisualDocument<Version> = {
      format: "magickli-ritual",
      version: options.version,
      nodes: fromBlocks(input.content ?? []),
    };
    const ids = new Set<string>();
    const normalize = (nodes: RitualSemanticNode[]) => {
      for (const node of nodes) {
        if (node.kind === "text" || node.kind === "annotation") continue;
        if (ids.has(node.id)) node.id = createRitualNodeId();
        ids.add(node.id);
        if (node.kind === "element" && node.children) normalize(node.children);
      }
    };
    if (options.normalizeDocument) {
      const checked = options.normalizeDocument(result);
      if (!checked)
        throw new Error("The visual change is invalid. Undo the change.");
      result = checked;
    } else normalize(result.nodes);
    const emptyTitle = (nodes: RitualSemanticNode[]): boolean =>
      nodes.some(
        (node) =>
          node.kind === "element" &&
          ((node.tag === "title" && !node.attrs.text) ||
            (!!node.children && emptyTitle(node.children))),
      );
    if (emptyTitle(result.nodes))
      throw new Error(
        "A section title needs text. Type one, or remove the title.",
      );
    const errors = options.validate(result);
    if (errors.length) throw new Error(errors[0]);
    return result;
  }

  return {
    names,
    schema: ritualSchema,
    ritualTiptapExtensions,
    visualRitualState,
    locateVisualIssue,
    normalizeTiptapNodeIds,
    semanticToTiptap,
    semanticFromTiptap,
  };
}

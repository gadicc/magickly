// @vitest-environment jsdom
import {
  Editor,
  Extension,
  type Extensions,
  type JSONContent,
} from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import {
  AllSelection,
  NodeSelection,
  Plugin,
  TextSelection,
} from "@tiptap/pm/state";
import { afterEach, expect, it, vi } from "vitest";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import {
  parseRitualPugV2,
  printRitualPugV2,
  RITUAL_PUG_V2_LABELS,
} from "./ritualPugV2";
import { ritualVisualV2AddressContext } from "./ritualVisualV2AddressContext";
import { applyRitualVisualV2AddressTransaction } from "./ritualVisualV2Addresses";
import {
  canConvertRitualVisualV2AddressSelection,
  convertRitualVisualV2AddressSelection,
} from "./ritualVisualV2AddressSelection";
import {
  flushRitualVisualV2Snapshot,
  readRitualVisualV2Snapshot,
  ritualVisualV2TransactionKey,
} from "./ritualVisualV2Transactions";
import { parseRitualSemanticV2Json } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
const text = (text: string) => ({ kind: "text", text });
const note = (children: unknown[]) => ({
  kind: "element",
  tag: "note",
  id: "Note000000000001",
  attrs: {},
  children,
});
function open(children: unknown[] = [text("Start. ")], extra: Extensions = []) {
  const original = parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [
        {
          kind: "element",
          tag: "declareParticipant",
          id: "Decl000000000001",
          attrs: {
            role: "stolistes",
            locale: "en",
            settings: createEnglishParticipantSettings({
              title: "Frater",
              preset: "he",
            }),
          },
        },
        {
          kind: "element",
          tag: "declareParticipant",
          id: "Decl000000000002",
          attrs: {
            role: "dadouchos",
            locale: "en",
            settings: createEnglishParticipantSettings({
              title: "Soror",
              preset: "she",
            }),
          },
        },
        note(children),
      ],
    }),
  )!;
  expect(original).not.toBeNull();
  let id = 0;
  const fresh = vi.fn(() => "Addr" + String(++id).padStart(12, "0")),
    issue = vi.fn();
  const element = document.createElement("div");
  document.body.append(element);
  const editor = new Editor({
    element,
    content: semanticV2ToTiptap(original),
    extensions: [
      ...createRitualVisualV2EditorExtensions({ fresh, onIssue: issue }),
      ...extra,
    ],
  });
  editors.push(editor);
  editor.commands.setTextSelection(editor.state.doc.content.size - 2);
  return { editor, fresh, issue, original };
}
function type(editor: Editor, text: string) {
  for (const char of text) {
    const { from, to } = editor.state.selection;
    if (
      !editor.view.someProp("handleTextInput", (handler) =>
        handler(editor.view, from, to, char, () =>
          editor.state.tr.insertText(char, from, to),
        ),
      )
    )
      editor.view.dispatch(editor.state.tr.insertText(char, from, to));
  }
}
function strict(editor: Editor) {
  const value = readRitualVisualV2Snapshot(editor.state);
  expect(value.status).toBe("valid");
  if (value.status !== "valid") throw Error("Invalid test document");
  return value.document;
}
function persons(editor: Editor) {
  const found: JSONContent[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "ritualInlineV2" && node.attrs.tag === "person")
      found.push(node.toJSON());
  });
  return found;
}
const keyDown = (
  editor: Editor,
  key: string,
  options: KeyboardEventInit = {},
) =>
  editor.view.someProp("handleKeyDown", (handler) =>
    handler(
      editor.view,
      new KeyboardEvent("keydown", {
        key,
        keyCode: key.toUpperCase().charCodeAt(0),
        code: "Key" + key.toUpperCase(),
        bubbles: true,
        ...options,
      }),
    ),
  );
it("converts only a fresh completed phrase through the shared source recognizer, allocating once", () => {
  const { editor, fresh, original } = open();
  type(editor, "Frater Stolistes");
  expect(persons(editor)).toEqual([]);
  const allocations = fresh.mock.calls.length;
  type(editor, " ");
  expect(persons(editor)).toHaveLength(1);
  expect(fresh.mock.calls.length - allocations).toBe(1);
  const atom = persons(editor)[0],
    expected = parseRitualPugV2(
      printRitualPugV2(original).split("\nnote#")[0] +
        "\nnote#Note000000000001 Frater Stolistes#" +
        atom.attrs!.id +
        "\n",
    );
  expect(strict(editor).nodes.at(-1)).toMatchObject({ id: "Note000000000001" });
  expect(
    (strict(editor).nodes.at(-1) as { children: readonly unknown[] })
      .children[1],
  ).toEqual(
    (expected.nodes.at(-1) as { children: readonly unknown[] }).children[0],
  );
  const converted = editor.getJSON(),
    count = fresh.mock.calls.length;
  expect(keyDown(editor, "z", { ctrlKey: true })).toBe(true);
  expect(persons(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Start. Frater Stolistes ");
  expect(keyDown(editor, "Z", { ctrlKey: true, shiftKey: true })).toBe(true);
  expect(editor.getJSON()).toEqual(converted);
  expect(fresh).toHaveBeenCalledTimes(count);
});
it.each(["s", "#", "-"])(
  "keeps exact semantic IDs when later text %s follows an atom",
  (suffix) => {
    const { editor } = open();
    type(editor, "Frater Stolistes ");
    const atom = persons(editor)[0];
    editor.commands.setTextSelection(editor.state.selection.from - 1);
    type(editor, suffix);
    const value = strict(editor);
    expect(parseRitualPugV2(printRitualPugV2(value))).toEqual(value);
    expect(persons(editor)[0].attrs!.id).toBe(atom.attrs!.id);
  },
);
it("Undo is not joined with a later delimiter Backspace, and retyping after Undo remains literal", () => {
  const { editor } = open();
  type(editor, "Frater Stolistes ");
  const converted = editor.getJSON();
  editor.commands.deleteRange({
    from: editor.state.selection.from - 1,
    to: editor.state.selection.from,
  });
  expect(editor.commands.undo()).toBe(true);
  expect(editor.getJSON()).toEqual(converted);
  expect(editor.commands.undo()).toBe(true);
  expect(persons(editor)).toEqual([]);
  editor.commands.deleteRange({
    from: editor.state.selection.from - 1,
    to: editor.state.selection.from,
  });
  type(editor, " ");
  expect(persons(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Start. Frater Stolistes ");
});
it("keeps corrected native typing eligible while resetting on a selection jump", () => {
  const { editor } = open();
  type(editor, "Frater Stolistess");
  editor.commands.deleteRange({
    from: editor.state.selection.from - 1,
    to: editor.state.selection.from,
  });
  type(editor, " ");
  expect(persons(editor)).toHaveLength(1);
  type(editor, " Soror Dadouchos");
  const end = editor.state.selection.from;
  editor.commands.setTextSelection(end - 1);
  editor.commands.setTextSelection(end);
  type(editor, " ");
  expect(persons(editor)).toHaveLength(1);
});
it("leaves loaded literals, programmatic applyInputRules and composition-end input untouched", async () => {
  const { editor, original } = open([text("Frater Stolistes said")]);
  editor.commands.deleteRange({
    from: editor.state.selection.from - 5,
    to: editor.state.selection.from,
  });
  type(editor, " ");
  expect(persons(editor)).toEqual([]);
  editor.commands.insertContent(" Soror Dadouchos ", { applyInputRules: true });
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(persons(editor)).toEqual([]);
  Object.defineProperty(editor.view, "composing", {
    configurable: true,
    value: true,
  });
  type(editor, " Frater Hierophant ");
  Object.defineProperty(editor.view, "composing", {
    configurable: true,
    value: false,
  });
  editor.view.dom.dispatchEvent(
    new CompositionEvent("compositionend", { bubbles: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(persons(editor)).toEqual([]);
  expect(parseRitualPugV2(printRitualPugV2(strict(editor)))).toEqual(
    strict(editor),
  );
  expect(original.nodes).toHaveLength(3);
});
it.each([
  "Frater Stolisties ",
  "Frater Stolistes's ",
  "Frater Stolistes#Person0000000001 ",
])("leaves unmatched or explicitly identified text literal: %s", (phrase) => {
  const { editor } = open();
  type(editor, phrase);
  expect(persons(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Start. " + phrase);
});
it("does not swallow Enter after a completed phrase", () => {
  const { editor } = open();
  type(editor, "Frater Stolistes");
  expect(keyDown(editor, "Enter")).toBe(true);
  expect(persons(editor)).toEqual([]);
  expect(editor.state.doc.lastChild!.childCount).toBe(2);
  strict(editor);
});
it("does not treat a neighboring marked letter as a word boundary", () => {
  const { editor } = open([
    {
      kind: "element",
      tag: "b",
      id: "Bold000000000001",
      attrs: {},
      children: [text("x")],
    },
  ]);
  type(editor, "Frater Stolistes ");
  expect(persons(editor)).toEqual([]);
});
it("preserves one bold extent through typed conversion and exact Undo/Redo", () => {
  const { editor } = open();
  expect(keyDown(editor, "b", { ctrlKey: true })).toBe(true);
  type(editor, "Frater Stolistes ");
  const atom = persons(editor)[0];
  expect(atom).toBeDefined();
  expect(
    atom.marks?.filter((mark) => mark.type === "ritualBoldV2"),
  ).toHaveLength(1);
  const value = strict(editor);
  expect(parseRitualPugV2(printRitualPugV2(value))).toEqual(value);
  const converted = editor.getJSON();
  expect(editor.commands.undo()).toBe(true);
  expect(persons(editor)).toEqual([]);
  expect(editor.commands.redo()).toBe(true);
  expect(editor.getJSON()).toEqual(converted);
});
it("silently rejects a noncanonical address conversion instead of invalidating the literal input", () => {
  const { editor, issue } = open();
  type(editor, "Ordinary words.");
  const before = editor.getJSON(),
    typeNode = editor.state.schema.nodes.ritualInlineV2;
  editor.view.dispatch(
    closeHistory(
      editor.state.tr.replaceWith(
        2,
        3,
        typeNode.create({
          id: null,
          tag: "person",
          attrs: { role: "invalid role", form: "address" },
          children: [],
        }),
      ),
    ).setMeta(ritualVisualV2TransactionKey, "address"),
  );
  expect(editor.getJSON()).toEqual(before);
  expect(issue).not.toHaveBeenCalled();
  strict(editor);
});
it("has no frozen role labels that prematurely match another multiword role", () => {
  const labels = Object.keys(RITUAL_PUG_V2_LABELS);
  expect(
    labels.filter((label) =>
      labels.some((other) => other.startsWith(label + " ")),
    ),
  ).toEqual([]);
});

it.each(["Frater Hierophant ", "Soror Stolistes "])(
  "silently retains a phrase without compatible declared fallback: %s",
  (phrase) => {
    const { editor, issue } = open();
    type(editor, phrase);
    expect(persons(editor)).toEqual([]);
    expect(issue).not.toHaveBeenCalled();
    expect(editor.state.doc.textContent).toBe("Start. " + phrase);
    strict(editor);
  },
);
it("keeps the surviving reference ID after deleting the first repeated address", () => {
  const { editor } = open();
  type(editor, "Frater Stolistes Frater Stolistes ");
  const [first, second] = persons(editor);
  expect(first.attrs!.id).not.toBe(second.attrs!.id);
  let firstPos = -1;
  editor.state.doc.descendants((node, pos) => {
    if (node.attrs.id === first.attrs!.id) firstPos = pos;
  });
  editor.commands.deleteRange({ from: firstPos, to: firstPos + 1 });
  expect(persons(editor)).toHaveLength(1);
  expect(persons(editor)[0].attrs!.id).toBe(second.attrs!.id);
  strict(editor);
});
it("bounds long native typing context and respects a preceding astral letter across formatting", () => {
  const long = open();
  type(long.editor, "A".repeat(160) + " Frater Stolistes ");
  expect(persons(long.editor)).toHaveLength(1);
  const adjacent = open([
    {
      kind: "element",
      tag: "b",
      id: "Bold000000000001",
      attrs: {},
      children: [text("𐐀")],
    },
  ]);
  type(adjacent.editor, "Frater Stolistes ");
  expect(persons(adjacent.editor)).toEqual([]);
});
it("does not auto-convert replacement, bulk text input or deferred composition recovery", () => {
  const replacement = open([text("Frater Stolistes")]);
  replacement.editor.commands.selectAll();
  type(replacement.editor, "Frater Stolistes ");
  expect(persons(replacement.editor)).toEqual([]);
  const bulk = open();
  const { from, to } = bulk.editor.state.selection;
  const value = "Frater Stolistes ";
  expect(
    bulk.editor.view.someProp("handleTextInput", (handler) =>
      handler(bulk.editor.view, from, to, value, () =>
        bulk.editor.state.tr.insertText(value, from, to),
      ),
    ),
  ).toBeFalsy();
  const deferred = open();
  type(deferred.editor, "Frater Stolistes");
  deferred.editor.view.dispatch(
    deferred.editor.state.tr.setMeta("composition", 1),
  );
  type(deferred.editor, " ");
  expect(persons(deferred.editor)).toEqual([]);
});
it("does not adopt a conversion after an unrelated append plugin changes the typed document", () => {
  let changed = false;
  const append = Extension.create({
    name: "syntheticAppend",
    addProseMirrorPlugins: () => [
      new Plugin({
        appendTransaction(transactions, _old, next) {
          if (
            !changed &&
            transactions.some((tr) => tr.docChanged) &&
            next.doc.textContent.endsWith("Frater Stolistes ")
          ) {
            changed = true;
            return next.tr.insertText("External ", 2);
          }
          return null;
        },
      }),
    ],
  });
  const { editor } = open(undefined, [append]);
  type(editor, "Frater Stolistes ");
  expect(changed).toBe(true);
  expect(persons(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe(
    "External Start. Frater Stolistes ",
  );
  strict(editor);
});

it("keeps a freshly typed title split across bold and plain leaves literal", () => {
  const { editor } = open();
  keyDown(editor, "b", { ctrlKey: true });
  type(editor, "F");
  const marked = editor.state.selection.$from.nodeBefore!;
  const id = marked.marks.find((mark) => mark.type.name === "ritualBoldV2")!
    .attrs.id;
  keyDown(editor, "b", { ctrlKey: true });
  type(editor, "rater Stolistes ");
  expect(persons(editor)).toEqual([]);
  const ids: string[] = [];
  editor.state.doc.descendants((node) => {
    for (const mark of node.marks)
      if (mark.type.name === "ritualBoldV2") ids.push(mark.attrs.id);
  });
  expect(ids).toEqual([id]);
  expect(parseRitualPugV2(printRitualPugV2(strict(editor)))).toEqual(
    strict(editor),
  );
});
it.each(["s", " "])(
  "excludes a DOM-style composition-tagged default transaction for %j",
  async (char) => {
    const { editor } = open();
    type(editor, char === "s" ? "Frater Stoliste" : "Frater Stolistes");
    const { from, to } = editor.state.selection;
    editor.view.someProp("handleTextInput", (handler) =>
      handler(editor.view, from, to, char, () =>
        editor.state.tr.insertText(char, from, to).setMeta("composition", 1),
      ),
    );
    expect(persons(editor)).toEqual([]);
    await flushRitualVisualV2Snapshot(editor.view);
    if (char === "s") type(editor, " ");
    expect(persons(editor)).toEqual([]);
    strict(editor);
  },
);
it("retires fresh typing provenance when a repair replaces a larger range", () => {
  let changed = false;
  const repair = Extension.create({
    name: "syntheticPositionalRepair",
    addProseMirrorPlugins: () => [
      new Plugin({
        appendTransaction(transactions, _old, next) {
          if (
            changed ||
            !transactions.some((tr) => tr.docChanged) ||
            !next.doc.textContent.includes("Frater S.")
          )
            return null;
          changed = true;
          let pos = -1;
          next.doc.descendants((node, at) => {
            if (node.isText && node.text!.includes("Frater S.")) pos = at;
          });
          const end = next.selection.from;
          return next.tr
            .replaceWith(pos, end, next.doc.slice(pos, end).content)
            .setMeta(ritualVisualV2TransactionKey, "repair");
        },
      }),
    ],
  });
  const { editor } = open([text("Frater .")], [repair]);
  let pos = -1;
  editor.state.doc.descendants((node, at) => {
    if (node.isText && node.text === "Frater .") pos = at;
  });
  editor.commands.setTextSelection(pos + "Frater ".length);
  type(editor, "Stolistes ");
  expect(changed).toBe(true);
  expect(persons(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Frater Stolistes .");
  strict(editor);
});
it("takes the atom's marks from the settled repair rather than pre-dispatch input", () => {
  let changed = false;
  const repair = Extension.create({
    name: "syntheticMarkRepair",
    addProseMirrorPlugins: () => [
      new Plugin({
        appendTransaction(transactions, _old, next) {
          if (
            changed ||
            !transactions.some((tr) => tr.docChanged) ||
            !next.doc.textContent.endsWith("Frater Stolistes ")
          )
            return null;
          changed = true;
          let pos = -1;
          next.doc.descendants((node, at) => {
            if (node.isText && node.text === "Frater Stolistes ") pos = at;
          });
          expect(pos).toBeGreaterThan(0);
          const type = next.schema.marks.ritualBoldV2;
          return next.tr
            .removeMark(pos, next.selection.from, type)
            .addMark(
              pos,
              next.selection.from,
              type.create({ id: "Bold000000000009" }),
            )
            .setMeta(ritualVisualV2TransactionKey, "repair");
        },
      }),
    ],
  });
  const { editor } = open(undefined, [repair]);
  keyDown(editor, "b", { ctrlKey: true });
  type(editor, "Frater Stolistes ");
  expect(changed).toBe(true);
  expect(persons(editor)).toHaveLength(1);
  expect(
    persons(editor)[0].marks!.find((mark) => mark.type === "ritualBoldV2")!
      .attrs!.id,
  ).toBe("Bold000000000009");
  strict(editor);
});

it.each(["keypress", "DOM"])(
  "handles the installed %s default input transaction shape",
  (mode) => {
    const { editor } = open();
    for (const char of "Frater Stolistes ") {
      const { from, to } = editor.state.selection;
      editor.view.someProp("handleTextInput", (handler) =>
        handler(editor.view, from, to, char, () => {
          if (mode === "keypress") return editor.state.tr.insertText(char);
          const tr = editor.state.tr.insertText(char, from, to);
          return tr
            .setSelection(TextSelection.create(tr.doc, from + char.length))
            .scrollIntoView();
        }),
      );
    }
    expect(persons(editor)).toHaveLength(1);
    strict(editor);
    expect(editor.commands.undo()).toBe(true);
    expect(editor.state.doc.textContent).toBe("Start. Frater Stolistes ");
  },
);
it("round-trips adjacent person atoms without greedy shortcut IDs", () => {
  const { editor } = open();
  type(editor, "Frater Stolistes ");
  const first = persons(editor)[0].attrs!.id;
  editor.commands.deleteRange({
    from: editor.state.selection.from - 1,
    to: editor.state.selection.from,
  });
  type(editor, "Frater Stolistes ");
  expect(persons(editor)).toHaveLength(2);
  expect(persons(editor)[0].attrs!.id).toBe(first);
  expect(persons(editor)[1].attrs!.id).not.toBe(first);
  const value = strict(editor);
  expect(parseRitualPugV2(printRitualPugV2(value))).toEqual(value);
});
it("does not split the typing Undo group when a conversion is declined", () => {
  const { editor } = open();
  type(editor, "Soror Stolistes ");
  expect(persons(editor)).toEqual([]);
  expect(editor.commands.undo()).toBe(true);
  expect(editor.state.doc.textContent).toBe("Start. ");
});

it("matches Source for a complete fresh address at an inline wrapper's interior start", () => {
  const { editor } = open([
    text("x"),
    {
      kind: "element",
      tag: "b",
      id: "Bold000000000001",
      attrs: {},
      children: [text("tail")],
    },
  ]);
  let start = -1;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === "tail") start = pos;
  });
  expect(start).toBeGreaterThan(0);
  editor.commands.setTextSelection(start);
  type(editor, "Frater Stolistes ");
  expect(persons(editor)).toHaveLength(1);
  const value = strict(editor);
  expect(parseRitualPugV2(printRitualPugV2(value))).toEqual(value);
  expect(JSON.stringify(value)).toContain('"id":"Bold000000000001"');
});

function proposedAddress(editor: Editor, role = "stolistes") {
  const atom = editor.state.schema.nodes.ritualInlineV2.create({
    id: null,
    tag: "person",
    attrs: {
      role,
      form: "address",
      label: "Stolistes",
      authoredTitle: "Frater",
      sourceLocale: "en",
    },
    children: [],
  });
  return editor.state.tr.replaceSelectionWith(atom);
}
it("declines invalid admission without dispatching or invoking beforeTransaction", () => {
  const { editor } = open(),
    before = editor.state,
    listener = vi.fn();
  editor.on("beforeTransaction", listener);
  expect(
    applyRitualVisualV2AddressTransaction(
      editor.view,
      proposedAddress(editor, "hierophant"),
    ),
  ).toBe("declined");
  expect(editor.state).toBe(before);
  expect(listener).not.toHaveBeenCalled();
});
it("adopts one cached candidate ID through admission, filtering and append repair", () => {
  const { editor, fresh } = open(),
    before = fresh.mock.calls.length;
  expect(
    applyRitualVisualV2AddressTransaction(editor.view, proposedAddress(editor)),
  ).toBe("converted");
  expect(persons(editor)).toHaveLength(1);
  expect(fresh.mock.calls.length - before).toBe(1);
  strict(editor);
});
function rejectAddresses() {
  return Extension.create({
    name: "syntheticAddressFilter",
    addProseMirrorPlugins: () => [
      new Plugin({
        filterTransaction: (tr) =>
          tr.getMeta(ritualVisualV2TransactionKey) !== "address",
      }),
    ],
  });
}
it("distinguishes a second filter's refusal from actual address adoption", () => {
  const { editor } = open(undefined, [rejectAddresses()]),
    before = editor.state;
  expect(
    applyRitualVisualV2AddressTransaction(editor.view, proposedAddress(editor)),
  ).toBe("declined");
  expect(editor.state).toBe(before);
  expect(persons(editor)).toEqual([]);
});
it.each(["selection", "readonly"])(
  "refuses stale fallback after a rejected root changes %s in beforeTransaction",
  (kind) => {
    const { editor } = open(undefined, [rejectAddresses()]),
      before = editor.getJSON();
    editor.on("beforeTransaction", ({ transaction }) => {
      if (transaction.getMeta(ritualVisualV2TransactionKey) === "address") {
        if (kind === "selection") editor.commands.setTextSelection(3);
        else editor.setEditable(false, false);
      }
    });
    expect(
      applyRitualVisualV2AddressTransaction(
        editor.view,
        proposedAddress(editor),
      ),
    ).toBe("changed");
    expect(editor.getJSON()).toEqual(before);
    expect(persons(editor)).toEqual([]);
  },
);
it("recognizes the accepted nonce even when a transaction listener changes selection", () => {
  const { editor } = open();
  editor.on("transaction", ({ transaction }) => {
    if (transaction.getMeta(ritualVisualV2TransactionKey) === "address")
      editor.commands.setTextSelection(3);
  });
  expect(
    applyRitualVisualV2AddressTransaction(editor.view, proposedAddress(editor)),
  ).toBe("converted");
  expect(persons(editor)).toHaveLength(1);
  strict(editor);
});
it("rechecks editability even when a refused admission's allocator changes it", () => {
  const { editor, fresh } = open(),
    before = editor.state,
    listener = vi.fn();
  editor.on("beforeTransaction", listener);
  fresh.mockImplementationOnce(() => {
    editor.setEditable(false, false);
    return "Addr000000000001";
  });
  expect(
    applyRitualVisualV2AddressTransaction(
      editor.view,
      proposedAddress(editor, "hierophant"),
    ),
  ).toBe("changed");
  expect(editor.state).toBe(before);
  expect(listener).not.toHaveBeenCalled();
  expect(persons(editor)).toEqual([]);
});

function selectLiteral(editor: Editor, literal: string) {
  let pos = -1;
  editor.state.doc.descendants((node, at) => {
    if (node.isText && node.text!.includes(literal))
      pos = at + node.text!.indexOf(literal);
  });
  expect(pos).toBeGreaterThan(0);
  editor.commands.setTextSelection({ from: pos, to: pos + literal.length });
  return pos;
}
it("explicitly converts loaded text, preserves whitespace, and leaves a safe typing caret", () => {
  const { editor, fresh } = open([text("Before Frater Stolistes after.")]);
  selectLiteral(editor, " Frater Stolistes ");
  const before = editor.getJSON(),
    selection = editor.state.selection.toJSON(),
    count = fresh.mock.calls.length;
  expect(canConvertRitualVisualV2AddressSelection(editor.view)).toBe(true);
  expect(fresh).toHaveBeenCalledTimes(count);
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(true);
  expect(editor.state.selection.empty).toBe(true);
  const converted = editor.getJSON(),
    id = persons(editor)[0].attrs!.id;
  expect(editor.state.doc.textContent).toBe("Before  after.");
  type(editor, "!");
  expect(persons(editor)[0].attrs!.id).toBe(id);
  expect(editor.state.doc.textContent).toBe("Before ! after.");
  expect(editor.commands.undo()).toBe(true);
  expect(editor.getJSON()).toEqual(converted);
  expect(editor.commands.undo()).toBe(true);
  expect(editor.getJSON()).toEqual(before);
  expect(editor.state.selection.toJSON()).toEqual(selection);
  expect(editor.commands.redo()).toBe(true);
  expect(editor.getJSON()).toEqual(converted);
  expect(persons(editor)[0].attrs!.id).toBe(id);
  strict(editor);
});
it("explicit refusal does not dispatch for an incompatible ritual fallback", () => {
  const { editor } = open([text("Frater Hierophant")]);
  selectLiteral(editor, "Frater Hierophant");
  const before = editor.state,
    listener = vi.fn();
  editor.on("beforeTransaction", listener);
  expect(canConvertRitualVisualV2AddressSelection(editor.view)).toBe(true);
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  expect(editor.state).toBe(before);
  expect(listener).not.toHaveBeenCalled();
});
it("refuses cross-leaf, all-document and atom selections", () => {
  const { editor } = open([
    {
      kind: "element",
      tag: "b",
      id: "Bold000000000001",
      attrs: {},
      children: [text("Frater ")],
    },
    text("Stolistes"),
  ]);
  let from = -1,
    to = -1;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === "Frater ") from = pos;
    if (node.isText && node.text === "Stolistes") to = pos + node.nodeSize;
  });
  editor.commands.setTextSelection({ from, to });
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  editor.view.dispatch(
    editor.state.tr.setSelection(new AllSelection(editor.state.doc)),
  );
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  editor.view.dispatch(
    editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)),
  );
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  expect(persons(editor)).toEqual([]);
});
it.each([
  "xFrater Stolistes",
  "Frater Stolistes#Person0000000001",
  "Frater Stolistes's",
])("explicitly selected substring respects surrounding text: %s", (value) => {
  const { editor } = open([text(value)]);
  selectLiteral(editor, "Frater Stolistes");
  expect(canConvertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
});
it("refuses readonly and deferred explicit selection without changing it", () => {
  const { editor } = open([text("Frater Stolistes")]);
  selectLiteral(editor, "Frater Stolistes");
  const before = editor.getJSON();
  editor.setEditable(false, false);
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  editor.setEditable(true, false);
  editor.view.dispatch(editor.state.tr.setMeta("composition", 0));
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  expect(editor.getJSON()).toEqual(before);
});
it("refuses empty, whitespace-only and cross-wrapper selections without dispatch", () => {
  const { editor } = open([
    text("Before   "),
    {
      kind: "element",
      tag: "b",
      id: "Bold000000000001",
      attrs: {},
      children: [text("Frater Stolistes")],
    },
    text(" after"),
  ]);
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  selectLiteral(editor, "   ");
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  const start = selectLiteral(editor, "Before");
  editor.commands.setTextSelection({
    from: start + "Before   ".length,
    to: editor.state.doc.content.size - 2,
  });
  const before = editor.state,
    listener = vi.fn();
  editor.on("beforeTransaction", listener);
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  expect(editor.state).toBe(before);
  expect(listener).not.toHaveBeenCalled();
});
it("rejects surrogate-split context and resolves logical characters across inline wrappers", () => {
  const { editor } = open([
    text("😀 "),
    {
      kind: "element",
      tag: "b",
      id: "Bold000000000001",
      attrs: {},
      children: [text("x")],
    },
    text("Tail"),
  ]);
  let emoji = -1,
    tail = -1;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === "😀 ") emoji = pos;
    if (node.isText && node.text === "Tail") tail = pos;
  });
  expect(ritualVisualV2AddressContext(editor.state.doc, emoji + 1)).toBeNull();
  expect(ritualVisualV2AddressContext(editor.state.doc, tail)?.before).toBe(
    "😀 x",
  );
  expect(ritualVisualV2AddressContext(editor.state.doc, tail)?.after).toBe(
    "Tail",
  );
});
it("refuses an explicit selection whose endpoint splits a Unicode code point", () => {
  const { editor } = open([text("😀Frater Stolistes")]);
  const from = selectLiteral(editor, "Frater Stolistes");
  editor.commands.setTextSelection({
    from: from - 1,
    to: editor.state.selection.to,
  });
  const before = editor.state;
  expect(convertRitualVisualV2AddressSelection(editor.view)).toBe(false);
  expect(editor.state).toBe(before);
  expect(persons(editor)).toEqual([]);
});

it("rechecks the settled word boundary after an owned equal-size repair", () => {
  let changed = false;
  const repair = Extension.create({
    name: "syntheticBoundaryRepair",
    addProseMirrorPlugins: () => [
      new Plugin({
        appendTransaction(transactions, _old, next) {
          if (
            changed ||
            !transactions.some((tr) => tr.docChanged) ||
            !next.doc.textContent.endsWith("Frater Stolistes ")
          )
            return null;
          changed = true;
          let pos = -1;
          next.doc.descendants((node, at) => {
            if (node.isText && node.text === "Start. ")
              pos = at + node.text.length - 1;
          });
          expect(pos).toBeGreaterThan(0);
          return next.tr
            .insertText("x", pos, pos + 1)
            .setMeta(ritualVisualV2TransactionKey, "repair");
        },
      }),
    ],
  });
  const { editor } = open(undefined, [repair]);
  type(editor, "Frater Stolistes ");
  expect(changed).toBe(true);
  expect(persons(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Start.xFrater Stolistes ");
  strict(editor);
});

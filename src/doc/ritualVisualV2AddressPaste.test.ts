// @vitest-environment jsdom
import {
  extensions as coreExtensions,
  Editor,
  Extension,
  type Extensions,
} from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { afterEach, expect, it, vi } from "vitest";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { ritualVisualV2TransactionKey } from "./ritualVisualV2Transactions";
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
function open(text = "Before Tail", extra: Extensions = []) {
  const model = parseRitualSemanticV2Json(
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
          tag: "note",
          id: "Note000000000001",
          attrs: {},
          children: [{ kind: "text", text }],
        },
      ],
    }),
  )!;
  let next = 0;
  const fresh = vi.fn(() => "Pste" + String(++next).padStart(12, "0")),
    issue = vi.fn();
  const element = document.createElement("div");
  document.body.append(element);
  const editor = new Editor({
    element,
    content: semanticV2ToTiptap(model),
    extensions: [
      ...createRitualVisualV2EditorExtensions({ fresh, onIssue: issue }),
      ...extra,
    ],
  });
  editors.push(editor);
  let pos = -1;
  editor.state.doc.descendants((node, at) => {
    if (node.isText && node.text === text) pos = at;
  });
  editor.commands.setTextSelection(pos + text.indexOf("Tail"));
  editor.view.focus();
  return { editor, fresh, issue };
}
/** Real PM DOM pipeline with a synthetic DataTransfer; no OS clipboard claim. */
function paste(
  editor: Editor,
  text: string,
  types = ["text/plain"],
  html = "",
  alreadyPrevented = false,
) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      types,
      files: [],
      items: types.map(() => ({ kind: "string" })),
      getData: (type: string) =>
        type === "text/plain" || type === "Text"
          ? text
          : type === "text/html"
            ? html
            : "",
    },
  });
  if (alreadyPrevented) event.preventDefault();
  editor.view.dom.dispatchEvent(event);
  return event;
}
function people(editor: Editor) {
  const found: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "ritualInlineV2" && node.attrs.tag === "person")
      found.push(node.attrs.id);
  });
  return found;
}
it("registers the actual controller before the sole address paste handler and text transformer", () => {
  const { editor } = open();
  const handlers: unknown[] = [];
  editor.view.someProp("handlePaste", (handler) => {
    handlers.push(handler);
    return false;
  });
  expect(handlers).toHaveLength(3);
  expect(handlers[0]).toBe(
    ritualVisualV2TransactionKey.get(editor.state)!.props.handlePaste,
  );
  expect(editor.extensionManager.extensions).toContain(coreExtensions.Paste);
  const texts: unknown[] = [];
  editor.view.someProp("transformPastedText", (handler) => {
    texts.push(handler);
    return false;
  });
  expect(texts).toHaveLength(1);
  expect(
    editor.view.someProp("clipboardTextParser", (handler) => handler),
  ).toBeUndefined();
  expect(
    editor.extensionManager.extensions.filter(
      (extension) => extension.config.addPasteRules,
    ),
  ).toEqual([]);
});
it("converts actual plaintext DOM paste once and restores exact document, selection and IDs", () => {
  const { editor } = open(),
    before = editor.getJSON(),
    selection = editor.state.selection.toJSON();
  const observed = vi.fn();
  editor.on("paste", observed);
  const event = paste(editor, "Frater Stolistes ");
  expect(event.defaultPrevented).toBe(true);
  expect(observed).toHaveBeenCalledTimes(1);
  expect(people(editor)).toHaveLength(1);
  const id = people(editor)[0],
    after = editor.getJSON();
  expect(editor.state.doc.textContent).toBe("Before  Tail");
  expect(editor.commands.undo()).toBe(true);
  expect(editor.getJSON()).toEqual(before);
  expect(editor.state.selection.toJSON()).toEqual(selection);
  expect(editor.commands.redo()).toBe(true);
  expect(editor.getJSON()).toEqual(after);
  expect(people(editor)).toEqual([id]);
});
it("delegates an invalid conversion to PM literal paste without dispatching a rejected address", () => {
  const { editor, issue } = open(),
    kinds: unknown[] = [];
  editor.on("beforeTransaction", ({ transaction }) =>
    kinds.push(transaction.getMeta(ritualVisualV2TransactionKey)),
  );
  paste(editor, "Frater Hierophant ");
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Before Frater Hierophant Tail");
  expect(kinds).not.toContain("address");
  expect(issue).not.toHaveBeenCalled();
});
it("leaves programmatic and HTML/semantic-origin paste literal", () => {
  const program = open();
  program.editor.view.pasteText(
    "Frater Stolistes ",
    new Event("paste") as ClipboardEvent,
  );
  expect(people(program.editor)).toEqual([]);
  const rich = open();
  paste(
    rich.editor,
    "Frater Stolistes ",
    ["text/plain", "text/html"],
    "<p>Frater Stolistes </p>",
  );
  expect(people(rich.editor)).toEqual([]);
  const custom = open();
  paste(custom.editor, "Frater Stolistes ", [
    "text/plain",
    "application/x-synthetic-semantic",
  ]);
  expect(people(custom.editor)).toEqual([]);
});

it("uses PM's real multiline shape while preserving leading and trailing empty paragraphs", () => {
  const { editor } = open();
  paste(editor, "\nFrater Stolistes\n\nFrater Stolistes\n");
  expect(people(editor)).toHaveLength(2);
  const paragraphs: unknown[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "paragraph") paragraphs.push(node.toJSON());
  });
  expect(paragraphs).toHaveLength(4);
  expect(editor.state.doc.firstChild!.type.name).toBe("ritualAtomV2");
  expect(editor.state.doc.textContent).toBe("Before Tail");
});
it.each([
  { text: "xTail", pasted: "Frater Stolistes " },
  { text: "Frater Tail", pasted: "Stolistes " },
])(
  "keeps document context literal at an open paste edge: $text",
  ({ text, pasted }) => {
    const { editor } = open(text);
    paste(editor, pasted);
    expect(people(editor)).toEqual([]);
    expect(editor.state.doc.textContent).toBe(
      text.replace("Tail", pasted + "Tail"),
    );
  },
);
it("vetoes an existing ID suffix outside the pasted leaf", () => {
  const { editor } = open("Tail#Person0000000001");
  editor.commands.setTextSelection({
    from: editor.state.selection.from,
    to: editor.state.selection.from + 4,
  });
  paste(editor, "Frater Stolistes");
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe(
    "Frater Stolistes#Person0000000001",
  );
});
it("falls back literally with competing text transformers or clipboard parsers", () => {
  const transformer = Extension.create({
    name: "syntheticTextTransform",
    addProseMirrorPlugins: () => [
      new Plugin({ props: { transformPastedText: (text) => text } }),
    ],
  });
  const transformed = open(undefined, [transformer]);
  paste(transformed.editor, "Frater Stolistes ");
  expect(people(transformed.editor)).toEqual([]);
  expect(transformed.editor.state.doc.textContent).toContain(
    "Frater Stolistes",
  );
  const parser = Extension.create({
    name: "syntheticTextParser",
    addProseMirrorPlugins: () => [
      new Plugin({
        props: {
          clipboardTextParser: (text, _context, _plain, view) =>
            new Slice(
              Fragment.from(
                view.state.schema.nodes.paragraph.create(
                  null,
                  view.state.schema.text(text),
                ),
              ),
              1,
              1,
            ),
        },
      }),
    ],
  });
  const parsed = open(undefined, [parser]);
  paste(parsed.editor, "Frater Stolistes ");
  expect(people(parsed.editor)).toEqual([]);
});
function rejectAddresses() {
  return Extension.create({
    name: "syntheticPasteFilter",
    addProseMirrorPlugins: () => [
      new Plugin({
        filterTransaction: (tr) =>
          tr.getMeta(ritualVisualV2TransactionKey) !== "address",
      }),
    ],
  });
}
it("lets PM paste literal text when a second filter rejects the admitted converted root", () => {
  const { editor, issue } = open(undefined, [rejectAddresses()]);
  paste(editor, "Frater Stolistes ");
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Before Frater Stolistes Tail");
  expect(issue).not.toHaveBeenCalled();
});
it.each(["selection", "readonly"])(
  "never reapplies a stale literal fallback after rejected conversion changes %s",
  (kind) => {
    const { editor, issue } = open(undefined, [rejectAddresses()]),
      before = editor.getJSON();
    editor.on("beforeTransaction", ({ transaction }) => {
      if (transaction.getMeta(ritualVisualV2TransactionKey) === "address") {
        if (kind === "selection") editor.commands.setTextSelection(3);
        else editor.setEditable(false, false);
      }
    });
    paste(editor, "Frater Stolistes ");
    expect(editor.getJSON()).toEqual(before);
    expect(issue).toHaveBeenCalledWith("invalid-paste");
  },
);
it.each(["selection", "readonly"])(
  "refuses changed %s after the preserved core paste observer",
  (kind) => {
    const { editor, issue } = open(),
      before = editor.getJSON();
    editor.on("paste", () => {
      if (kind === "selection") editor.commands.setTextSelection(3);
      else editor.setEditable(false, false);
    });
    paste(editor, "Frater Stolistes ");
    expect(editor.getJSON()).toEqual(before);
    expect(issue).toHaveBeenCalledWith("invalid-paste");
  },
);
it("keeps typed text literal in a programmatic HTML paste", () => {
  const { editor } = open();
  editor.view.pasteHTML(
    "<p>Frater Stolistes </p>",
    new Event("paste") as ClipboardEvent,
  );
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toContain("Frater Stolistes");
});
it("does not reinterpret the same event when its DOM provenance expires", async () => {
  const { editor } = open();
  const event = new Event("paste") as ClipboardEvent;
  Object.defineProperty(event, "clipboardData", {
    value: {
      types: ["text/plain"],
      files: [],
      items: [{ kind: "string" }],
      getData: (type: string) =>
        type === "text/plain" ? "Frater Stolistes " : "",
    },
  });
  editor.view.someProp("handleDOMEvents", (handlers) => {
    handlers.paste?.(editor.view, event);
    return false;
  });
  await Promise.resolve();
  editor.view.pasteText("Frater Stolistes ", event);
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toContain("Frater Stolistes");
});

it("keeps a real PM text-drop pipeline literal even though the text transformer runs", () => {
  const { editor } = open(),
    at = editor.state.selection.from;
  vi.spyOn(editor.view, "posAtCoords").mockReturnValue({ pos: at, inside: -1 });
  const provider = editor.state.plugins.find(
    (plugin) => plugin.props.transformPastedText,
  )!;
  const transformed = vi.spyOn(provider.props, "transformPastedText");
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      types: ["text/plain"],
      files: [],
      getData: (type: string) =>
        type === "text/plain" ? "Frater Stolistes " : "",
    },
  });
  editor.view.dom.dispatchEvent(event);
  expect(transformed).toHaveBeenCalled();
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toContain("Frater Stolistes");
});
it("leaves the actual delayed textarea capturePaste path literal and removes its scratch", async () => {
  const { editor } = open();
  editor.view.dom.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Shift",
      code: "ShiftLeft",
      keyCode: 16,
      shiftKey: true,
      bubbles: true,
    }),
  );
  paste(editor, "");
  const scratch =
    editor.view.dom.parentElement!.querySelector<HTMLTextAreaElement>(
      'textarea[style*="-10000px"]',
    );
  expect(scratch).not.toBeNull();
  scratch!.value = "Frater Stolistes ";
  await new Promise((resolve) => setTimeout(resolve, 80));
  expect(scratch!.isConnected).toBe(false);
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toContain("Frater Stolistes");
  editor.view.dom.dispatchEvent(
    new KeyboardEvent("keyup", {
      key: "Shift",
      code: "ShiftLeft",
      keyCode: 16,
      shiftKey: false,
      bubbles: true,
    }),
  );
});
it("keeps the new pasted atom when the next ordinary character is typed", () => {
  const { editor } = open();
  editor.commands.setTextSelection({
    from: editor.state.selection.from,
    to: editor.state.selection.from + 4,
  });
  paste(editor, "Frater Stolistes");
  const [id] = people(editor);
  expect(id).toBeDefined();
  expect(editor.state.selection.empty).toBe(true);
  editor.commands.insertContent("!");
  expect(people(editor)).toEqual([id]);
  expect(editor.state.doc.textContent).toBe("Before !");
});
it("preserves ordinary literal paste when a core paste listener dispatches metadata", () => {
  const { editor, issue } = open();
  editor.on("paste", () =>
    editor.view.dispatch(editor.state.tr.setMeta("synthetic-observer", true)),
  );
  paste(editor, "hello ");
  expect(editor.state.doc.textContent).toBe("Before hello Tail");
  expect(issue).not.toHaveBeenCalled();
});
it("keeps a later DOM paste handler's synchronous pasteText invocation literal", () => {
  const later = Extension.create({
    name: "syntheticDomPaste",
    priority: 80,
    addProseMirrorPlugins: () => [
      new Plugin({
        props: {
          handleDOMEvents: {
            paste(view, event) {
              view.pasteText("Frater Stolistes ", event);
              return true;
            },
          },
        },
      }),
    ],
  });
  const { editor } = open(undefined, [later]);
  paste(editor, "Frater Stolistes ");
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Before Frater Stolistes Tail");
});
it("never lends a pre-prevented DOM event to synchronous programmatic paste", () => {
  const { editor } = open();
  const event = paste(editor, "Frater Stolistes ", ["text/plain"], "", true);
  expect(editor.state.doc.textContent).toBe("Before Tail");
  editor.view.pasteText("Frater Stolistes ", event as ClipboardEvent);
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Before Frater Stolistes Tail");
});
it("delegates candidate paste to the literal path when the address owner is absent", () => {
  const { editor, issue } = open();
  expect(editor.unregisterPlugin("ritualVisualAddressesV2")).toBeDefined();
  paste(editor, "Frater Stolistes ");
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Before Frater Stolistes Tail");
  expect(issue).not.toHaveBeenCalled();
});
it("declines a substituted middle observer even when the handler count is unchanged", () => {
  const { editor } = open();
  const controller = ritualVisualV2TransactionKey.get(editor.state)!;
  expect(editor.unregisterPlugin("tiptapPaste")).toBeDefined();
  const observed = vi.fn();
  editor.registerPlugin(
    new Plugin({ props: { handlePaste: observed } }),
    (plugin, plugins) => {
      const index = plugins.indexOf(controller) + 1;
      return [...plugins.slice(0, index), plugin, ...plugins.slice(index)];
    },
  );
  paste(editor, "Frater Stolistes ");
  expect(observed).toHaveBeenCalledTimes(1);
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Before Frater Stolistes Tail");
});
it("does not learn a replacement observer after an unfamiliar initial registration", () => {
  const extraKey = new PluginKey("syntheticExtraPaste");
  const extra = Extension.create({
    name: "syntheticExtraPaste",
    addProseMirrorPlugins: () => [
      new Plugin({ key: extraKey, props: { handlePaste: () => false } }),
    ],
  });
  const { editor } = open(undefined, [extra]);
  const controller = ritualVisualV2TransactionKey.get(editor.state)!;
  expect(editor.unregisterPlugin([extraKey, "tiptapPaste"])).toBeDefined();
  editor.registerPlugin(
    new Plugin({ props: { handlePaste: () => false } }),
    (plugin, plugins) => {
      const index = plugins.indexOf(controller) + 1;
      return [...plugins.slice(0, index), plugin, ...plugins.slice(index)];
    },
  );
  paste(editor, "Frater Stolistes ");
  expect(people(editor)).toEqual([]);
  expect(editor.state.doc.textContent).toBe("Before Frater Stolistes Tail");
});

// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

it("attaches the actual CM Android EditContext only after adoption and captures its first queued update (synthetic)", async () => {
  // Import CM only after installing this file's synthetic platform. This tests
  // installed CM's real public EditContext path, not Android hardware or events
  // emitted reentrantly during attachment while CM itself is still updating.
  vi.resetModules();
  const ua = vi
    .spyOn(navigator, "userAgent", "get")
    .mockReturnValue(
      "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
    );
  const priorContext = Object.getOwnPropertyDescriptor(window, "EditContext"),
    priorAttachment = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "editContext",
    );
  let adopted = false,
    attachments = 0;
  const contexts = new WeakMap<HTMLElement, Context | null>();
  class Context extends EventTarget {
    text: string;
    selectionStart: number;
    selectionEnd: number;
    constructor(input: {
      text: string;
      selectionStart: number;
      selectionEnd: number;
    }) {
      super();
      this.text = input.text;
      this.selectionStart = input.selectionStart;
      this.selectionEnd = input.selectionEnd;
    }
    updateText(from: number, to: number, text: string) {
      this.text = this.text.slice(0, from) + text + this.text.slice(to);
    }
    updateSelection(from: number, to: number) {
      this.selectionStart = from;
      this.selectionEnd = to;
    }
    updateCharacterBounds() {}
    updateSelectionBounds() {}
    updateControlBounds() {}
  }
  Object.defineProperty(window, "EditContext", {
    configurable: true,
    value: Context,
  });
  Object.defineProperty(HTMLElement.prototype, "editContext", {
    configurable: true,
    get() {
      return contexts.get(this) ?? null;
    },
    set(context: Context | null) {
      contexts.set(this, context);
      if (!context) return;
      attachments++;
      expect(adopted).toBe(true);
      queueMicrotask(() => {
        const from = context.text.length,
          text = " first native";
        context.updateText(from, from, text);
        context.updateSelection(from + text.length, from + text.length);
        const event = new Event("textupdate");
        Object.assign(event, {
          updateRangeStart: from,
          updateRangeEnd: from,
          text,
          selectionStart: context.selectionStart,
          selectionEnd: context.selectionEnd,
        });
        context.dispatchEvent(event);
      });
    },
  });
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [],
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => new DOMRect(),
  });
  const [
    { EditorState },
    { EditorView },
    { createRitualSourceV2Destination },
    { createRitualSourceV2Editing },
    { processRitualSourceV2Work },
    { readRitualSourceV2Document },
  ] = await Promise.all([
    import("@codemirror/state"),
    import("@uiw/react-codemirror"),
    import("./ritualSourceV2Destination"),
    import("./ritualSourceV2Editing"),
    import("./ritualSourceV2Work"),
    import("./ritualSourceV2Document"),
  ]);
  const source = "//- magickli-ritual-pug 2\nnote#Person0000000001 Words";
  const parsed = processRitualSourceV2Work({ id: 1, source, identities: [] });
  if (!parsed.ok) throw Error("Synthetic model missing");
  const model = readRitualSourceV2Document(parsed.projection.documentJson)!;
  const onSnapshot = vi.fn((snapshot) => {
    expect(adopted).toBe(true);
    expect(snapshot.sourceBuffer).toContain("first native");
  });
  const destination = createRitualSourceV2Destination({
    current: () => true,
    sourceCurrent: () => adopted,
  });
  const editing = createRitualSourceV2Editing(
    {
      current: () => true,
      adopt: readRitualSourceV2Document,
      onSnapshot,
      onValidated() {},
      onStatus() {},
      onError(error) {
        throw error;
      },
      createClient: () => ({
        request: async (source, identities) =>
          structuredClone(
            processRitualSourceV2Work({ id: 1, source, identities }),
          ),
        invalidate() {},
        dispose() {},
      }),
    },
    { source, identities: [] },
  );
  const mount = document.createElement("div");
  document.body.append(mount);
  destination.prepareMount(mount);
  const view = new EditorView({
    parent: mount,
    state: EditorState.create({
      doc: source,
      extensions: [editing.extension, destination.extension],
    }),
  });
  destination.bind({
    view,
    editing,
    mount,
    retire: () => view.destroy(),
    activated() {},
    deactivated() {},
  });
  try {
    expect(attachments).toBe(0);
    expect(view.state.readOnly).toBe(true);
    const proof = await destination.prepare(
      model,
      new AbortController().signal,
    );
    if (proof.kind !== "prepared") throw Error("Missing proof");
    adopted = true;
    expect(proof.activate()).toBe(true);
    expect(attachments).toBe(1);
    await Promise.resolve();
    expect(onSnapshot).toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe(source + " first native");
    expect(proof.surface.recovery()!.source).toBe(source + " first native");
  } finally {
    destination.surface.dispose();
    mount.remove();
    ua.mockRestore();
    if (priorContext)
      Object.defineProperty(window, "EditContext", priorContext);
    else Reflect.deleteProperty(window, "EditContext");
    if (priorAttachment)
      Object.defineProperty(
        HTMLElement.prototype,
        "editContext",
        priorAttachment,
      );
    else Reflect.deleteProperty(HTMLElement.prototype, "editContext");
  }
});

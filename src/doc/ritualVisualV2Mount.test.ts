// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { afterEach, expect, it, vi } from "vitest";
import { createParticipantReadingFixture } from "./fixtures/ritualParticipantReading";
import { prepareRitualVisualV2 } from "./ritualVisualV2Mount";
import * as visualTransactions from "./ritualVisualV2Transactions";

import { ritualVisualV2TransactionKey } from "./ritualVisualV2Transactions";
import { parseRitualSemanticV2Json } from "./semanticV2";
import { semanticV2ToTiptap } from "./tiptapRitualV2";

afterEach(() => vi.restoreAllMocks());

it("prepares actual participant/message state read-only and enables without a fake update", () => {
  const update = vi.fn(),
    document = createParticipantReadingFixture(),
    prepared = prepareRitualVisualV2(document, {
      element: window.document.createElement("div"),
      label: "Synthetic visual ritual",
      current: () => true,
      onUpdate: update,
    });
  expect(prepared.status).toBe("ready");
  if (prepared.status !== "ready") return;
  try {
    expect(prepared.editor.isEditable).toBe(false);
    expect(prepared.editor.view.dom.getAttribute("aria-label")).toBe(
      "Synthetic visual ritual",
    );
    expect(prepared.editor.view.dom.getAttribute("contenteditable")).toBe(
      "false",
    );
    expect(prepared.editor.view.dom.getAttribute("aria-readonly")).toBe("true");
    expect(prepared.editor.view.dom.getAttribute("aria-multiline")).toBe(
      "true",
    );
    expect(prepared.activate()).toBe(true);
    expect(prepared.editor.isEditable).toBe(true);
    expect(prepared.editor.view.dom.getAttribute("contenteditable")).toBe(
      "true",
    );
    expect(prepared.editor.view.dom.getAttribute("aria-readonly")).toBe(
      "false",
    );
    expect(update).not.toHaveBeenCalled();
  } finally {
    prepared.dispose();
  }
});
it("rejects loss in actual PM state even when the replacement model is independently valid", () => {
  const original = createParticipantReadingFixture(),
    different = parseRitualSemanticV2Json(
      '{"format":"magickli-ritual","version":2,"nodes":[] }',
    )!;
  let editor: Editor | undefined;
  const result = prepareRitualVisualV2(original, {
    element: document.createElement("div"),
    label: "Synthetic visual ritual",
    current: () => true,
    createEditor: (options) => {
      editor = new Editor({
        ...options,
        content: semanticV2ToTiptap(different),
      });
      return editor;
    },
  });
  expect(result.status).toBe("unsupported");
  expect(editor?.isDestroyed).toBe(true);
});
it("does not activate after a generation replacement", () => {
  let current = true;
  const prepared = prepareRitualVisualV2(createParticipantReadingFixture(), {
    element: document.createElement("div"),
    label: "Synthetic visual ritual",
    current: () => current,
  });
  expect(prepared.status).toBe("ready");
  if (prepared.status !== "ready") return;
  try {
    current = false;
    expect(prepared.activate()).toBe(false);
    expect(prepared.editor.isDestroyed).toBe(true);
  } finally {
    prepared.dispose();
  }
});
it("checks the actual PM object again before activation after an await", async () => {
  const prepared = prepareRitualVisualV2(createParticipantReadingFixture(), {
    element: document.createElement("div"),
    label: "Synthetic visual ritual",
    current: () => true,
  });
  expect(prepared.status).toBe("ready");
  if (prepared.status !== "ready") return;
  try {
    await Promise.resolve();
    prepared.editor.view.dispatch(
      prepared.editor.state.tr.insertText("New input", 2),
    );
    expect(prepared.activate()).toBe(false);
    expect(prepared.editor.isDestroyed).toBe(true);
  } finally {
    prepared.dispose();
  }
});
it("does not adopt structured-cloned semantic authority", () => {
  expect(
    prepareRitualVisualV2(structuredClone(createParticipantReadingFixture()), {
      element: document.createElement("div"),
      label: "Synthetic visual ritual",
      current: () => true,
    }),
  ).toEqual({ status: "unsupported" });
});
it("preserves an empty semantic document without default-content loss", () => {
  const empty = parseRitualSemanticV2Json(
    '{"format":"magickli-ritual","version":2,"nodes":[]}',
  )!;
  const prepared = prepareRitualVisualV2(empty, {
    element: document.createElement("div"),
    label: "Synthetic visual ritual",
    current: () => true,
  });
  expect(prepared.status).toBe("ready");
  if (prepared.status === "ready") prepared.dispose();
});

it("refuses activation when a plugin reconfigure removed the controller without changing the doc", () => {
  const prepared = prepareRitualVisualV2(createParticipantReadingFixture(), {
    element: document.createElement("div"),
    label: "Synthetic visual ritual",
    current: () => true,
  });
  expect(prepared.status).toBe("ready");
  if (prepared.status !== "ready") return;
  try {
    const before = prepared.editor.state.doc;
    prepared.editor.unregisterPlugin(ritualVisualV2TransactionKey);
    expect(prepared.editor.state.doc).toBe(before);
    expect(prepared.activate()).toBe(false);
  } finally {
    prepared.dispose();
  }
});
it("refuses a contentError even when Tiptap falls back to an otherwise valid empty document", () => {
  const empty = parseRitualSemanticV2Json(
    '{"format":"magickli-ritual","version":2,"nodes":[]}',
  )!;
  let errors = 0,
    loaded: Editor | undefined;
  const host = document.createElement("div");
  const prepared = prepareRitualVisualV2(empty, {
    element: host,
    label: "Synthetic visual ritual",
    current: () => true,
    createEditor: (options) =>
      (loaded = new Editor({
        ...options,
        content: { type: "doc", content: [{ type: "futureUnknownNode" }] },
        onContentError: (event) => {
          errors++;
          options.onContentError?.(event);
        },
      })),
  });
  expect(errors).toBe(1);
  expect(prepared.status).toBe("unsupported");
  expect(loaded!.isDestroyed).toBe(true);
  expect(host.children).toHaveLength(0);
});

it("cleans a refused target and preserves the host's own content", () => {
  const host = document.createElement("div");
  host.textContent = "Host placeholder";
  let current = true;
  const prepared = prepareRitualVisualV2(createParticipantReadingFixture(), {
    element: host,
    label: "Synthetic visual ritual",
    current: () => current,
  });
  if (prepared.status !== "ready") throw Error("Expected ready");
  const mount = host.lastElementChild as HTMLElement;
  expect(mount.hidden).toBe(true);
  expect(mount.inert).toBe(true);
  current = false;
  expect(prepared.canActivate()).toBe(false);
  expect(prepared.editor.isDestroyed).toBe(false);
  expect(prepared.activate()).toBe(false);
  expect(prepared.editor.isDestroyed).toBe(true);
  expect(host.innerHTML).toBe("Host placeholder");
});
it("keeps an already activated editor alive after a repeated activation attempt", () => {
  const host = document.createElement("div"),
    updated = vi.fn();
  const prepared = prepareRitualVisualV2(createParticipantReadingFixture(), {
    element: host,
    label: "Synthetic visual ritual",
    current: () => true,
    onUpdate: updated,
  });
  if (prepared.status !== "ready") throw Error("Expected ready");
  try {
    expect(prepared.activate()).toBe(true);
    expect((host.lastElementChild as HTMLElement).hidden).toBe(false);
    expect((host.lastElementChild as HTMLElement).inert).toBe(false);
    expect(prepared.activate()).toBe(false);
    expect(prepared.editor.isDestroyed).toBe(false);
    prepared.editor.view.dispatch(
      prepared.editor.state.tr.insertText("Extra", 2),
    );
    expect(updated).toHaveBeenCalledTimes(1);
  } finally {
    prepared.dispose();
  }
});
it("refuses a replacement controller even when it reports the same validation", () => {
  const prepared = prepareRitualVisualV2(createParticipantReadingFixture(), {
    element: document.createElement("div"),
    label: "Synthetic visual ritual",
    current: () => true,
  });
  if (prepared.status !== "ready") throw Error("Expected ready");
  const original = ritualVisualV2TransactionKey.get(prepared.editor.state)!;
  prepared.editor.unregisterPlugin(ritualVisualV2TransactionKey);
  prepared.editor.registerPlugin(new Plugin(original.spec));
  expect(
    visualTransactions.readRitualVisualV2Snapshot(prepared.editor.state).status,
  ).toBe("valid");
  expect(prepared.canActivate()).toBe(false);
  expect(prepared.activate()).toBe(false);
  expect(prepared.editor.isDestroyed).toBe(true);
});
it("isolates a capture callback failure without interrupting Tiptap's update event", () => {
  const issue = vi.fn(),
    updated = vi.fn();
  const prepared = prepareRitualVisualV2(createParticipantReadingFixture(), {
    element: document.createElement("div"),
    label: "Synthetic visual ritual",
    current: () => true,
    onUpdate() {
      throw Error("Synthetic capture failure");
    },
    onIssue: issue,
  });
  if (prepared.status !== "ready") throw Error("Expected ready");
  try {
    expect(prepared.activate()).toBe(true);
    prepared.editor.on("update", updated);
    expect(() =>
      prepared.editor.view.dispatch(
        prepared.editor.state.tr.insertText("Extra", 2),
      ),
    ).not.toThrow();
    expect(issue).toHaveBeenCalledExactlyOnceWith("capture");
    expect(updated).toHaveBeenCalledTimes(1);
    expect(prepared.editor.state.doc.textContent).toContain("Extra");
  } finally {
    prepared.dispose();
  }
});
it("reports a failed snapshot inspection and retries it on a later transaction", () => {
  const issue = vi.fn(),
    updated = vi.fn();
  const prepared = prepareRitualVisualV2(createParticipantReadingFixture(), {
    element: document.createElement("div"),
    label: "Synthetic visual ritual",
    current: () => true,
    onUpdate: updated,
    onIssue: issue,
  });
  if (prepared.status !== "ready") throw Error("Expected ready");
  try {
    expect(prepared.activate()).toBe(true);
    const inspect = vi
      .spyOn(visualTransactions, "readRitualVisualV2Snapshot")
      .mockImplementationOnce(() => {
        throw Error("Synthetic snapshot failure");
      });
    expect(() =>
      prepared.editor.view.dispatch(
        prepared.editor.state.tr.insertText("Extra", 2),
      ),
    ).not.toThrow();
    expect(issue).toHaveBeenCalledExactlyOnceWith("snapshot");
    expect(updated).toHaveBeenCalledTimes(1);
    inspect.mockRestore();
    prepared.editor.view.dispatch(
      prepared.editor.state.tr.setMeta("synthetic-status-retry", true),
    );
    expect(updated).toHaveBeenCalledTimes(2);
  } finally {
    prepared.dispose();
  }
});

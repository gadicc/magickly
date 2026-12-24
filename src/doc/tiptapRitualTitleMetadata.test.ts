// @vitest-environment jsdom

import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";
import {
  normalizeTiptapNodeIds,
  ritualTiptapExtensions,
  semanticFromTiptap,
  semanticToTiptap,
} from "./tiptapRitual";

it("keeps title metadata current through editing, Undo and Redo before copying", () => {
  const initial = "Synthetic private title",
    content = {
      format: "magickli-ritual",
      version: 1,
      nodes: [
        {
          kind: "element",
          id: "Head000000000001",
          tag: "title",
          attrs: { text: initial },
          children: [{ kind: "text", text: initial }],
        },
      ],
    };
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: ritualTiptapExtensions,
    content: semanticToTiptap(JSON.parse(JSON.stringify(content))),
    onUpdate({ editor }) {
      normalizeTiptapNodeIds(editor);
    },
  });
  try {
    let start = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText) start = pos;
    });
    editor.commands.setTextSelection({
      from: start,
      to: start + initial.length,
    });
    editor.commands.insertContent("Public title");
    expect(JSON.stringify(semanticFromTiptap(editor.getJSON()))).not.toContain(
      initial,
    );
    expect(editor.getHTML()).not.toContain(initial);
    expect(editor.getJSON().content![0].attrs!.attrs.text).toBe("Public title");
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON().content![0].attrs!.attrs.text).toBe(initial);
    expect(editor.commands.redo()).toBe(true);
    expect(editor.getHTML()).not.toContain(initial);
    expect(editor.getJSON().content![0].attrs!.attrs.text).toBe("Public title");
  } finally {
    editor.destroy();
  }
});

it("restores an independent rich-title anchor when Undo restores the original formatting", () => {
  const source = {
    format: "magickli-ritual",
    version: 1,
    nodes: [
      {
        kind: "element",
        id: "Head000000000001",
        tag: "title",
        attrs: { text: "Independent anchor" },
        children: [
          {
            kind: "element",
            id: "Span000000000001",
            tag: "b",
            attrs: {},
            children: [{ kind: "text", text: "Visible words" }],
          },
        ],
      },
    ],
  };
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: ritualTiptapExtensions,
    content: semanticToTiptap(JSON.parse(JSON.stringify(source))),
    onUpdate({ editor }) {
      normalizeTiptapNodeIds(editor);
    },
  });
  try {
    let from = 0,
      size = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "ritualSpan") {
        from = pos;
        size = node.nodeSize;
        return false;
      }
    });
    editor.view.dispatch(
      editor.state.tr.replaceWith(
        from,
        from + size,
        editor.schema.text("Visible words"),
      ),
    );
    expect(editor.getJSON().content![0].attrs!.attrs.text).toBe(
      "Visible words",
    );
    expect(editor.commands.undo()).toBe(true);
    expect(semanticFromTiptap(editor.getJSON())).toEqual(source);
    expect(editor.commands.redo()).toBe(true);
    expect(editor.getJSON().content![0].attrs!.attrs.text).toBe(
      "Visible words",
    );
  } finally {
    editor.destroy();
  }
});

it("keeps the latest plain-title anchor when formatting is applied again", () => {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: ritualTiptapExtensions,
    content: semanticToTiptap({
      format: "magickli-ritual",
      version: 1,
      nodes: [
        {
          kind: "element",
          id: "Head000000000001",
          tag: "title",
          attrs: { text: "Independent anchor" },
          children: [
            {
              kind: "element",
              id: "Span000000000001",
              tag: "b",
              attrs: {},
              children: [{ kind: "text", text: "Visible words" }],
            },
          ],
        },
      ],
    }),
    onUpdate: ({ editor }) => normalizeTiptapNodeIds(editor),
  });
  try {
    let start = 0,
      size = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "ritualSpan") {
        start = pos;
        size = node.nodeSize;
        return false;
      }
    });
    editor.view.dispatch(
      editor.state.tr.replaceWith(
        start,
        start + size,
        editor.schema.text("Visible words"),
      ),
    );
    editor.view.dispatch(
      editor.state.tr.replaceWith(
        start,
        start + "Visible words".length,
        editor.schema.nodes.ritualSpan.create(
          { id: "Span000000000001", tag: "b", attrs: {} },
          editor.schema.text("Visible words"),
        ),
      ),
    );
    const saved = semanticFromTiptap(editor.getJSON());
    expect(saved.nodes[0].kind === "element" && saved.nodes[0].attrs.text).toBe(
      "Visible words",
    );
    expect(editor.getHTML()).not.toContain("Independent anchor");
  } finally {
    editor.destroy();
  }
});

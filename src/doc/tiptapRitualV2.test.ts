// @vitest-environment jsdom

import { getSchema } from "@tiptap/core";
import { DOMParser, DOMSerializer } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import golden from "./fixtures/ritualMessageV1.json";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "./ritualReaderV2";
import { parseRitualSemanticV2Json, semanticV2ToJrt } from "./semanticV2";
import {
  ritualTiptapExtensions,
  semanticFromTiptap,
  semanticToTiptap,
} from "./tiptapRitual";
import {
  ritualVisualV2Schema,
  semanticV2FromTiptap,
  semanticV2ToTiptap,
  visualRitualStateV2,
} from "./tiptapRitualV2";

let sequence = 0;
const node = (tag: string, attrs: object = {}, children?: unknown[]) => ({
  kind: "element",
  id: `Node${String(++sequence).padStart(12, "0")}`,
  tag,
  attrs,
  ...(children === undefined ? {} : { children }),
});
const declaration = () =>
  node("declareParticipant", {
    role: "candidate",
    locale: "en",
    settings: createEnglishParticipantSettings({
      title: "Soror",
      preset: "she",
    }),
  });
const person = () => node("person", { role: "candidate", form: "subject" });
const message = () => node("message", { message: golden.message });
const doc = (nodes: unknown[]) => {
  const checked = parseRitualSemanticV2Json(
    JSON.stringify({ format: "magickli-ritual", version: 2, nodes }),
  );
  if (!checked) throw Error("Invalid synthetic fixture");
  return checked;
};
const fixture = () =>
  doc([
    declaration(),
    node("note", {}, [
      person(),
      { kind: "text", text: " waits. " },
      message(),
      node("b", {}, [{ kind: "text", text: "Bold" }]),
    ]),
  ]);
const html = (input: ReturnType<typeof fixture>) => {
  const parsed = ritualVisualV2Schema.nodeFromJSON(semanticV2ToTiptap(input));
  parsed.check();
  const host = document.createElement("div");
  host.append(
    DOMSerializer.fromSchema(ritualVisualV2Schema).serializeFragment(
      parsed.content,
    ),
  );
  return host;
};

describe("version-2 visual syntax codec", () => {
  it("round-trips references, every MF2 variant, authored spans, declarations and opaque halls", () => {
    const input = doc([
      ...fixture().nodes,
      node("gdHall", {}, [node("message", { label: "diagram" })]),
    ]);
    const content = semanticV2ToTiptap(input),
      parsed = ritualVisualV2Schema.nodeFromJSON(content);
    parsed.check();
    expect(semanticV2FromTiptap(parsed.toJSON())).toEqual(input);
    expect(semanticV2ToJrt(semanticV2FromTiptap(content))).toEqual(
      semanticV2ToJrt(input),
    );
    expect(ritualVisualV2Schema.nodes.ritualInlineV2.isInline).toBe(true);
    expect(ritualVisualV2Schema.nodes.ritualInlineV2.isAtom).toBe(true);
    const host = html(input);
    expect(
      host.querySelectorAll('[data-ritual-v2-inline="person"]'),
    ).toHaveLength(1);
    expect(
      host.querySelectorAll('[data-ritual-v2-inline="message"]'),
    ).toHaveLength(1);
    expect(
      host.querySelector('[data-ritual-v2-inline="message"]')!.textContent,
    ).toBe(golden.message.fallback);
    expect(host.textContent).not.toContain("Participant");
    expect(host.textContent).not.toContain("edit variants");
  });

  it("marks every structural fragment as version 2, including only-base-tag fragments, and old clients flatten it", () => {
    for (const input of [
      fixture(),
      doc([node("note", {}, [{ kind: "text", text: "Plain body" }])]),
    ]) {
      const host = html(input);
      expect(host.querySelectorAll("[data-ritual-meta]")).toHaveLength(0);
      const metadata = host.querySelectorAll("[data-ritual-v2-meta]");
      expect(metadata.length).toBeGreaterThan(0);
      for (const element of metadata)
        expect(
          JSON.parse(element.getAttribute("data-ritual-v2-meta")!).version,
        ).toBe(2);
      const own = DOMParser.fromSchema(ritualVisualV2Schema).parse(host);
      expect(semanticV2FromTiptap(own.toJSON())).toEqual(input);
      const legacy = DOMParser.fromSchema(
        getSchema(ritualTiptapExtensions),
      ).parse(host);
      const fallback = semanticFromTiptap(legacy.toJSON());
      expect(fallback.version).toBe(1);
      expect(JSON.stringify(fallback)).not.toContain('"tag":"person"');
      expect(JSON.stringify(fallback)).not.toContain('"tag":"message"');
      expect(JSON.stringify(fallback)).toContain(
        input.nodes.length === 1 ? "Plain body" : golden.message.fallback,
      );
      expect(JSON.stringify(fallback)).not.toContain("Participant");
      expect(JSON.stringify(fallback)).not.toContain("edit variants");
    }
  });

  it("does not accept a v1-marked participant as structured v2 clipboard data", () => {
    const input = fixture(),
      host = html(input),
      person = host.querySelector('[data-ritual-v2-inline="person"]')!;
    const metadata = JSON.parse(person.getAttribute("data-ritual-v2-meta")!);
    metadata.version = 1;
    person.setAttribute("data-ritual-v2-meta", JSON.stringify(metadata));
    const result = semanticV2FromTiptap(
      DOMParser.fromSchema(ritualVisualV2Schema).parse(host).toJSON(),
    );
    expect(JSON.stringify(result)).not.toContain('"tag":"person"');
    expect(JSON.stringify(result)).toContain("candidate");
    expect(JSON.stringify(result)).not.toContain("Participant ·");
  });

  it("validates a copied whole candidate and repairs IDs in inactive message variants", () => {
    const input = fixture(),
      content = semanticV2ToTiptap(input);
    content.content!.push(structuredClone(content.content![1]));
    const result = semanticV2FromTiptap(content);
    expect(result.nodes.slice(0, 2)).toEqual(input.nodes);
    expect(result.nodes[2]).not.toEqual(input.nodes[1]);
    const output = (value: typeof input) =>
      materializeRitualReaderV2(
        readRitualReaderV2(JSON.stringify(semanticV2ToJrt(value)))!,
      ).document.children;
    expect(output(result)[1]).toEqual(output(input)[0]);
    expect(parseRitualSemanticV2Json(JSON.stringify(result))).toEqual(result);
    const duplicateDeclaration = semanticV2ToTiptap(input);
    duplicateDeclaration.content!.push(
      structuredClone(duplicateDeclaration.content![0]),
    );
    expect(() => semanticV2FromTiptap(duplicateDeclaration)).toThrow();
  });

  it("keeps context declarations when a nested-task block needs source-only editing", () => {
    const input = doc([
      declaration(),
      node("task", { say: true, role: "hiero" }, [
        node("task", { do: true, role: "hiero" }, [person(), message()]),
      ]),
    ]);
    const visual = visualRitualStateV2(input);
    expect(visual.issue).toBeNull();
    expect(JSON.stringify(visual.content)).toContain('"tag":"sourceOnly"');
    expect(semanticV2FromTiptap(visual.content)).toEqual(input);
  });

  it.each([1, 2] as const)(
    "keeps validated metadata authoritative over plain DOM attributes in version %s",
    (version) => {
      const input = doc([
        node("note", {}, [
          node("b", {}, [{ kind: "text", text: "Authored words" }]),
        ]),
      ]);
      const schema =
          version === 2
            ? ritualVisualV2Schema
            : getSchema(ritualTiptapExtensions),
        content =
          version === 2
            ? semanticV2ToTiptap(input)
            : semanticToTiptap(
                JSON.parse(JSON.stringify({ ...input, version: 1 })),
              );
      const host = document.createElement("div");
      host.append(
        DOMSerializer.fromSchema(schema).serializeFragment(
          schema.nodeFromJSON(content).content,
        ),
      );
      const span = host.querySelector("span.ritual-bold")!;
      span.setAttribute("tag", "i");
      span.setAttribute("id", "Over000000000001");
      const parsed = DOMParser.fromSchema(schema).parse(host).toJSON();
      const result =
        version === 2
          ? semanticV2FromTiptap(parsed)
          : semanticFromTiptap(parsed);
      expect(result.nodes).toEqual(input.nodes);
    },
  );

  it.each([1, 2] as const)(
    "omits deleted span text from visual JSON and clipboard metadata in version %s",
    (version) => {
      const input = doc([
        node("note", {}, [
          node("b", {}, [{ kind: "text", text: "Synthetic private draft" }]),
        ]),
      ]);
      const schema =
        version === 2
          ? ritualVisualV2Schema
          : getSchema(ritualTiptapExtensions);
      const content =
        version === 2
          ? semanticV2ToTiptap(input)
          : semanticToTiptap(
              JSON.parse(JSON.stringify({ ...input, version: 1 })),
            );
      const state = EditorState.create({
        doc: schema.nodeFromJSON(content),
      });
      let from = 0;
      state.doc.descendants((node, pos) => {
        if (node.isText) from = pos;
      });
      const edited = state.apply(
        state.tr.insertText(
          "Public words",
          from,
          from + "Synthetic private draft".length,
        ),
      );
      const host = document.createElement("div");
      host.append(
        DOMSerializer.fromSchema(schema).serializeFragment(edited.doc.content),
      );
      expect(edited.doc.textContent).toBe("Public words");
      expect(host.innerHTML).not.toContain("Synthetic private draft");
      expect(JSON.stringify(edited.doc.toJSON())).not.toContain(
        "Synthetic private draft",
      );
    },
  );

  it.each([1, 2] as const)(
    "ignores an ordinary raw HTML attribute outside the owned metadata in version %s",
    (version) => {
      const schema =
          version === 2
            ? ritualVisualV2Schema
            : getSchema(ritualTiptapExtensions),
        raw = JSON.stringify(
          node("note", {}, [{ kind: "text", text: "Owned author words" }]),
        );
      const inner = JSON.parse(raw),
        atom = schema.nodes[
          version === 2 ? "ritualAtomV2" : "ritualAtom"
        ].create({ id: inner.id, tag: "sourceOnly", attrs: {}, raw });
      const host = document.createElement("div");
      host.append(DOMSerializer.fromSchema(schema).serializeNode(atom));
      host.firstElementChild!.setAttribute(
        "raw",
        raw.replace("Owned author words", "Changed outside metadata"),
      );
      const parsed = DOMParser.fromSchema(schema).parse(host).toJSON(),
        result =
          version === 2
            ? semanticV2FromTiptap(parsed)
            : semanticFromTiptap(parsed);
      expect(result.nodes).toEqual([inner]);
    },
  );

  it("rejects repeated JSON keys inside a source-only raw payload before any expansion", () => {
    const raw =
      '{"kind":"element","id":"Note000000000001","tag":"note","attrs":{},"children":[{"kind":"text","text":"First","text":"Changed"}]}';
    const type = "ritualAtomV2";
    const content = {
      type: "doc",
      content: [
        {
          type,
          attrs: { id: "Note000000000001", tag: "sourceOnly", attrs: {}, raw },
        },
      ],
    };
    expect(() => semanticV2FromTiptap(content)).toThrow();
    const valid = {
      ...content,
      content: [
        {
          type,
          attrs: {
            ...content.content[0].attrs,
            raw: raw.replace('"text":"First",', ""),
          },
        },
      ],
    };
    expect(() => semanticV2FromTiptap(valid)).not.toThrow();
  });

  it("flattens preserved source blocks to authored words and excludes foreign editor headers", () => {
    const input = doc([
      declaration(),
      node("task", { say: true, role: "hiero" }, [
        node("task", { do: true, role: "hiero" }, [
          { kind: "text", text: "Authored action. " },
          person(),
          message(),
        ]),
      ]),
    ]);
    const visual = visualRitualStateV2(input),
      host = document.createElement("div");
    host.append(
      DOMSerializer.fromSchema(ritualVisualV2Schema).serializeFragment(
        ritualVisualV2Schema.nodeFromJSON(visual.content).content,
      ),
    );
    expect(host.textContent).toContain("Authored action.");
    expect(host.textContent).toContain(golden.message.fallback);
    expect(host.textContent).not.toMatch(
      /Needs source|defaults|Participant ·|Say ·|Do ·/,
    );
    const legacySchema = getSchema(ritualTiptapExtensions),
      old = {
        format: "magickli-ritual",
        version: 1 as const,
        nodes: [
          node("task", { say: true, role: "hiero" }, [
            { kind: "text", text: "Authored speech." },
          ]),
        ],
      };
    const foreign = document.createElement("div");
    foreign.append(
      DOMSerializer.fromSchema(legacySchema).serializeFragment(
        legacySchema.nodeFromJSON(
          semanticToTiptap(JSON.parse(JSON.stringify(old))),
        ).content,
      ),
    );
    expect(foreign.textContent).toContain("Say ·");
    const flattened = semanticV2FromTiptap(
      DOMParser.fromSchema(ritualVisualV2Schema).parse(foreign).toJSON(),
    );
    expect(JSON.stringify(flattened)).toContain("Authored speech.");
    expect(JSON.stringify(flattened)).not.toContain("Say ·");
  });

  it("keeps an HTML-like authored fallback as text", () => {
    const fallback = '<img src="synthetic" onerror="synthetic()">';
    const input = doc([
        declaration(),
        node("message", { message: { ...golden.message, fallback } }),
      ]),
      host = html(input);
    expect(host.textContent).toContain(fallback);
    expect(host.querySelector("img,script")).toBeNull();
    expect(host.innerHTML).toContain("&lt;img");
  });

  it("rejects forged context tags and untracked toolbar marks instead of silently changing visual meaning", () => {
    const note = {
      type: "ritualBlockV2",
      attrs: {
        id: "Note000000000001",
        tag: "task",
        attrs: { say: true, role: "hiero" },
      },
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Author words" }],
        },
      ],
    };
    expect(() =>
      semanticV2FromTiptap({ type: "doc", content: [note] }),
    ).toThrow("Invalid version-2 visual change");
    expect(() =>
      semanticV2FromTiptap({
        type: "doc",
        content: [
          { ...note, attrs: { ...note.attrs, tag: "note", attrs: {} } },
        ],
      }),
    ).not.toThrow();
    expect(() =>
      semanticV2FromTiptap({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Author words", marks: [{ type: "bold" }] },
            ],
          },
        ],
      }),
    ).toThrow();
  });

  it("does not mutate legacy atom payloads when repairing a derived copied document", () => {
    const schema = getSchema(ritualTiptapExtensions),
      original = {
        type: "ritualAtom",
        attrs: {
          id: "Decl000000000001",
          tag: "declareVar",
          attrs: { name: "choice", varType: "select" },
          children: [node("option", { value: "a", label: "Choice" })],
        },
      },
      copy = {
        ...original,
        attrs: { ...original.attrs, id: "Decl000000000002" },
      };
    const live = schema.nodeFromJSON({
        type: "doc",
        content: [original, copy],
      }),
      before = JSON.stringify(live.toJSON());
    const result = semanticFromTiptap(live.toJSON());
    expect(result.nodes).toHaveLength(2);
    expect(JSON.stringify(live.toJSON())).toBe(before);
  });

  it("rejects nonfinite editor values before a projection can launder them to null", () => {
    const source = {
      type: "doc",
      content: [
        {
          type: "ritualAtomV2",
          attrs: {
            id: "Raw0000000000001",
            tag: "legacy",
            attrs: {},
            raw: { type: "unknown-widget", payload: 42 },
          },
        },
      ],
    };
    expect(() => semanticV2FromTiptap(source)).not.toThrow();
    for (const payload of [Infinity, -Infinity, NaN]) {
      const changed = structuredClone(source);
      changed.content[0].attrs.raw.payload = payload;
      expect(() => semanticV2FromTiptap(changed)).toThrow();
    }
  });

  it("does not turn older non-rendering atoms or author comments into v2 prose", () => {
    const schema = getSchema(ritualTiptapExtensions);
    const records = [
      {
        tag: "declareVar",
        attrs: {
          name: "choice",
          label: "Synthetic private config",
          varType: "text",
        },
      },
      {
        tag: "sourceAnnotation",
        attrs: { style: "comment", text: "Synthetic private author comment" },
      },
      {
        tag: "sourceOnly",
        attrs: {},
        raw: JSON.stringify(
          node("note", {}, [{ kind: "text", text: "Hidden v1 raw words" }]),
        ),
      },
      {
        tag: "legacy",
        attrs: {},
        raw: { type: "unknown-widget", payload: "Hidden legacy words" },
      },
      { tag: "gdHall", attrs: {}, children: [] },
      { tag: "hr", attrs: {} },
      { tag: "option", attrs: { value: "a", label: "Option A" } },
      { tag: "img", attrs: { src: "/synthetic.png", alt: "Synthetic image" } },
    ];
    const atoms = records.map((record, index) =>
      schema.nodes.ritualAtom.create({
        id: `Atom${String(index).padStart(12, "0")}`,
        ...record,
      }),
    );
    const inline = (tag: string, attrs: object = {}) =>
      schema.nodes.ritualInline.create({ id: node("br").id, tag, attrs });
    const paragraph = schema.nodes.paragraph.create(null, [
      schema.text("Visible prose. "),
      inline("br"),
      inline("emptyText"),
      inline("var", { name: "candidateName" }),
      schema.text(" "),
      inline("grade", { grade: "0=0" }),
    ]);
    const host = document.createElement("div");
    host.append(
      DOMSerializer.fromSchema(schema).serializeFragment(
        schema.nodes.doc.create(null, [...atoms, paragraph]).content,
      ),
    );
    expect(host.textContent).toContain("Synthetic private author comment");
    const result = semanticV2FromTiptap(
        DOMParser.fromSchema(ritualVisualV2Schema).parse(host).toJSON(),
      ),
      serialized = JSON.stringify(result);
    expect(serialized).toContain("Visible prose.");
    expect(serialized).toContain("candidateName");
    expect(serialized).toContain("0=0");
    expect(serialized).not.toMatch(
      /Synthetic private|Author comment|Needs source|Unsupported legacy|Temple hall|Variable ·|Image ·|Hidden v1|Hidden legacy|↵/,
    );
  });

  it.each([1, 2] as const)(
    "handles missing or nested clipboard content containers safely in version %s",
    (version) => {
      const schema =
          version === 2
            ? ritualVisualV2Schema
            : getSchema(ritualTiptapExtensions),
        prefix = version === 2 ? "data-ritual-v2-" : "data-ritual-";
      const section = (id: string) => {
        const element = document.createElement("section");
        element.setAttribute(`${prefix}block`, "note");
        element.setAttribute(
          `${prefix}meta`,
          JSON.stringify({
            id,
            tag: "note",
            attrs: {},
            ...(version === 2 ? { version: 2 } : {}),
          }),
        );
        return element;
      };
      const host = document.createElement("div"),
        outer = section("Note000000000001");
      host.append(outer);
      expect(() => DOMParser.fromSchema(schema).parse(host)).not.toThrow();
      const nested = section("Note000000000002"),
        decoy = document.createElement("div");
      decoy.className = "ritual-content";
      decoy.innerHTML = "<p>Nested decoy</p>";
      nested.append(decoy);
      outer.append(nested);
      const body = document.createElement("div");
      body.className = "ritual-content";
      body.innerHTML = "<p>Outer author words</p>";
      outer.append(body);
      expect(DOMParser.fromSchema(schema).parse(host).textContent).toBe(
        "Outer author words",
      );
    },
  );

  it("derives rich and multiline v2 titles from live content without retaining the original wording", () => {
    const initial = "Synthetic private rich title",
      input = doc([
        node("title", { text: initial }, [
          node("b", {}, [{ kind: "text", text: initial }]),
        ]),
      ]);
    const state = EditorState.create({
      doc: ritualVisualV2Schema.nodeFromJSON(semanticV2ToTiptap(input)),
    });
    let from = 0;
    state.doc.descendants((node, pos) => {
      if (node.isText) from = pos;
    });
    const edited = state.apply(
      state.tr.insertText("Public title", from, from + initial.length),
    );
    expect(JSON.stringify(edited.doc.toJSON())).not.toContain(initial);
    const host = document.createElement("div");
    host.append(
      DOMSerializer.fromSchema(ritualVisualV2Schema).serializeFragment(
        edited.doc.content,
      ),
    );
    expect(host.innerHTML).not.toContain(initial);
    expect(semanticV2FromTiptap(edited.doc.toJSON()).nodes[0]).toMatchObject({
      attrs: { text: "Public title" },
    });
    const multiline = edited.doc.toJSON();
    multiline.content![0].content!.push({
      type: "paragraph",
      content: [{ type: "text", text: "Second line" }],
    });
    expect(semanticV2FromTiptap(multiline).nodes[0]).toMatchObject({
      attrs: { text: "Public title Second line" },
    });
  });

  it("preserves an explicit custom title anchor as a source-only block", () => {
    const input = doc([
      node("title", { text: "retained-anchor" }, [
        node("b", {}, [{ kind: "text", text: "Visible heading" }]),
      ]),
    ]);
    const visual = visualRitualStateV2(input);
    expect(visual.issue).toBeNull();
    expect(JSON.stringify(visual.content)).toContain('"tag":"sourceOnly"');
    expect(semanticV2FromTiptap(semanticV2ToTiptap(input))).toEqual(input);
  });

  it.each([1, 2] as const)(
    "discards historical span child metadata when the schema reads old editor JSON in version %s",
    (version) => {
      const schema =
          version === 2
            ? ritualVisualV2Schema
            : getSchema(ritualTiptapExtensions),
        type = version === 2 ? "ritualSpanV2" : "ritualSpan";
      const input = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type,
                attrs: {
                  id: "Span000000000001",
                  tag: "b",
                  attrs: {},
                  children: [
                    { kind: "text", text: "Synthetic stale span metadata" },
                  ],
                },
                content: [{ type: "text", text: "Public words" }],
              },
            ],
          },
        ],
      };
      const parsed = schema.nodeFromJSON(input);
      parsed.check();
      expect(JSON.stringify(parsed.toJSON())).not.toContain(
        "Synthetic stale span metadata",
      );
      expect(parsed.textContent).toBe("Public words");
    },
  );

  it("requires an owned v2 authority and never guesses migration from v1 or an unvalidated clone", () => {
    const input = fixture();
    expect(() =>
      semanticV2ToTiptap(JSON.parse(JSON.stringify(input))),
    ).toThrow();
    const legacySource = {
      format: "magickli-ritual",
      version: 1,
      nodes: [node("note", {}, [{ kind: "text", text: "Legacy words" }])],
    };
    const legacy = semanticFromTiptap(
      semanticToTiptap(JSON.parse(JSON.stringify(legacySource))),
    );
    expect(legacy.version).toBe(1);
    expect(parseRitualSemanticV2Json(JSON.stringify(legacy))).toBeNull();
    expect(() =>
      semanticV2ToTiptap(legacy as unknown as typeof input),
    ).toThrow();
    expect(semanticV2FromTiptap(semanticV2ToTiptap(input))).toEqual(input);
  });
});

it("does not expose private prose through schema errors", () => {
  const privateWords = "Synthetic private words";
  const bad = {
    type: "doc",
    content: [{ type: "text", text: privateWords }],
  };
  let error: unknown;
  try {
    semanticV2FromTiptap(bad);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).not.toContain(privateWords);
  expect((error as Error).cause).toBeUndefined();
});

it("preserves a v2 summary caption as authored prose in foreign HTML fallback", () => {
  const input = doc([
    node("summary", { summary: "Authored caption" }, [
      { kind: "text", text: "Authored body" },
    ]),
  ]);
  const host = html(input);
  expect(host.textContent).toContain("Authored caption");
  expect(
    semanticV2FromTiptap(
      DOMParser.fromSchema(ritualVisualV2Schema).parse(host).toJSON(),
    ),
  ).toEqual(input);
  const foreign = semanticFromTiptap(
    DOMParser.fromSchema(getSchema(ritualTiptapExtensions))
      .parse(host)
      .toJSON(),
  );
  expect(JSON.stringify(foreign)).toContain("Authored caption");
  expect(JSON.stringify(foreign)).toContain("Authored body");
  expect(JSON.stringify(foreign)).not.toContain("Summary ·");
});

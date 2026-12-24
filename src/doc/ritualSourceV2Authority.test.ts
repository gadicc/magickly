import { EditorState, type TransactionSpec } from "@codemirror/state";
import { expect, it, vi } from "vitest";
import golden from "./fixtures/ritualMessageV1.json";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { printRitualPugV2 } from "./ritualPugV2";
import { ritualSourceIdentityHistory } from "./ritualSourceIdentities";
import type { RitualSourceIdentity } from "./ritualSourceIdentityContract";
import { readRitualSourceV2Document } from "./ritualSourceV2Document";
import { RitualSourceV2Session } from "./ritualSourceV2Session";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import { parseRitualSemanticV2Json, semanticV2ToJrt } from "./semanticV2";
import {
  semanticV2FromPreparedTiptap,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

const head = "//- magickli-ritual-pug 2\n";
function fixture(source = head + "note Words") {
  let current = true;
  const host = {
    state: EditorState.create({
      doc: source,
      extensions: [ritualSourceIdentityHistory],
    }),
    composing: false,
    compositionStarted: false,
    hasFocus: false,
    dispatch(spec: TransactionSpec) {
      this.state = this.state.update(spec).state;
    },
  };
  const client = {
    request: vi.fn(
      async (source: string, identities: readonly RitualSourceIdentity[]) =>
        structuredClone(
          processRitualSourceV2Work({ id: 1, source, identities }),
        ),
    ),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  const options = {
    current: () => current,
    adopt: vi.fn(readRitualSourceV2Document),
    onSnapshot: vi.fn(),
    onValidated: vi.fn(),
    onStatus: vi.fn(),
    onError: vi.fn(),
    createClient: () => client,
  };
  const session = new RitualSourceV2Session(host, options);
  return {
    host,
    client,
    options,
    session,
    deactivate: () => (current = false),
  };
}
it("transports only canonical JSON and returns main-module authority after structured clone", async () => {
  const f = fixture();
  try {
    const result = await f.session.flush();
    expect(result.kind).toBe("valid");
    if (result.kind !== "valid") throw Error("Expected valid");
    expect(() => semanticV2ToJrt(result.value.document)).not.toThrow();
    expect(
      semanticV2FromPreparedTiptap(semanticV2ToTiptap(result.value.document)),
    ).toEqual(result.value.document);
    expect(f.options.onValidated).toHaveBeenCalledExactlyOnceWith(result.value);
    const json = f.options.adopt.mock.calls[0][0];
    expect(typeof json).toBe("string");
    expect(JSON.stringify(result.value.document)).toBe(json);
  } finally {
    f.session.destroy();
  }
});
it.each(["null", "throw", "pretty"])(
  "treats worker adoption %s as terminal integrity failure before any projection",
  async (mode) => {
    const f = fixture(),
      before = f.host.state;
    f.options.adopt.mockImplementation((json) => {
      if (typeof json !== "string") return null;
      if (mode === "throw") throw TypeError("Synthetic private payload");
      if (mode === "pretty")
        return readRitualSourceV2Document(
          JSON.stringify(JSON.parse(json), null, 2),
        );
      return null;
    });
    try {
      expect((await f.session.flush()).kind).toBe("unavailable");
      expect(f.host.state).toBe(before);
      expect(f.options.onValidated).not.toHaveBeenCalled();
      expect(f.options.onSnapshot).not.toHaveBeenCalled();
      expect(f.client.dispose).toHaveBeenCalledTimes(1);
      expect(f.options.onError).toHaveBeenCalledExactlyOnceWith(
        new Error("Ritual source worker model mismatch"),
      );
      expect((await f.session.flush()).kind).toBe("unavailable");
      expect(f.options.onError).toHaveBeenCalledTimes(1);
    } finally {
      f.session.destroy();
    }
  },
);
it("rechecks account/current guards after the host adopter and does not apply stale metadata", async () => {
  const f = fixture(),
    before = f.host.state;
  f.options.adopt.mockImplementation((json) => {
    f.deactivate();
    return readRitualSourceV2Document(json);
  });
  try {
    expect((await f.session.flush()).kind).toBe("busy");
    expect(f.host.state).toBe(before);
    expect(f.options.onValidated).not.toHaveBeenCalled();
    expect(f.options.onError).not.toHaveBeenCalled();
  } finally {
    f.session.destroy();
  }
});
it("keeps invalid authored source distinct from adoption failure", async () => {
  const f = fixture(head + "note(incomplete=");
  try {
    expect((await f.session.flush()).kind).toBe("invalid");
    expect(f.options.adopt).not.toHaveBeenCalled();
    expect(f.client.dispose).not.toHaveBeenCalled();
    expect(f.options.onError).not.toHaveBeenCalled();
  } finally {
    f.session.destroy();
  }
});
it("removes the worker-owned object from the structured-clone protocol", () => {
  const result = structuredClone(
    processRitualSourceV2Work({
      id: 1,
      source: head + "note Words",
      identities: [],
    }),
  );
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(Object.hasOwn(result.projection, "document")).toBe(false);
    expect(
      readRitualSourceV2Document(result.projection.documentJson),
    ).not.toBeNull();
  }
});

it("adopts every semantic kind, base tag, participant payload and hall after structured clone", () => {
  let sequence = 0;
  const element = (tag: string, attrs: object = {}, children?: unknown[]) => ({
    kind: "element",
    id: `Corpus${String(++sequence).padStart(10, "0")}`,
    tag,
    attrs,
    ...(children === undefined ? {} : { children }),
  });
  const corpus = parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [
        {
          kind: "annotation",
          style: "comment",
          text: "Synthetic comment\ncontinued",
        },
        { kind: "annotation", style: "blank", text: "" },
        { kind: "text", text: "Literal quotation: Frater Stolistes" },
        {
          kind: "legacy",
          id: "Legacy0000000001",
          raw: {
            type: "futureWidget",
            nested: [{ raw: { text: "Opaque", zero: -0, exponent: 1e21 } }],
          },
        },
        element("declareParticipant", {
          role: "candidate",
          locale: "en",
          settings: createEnglishParticipantSettings({
            title: "Frater",
            preset: "he",
          }),
        }),
        element("declareParticipant", {
          role: "hiero",
          locale: "en",
          settings: createEnglishParticipantSettings({
            title: "Frater",
            preset: "they",
            reflexive: "themselves",
          }),
        }),
        element(
          "declareVar",
          {
            name: "example",
            label: "Example",
            varType: "select",
            default: "one",
            collapsable: false,
          },
          [element("option", { value: "one", label: "First" })],
        ),
        element("title", { text: "Synthetic title" }),
        element("task", { say: true, role: "hiero" }, [
          element("person", {
            role: "hiero",
            form: "address",
            label: "Hierophant",
            authoredTitle: "Frater",
            sourceLocale: "en",
          }),
          element("message", { message: golden.message }),
        ]),
        element("note", {}, [
          element("a", { href: "https://example.invalid" }, [
            { kind: "text", text: "Link" },
          ]),
          element("b", {}, [
            element("i", {}, [{ kind: "text", text: "Authored format" }]),
          ]),
          element("br"),
          element("footnote", {}, [{ kind: "text", text: "Footnote" }]),
          element("grade", { grade: "0=0" }),
          element("img", {
            src: "/synthetic.png",
            alt: "Synthetic image",
            width: -0,
            height: 1e21,
          }),
          element("var", { name: "example" }),
        ]),
        element("footnotes"),
        element("summary", { summary: "Preparation" }),
        element("todo", {}, [{ kind: "text", text: "Prepare" }]),
        element("ul", {}, [
          element("li", {}, [{ kind: "text", text: "First" }]),
        ]),
        element("ol", {}, [
          element("li", {}, [{ kind: "text", text: "Second" }]),
        ]),
        element("hr"),
        element("gdHall", { rotation: -0 }, [
          element("altar", { radius: 1e21 }, [
            { kind: "annotation", style: "comment", text: "Hall comment" },
          ]),
        ]),
      ],
    }),
  );
  expect(corpus).not.toBeNull();
  if (!corpus) throw Error("Invalid synthetic corpus");
  const printed = printRitualPugV2(corpus);
  for (const source of [printed, printed.replace(/#Corpus[0-9]{10}/g, "")]) {
    const result = structuredClone(
      processRitualSourceV2Work({ id: 1, source, identities: [] }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw Error("Expected corpus projection");
    const adopted = readRitualSourceV2Document(result.projection.documentJson);
    expect(adopted).not.toBeNull();
    // Printing may reorder attribute keys; the complete semantic content and
    // every ID must survive the explicit-ID pass, not just stabilize after loss.
    if (source === printed) expect(adopted).toEqual(corpus);
    expect(JSON.stringify(adopted)).toBe(result.projection.documentJson);
    expect(() => semanticV2ToJrt(adopted!)).not.toThrow();
    expect(Object.hasOwn(result.projection, "document")).toBe(false);
    const repeated = processRitualSourceV2Work({
      id: 2,
      source: result.projection.source,
      identities: result.projection.identities,
    });
    expect(repeated.ok && repeated.projection.documentJson).toBe(
      result.projection.documentJson,
    );
  }
});

it("canonicalizes numeric Pug spellings before transport", () => {
  const result = processRitualSourceV2Work({
    id: 1,
    source: head + 'img(src="/synthetic.png", width=-0, height=1e+21)/',
    identities: [],
  });
  expect(result.ok).toBe(true);
  if (!result.ok) throw Error("Expected numeric projection");
  const document = readRitualSourceV2Document(result.projection.documentJson);
  expect(document?.nodes[0]).toMatchObject({
    attrs: { width: 0, height: 1e21 },
  });
  expect(result.projection.documentJson).not.toContain('"width":-0');
  expect(() => semanticV2ToJrt(document!)).not.toThrow();
});

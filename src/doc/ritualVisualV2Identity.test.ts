import { describe, expect, it, vi } from "vitest";
import golden from "./fixtures/ritualMessageV1.json";
import {
  createRitualMessage,
  parseRitualMessageJson,
  ritualMessageInlines,
} from "./ritualMessage";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { repairRitualVisualV2Json } from "./ritualVisualV2Identity";
import { parseRitualSemanticV2Json } from "./semanticV2";

let sequence = 0;
const id = () => `Node${String(++sequence).padStart(12, "0")}`;
const element = (tag: string, attrs: object = {}, children?: unknown[]) => ({
  kind: "element",
  id: id(),
  tag,
  attrs,
  ...(children === undefined ? {} : { children }),
});
const declaration = () =>
  element("declareParticipant", {
    role: "candidate",
    locale: "en",
    settings: createEnglishParticipantSettings({
      title: "Soror",
      preset: "she",
    }),
  });
const message = () => element("message", { message: golden.message });
const doc = (nodes: unknown[]) => ({
  format: "magickli-ritual",
  version: 2,
  nodes,
});
const repair = (input: unknown, fresh?: () => string) =>
  repairRitualVisualV2Json(JSON.stringify(input), fresh);
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Expected object");
  return value as Record<string, unknown>;
};
const child = (node: unknown, index: number) => {
  const children = object(node).children;
  if (!Array.isArray(children)) throw Error("Expected children");
  return object(children[index]);
};
const payload = (node: unknown) => object(object(object(node).attrs).message);
const messageIds = (node: unknown) =>
  ritualMessageInlines(
    parseRitualMessageJson(JSON.stringify(payload(node)))!,
  ).map((inline) => inline.id);

const markup = (message: unknown, variant: number, name: string) => {
  const model = object(object(message).model);
  if (!Array.isArray(model.variants)) throw Error("Expected variants");
  const pattern = object(model.variants[variant]).value;
  if (!Array.isArray(pattern)) throw Error("Expected pattern");
  return object(
    pattern.find(
      (part) =>
        typeof part === "object" &&
        part !== null &&
        object(part).name === name &&
        object(part).kind !== "close",
    ),
  );
};

describe("whole-candidate visual v2 identity repair", () => {
  it("preserves valid identities and owns a deeply frozen complete model", () => {
    const original = doc([
        declaration(),
        element("note", {}, [
          element("person", { role: "candidate", form: "subject" }),
          message(),
        ]),
      ]),
      fresh = vi.fn(id);
    const result = repair(original, fresh)!;
    expect(result).toEqual(original);
    expect(result.nodes).not.toBe(original.nodes);
    expect(Object.isFrozen(result.nodes[1])).toBe(true);
    expect(fresh).not.toHaveBeenCalled();
  });

  it("rekeys a copied block including direct references and every inactive MF2 variant", () => {
    const note = element("note", {}, [
      element("person", { role: "candidate", form: "subject" }),
      message(),
    ]);
    const source = doc([declaration(), note, structuredClone(note)]);
    expect(parseRitualSemanticV2Json(JSON.stringify(source))).toBeNull();
    const result = repair(source)!;
    expect(result).not.toBeNull();
    const first = object(result.nodes[1]),
      second = object(result.nodes[2]);
    expect(first).toEqual(note);
    expect(second.id).not.toBe(first.id);
    expect(child(second, 0).id).not.toBe(child(first, 0).id);
    const firstIds = messageIds(child(first, 1)),
      secondIds = messageIds(child(second, 1));
    expect(firstIds.length).toBeGreaterThan(2);
    expect(secondIds).toHaveLength(firstIds.length);
    expect(new Set([...firstIds, ...secondIds]).size).toBe(firstIds.length * 2);
    expect(payload(child(second, 1)).bindings).toEqual(golden.message.bindings);
    expect(
      object(markup(payload(child(second, 1)), 1, "person").options).role,
    ).toEqual({ type: "literal", value: "candidate" });
    expect(object(result.nodes[0]).attrs).toEqual(
      object(source.nodes[0]).attrs,
    );
    expect(parseRitualSemanticV2Json(JSON.stringify(result))).toEqual(result);
  });

  it("reserves later original IDs and bounds an exhausted allocator", () => {
    const note = element("note", {}, [{ kind: "text", text: "words" }]),
      later = element("note"),
      copy = structuredClone(note);
    const fresh = vi.fn().mockReturnValueOnce(later.id).mockImplementation(id);
    const result = repair(doc([note, copy, later]), fresh)!;
    expect(result.nodes[2]).toEqual(later);
    expect(object(result.nodes[1]).id).not.toBe(later.id);
    expect(fresh).toHaveBeenCalledTimes(2);
    const exhausted = vi.fn(() => note.id);
    expect(repair(doc([note, copy]), exhausted)).toBeNull();
    expect(exhausted).toHaveBeenCalledTimes(128);
  });

  it("repairs new/split node IDs without renaming declaration roles or laundering invalid bindings", () => {
    const note = {
      ...element("note", {}, [{ kind: "text", text: "new" }]),
      id: null,
    };
    expect(repair(doc([note]))).not.toBeNull();
    const settings = declaration();
    expect(repair(doc([settings, structuredClone(settings)]))).toBeNull();
    expect(
      repair(doc([element("person", { role: "candidate", form: "subject" })])),
    ).toBeNull();
    const bad = structuredClone(golden.message);
    object(object(object(bad.model.variants[1].value[0]).options).role).value =
      "undeclared";
    expect(
      repair(doc([declaration(), element("message", { message: bad })])),
    ).toBeNull();
  });

  it("keeps hall-owned names and legacy raw identities opaque while repairing real semantic IDs", () => {
    const raw = {
      type: "gdHall",
      children: [
        { type: "message", id: "literal-kept", message: "literal-kept" },
      ],
    };
    const hall = element("gdHall", {}, [
      element("message", { label: "literal-kept" }),
    ]);
    const legacy = { kind: "legacy", id: id(), raw };
    const result = repair(
      doc([hall, structuredClone(hall), legacy, structuredClone(legacy)]),
    )!;
    expect(result).not.toBeNull();
    expect(child(result.nodes[1], 0).attrs).toEqual({
      label: "literal-kept",
    });
    expect(child(result.nodes[1], 0).id).not.toBe(child(result.nodes[0], 0).id);
    expect(object(result.nodes[3]).raw).toEqual(raw);
    expect(object(result.nodes[3]).id).not.toBe(legacy.id);
  });

  it("repairs missing/null MF2 IDs, absent variable options, and duplicates within inactive variants", () => {
    for (const missing of [
      "absent",
      "null",
      "literal-null",
      "options",
      "duplicate",
    ]) {
      const value = structuredClone(golden.message),
        first = markup(value, 0, "person"),
        second = markup(value, 1, "person");
      if (missing === "absent") delete object(first.options)["u:id"];
      if (missing === "null") object(first.options)["u:id"] = null;
      if (missing === "literal-null")
        object(first.options)["u:id"] = { type: "literal", value: null };
      if (missing === "options") delete markup(value, 1, "variable").options;
      if (missing === "duplicate")
        object(second.options)["u:id"] = structuredClone(
          object(first.options)["u:id"],
        );
      const fresh = vi.fn(id);
      const result = repair(
        doc([declaration(), element("message", { message: value })]),
        fresh,
      )!;
      expect(result).not.toBeNull();
      const ids = messageIds(result.nodes[1]);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toHaveLength(messageIds(message()).length);
      expect(fresh).toHaveBeenCalledTimes(1);
    }
  });

  it("rejects corrupt supplied IDs while allowing explicit new-node placeholders", () => {
    for (const invalid of ["typo", 42, {}, "Node00000000000"]) {
      const candidate = { ...element("note"), id: invalid };
      expect(repair(doc([candidate]))).toBeNull();
      expect(repair(doc([{ ...candidate, id: null }]))).not.toBeNull();
    }
    const value = structuredClone(golden.message);
    object(markup(value, 0, "person").options)["u:id"] = { type: "literal" };
    expect(
      repair(doc([declaration(), element("message", { message: value })])),
    ).toBeNull();
    expect(repair(doc([declaration(), message()]))).not.toBeNull();
  });

  it.each([true, false])(
    "uses document order for cross-namespace duplicates, semantic-first=%s",
    (semanticFirst) => {
      const value = message(),
        duplicate = messageIds(value)[0],
        later = { ...element("note"), id: duplicate };
      const nodes = semanticFirst ? [later, value] : [value, later];
      const result = repair(doc([declaration(), ...nodes]))!;
      const outer = result.nodes[semanticFirst ? 1 : 2],
        inner = result.nodes[semanticFirst ? 2 : 1];
      expect(object(outer).id === duplicate).toBe(semanticFirst);
      expect(messageIds(inner)[0] === duplicate).toBe(!semanticFirst);
    },
  );

  it("skips invalid or repeated generated values and fails closed if allocation throws", () => {
    const original = element("note"),
      repeated = { ...original },
      third = { ...original },
      replacement = id();
    const fresh = vi
      .fn()
      .mockReturnValueOnce("bad")
      .mockReturnValueOnce(replacement)
      .mockReturnValueOnce(replacement)
      .mockImplementation(id);
    expect(repair(doc([original, repeated, third]), fresh)).not.toBeNull();
    expect(fresh).toHaveBeenCalledTimes(4);
    expect(
      repair(doc([original, repeated]), () => {
        throw Error("Synthetic allocator failure");
      }),
    ).toBeNull();
    expect(
      repair(doc([original]), () => {
        throw Error("Must not allocate");
      }),
    ).not.toBeNull();
  });

  it("enforces the output envelope after identity growth and bounds both semantic and raw JSON depth", () => {
    const empty = doc([
        { ...element("note", {}, [{ kind: "text", text: "" }]), id: null },
      ]),
      base = JSON.stringify(empty).length;
    const sized = (size: number) =>
      doc([
        {
          ...element("note", {}, [{ kind: "text", text: "x".repeat(size) }]),
          id: null,
        },
      ]);
    expect(repair(sized(4 * 1024 * 1024 - base - 32))).not.toBeNull();
    expect(repair(sized(4 * 1024 * 1024 - base - 1))).toBeNull();
    const chain = (depth: number) => {
      let node = element("note");
      for (let n = 0; n < depth; n++) node = element("note", {}, [node]);
      return doc([node]);
    };
    expect(repair(chain(100))).not.toBeNull();
    expect(repair(chain(101))).toBeNull();
    let leaf = element("note", {}, []);
    for (let n = 0; n < 100; n++) leaf = element("note", {}, [leaf]);
    const exact = doc([leaf]);
    expect(parseRitualSemanticV2Json(JSON.stringify(exact))).not.toBeNull();
    expect(repair(exact)).not.toBeNull();
    const raw = (depth: number) => {
      let value: unknown = "literal";
      for (let n = 0; n < depth; n++) value = [value];
      return doc([
        { kind: "legacy", id: id(), raw: { type: "syntheticLiteral", value } },
      ]);
    };
    expect(repair(raw(20))).not.toBeNull();
    expect(repair(raw(257))).toBeNull();
    expect(
      repair(doc(Array.from({ length: 20_000 }, () => element("note")))),
    ).not.toBeNull();
    expect(
      repair(doc(Array.from({ length: 20_001 }, () => element("note")))),
    ).toBeNull();
  });

  it("never interprets MF2-shaped hall attributes and ignores valid legacy raw IDs", () => {
    const hall = element("gdHall", {}, [
      element("message", { message: golden.message }),
    ]);
    const fresh = vi.fn(id);
    expect(repair(doc([hall, structuredClone(hall)]), fresh)).toBeNull();
    expect(fresh).toHaveBeenCalledTimes(2);
    const literalHall = element("gdHall", {}, [
      element("message", { message: JSON.stringify(golden.message) }),
    ]);
    const literalResult = repair(
      doc([literalHall, structuredClone(literalHall)]),
    )!;
    expect(literalResult).not.toBeNull();
    expect(child(literalResult.nodes[1], 0).attrs).toEqual(
      child(literalHall, 0).attrs,
    );
    const real = element("note"),
      raw = {
        type: "gdHall",
        children: [{ type: "person", id: real.id, role: "diagram" }],
      };
    const untouched = vi.fn(id);
    const result = repair(
      doc([real, { kind: "legacy", id: id(), raw }]),
      untouched,
    )!;
    expect(result).not.toBeNull();
    expect(untouched).not.toHaveBeenCalled();
    expect(object(result.nodes[0]).id).toBe(real.id);
    expect(object(result.nodes[1]).raw).toEqual(raw);
  });

  it("repairs copies of a non-select MF2 pattern and preserves canonical UUIDv7 originals", () => {
    const plain = createRitualMessage(
      "{{{#person role=candidate form=subject /} {#variable}is{/variable} ready.}}",
      {},
      "Fallback",
    );
    const node = element("message", { message: plain }),
      copy = structuredClone(node);
    const result = repair(doc([declaration(), node, copy]))!;
    expect(result).not.toBeNull();
    expect(messageIds(result.nodes[1])).toEqual(messageIds(node));
    expect(
      new Set([...messageIds(result.nodes[1]), ...messageIds(result.nodes[2])])
        .size,
    ).toBe(4);
    const uuid = "019a8bce-3e00-7000-8000-000000000001",
      original = { ...element("note"), id: uuid };
    expect(object(repair(doc([original]))!.nodes[0]).id).toBe(uuid);
    expect(repair(doc([{ ...original, id: uuid.toUpperCase() }]))).toBeNull();
  });

  it("rejects overflowing JSON numbers before repair can stringify them to null", () => {
    const source = JSON.stringify(
      doc([
        {
          kind: "legacy",
          id: id(),
          raw: { type: "unknown-widget", payload: 0 },
        },
      ]),
    );
    expect(repairRitualVisualV2Json(source)).not.toBeNull();
    for (const overflow of ["1e999", "-1e999"])
      expect(
        repairRitualVisualV2Json(
          source.replace('"payload":0', `"payload":${overflow}`),
        ),
      ).toBeNull();
  });

  it("refuses malformed, ambiguous, old-version and oversized input", () => {
    for (const source of [
      null,
      {},
      "{",
      '{"format":"magickli-ritual","version":1,"nodes":[]}',
      '{"format":"magickli-ritual","version":1,"version":2,"nodes":[]}',
    ])
      expect(repairRitualVisualV2Json(source)).toBeNull();
    expect(
      repairRitualVisualV2Json(
        JSON.stringify(
          doc([
            element("note", {}, [
              { kind: "text", text: "א".repeat(2_100_000) },
            ]),
          ]),
        ),
      ),
    ).toBeNull();
  });
});

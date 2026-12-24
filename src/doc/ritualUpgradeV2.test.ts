import { afterEach, describe, expect, it, vi } from "vitest";
import { formatRitualFileLocator } from "../files/ritualFileLocator";
import * as uniqueJson from "./ritualJson";
import * as canonicalAttributes from "./ritualPugCanonicalAttrs";
import * as pug from "./ritualPugV2";
import { parseRitualPugV2 } from "./ritualPugV2";
import * as reader from "./ritualReaderV2";
import { readRitualReaderV2 } from "./ritualReaderV2";
import { prepareRitualUpgradeV2 } from "./ritualUpgradeV2";
import {
  type RitualSemanticDocument,
  semanticToJrt,
  validateRitualSemantic,
} from "./semantic";
import * as semanticV2 from "./semanticV2";
import {
  parseRitualSemanticV2Json,
  RITUAL_V2_LIMITS,
  semanticV2ToJrt,
} from "./semanticV2";
import * as base from "./semanticV2Base";
import {
  semanticV2BaseToJrt,
  validateRitualSemanticV2Base,
} from "./semanticV2Base";

const identity = (index: number) =>
  `Upgrade${index.toString().padStart(9, "0")}`;
const text = (value: string) => ({ kind: "text", text: value });
const element = (
  index: number,
  tag: string,
  attrs: Record<string, unknown> = {},
  children?: unknown[],
) => ({
  kind: "element",
  id: identity(index),
  tag,
  attrs,
  ...(children === undefined ? {} : { children }),
});
const document = (nodes: unknown[] = []) => ({
  format: "magickli-ritual",
  version: 1,
  nodes,
});
const locator = formatRitualFileLocator({
  ritualId: "019a0000-0000-7000-8000-000000000001",
  attachmentId: "019a0000-0000-7000-8000-000000000002",
  fileId: "019a0000-0000-7000-8000-000000000003",
});
const corpus = [
  ["empty", document()],
  [
    "literal titles and pronouns",
    document([
      text(
        "Frater Stolistes, Soror Dadouchos: he, him, his, she, her, they, them, their. שלום 🜁\u0000",
      ),
    ]),
  ],
  [
    "task aliases and officer groups",
    document([
      element(1, "task", { role: "pastHiero", say: true }, [
        text("Frater Past Hierophant"),
      ]),
      element(2, "task", { role: "all-officers-except-hiero", do: true }, [
        text("He holds his wand."),
      ]),
      element(3, "task", { role: "person", say: true }, [
        text("A hall-like role name is ordinary role data."),
      ]),
    ]),
  ],
  [
    "annotations and empty versus absent children",
    document([
      { kind: "annotation", style: "comment", text: "Synthetic\r\nannotation" },
      { kind: "annotation", style: "blank", text: "" },
      element(1, "note", {}, []),
      element(2, "br"),
    ]),
  ],
  [
    "literal formatting boundaries",
    document([
      element(1, "note", {}, [
        text("Frater "),
        element(2, "b", {}, [text("Stolistes")]),
        text(" and "),
        element(3, "i", {}, [text("Soror Dadouchos")]),
        text("; his remains literal."),
      ]),
    ]),
  ],
  [
    "hall-owned names",
    document([
      element(1, "note", {}, [
        element(2, "gdHall", {}, [
          element(3, "person", { name: "Frater Stolistes" }),
          element(4, "message", { value: "his" }),
          { kind: "annotation", style: "comment", text: "Synthetic hall" },
        ]),
      ]),
    ]),
  ],
  [
    "opaque JSON keys and values",
    document([
      {
        kind: "legacy",
        id: identity(1),
        raw: {
          type: "syntheticForeign",
          constructor: "data",
          toJSON: { text: "ordinary data" },
          values: [null, true, false, 0, 1e-7, "Frater Stolistes"],
        },
      },
    ]),
  ],
  [
    "managed image binding",
    document([
      element(1, "img", {
        src: locator,
        alt: "Synthetic image",
        width: 36,
        height: 36,
      }),
    ]),
  ],
] as const;

afterEach(() => vi.restoreAllMocks());

describe("literal ritual upgrade preparation", () => {
  it.each(corpus)(
    "preserves the full semantic/preview/reader contracts: %s",
    (_name, original) => {
      const source = JSON.stringify(original),
        before = structuredClone(original);
      expect(validateRitualSemantic(original)).toEqual([]);
      expect(validateRitualSemanticV2Base(original)).toEqual([]);
      expect(semanticV2BaseToJrt(original as RitualSemanticDocument)).toEqual(
        semanticToJrt(original as RitualSemanticDocument),
      );
      const result = prepareRitualUpgradeV2(source);
      expect(result.status).toBe("prepared");
      if (result.status !== "prepared")
        throw new Error("Expected synthetic upgrade");
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.keys(result).sort()).toEqual([
        "documentJson",
        "sourcePreview",
        "status",
      ]);
      const current = parseRitualSemanticV2Json(result.documentJson)!;
      expect({ ...current, version: 1 }).toEqual(original);
      expect(parseRitualPugV2(result.sourcePreview)).toEqual(current);
      const profile = semanticV2ToJrt(current);
      expect(profile).toEqual({
        version: 2,
        locale: "en",
        participantFallbacks: {},
        ...(semanticToJrt(original as RitualSemanticDocument) as object),
      });
      expect(readRitualReaderV2(JSON.stringify(profile))).toEqual(profile);
      expect(prepareRitualUpgradeV2(source)).toEqual(result);
      expect(original).toEqual(before);
      expect(source).toBe(JSON.stringify(original));
      expect(
        result.sourcePreview.startsWith("//- magickli-ritual-pug 2\n"),
      ).toBe(true);
    },
  );

  it("canonicalizes key order without reinterpreting prose or allocating identities", () => {
    const node = element(1, "task", { say: true, role: "hiero" }, [
      text("Frater Hierophant"),
    ]);
    const original = document([node]);
    const reversed = {
      nodes: [
        {
          children: node.children,
          attrs: { role: "hiero", say: true },
          tag: node.tag,
          id: node.id,
          kind: node.kind,
        },
      ],
      version: 1,
      format: "magickli-ritual",
    };
    const first = prepareRitualUpgradeV2(JSON.stringify(original));
    expect(first.status).toBe("prepared");
    expect(prepareRitualUpgradeV2(JSON.stringify(reversed))).toEqual(first);
    if (first.status === "prepared") {
      expect(JSON.parse(first.documentJson).nodes[0].children).toEqual([
        text("Frater Hierophant"),
      ]);
      expect(first.sourcePreview).toContain("ritualText");
      expect(first.documentJson).not.toContain('"declareParticipant"');
    }
  });

  it.each([
    undefined,
    null,
    1,
    true,
    [],
    {},
    {
      get source() {
        throw new Error("Getter must not run");
      },
    },
  ])("refuses nonstring input without reading it (case %#)", (value) => {
    expect(prepareRitualUpgradeV2(value)).toEqual({ status: "invalid-input" });
  });

  it.each([
    "{",
    "",
    '{"version":1,"version":2}',
    '{"x":{"a":1,"\\u0061":2}}',
    JSON.stringify(
      document([{ kind: "legacy", id: identity(1), raw: {} }]),
    ).replace('"raw":{}', '"raw":{"key":1,"key":2}'),
    '"\ud800"',
  ])(
    "rejects malformed or repeated JSON keys without echoing input",
    (source) => {
      expect(prepareRitualUpgradeV2(source)).toEqual({
        status: "invalid-json",
      });
    },
  );

  it.each([
    null,
    {},
    [],
    { format: "magickli-ritual", version: 2, nodes: [] },
    { ...document(), version: 3 },
    { ...document(), extra: "private synthetic marker" },
    document([element(1, "person", { role: "stolistes", form: "title" })]),
    document([{ kind: "text", text: "\ud800" }]),
    document([{ kind: "annotation", style: "comment", text: "\udfff" }]),
    document([{ kind: "legacy", id: identity(1), raw: "\ud800" }]),
    document([element(1, "note"), element(1, "note")]),
    document([element(1, "note", { unexpected: "private synthetic marker" })]),
  ])("keeps invalid V1 data out of the new format", (value) => {
    expect(validateRitualSemanticV2Base(value)).toEqual(
      validateRitualSemantic(value),
    );
    expect(prepareRitualUpgradeV2(JSON.stringify(value))).toEqual({
      status: "invalid-v1",
    });
  });

  it.each([
    '{"format":"magickli-ritual","version":1,"nodes":[],"__proto__":{"polluted":true}}',
    JSON.stringify(
      document([{ kind: "legacy", id: identity(1), raw: {} }]),
    ).replace('"raw":{}', '"raw":{"__proto__":{"polluted":true}}'),
  ])("rejects own prototype keys before copying", (source) => {
    const original = JSON.parse(source);
    expect(validateRitualSemanticV2Base(original)).toEqual(
      validateRitualSemantic(original),
    );
    expect(prepareRitualUpgradeV2(source)).toEqual({ status: "invalid-v1" });
    expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false);
  });

  it.each(["person", "message", "declareParticipant"])(
    "refuses an opaque V1 %s collision",
    (type) => {
      const original = document([
        {
          kind: "legacy",
          id: identity(1),
          raw: { type, text: "private synthetic marker" },
        },
      ]);
      expect(validateRitualSemantic(original)).toEqual([]);
      const result = prepareRitualUpgradeV2(JSON.stringify(original));
      expect(result.status).toBe("not-representable");
      expect(result).toEqual({ status: "not-representable" });
    },
  );

  it("does not normalize negative zero in the original semantic graph", () => {
    const source = `{"format":"magickli-ritual","version":1,"nodes":[{"kind":"legacy","id":"${identity(1)}","raw":{"type":"syntheticForeign","value":-0}}]}`;
    expect(validateRitualSemantic(JSON.parse(source))).toEqual([]);
    expect(prepareRitualUpgradeV2(source)).toEqual({
      status: "not-representable",
    });
  });

  it("refuses a V1 opaque tree that exceeds the actual V2 reader budget", () => {
    const original = document([
      {
        kind: "legacy",
        id: identity(1),
        raw: {
          type: "syntheticForeign",
          children: Array.from(
            { length: RITUAL_V2_LIMITS.semanticNodes },
            () => ({}),
          ),
        },
      },
    ]);
    expect(validateRitualSemantic(original)).toEqual([]);
    expect(
      parseRitualSemanticV2Json(JSON.stringify({ ...original, version: 2 })),
    ).not.toBeNull();
    const result = prepareRitualUpgradeV2(JSON.stringify(original));
    expect(result.status).toBe("not-representable");
    expect(result).toEqual({
      status: "not-representable",
    });
  });

  it.each([0, 1])(
    "matches the actual V2 JSON node budget at boundary +%s",
    (extra) => {
      // Root/format/version/nodes/legacy/kind/id/raw/type/values = ten values.
      const original = document([
        {
          kind: "legacy",
          id: identity(1),
          raw: {
            type: "syntheticForeign",
            values: Array.from(
              { length: RITUAL_V2_LIMITS.jsonNodes - 10 + extra },
              () => null,
            ),
          },
        },
      ]);
      const current = parseRitualSemanticV2Json(
        JSON.stringify({ ...original, version: 2 }),
      );
      const result = prepareRitualUpgradeV2(JSON.stringify(original));
      if (extra) {
        expect(current).toBeNull();
        expect(result.status).toBe("json-budget");
      } else {
        expect(current).not.toBeNull();
        // Preparation passes the JSON budget, then the smaller saved-source cap.
        expect(result.status).toBe("save-limit");
      }
      expect(Object.keys(result)).toEqual(["status"]);
    },
  );

  it.each([0, 1])(
    "matches the actual V2 JSON depth budget at boundary +%s",
    (extra) => {
      let raw: unknown = null;
      for (let index = 0; index < 53 + extra; index++) raw = [raw];
      let nodes: unknown[] = [{ kind: "legacy", id: identity(100), raw }];
      for (let index = 99; index >= 0; index--)
        nodes = [element(index, "note", {}, nodes)];
      const original = document(nodes),
        source = JSON.stringify(original);
      expect(validateRitualSemantic(original)).toEqual([]);
      const current = parseRitualSemanticV2Json(
        JSON.stringify({ ...original, version: 2 }),
      );
      const result = prepareRitualUpgradeV2(source);
      if (extra) {
        expect(current).toBeNull();
        expect(result.status).toBe("json-budget");
      } else {
        expect(current).not.toBeNull();
        expect(result.status).toBe("prepared");
      }
    },
  );

  it("refuses an oversized pending JSON child queue before traversing it", () => {
    const source = JSON.stringify(
      Array.from({ length: RITUAL_V2_LIMITS.jsonNodes }, () => null),
    );
    expect(prepareRitualUpgradeV2(source)).toEqual({ status: "json-budget" });
  });

  it("checks expanded canonical JSON before the V2 parser or save allowance", () => {
    const values = Array.from(
      { length: 180000 },
      () => "1.2345678901234567e-6",
    ).join(",");
    const source = `{"format":"magickli-ritual","version":1,"nodes":[{"kind":"legacy","id":"${identity(1)}","raw":[${values}]}]}`;
    expect(source.length).toBeLessThan(RITUAL_V2_LIMITS.sourceBytes);
    const result = prepareRitualUpgradeV2(source);
    expect(result.status).toBe("json-budget");
    expect(result).toEqual({ status: "json-budget" });
  });

  it("applies the original byte bound before parsing", () => {
    const parse = vi.spyOn(uniqueJson, "parseUniqueRitualJson");
    expect(
      prepareRitualUpgradeV2(" ".repeat(RITUAL_V2_LIMITS.sourceBytes + 1)),
    ).toEqual({ status: "source-limit" });
    expect(
      prepareRitualUpgradeV2("א".repeat(RITUAL_V2_LIMITS.sourceBytes / 2 + 1)),
    ).toEqual({ status: "source-limit" });
    expect(parse).not.toHaveBeenCalled();
  });

  it("separates the saved-source allowance from the larger parser allowance", () => {
    const source = JSON.stringify(document([text("x".repeat(1024 * 1024))]));
    expect(source.length).toBeLessThan(RITUAL_V2_LIMITS.sourceBytes);
    const result = prepareRitualUpgradeV2(source);
    expect(result.status).toBe("save-limit");
    expect(result).toEqual({ status: "save-limit" });
  });

  it("counts UTF8 bytes for the saved-source cap", () => {
    const source = JSON.stringify(document([text("א".repeat(600000))]));
    expect(source.length).toBeLessThan(1024 * 1024);
    const result = prepareRitualUpgradeV2(source);
    expect(result.status).toBe("save-limit");
    expect(result).toEqual({ status: "save-limit" });
  });

  it("accepts exactly the canonical saved-source byte limit", () => {
    const fast = vi.spyOn(canonicalAttributes, "readRitualCanonicalAttributes");
    const overhead = JSON.stringify(document([text("")])).length;
    const source = JSON.stringify(
      document([text("x".repeat(1024 * 1024 - overhead))]),
    );
    const result = prepareRitualUpgradeV2(source);
    expect(result.status).toBe("prepared");
    if (result.status === "prepared")
      expect(new TextEncoder().encode(result.documentJson).length).toBe(
        1024 * 1024,
      );
    expect(fast.mock.calls.length).toBeGreaterThan(0);
    expect(
      fast.mock.results.every(
        (result) => result.type === "return" && result.value !== null,
      ),
    ).toBe(true);
  });

  it.each(["\u2028", "\u2029"])(
    "prepares large raw-separator text without the quadratic fallback (case %#)",
    (separator) => {
      const fast = vi.spyOn(
        canonicalAttributes,
        "readRitualCanonicalAttributes",
      );
      const source = JSON.stringify(
        document([text(`${"x".repeat(262144)}${separator}tail`)]),
      );
      const start = performance.now();
      const result = prepareRitualUpgradeV2(source);
      const elapsed = performance.now() - start;
      expect(result.status).toBe("prepared");
      expect(fast.mock.calls.length).toBeGreaterThan(0);
      expect(
        fast.mock.results.every(
          (result) => result.type === "return" && result.value !== null,
        ),
      ).toBe(true);
      expect(
        fast.mock.results.some(
          (result) =>
            result.type === "return" &&
            result.value?.attributes.some((item) =>
              item.value.includes(separator),
            ),
        ),
      ).toBe(true);
      // Extrapolated from the measured 1140ms at 65536 plain characters, the
      // generic path would take ~18s here. Pair a broad ceiling with the spy.
      expect(elapsed).toBeLessThan(2000);
    },
  );

  it("bounds real preview expansion before parsing the oversized projection", () => {
    let nodes: unknown[] = Array.from({ length: 19900 }, () => text(""));
    for (let index = 98; index >= 0; index--)
      nodes = [element(index, "note", {}, nodes)];
    const source = JSON.stringify(document(nodes));
    expect(source.length).toBe(525370);
    const parse = vi.spyOn(pug, "parseRitualPugV2");
    const result = prepareRitualUpgradeV2(source);
    expect(result.status).toBe("preview-limit");
    expect(result).toEqual({ status: "preview-limit" });
    expect(parse).not.toHaveBeenCalled();
  });

  it.each([Error, RangeError])(
    "bounds parser exceptions to a closed code (%s)",
    (ErrorType) => {
      vi.spyOn(uniqueJson, "parseUniqueRitualJson").mockImplementation(() => {
        throw new ErrorType("private synthetic marker");
      });
      expect(prepareRitualUpgradeV2(JSON.stringify(document()))).toEqual({
        status: ErrorType === RangeError ? "json-budget" : "invalid-json",
      });
    },
  );

  it("returns a bounded refusal when canonical serialization cannot finish", () => {
    const source = JSON.stringify(document());
    vi.spyOn(Object, "fromEntries").mockImplementationOnce(() => {
      throw new RangeError("private synthetic marker");
    });
    expect(prepareRitualUpgradeV2(source)).toEqual({ status: "json-budget" });
    expect(JSON.parse(source)).toEqual(document());
  });

  it.each(["metadata", "undefined metadata", "children"])(
    "refuses changed whole-reader data from its compiler boundary: %s",
    (change) => {
      const real = semanticV2.semanticV2ToJrt;
      vi.spyOn(semanticV2, "semanticV2ToJrt").mockImplementation((value) => {
        const profile = real(value);
        if (change === "children")
          return {
            ...profile,
            children: [{ type: "text", value: "Changed synthetic output" }],
          };
        return {
          ...profile,
          futureMetadata:
            change === "metadata" ? "private synthetic marker" : undefined,
        };
      });
      expect(prepareRitualUpgradeV2(JSON.stringify(document()))).toEqual({
        status: "not-representable",
      });
    },
  );

  it.each(["undefined key", "negative zero", "undefined array item"])(
    "refuses nested reader changes hidden by JSON serialization: %s",
    (change) => {
      const source = JSON.stringify(
        document([
          {
            kind: "legacy",
            id: identity(1),
            raw: { type: "syntheticForeign", values: [0, null] },
          },
        ]),
      );
      const real = semanticV2.semanticV2ToJrt;
      vi.spyOn(semanticV2, "semanticV2ToJrt").mockImplementation((value) => {
        const profile = real(value);
        const child = profile.children[0];
        if (!child || typeof child !== "object" || Array.isArray(child))
          throw new Error("Expected synthetic legacy reader object");
        const changed = {
          ...child,
          values: change === "negative zero" ? [-0, null] : [0, undefined],
        };
        // Deliberately violate the compiler's JSON return type at this seam.
        return {
          ...profile,
          children: [
            change === "undefined key"
              ? { ...child, futureMetadata: undefined }
              : changed,
          ],
        } as unknown as ReturnType<typeof real>;
      });
      expect(prepareRitualUpgradeV2(source)).toEqual({
        status: "not-representable",
      });
    },
  );

  it("refuses a reader that accepts but changes the serialized profile", () => {
    const source = JSON.stringify(document([text("Original synthetic text")]));
    const real = reader.readRitualReaderV2;
    const projection = vi
      .spyOn(reader, "readRitualReaderV2")
      .mockImplementation((json) => {
        const profile = real(json);
        if (!profile) throw new Error("Expected synthetic reader profile");
        return { ...profile, children: [] };
      });
    expect(prepareRitualUpgradeV2(source)).toEqual({
      status: "not-representable",
    });
    expect(projection).toHaveBeenCalledOnce();
    projection.mockRestore();
    expect(prepareRitualUpgradeV2(source).status).toBe("prepared");
  });

  it("retains the original when reader projection fails", () => {
    const source = JSON.stringify(document());
    const real = base.semanticV2BaseToJrt;
    const projection = vi
      .spyOn(base, "semanticV2BaseToJrt")
      // First call creates the candidate's profile inside the strict parser.
      .mockImplementationOnce(real)
      .mockImplementationOnce(() => {
        throw new Error("private synthetic marker");
      });
    expect(prepareRitualUpgradeV2(source)).toEqual({
      status: "not-representable",
    });
    expect(projection).toHaveBeenCalledTimes(2);
    expect(source).toBe(JSON.stringify(document()));
    projection.mockRestore();
    expect(prepareRitualUpgradeV2(source).status).toBe("prepared");
  });

  it("refuses a preview parser that changes semantic data", () => {
    const source = JSON.stringify(document([text("Original synthetic prose")]));
    const changed = parseRitualSemanticV2Json(
      JSON.stringify({ ...document(), version: 2 }),
    )!;
    vi.spyOn(pug, "parseRitualPugV2").mockReturnValue(changed);
    expect(prepareRitualUpgradeV2(source)).toEqual({
      status: "preview-unavailable",
    });
    expect(JSON.parse(source).nodes).toEqual([
      text("Original synthetic prose"),
    ]);
  });

  it.each(["printer", "parser"])(
    "retains the original when preview %s fails",
    (stage) => {
      vi.spyOn(
        pug,
        stage === "printer" ? "printRitualPugV2" : "parseRitualPugV2",
      ).mockImplementation(() => {
        throw new RangeError("private synthetic marker");
      });
      expect(prepareRitualUpgradeV2(JSON.stringify(document()))).toEqual({
        status: "preview-unavailable",
      });
    },
  );
});

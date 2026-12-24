import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { isWellFormedRitualText } from "./ritualUnicode";
import { semanticToJrt, validateRitualSemantic } from "./semantic";
import {
  semanticV2BaseToJrt,
  validateRitualSemanticV2Base,
} from "./semanticV2Base";

let sequence = 0;
const el = (tag: string, attrs: object = {}, children?: unknown[]) => ({
  kind: "element",
  id: `Copy${String(++sequence).padStart(12, "0")}`,
  tag,
  attrs,
  ...(children === undefined ? {} : { children }),
});
const doc = (nodes: unknown[]) => ({
  format: "magickli-ritual",
  version: 1,
  nodes,
});
const cases: unknown[] = [
  null,
  {},
  doc([]),
  { ...doc([]), extra: 1 },
  { ...doc([]), version: 2 },
];
for (const s of [
  "",
  "safe",
  "\0",
  "😀",
  "\ud800",
  "\udc00",
  "\udc00\ud800",
  "a\ud800b",
  "a😀b",
]) {
  cases.push(
    doc([{ kind: "text", text: s }]),
    doc([{ kind: "annotation", style: "comment", text: s }]),
    doc([{ kind: "annotation", style: "blank", text: s }]),
    doc([
      {
        kind: "legacy",
        id: `Copy${String(++sequence).padStart(12, "0")}`,
        raw: { type: "synthetic", value: s },
      },
    ]),
    doc([el("a", { href: s })]),
    doc([el("gdHall", { label: s }, [el("point", { label: s })])]),
  );
}
for (const [tag, attrs] of Object.entries({
  a: { href: "#synthetic" },
  b: {},
  br: {},
  declareVar: { name: "test", label: "Synthetic", varType: "text" },
  footnote: {},
  footnotes: {},
  grade: { grade: "0=0" },
  i: {},
  img: { src: "/synthetic.png" },
  li: {},
  note: {},
  option: { value: "synthetic", label: "Synthetic" },
  summary: { summary: "Synthetic" },
  task: { say: true, role: "hiero" },
  title: { text: "Synthetic" },
  todo: {},
  ul: {},
  ol: {},
  var: { name: "test" },
  hr: {},
})) {
  cases.push(
    doc([el(tag, attrs)]),
    doc([el(tag, { ...attrs, unknown: true })]),
    doc([el(tag, {}, [{ kind: "text", text: "Synthetic." }])]),
  );
}
for (const tag of [
  "person",
  "toString",
  "constructor",
  "doctypeX",
  "ritualHidden",
  "text",
  "span",
  "gdHall",
  "note",
])
  cases.push(doc([el("gdHall", {}, [el(tag, {})])]));
for (const count of [20000, 20001])
  cases.push(
    doc(
      Array.from({ length: count }, () => ({
        kind: "text",
        text: "Synthetic.",
      })),
    ),
  );
for (const count of [100, 101]) {
  let node: unknown = { kind: "text", text: "Synthetic." };
  for (let i = 0; i < count; i++) node = el("note", {}, [node]);
  cases.push(doc([node]));
}
const duplicate = el("note");
cases.push(doc([duplicate, structuredClone(duplicate)]));
cases.push(
  doc([
    {
      kind: "legacy",
      id: "Copy000000999999",
      raw: JSON.parse('{"__proto__":true}'),
    },
  ]),
);

// Exercise malformed external shapes as well as syntactically valid documents;
// exact error ordering is part of the checked derivation, including old oddities.
cases.push(
  { format: "other", version: 1, nodes: [] },
  { format: "magickli-ritual", version: 1, nodes: null },
  doc([null, [], 1]),
  doc([{ kind: "unknown", id: "bad" }]),
  doc([el("unknown")]),
  doc([{ ...el("note"), extra: true }]),
  doc([{ ...el("note"), attrs: null }]),
  doc([{ ...el("note"), children: null }]),
  doc([el("gdHall", {}, [{ kind: "text", text: "Forbidden hall text" }])]),
  doc([
    el("gdHall", {}, [{ kind: "legacy", id: "Copy000000999998", raw: {} }]),
  ]),
  doc([el("gdHall", {}, [{ ...el("point"), extra: true }])]),
  doc([{ ...el("gdHall"), attrs: null }]),
  doc([{ ...el("gdHall"), children: null }]),
  doc([el("b", {}, [el("gdHall")])]),
  doc([el("gdHall", { style: "reserved" })]),
  doc([el("gdHall", { constructor: "reserved" })]),
  doc([el("gdHall", { "not-an-identifier": true })]),
  doc([el("gdHall", { label: [] })]),
  doc([el("gdHall", {}, [{ ...el("point"), tag: 1 }])]),
  doc([el("gdHall", {}, [el("0bad")])]),
);
for (const style of [
  "{",
  "[]",
  '{"width":true}',
  '{"__proto__":"forbidden"}',
  '{"width":"20px","height":10,"opacity":null}',
])
  cases.push(doc([el("img", { src: "/synthetic.png", style })]));
for (const attrs of [
  { src: "/synthetic.png", width: true },
  { src: "/synthetic.png", height: "20" },
  { src: "/synthetic.png", width: 20 },
  { src: 1 },
])
  cases.push(doc([el("img", attrs)]));
for (const attrs of [
  { name: "test", varType: "select", collapsable: true },
  { name: "test", varType: "text", collapsable: "wrong" },
  { name: "test", varType: "wrong" },
])
  cases.push(doc([el("declareVar", attrs)]));

describe("version-owned V2 base", () => {
  it("matches the frozen rules with only declared substitutions", () => {
    const frozen = readFileSync(
      new URL("./semantic.ts", import.meta.url),
      "utf8",
    );
    const helpers = frozen.slice(
      frozen.indexOf("const knownTags"),
      frozen.indexOf("/** Import compiled legacy content"),
    );
    const body = frozen.slice(
      frozen.indexOf("/** Validate source bytes and identities"),
    );
    const derived = helpers + body;
    expect(derived.match(/value\.isWellFormed\(\)/g)).toHaveLength(1);
    expect(derived.match(/node\.text\.isWellFormed\(\)/g)).toHaveLength(2);
    expect(derived.match(/\.isWellFormed\s*\(/g)).toHaveLength(3);
    const expected = derived
      .replaceAll("value.isWellFormed()", "isWellFormedRitualText(value)")
      .replaceAll(
        "node.text.isWellFormed()",
        "isWellFormedRitualText(node.text)",
      )
      .replaceAll("validateRitualSemantic", "validateRitualSemanticV2Base")
      .replaceAll("semanticToJrt", "semanticV2BaseToJrt")
      .replace("export const HALL_PARENT_TAGS", "const HALL_PARENT_TAGS");
    const actual = readFileSync(
      new URL("./semanticV2Base.ts", import.meta.url),
      "utf8",
    );
    expect(expected).not.toMatch(/\.(?:isWellFormed|toWellFormed)\s*\(/);
    const parse = (text: string) =>
      ts.createSourceFile("derived.ts", text, ts.ScriptTarget.Latest, true);
    const printer = ts.createPrinter({ removeComments: true });
    // Parse before printing so regex literals and template tails keep their
    // context; a raw scanner could mistake their contents for comment trivia.
    expect(
      printer.printFile(parse(actual.slice(actual.indexOf("const knownTags")))),
    ).toBe(printer.printFile(parse(expected)));
    const tree = parse(actual);
    const knownTagsIndex = tree.statements.findIndex(
      (statement) =>
        ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some(
          (declaration) =>
            ts.isIdentifier(declaration.name) &&
            declaration.name.text === "knownTags",
        ),
    );
    expect(knownTagsIndex).toBeGreaterThan(0);
    expect(
      tree.statements.slice(0, knownTagsIndex).every(ts.isImportDeclaration),
    ).toBe(true);
    const typeImports = tree.statements
      .filter(ts.isImportDeclaration)
      .filter((statement) => statement.importClause?.isTypeOnly);
    expect(typeImports).toHaveLength(1);
    expect((typeImports[0].moduleSpecifier as ts.StringLiteral).text).toBe(
      "./semantic",
    );
    const runtimeImports = tree.statements
      .filter(ts.isImportDeclaration)
      .filter((n) => !n.importClause?.isTypeOnly)
      .map((n) => ({
        from: (n.moduleSpecifier as ts.StringLiteral).text,
        names: n.importClause?.namedBindings?.getText(tree),
      }));
    expect(runtimeImports).toEqual([
      { from: "./ritualNodeIds", names: "{ isRitualNodeId }" },
      { from: "./ritualUnicode", names: "{ isWellFormedRitualText }" },
    ]);
  });
  it("preserves exact validation errors and reader output for bounded valid/invalid documents", () => {
    for (const c of cases) {
      const oldErrors = validateRitualSemantic(c);
      expect(validateRitualSemanticV2Base(c)).toEqual(oldErrors);
      if (!oldErrors.length)
        expect(semanticV2BaseToJrt(c as never)).toEqual(
          semanticToJrt(c as never),
        );
      else expect(() => semanticV2BaseToJrt(c as never)).toThrow(oldErrors[0]);
    }
  });
  it("matches native Unicode for every UTF16 unit and ordered surrogate pair", () => {
    let count = 0;
    for (let a = 0; a <= 0xffff; a++) {
      const s = String.fromCharCode(a);
      if (isWellFormedRitualText(s) !== s.isWellFormed())
        throw Error(`code unit ${a}`);
      count++;
    }
    for (let a = 0xd800; a <= 0xdfff; a++)
      for (let b = 0xd800; b <= 0xdfff; b++) {
        const s = String.fromCharCode(a, b);
        if (isWellFormedRitualText(s) !== s.isWellFormed())
          throw Error(`surrogates ${a}/${b}`);
        count++;
      }
    expect(count).toBe(4259840);
    for (const s of ["a😀b", "a\ud800b", "a\udc00b", "a\udc00\ud800b"])
      expect(isWellFormedRitualText(s)).toBe(s.isWellFormed());
  });
  it.each(["absent", "throwing"])(
    "never reaches the native Unicode method when %s",
    (mode) => {
      const original = Object.getOwnPropertyDescriptor(
        String.prototype,
        "isWellFormed",
      )!;
      let calls = 0;
      try {
        if (mode === "absent")
          Reflect.deleteProperty(String.prototype, "isWellFormed");
        else
          Object.defineProperty(String.prototype, "isWellFormed", {
            configurable: true,
            writable: true,
            value() {
              calls++;
              throw Error("native Unicode trap");
            },
          });
        const valid = doc([{ kind: "text", text: "Synthetic שלום 😀." }]);
        expect(validateRitualSemanticV2Base(valid)).toEqual([]);
        expect(semanticV2BaseToJrt(valid as never)).toEqual({
          children: [{ type: "text", value: "Synthetic שלום 😀." }],
        });
        expect(
          validateRitualSemanticV2Base(doc([{ kind: "text", text: "\ud800" }])),
        ).toEqual(["nodes[0]: invalid text"]);
        expect(calls).toBe(0);
        expect(() => validateRitualSemantic(valid)).toThrow();
        expect(calls).toBe(mode === "throwing" ? 1 : 0);
      } finally {
        Object.defineProperty(String.prototype, "isWellFormed", original);
      }
    },
  );
});

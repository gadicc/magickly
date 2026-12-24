import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import golden from "./fixtures/ritualMessageV1.json";
import { prepare } from "./prepare";
import { parseRitualMessageJson, ritualMessageInlines } from "./ritualMessage";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { semanticFromJrt, validateRitualSemantic } from "./semantic";
import { compileSemanticSource } from "./semanticCompile";
import {
  parseRitualSemanticV2Json,
  RITUAL_V2_LIMITS,
  semanticV2ToJrt,
} from "./semanticV2";
import {
  compileSemanticV2Source,
  SEMANTIC_V2_COMPILER_COMPONENTS,
} from "./semanticV2Compile";
import { compileSemanticV2Content } from "./semanticV2CompilerImpl";

let next = 0;
const id = () => `Node${String(++next).padStart(12, "0")}`;
const he = createEnglishParticipantSettings({ title: "Frater", preset: "he" });
const node = (tag: string, attrs: object = {}, children?: unknown[]) => ({
  kind: "element",
  id: id(),
  tag,
  attrs,
  ...(children === undefined ? {} : { children }),
});
const doc = (nodes: unknown[]) => ({
  format: "magickli-ritual",
  version: 2,
  nodes,
});
const declaration = (role = "candidate", settings = he) =>
  node("declareParticipant", { role, locale: "en", settings });
const reference = (role = "candidate") =>
  node("person", { role, form: "subject" });
const message = () => node("message", { message: golden.message });
const parse = (value: unknown) =>
  parseRitualSemanticV2Json(JSON.stringify(value));
const copy = (value: unknown) => JSON.parse(JSON.stringify(value));

describe("version-2 document boundary", () => {
  it("rejects ambiguous repeated keys before compilation", () => {
    const source = JSON.stringify(doc([declaration(), reference()]));
    for (const ambiguous of [
      source.replace('"version":2', '"version":1,"version":2'),
      source.replace(
        '"role":"candidate"',
        '"role":"other","\\u0072ole":"candidate"',
      ),
    ]) {
      expect(parseRitualSemanticV2Json(ambiguous)).toBeNull();
      expect(compileSemanticV2Source(ambiguous)).toBeNull();
    }
  });

  it("binds direct references and message branches to complete non-rendering declarations", () => {
    const source = doc([
      declaration(),
      node("task", { say: true, role: "hiero" }, [
        reference(),
        { kind: "text", text: " waits. " },
        message(),
      ]),
    ]);
    const document = parse(source)!;
    expect(document).toEqual(source);
    const profile = semanticV2ToJrt(document);
    expect(profile).toMatchObject({
      version: 2,
      locale: "en",
      participantFallbacks: { candidate: he },
      children: [
        {
          type: "task",
          say: true,
          role: "hiero",
          children: [
            { type: "person", role: "candidate", form: "subject" },
            { type: "text", value: " waits. " },
            { type: "message", message: golden.message },
          ],
        },
      ],
    });
    expect(JSON.stringify(profile)).not.toContain(
      '"type":"declareParticipant"',
    );
    expect(Object.isFrozen(document.nodes)).toBe(true);
    expect(Object.isFrozen(profile.children)).toBe(true);
    expect(Object.isFrozen(profile.participantFallbacks.candidate)).toBe(true);
    expect(() => semanticV2ToJrt(copy(document))).toThrow();
    expect(compileSemanticSource(JSON.stringify(source))).toBeNull();
    expect(validateRitualSemantic(source)).toEqual([
      "Unsupported semantic document",
    ]);
  });

  it("rejects missing, partial, conflicting, nested and non-English declarations", () => {
    for (const nodes of [
      [reference()],
      [message()],
      [declaration(), declaration(), reference()],
      [
        node("declareParticipant", {
          role: "candidate",
          locale: "en",
          settings: { title: "Frater", subject: "he" },
        }),
        reference(),
      ],
      [
        node("declareParticipant", {
          role: "candidate",
          locale: "fr",
          settings: he,
        }),
        reference(),
      ],
      [node("note", {}, [declaration(), reference()])],
      [
        node("declareParticipant", {
          role: "candidate",
          locale: "en",
          settings: he,
          extra: 1,
        }),
      ],
      [
        node(
          "declareParticipant",
          { role: "candidate", locale: "en", settings: he },
          [{ kind: "text", text: "not an atom" }],
        ),
      ],
    ])
      expect(parse(doc(nodes)), JSON.stringify(nodes)).toBeNull();
  });

  it("checks declarations in all message branches, even ones that are not initially selected", () => {
    const value = copy(golden.message);
    value.model.variants[1].value[0].options.role.value = "stolistes";
    expect(
      parse(doc([declaration(), node("message", { message: value })])),
    ).toBeNull();
    expect(
      parse(
        doc([
          declaration(),
          declaration("stolistes"),
          node("message", { message: value }),
        ]),
      ),
    ).not.toBeNull();
  });

  it("canonicalizes role lookup without replacing aliases or authored spelling in source", () => {
    const source = doc([
      declaration("hierophant"),
      node("person", {
        role: "hiero",
        form: "address",
        label: "Hierophant",
        authoredTitle: "FRATER",
        sourceLocale: "en",
      }),
    ]);
    const document = parse(source)!;
    expect(document).toEqual(source);
    expect(semanticV2ToJrt(document).participantFallbacks).toEqual({
      hierophant: he,
    });
    expect(
      parse(doc([declaration("hiero"), declaration("hierophant")])),
    ).toBeNull();
    const mismatched = copy(source);
    mismatched.nodes[1].attrs.authoredTitle = "Soror";
    expect(parse(mismatched)).toBeNull();
    const inline = copy(golden.message);
    inline.model.variants[0].value[0].options = {
      ...inline.model.variants[0].value[0].options,
      form: { type: "literal", value: "address" },
      label: { type: "literal", value: "Candidate" },
      authoredTitle: { type: "literal", value: "Soror" },
      sourceLocale: { type: "literal", value: "en" },
    };
    expect(
      parse(doc([declaration(), node("message", { message: inline })])),
    ).toBeNull();
  });

  it("enforces IDs across declarations, semantic nodes, all messages and their variants", () => {
    const first = message();
    const second = message();
    expect(parse(doc([declaration(), first, second]))).toBeNull();
    const declarationNode = declaration();
    declarationNode.id = ritualMessageInlines(
      parseRitualMessageJson(JSON.stringify(golden.message))!,
    )[0].id;
    expect(parse(doc([declarationNode, message()]))).toBeNull();
    const direct = reference();
    direct.id = first.id;
    expect(parse(doc([declaration(), direct, first]))).toBeNull();
    const invalid = reference();
    invalid.id = "bad";
    expect(parse(doc([declaration(), invalid]))).toBeNull();
  });

  it("rejects new atoms with children or placement that the reader does not display", () => {
    for (const child of [reference(), message()]) {
      expect(
        parse(
          doc([declaration(), node("title", { text: "Heading" }, [child])]),
        ),
      ).toBeNull();
      expect(parse(doc([declaration(), node("ul", {}, [child])]))).toBeNull();
      const withChildren = {
        ...child,
        children: [{ kind: "text", text: "lost" }],
      };
      expect(parse(doc([declaration(), withChildren]))).toBeNull();
      expect(
        parse(
          doc([
            declaration(),
            node("title", { text: "Heading" }, [node("b", {}, [child])]),
          ]),
        ),
      ).toBeNull();
      expect(
        parse(
          doc([
            declaration(),
            node("declareVar", { name: "name", varType: "text" }, [
              node("note", {}, [child]),
            ]),
          ]),
        ),
      ).toBeNull();
    }
    expect(
      parse(
        doc([
          node("ul", {}, [node("li", {}, [node("b", {}, [reference()])])]),
          declaration(),
        ]),
      ),
    ).not.toBeNull();
    expect(
      parse(doc([declaration(), { ...reference(), children: [] }])),
    ).not.toBeNull();
    expect(
      parse(
        doc([
          declaration(),
          node("person", {
            role: "candidate",
            form: "subject",
            type: "text",
            referenceId: "override",
          }),
        ]),
      ),
    ).toBeNull();
  });

  it("does not reinterpret hall-owned names as participant atoms", () => {
    const hall = node("gdHall", {}, [
      node("person", { role: "diagram", form: "shape" }),
    ]);
    const parsed = parse(doc([hall]))!;
    expect(semanticV2ToJrt(parsed).participantFallbacks).toEqual({});
    expect(semanticV2ToJrt(parsed).children).toEqual([
      {
        type: "gdHall",
        children: [{ type: "person", role: "diagram", form: "shape" }],
      },
    ]);
    const unsupported = node("gdHall", {}, [
      { kind: "legacy", id: id(), raw: { type: "person" } },
    ]);
    expect(
      validateRitualSemantic({
        format: "magickli-ritual",
        version: 1,
        nodes: [unsupported],
      }).some((error) => error.includes("unsupported hall node")),
    ).toBe(true);
    expect(parse(doc([unsupported]))).toBeNull();
    const opaque = {
      kind: "legacy",
      id: id(),
      raw: { type: "gdHall", children: [{ type: "person", role: "diagram" }] },
    };
    expect(semanticV2ToJrt(parse(doc([opaque]))!).children).toEqual([
      opaque.raw,
    ]);
  });

  it("does not let opaque legacy JSON bypass typed participant validation", () => {
    for (const raw of [
      { type: "person", role: "candidate", form: "subject" },
      {
        type: "note",
        children: [{ type: "message", message: golden.message }],
      },
      { type: "declareParticipant", role: "candidate", settings: he },
    ])
      expect(parse(doc([{ kind: "legacy", id: id(), raw }]))).toBeNull();
    expect(
      parse(
        doc([
          {
            kind: "legacy",
            id: id(),
            raw: { type: "unknown-widget", payload: "preserved" },
          },
        ]),
      ),
    ).not.toBeNull();
  });

  it("preserves exact submitted source bytes separately from deterministic output", () => {
    const value = doc([
      declaration(),
      reference(),
      { kind: "annotation", style: "comment", text: "Author-only note" },
    ]);
    const source = JSON.stringify(value, null, 2);
    const compact = JSON.stringify(value);
    const compiled = compileSemanticV2Content(source)!;
    const hash = (text: string) =>
      createHash("sha256").update(text).digest("hex");
    expect(compiled.sourceSha256).toBe(hash(source));
    expect(compiled.contentSha256).toBe(hash(compiled.contentJson));
    expect(compileSemanticV2Content(compact)!.contentJson).toBe(
      compiled.contentJson,
    );
    expect(compiled.contentJson).not.toContain("Author-only note");
    expect(compileSemanticV2Content(compact)!.sourceSha256).not.toBe(
      compiled.sourceSha256,
    );
  });

  it("compiles all new atoms and halls deterministically without changing their message model", () => {
    const original = doc([
      declaration(),
      node("task", { say: true, role: "hiero" }, [reference(), message()]),
      node("gdHall", {}, [node("person", { role: "diagram", form: "shape" })]),
      {
        kind: "legacy",
        id: id(),
        raw: { type: "unknown-widget", value: "kept" },
      },
      { kind: "annotation", style: "comment", text: "Synthetic annotation" },
    ]);
    const source = JSON.stringify(original);
    const first = compileSemanticV2Content(source)!;
    expect(first).not.toBeNull();
    expect(compileSemanticV2Content(source)).toEqual(first);
    const document = parse(original)!;
    expect(document).toEqual(original);
    const profile = semanticV2ToJrt(document);
    const rendered = JSON.parse(first.contentJson);
    expect(rendered.children[0].children[1].message).toEqual(golden.message);
    expect(JSON.parse(JSON.stringify(profile))).toEqual(rendered);
    // v1 projection and legacy payloads are fresh copies; freezing a profile
    // cannot freeze an existing mutable source/editor tree.
    expect(Object.isFrozen(original.nodes)).toBe(false);
    expect(Object.isFrozen(original.nodes[1])).toBe(false);
  });

  it("rejects repeated keys even inside hall and opaque legacy payloads", () => {
    for (const tree of [
      doc([node("gdHall", {}, [node("person", { role: "diagram" })])]),
      doc([
        {
          kind: "legacy",
          id: id(),
          raw: { type: "unknown-widget", role: "diagram" },
        },
      ]),
    ]) {
      const source = JSON.stringify(tree).replace(
        '"role":"diagram"',
        '"role":"other","role":"diagram"',
      );
      expect(parseRitualSemanticV2Json(source)).toBeNull();
    }
  });

  it("fingerprints all source dependencies and exact package versions for profile 2", () => {
    for (const [path, expected] of Object.entries(
      SEMANTIC_V2_COMPILER_COMPONENTS.inputs,
    ))
      expect(
        createHash("sha256")
          .update(readFileSync(new URL(path, import.meta.url)))
          .digest("hex"),
        path,
      ).toBe(expected);
    const dependencies = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    ).dependencies;
    for (const [name, expected] of Object.entries(
      SEMANTIC_V2_COMPILER_COMPONENTS.packages,
    )) {
      expect(dependencies[name], name).toBe(expected);
      const installed = JSON.parse(
        readFileSync(
          new URL(`../../node_modules/${name}/package.json`, import.meta.url),
          "utf8",
        ),
      );
      expect(installed.version, name).toBe(expected);
      expect(Object.keys(installed.dependencies ?? {}), name).toEqual([]);
    }
    const source = JSON.stringify(doc([declaration(), reference()]));
    expect(compileSemanticV2Source(source)).toMatchObject({
      sourceFormat: "magickli-semantic-json",
      sourceFormatVersion: "2",
      outputFormat: "json-rich-text",
      outputFormatVersion: "2",
    });
    expect(
      compileSemanticV2Source(
        JSON.stringify({ format: "magickli-ritual", version: 1, nodes: [] }),
      ),
    ).toBeNull();
  });

  it("pins the runtime closure plus its frozen V1 type and parity oracle", () => {
    const directory = dirname(fileURLToPath(import.meta.url));
    const files = new Set<string>();
    const packages = new Set<string>();
    const walk = (path: string) => {
      const key = relative(directory, path).replaceAll("\\", "/");
      if (files.has(key)) return;
      files.add(key);
      const tree = ts.createSourceFile(
        path,
        readFileSync(path, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      const dependency = (specifier: string) => {
        if (specifier.startsWith(".")) {
          const target = resolve(dirname(path), specifier);
          walk(extname(target) ? target : `${target}.ts`);
        } else if (!specifier.startsWith("node:"))
          packages.add(
            specifier.startsWith("@")
              ? specifier.split("/").slice(0, 2).join("/")
              : specifier.split("/")[0],
          );
      };
      const visit = (node: ts.Node) => {
        if (ts.isImportDeclaration(node)) {
          const clause = node.importClause;
          const bindings = clause?.namedBindings;
          const typesOnly =
            clause?.isTypeOnly ||
            (!clause?.name &&
              bindings &&
              ts.isNamedImports(bindings) &&
              bindings.elements.every((item) => item.isTypeOnly));
          if (!typesOnly && ts.isStringLiteral(node.moduleSpecifier))
            dependency(node.moduleSpecifier.text);
        } else if (
          ts.isExportDeclaration(node) &&
          !node.isTypeOnly &&
          node.moduleSpecifier &&
          ts.isStringLiteral(node.moduleSpecifier)
        )
          dependency(node.moduleSpecifier.text);
        else if (
          ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) &&
              node.expression.text === "require"))
        ) {
          expect(node.arguments).toHaveLength(1);
          const specifier = node.arguments[0];
          if (!ts.isStringLiteral(specifier))
            throw new Error(
              "Compiler imports must be statically fingerprintable",
            );
          dependency(specifier.text);
        }
        ts.forEachChild(node, visit);
      };
      visit(tree);
    };
    walk(resolve(directory, "semanticV2CompilerImpl.ts"));
    // V2 owns runtime base validation. The frozen V1 types/parity oracle remain
    // an explicit fingerprint input, without loading the native-dependent code.
    expect(files.has("semantic.ts")).toBe(false);
    files.add("semantic.ts");
    expect([...files].sort()).toEqual(
      Object.keys(SEMANTIC_V2_COMPILER_COMPONENTS.inputs).sort(),
    );
    expect([...packages].sort()).toEqual(
      Object.keys(SEMANTIC_V2_COMPILER_COMPONENTS.packages).sort(),
    );
  });

  it.each(["0=0", "1=10", "2=9"])(
    "retains v1 JRT children for %s in the v2 envelope",
    (name) => {
      const old = prepare(
        readFileSync(new URL(`./${name}.pug`, import.meta.url), "utf8"),
      );
      const previous = semanticFromJrt(old);
      const parsed = parse({ ...previous, version: 2 })!;
      expect(semanticV2ToJrt(parsed)).toEqual({
        version: 2,
        locale: "en",
        participantFallbacks: {},
        children: old.children,
      });
    },
  );

  it("rejects malformed/version-skew/oversized input without running object accessors", () => {
    for (const value of [
      null,
      {},
      "{",
      JSON.stringify({ ...doc([]), version: 1 }),
      JSON.stringify({ ...doc([]), extra: 1 }),
      " ".repeat(RITUAL_V2_LIMITS.sourceBytes + 1),
    ])
      expect(parseRitualSemanticV2Json(value)).toBeNull();
    let deep: unknown = { kind: "text", text: "leaf" };
    for (let i = 0; i < 101; i++) deep = node("note", {}, [deep]);
    expect(parse(doc([deep]))).toBeNull();
    expect(
      parse(doc(Array.from({ length: 65 }, (_, i) => declaration(`role${i}`)))),
    ).toBeNull();
    const malformed = node("grade", { grade: "wrong" });
    expect(parse(doc([malformed]))).toBeNull();
    for (const raw of [
      { "\ud800": "value" },
      { key: "\udc00" },
      JSON.parse('{"__proto__":{"polluted":true}}'),
    ])
      expect(parse(doc([{ kind: "legacy", id: id(), raw }]))).toBeNull();
    expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false);
    expect(
      parse(
        doc([{ kind: "legacy", id: id(), raw: Array(250_001).fill(null) }]),
      ),
    ).toBeNull();
    let jsonDeep: unknown = null;
    for (let i = 0; i < 257; i++) jsonDeep = [jsonDeep];
    expect(
      parse(doc([{ kind: "legacy", id: id(), raw: jsonDeep }])),
    ).toBeNull();
  });
});

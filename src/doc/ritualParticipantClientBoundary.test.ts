import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const internalTargets = {
  "src/doc/ritualParticipantSessionV2": [
    "src/doc/RitualParticipantReading.tsx",
    "src/app/doc/[_id]/ParticipantDocReading.tsx",
  ],
  "src/doc/EnglishProse": [
    "src/doc/RitualParticipantReading.tsx",
    "src/app/doc/[_id]/DocRender.tsx",
  ],
  "src/app/doc/[_id]/ParticipantDocReading": [
    "src/app/doc/[_id]/PrivateRitualReader.tsx",
    "src/app/doc/[_id]/PublicParticipantReading.tsx",
  ],
};
// This explicit serialization boundary is client code, with one server caller.
const clientBoundaryAdapters = {
  "src/app/doc/[_id]/PublicParticipantReading": [
    "src/app/(reader)/doc/[_id]/page.tsx",
  ],
};
const targets = { ...internalTargets, ...clientBoundaryAdapters };
const extension = /\.(?:jsx?|tsx?)$/;
const targetNames = Object.keys(targets).map((target) => path.basename(target));
it("keeps internal callbacks and raw compiled prose within their declared client import graph", () => {
  const observed = Object.fromEntries(
    Object.keys(targets).map((target) => [target, new Set<string>()]),
  );
  for (const file of globSync("src/**/*.{js,jsx,ts,tsx}")) {
    if (/\.(?:test|spec)\./.test(file)) continue;
    const text = readFileSync(file, "utf8");
    // A relevant static specifier contains a target basename, an escape, or
    // dot segments resolved against a directory containing that basename.
    if (
      !text.includes("\\") &&
      !targetNames.some((name) => text.includes(name) || file.includes(name))
    )
      continue;
    const source = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    function record(specifier: string) {
      const resolved = specifier.startsWith("@/")
        ? "src/" + specifier.slice(2)
        : specifier.startsWith(".")
          ? path.join(path.dirname(file), specifier)
          : null;
      if (resolved && Object.hasOwn(observed, resolved.replace(extension, "")))
        observed[resolved.replace(extension, "")].add(file);
    }
    function visit(node: ts.Node) {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      )
        record(node.moduleSpecifier.text);
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require")) &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      )
        record(node.arguments[0].text);
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  for (const [target, allowed] of Object.entries(targets)) {
    expect([...observed[target]].sort(), target).toEqual([...allowed].sort());
    const source = ts.createSourceFile(
      target + ".tsx",
      readFileSync(target + ".tsx", "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    expect(
      source.statements.some(
        (node) =>
          ts.isExpressionStatement(node) &&
          ts.isStringLiteral(node.expression) &&
          node.expression.text === "use client",
      ),
      target,
    ).toBe(Object.hasOwn(clientBoundaryAdapters, target));
  }
  expect(
    readFileSync("src/app/doc/[_id]/ParticipantDocReading.tsx", "utf8"),
  ).not.toContain("wrapWithErrorBoundary");
});

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

it("keeps v2 semantic adoption, MF2 and v2 Pug out of source/print client runtime graphs", () => {
  const directory = dirname(fileURLToPath(import.meta.url));
  const config = ts.readConfigFile(
    resolve(directory, "../../tsconfig.json"),
    ts.sys.readFile,
  );
  expect(config.error).toBeUndefined();
  expect(config.config.compilerOptions.verbatimModuleSyntax).not.toBe(true);
  expect(config.config.compilerOptions.preserveValueImports).not.toBe(true);
  // Production Next webpack/Turbopack read this alias from tsconfig. This is
  // an AST closure check, not a Vite resolution/bundle simulation.
  expect(config.config.compilerOptions.paths).toEqual({ "@/*": ["./src/*"] });
  const files = new Set<string>();
  const packages = new Set<string>();
  const walk = (path: string) => {
    if (files.has(path)) return;
    files.add(path);
    const tree = ts.createSourceFile(
      path,
      readFileSync(path, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const dependency = (specifier: string) => {
      const alias = specifier.startsWith("@/");
      if (!specifier.startsWith(".") && !alias) {
        packages.add(specifier);
        return;
      }
      const target = alias
        ? resolve(directory, "..", specifier.slice(2))
        : resolve(dirname(path), specifier);
      const file = [
        target,
        `${target}.ts`,
        `${target}.tsx`,
        `${target}.js`,
        `${target}.jsx`,
        resolve(target, "index.ts"),
        resolve(target, "index.tsx"),
      ].find(
        (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
      );
      if (!file) throw Error(`Unresolved source import: ${specifier}`);
      if (/\.(?:[cm]?[jt]sx?)$/.test(file)) walk(file);
    };
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isMetaProperty(node.expression.expression) &&
        ["glob", "globEager"].includes(node.expression.name.text)
      )
        throw Error("Source editor glob imports must be resolved explicitly");
      if (ts.isImportDeclaration(node)) {
        const clause = node.importClause,
          bindings = clause?.namedBindings;
        const typesOnly =
          clause?.isTypeOnly ||
          (!clause?.name &&
            bindings &&
            ts.isNamedImports(bindings) &&
            bindings.elements.length > 0 &&
            bindings.elements.every((item) => item.isTypeOnly));
        if (!typesOnly && ts.isStringLiteral(node.moduleSpecifier))
          dependency(node.moduleSpecifier.text);
      } else if (
        ts.isExportDeclaration(node) &&
        !node.isTypeOnly &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const typesOnly =
          node.exportClause &&
          ts.isNamedExports(node.exportClause) &&
          node.exportClause.elements.length > 0 &&
          node.exportClause.elements.every((item) => item.isTypeOnly);
        if (!typesOnly) dependency(node.moduleSpecifier.text);
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require"))
      ) {
        const specifier = node.arguments[0];
        if (node.arguments.length !== 1 || !ts.isStringLiteral(specifier))
          throw Error("Source editor imports must be statically checkable");
        dependency(specifier.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  };
  // Worker URL entries intentionally form a separate module graph.
  walk(resolve(directory, "RitualSourceEditor.tsx"));
  walk(resolve(directory, "ritualPrintV2Client.ts"));
  for (const name of [
    "semanticV2.ts",
    "ritualSourceV2Document.ts",
    "ritualPugV2.ts",
    "ritualPugV2IdentityEdits.ts",
    "ritualMessage.ts",
  ]) {
    expect(files.has(resolve(directory, name)), name).toBe(false);
  }
  expect(
    [...packages].filter((name) => /^messageformat(?:\/|$)/.test(name)),
  ).toEqual([]);
  expect(files.has(resolve(directory, "ritualSourceV2Session.ts"))).toBe(true);
});

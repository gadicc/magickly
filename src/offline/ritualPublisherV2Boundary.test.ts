import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const targets: {
  moduleName: string;
  factory: string;
  compositions?: readonly { file: string; count: number }[];
}[] = [
  {
    moduleName: "sqlRitualBundlePublications",
    factory: "createSqlRitualBundlePublisherV2",
    compositions: [
      { file: "src/offline/ritualPublicationRuntime.ts", count: 2 },
    ],
  },
  {
    moduleName: "ritualPublicationPlan",
    factory: "createRitualPublicationPlanBuilderV2",
    compositions: [
      { file: "src/offline/ritualPublicationRuntime.ts", count: 2 },
    ],
  },
  {
    moduleName: "ritualPublicationService",
    factory: "createRitualPublicationServiceV2",
    compositions: [
      { file: "src/offline/ritualPublicationRuntime.ts", count: 2 },
    ],
  },
  {
    moduleName: "sqlRitualBundleReads",
    factory: "createSqlRitualBundleReaderV2",
  },
  {
    moduleName: "readRitualBundleAsset",
    factory: "readRitualBundleAssetV2",
  },
  {
    moduleName: "sqlRitualBundleReads",
    factory: "createSqlRitualSupportedBundleReader",
    compositions: [
      { file: "src/offline/ritualPublicationRuntime.ts", count: 2 },
      { file: "src/offline/sqlRitualRuntime.ts", count: 2 },
    ],
  },
  {
    moduleName: "readRitualBundleAsset",
    factory: "readSupportedRitualBundleAsset",
    compositions: [{ file: "src/offline/sqlRitualRuntime.ts", count: 2 }],
  },
  {
    moduleName: "sqlRitualPublicationSelection",
    factory: "createSqlRitualPublicationProfileProbe",
    compositions: [
      { file: "src/offline/ritualPublicationRuntime.ts", count: 2 },
    ],
  },
  {
    moduleName: "ritualPublicationService",
    factory: "createRitualPublicationDispatch",
    compositions: [
      { file: "src/offline/ritualPublicationRuntime.ts", count: 2 },
    ],
  },
  {
    moduleName: "sqlReadPermissionCheck",
    factory: "createSqlRitualReadPermissionChecker",
    compositions: [{ file: "src/offline/sqlRitualRuntime.ts", count: 2 }],
  },
];
function references(
  source: string,
  file: string,
  { moduleName, factory }: (typeof targets)[number],
) {
  const found: number[] = [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node) => {
    if (
      ((ts.isImportDeclaration(node) &&
        node.importClause?.namedBindings &&
        ts.isNamespaceImport(node.importClause.namedBindings)) ||
        (ts.isExportDeclaration(node) &&
          (!node.exportClause || ts.isNamespaceExport(node.exportClause)))) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text
        .split("/")
        .at(-1)
        ?.replace(/\.[cm]?[jt]sx?$/, "") === moduleName
    )
      found.push(
        tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
      );
    if (
      (ts.isIdentifier(node) || ts.isStringLiteral(node)) &&
      node.text === factory
    )
      found.push(
        tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
      );
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}
function* sourceFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!["node_modules", "dist"].includes(entry.name))
        yield* sourceFiles(file);
    } else if (/\.[cm]?[jt]sx?$/.test(file) && !/\.(?:test|spec)\./.test(file))
      yield file;
  }
}

for (const target of targets) {
  const { moduleName, factory } = target;
  it(
    target.compositions === undefined
      ? `keeps ${factory} outside production composition until its separate rollout`
      : `limits ${factory} to its reviewed runtime compositions`,
    () => {
      const owner = resolve(`src/offline/${moduleName}.ts`);
      expect(
        references(readFileSync(owner, "utf8"), owner, target).length,
      ).toBeGreaterThan(0);
      const compositions = (target.compositions ?? []).map(
        ({ file, count }) => ({
          file: resolve(file),
          count,
        }),
      );
      for (const { file, count } of compositions)
        expect(
          references(readFileSync(file, "utf8"), file, target),
        ).toHaveLength(count);
      const violations: { file: string; lines: number[] }[] = [];
      // App, worker, package and tooling entry points; archived prototypes are not production.
      const files = ["src", "scripts", "packages", "public"].flatMap((root) => [
        ...sourceFiles(resolve(root)),
      ]);
      files.push(
        ...readdirSync(resolve())
          .filter((name) => /\.[cm]?[jt]sx?$/.test(name))
          .map((name) => resolve(name)),
      );
      for (const file of files) {
        if (
          file === owner ||
          compositions.some((composition) => composition.file === file)
        )
          continue;
        const source = readFileSync(file, "utf8");
        if (!source.includes(factory) && !source.includes(moduleName)) continue;
        const lines = references(source, file, target);
        if (lines.length) violations.push({ file, lines });
      }
      expect(violations).toEqual([]);
    },
  );
  it(`recognizes ${factory} aliases/namespaces/barrels while ignoring comments`, () => {
    expect(
      references(
        `import { ${factory} as local } from "./${moduleName}"; local();`,
        "sample.ts",
        target,
      ).length,
    ).toBeGreaterThan(0);
    expect(
      references(
        `import * as publishers from "./${moduleName}"; publishers["${factory}"]();`,
        "sample.ts",
        target,
      ).length,
    ).toBeGreaterThan(0);
    expect(
      references(`export * from "./${moduleName}";`, "sample.ts", target),
    ).toHaveLength(1);
    expect(
      references(
        `import * as p from "./${moduleName}"; Object.values(p);`,
        "sample.ts",
        target,
      ),
    ).toHaveLength(1);
    expect(
      references(
        `export * as p from "./${moduleName}.js";`,
        "sample.ts",
        target,
      ),
    ).toHaveLength(1);
    expect(
      references(
        `import * as p from "./${moduleName}.ts"; Object.values(p);`,
        "sample.ts",
        target,
      ),
    ).toHaveLength(1);
    expect(
      references(`// ${factory}\nconst unrelated = 1;`, "sample.ts", target),
    ).toEqual([]);
  });
}

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import golden from "./fixtures/semanticV2BrowserFloor.json";
import {
  compileSemanticV2Source,
  SEMANTIC_V2_COMPILER_COMPONENTS,
} from "./semanticV2Compile";

const hash = (name: string) =>
  createHash("sha256")
    .update(readFileSync(new URL(name, import.meta.url)))
    .digest("hex");

describe("V2 browser-floor compiler compatibility", () => {
  it.each(golden.cases)("keeps exact pre-change output for $name", (item) => {
    const compiled = compileSemanticV2Source(item.source);
    expect(compiled).not.toBeNull();
    const { compilerVersion: oldIdentity, ...oldOutput } = item.compiled;
    const { compilerVersion: newIdentity, ...newOutput } = compiled!;
    expect(newOutput).toEqual(oldOutput);
    expect(newIdentity).not.toBe(oldIdentity);
  });

  it("explains identity changes by the two reviewed input changes only", () => {
    const previous = JSON.parse(golden.cases[0].compiled.compilerVersion);
    const current = SEMANTIC_V2_COMPILER_COMPONENTS;
    expect(golden.baselineHead).toBe(
      "2f868a32ea3335f3cd00d399f6a32c6677c6615b",
    );
    expect(current.runtime).toEqual({
      node: process.versions.node,
      icu: process.versions.icu ?? null,
      unicode: process.versions.unicode ?? null,
    });
    expect(Object.keys(current.inputs).sort()).toEqual(
      [...Object.keys(previous.inputs), "semanticV2Base.ts"].sort(),
    );
    expect(current.inputs["semanticV2.ts"]).toBe(hash("./semanticV2.ts"));
    expect(current.inputs["semanticV2Base.ts"]).toBe(
      hash("./semanticV2Base.ts"),
    );
    expect(current.inputs["semanticV2.ts"]).not.toBe(
      previous.inputs["semanticV2.ts"],
    );
    const { "semanticV2Base.ts": added, ...remainingInputs } = current.inputs;
    expect(added).toBe(hash("./semanticV2Base.ts"));
    expect({
      ...current,
      // Runtime identity already varies by supported Node/ICU/Unicode. Compare
      // that environment separately, without normalizing output bytes or inputs.
      runtime: previous.runtime,
      inputs: {
        ...remainingInputs,
        "semanticV2.ts": previous.inputs["semanticV2.ts"],
      },
    }).toEqual(previous);
    expect(hash("./semantic.ts")).toBe(golden.sourceSha256["semantic.ts"]);
    expect(current.inputs["semantic.ts"]).toBe(
      golden.sourceSha256["semantic.ts"],
    );
  });
});

import { compileSemanticV2Content } from "./semanticV2CompilerImpl";

/** Exact reviewed compiler dependencies; changes require a new fingerprint and parity review. */
export const SEMANTIC_V2_COMPILER_COMPONENTS = {
  inputs: {
    "ritualJson.ts":
      "a0788057772c3bf5cc0df9aafdf4fb24da3c5434652098e191b27434ab05c4aa",
    "semantic.ts":
      "6b059a0f3a01471f04cffdad80a18b0d1f3a6bf9aacc07f9359e3f3e34e29f55",
    "semanticV2.ts":
      "b7a28228bd1136a3dfeb88abde70fa6678d21f4236d0bd5ec0cd67e575adce40",
    "semanticV2Base.ts":
      "43f0d5dca39c68d5253ed74e750ed67ba2799045ec9cb0e3d1aa0b10f38de10c",
    "semanticV2CompilerImpl.ts":
      "d5adf077ff3e4706e3dc2a29df28f044701c8d710f2c245dbeaa16e719c04765",
    "ritualMessage.ts":
      "bae279179f391e764aaaba1a5b6e844d36d7e6d7cc4b635539640ec43c0a4ba7",
    "ritualParticipants.ts":
      "b9f28f95f59218e47ee007a643c32c6117c6a22bfa5e190e56f0d99597b66e73",
    "ritualUnicode.ts":
      "5bd1d1104f72d6523236bb7b410cfd1e5c3fc79e234cbd85e52f2691d68a4ab0",
    "ritualRoles.ts":
      "e559d1a26c234bb727808175ae4affedb28df0e39255f86496c06d601f20c08d",
    "ritualNodeIds.ts":
      "34fe5b0156fdf0018fe049eef72bcdfb0c40af90ad7500b7d91212fe54819228",
    "../lib/ids.ts":
      "5f33d96cc9251800a6a9bcebcae65251aee0d5f39dc88f5e8bca9f3570c1a9cb",
  },
  packages: {
    messageformat: "4.1.0",
    nanoid: "6.0.2",
    uuid: "14.0.3",
  },
  // Record the compiling runtime as well as source/package inputs: Unicode
  // validation and locale-sensitive casing depend on its Unicode/ICU tables.
  runtime: {
    node: process.versions.node,
    icu: process.versions.icu ?? null,
    unicode: process.versions.unicode ?? null,
  },
  source: { format: "magickli-semantic-json", version: "2" },
  output: { format: "json-rich-text", version: "2" },
  runtimeContract: "magickli-ritual-runtime/2",
} as const;
export const SEMANTIC_V2_COMPILER_VERSION = JSON.stringify(
  SEMANTIC_V2_COMPILER_COMPONENTS,
);

/** Compile profile 2 explicitly; legacy entrypoints never dispatch here implicitly. */
export function compileSemanticV2Source(source: string) {
  const content = compileSemanticV2Content(source);
  return (
    content && {
      ...content,
      sourceFormat: SEMANTIC_V2_COMPILER_COMPONENTS.source.format,
      sourceFormatVersion: SEMANTIC_V2_COMPILER_COMPONENTS.source.version,
      compilerVersion: SEMANTIC_V2_COMPILER_VERSION,
      outputFormat: SEMANTIC_V2_COMPILER_COMPONENTS.output.format,
      outputFormatVersion: SEMANTIC_V2_COMPILER_COMPONENTS.output.version,
      transformations: [] as string[],
    }
  );
}

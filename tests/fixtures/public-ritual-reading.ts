import { expect } from "vitest";
import { createParticipantReadingFixture } from "../../src/doc/fixtures/ritualParticipantReading";
import { publicReadingGeneration } from "../../src/doc/publicReadingV2";
import { compileSemanticV2Source } from "../../src/doc/semanticV2Compile";
import type {
  SqlPublicRenderedReader,
  SqlPublicRenderedRitual,
} from "../../src/doc/sqlPublicRendered";
import { isUuidV7 } from "../../src/lib/ids";

/** Reserved synthetic identities; no stored member, temple or source data. */
export const publicReadId = (index: number) =>
  `019af085-0000-7000-8000-${String(index).padStart(12, "0")}`;
export const PUBLIC_READ_OWNER = publicReadId(100);
export const PUBLIC_READ_GROUP = publicReadId(101);
export const PUBLIC_READ_TEMPLE = publicReadId(102);
export const PUBLIC_READ_WHEN = new Date("2026-11-01T00:00:00.000Z");
export const PUBLIC_LEGACY_JSON = JSON.stringify(
  {
    children: [
      {
        type: "note",
        children: [{ type: "text", value: "Synthetic public legacy body" }],
      },
    ],
  },
  null,
  2,
);

/** The real writer produces both bytes and digest; no test-local serialization substitute. */
export function compilePublicReadFixture() {
  const source = JSON.stringify(createParticipantReadingFixture());
  const compiled = compileSemanticV2Source(source);
  if (!compiled) throw Error("Invalid synthetic public reading");
  return { source, compiled };
}

/** Shared results used by the real SQL reader and the loader's small data fake. */
export interface PublicReadContractCase {
  id: string;
  title: string;
  storage: "artifact1" | "archive1" | "artifact2";
  scope: "public" | "group" | "temple";
  deleted?: boolean;
  expected: SqlPublicRenderedRitual | null;
}

/** Build fresh metadata and compiler output so separate suites share no mutable state. */
export function publicReadContractCases(
  legacyHash: string,
): PublicReadContractCase[] {
  const { compiled } = compilePublicReadFixture();
  return (
    [
      { index: 1, storage: "artifact1", scope: "public" },
      { index: 2, storage: "archive1", scope: "public" },
      { index: 3, storage: "artifact2", scope: "public" },
      { index: 4, storage: "artifact2", scope: "group" },
      { index: 5, storage: "artifact2", scope: "temple" },
      { index: 6, storage: "artifact2", scope: "public", deleted: true },
    ] as const
  ).map((row) => {
    const id = publicReadId(row.index),
      title = `Synthetic public contract ${row.index}`;
    const ritual = {
      id,
      title,
      createdAt: null,
      updatedAt: new Date(PUBLIC_READ_WHEN),
      canEdit: false as const,
    };
    let expected: SqlPublicRenderedRitual | null = null;
    if (row.scope === "public" && !("deleted" in row && row.deleted)) {
      expected =
        row.storage === "artifact2"
          ? {
              kind: "v2",
              ritual,
              contentJson: compiled.contentJson,
              contentSha256: compiled.contentSha256,
              generation: publicReadingGeneration({
                ritualId: id,
                artifactId: publicReadId(1000 + row.index),
                contentSha256: compiled.contentSha256,
              }),
            }
          : {
              kind: "v1",
              ritual,
              contentJson: PUBLIC_LEGACY_JSON,
              contentSha256: legacyHash,
            };
    }
    return {
      id,
      title,
      storage: row.storage,
      scope: row.scope,
      ...("deleted" in row ? { deleted: row.deleted } : {}),
      expected,
    };
  });
}

/** One boundary contract; SQL and loader-fake suites both execute these assertions. */
export async function assertPublicReadContract(
  reader: SqlPublicRenderedReader,
  cases: readonly PublicReadContractCase[],
) {
  for (const entry of cases) {
    expect(await reader.getRendered(entry.id)).toEqual(entry.expected);
    expect(await reader.getRendered(entry.id.toUpperCase())).toEqual(
      entry.expected,
    );
  }
  expect(await reader.getRendered("not-a-ritual-id")).toBeNull();
  expect(await reader.getRendered(publicReadId(999))).toBeNull();
}

/** Metadata-only test double; it shares the actual projection's contract suite. */
export function publicReadFake(
  cases: readonly PublicReadContractCase[],
): SqlPublicRenderedReader {
  return {
    async getRendered(id) {
      if (!isUuidV7(id)) return null;
      const canonical = id.toLowerCase();
      return structuredClone(
        cases.find((entry) => entry.id === canonical)?.expected ?? null,
      );
    },
  };
}

import type { SqlRitualSourceRead } from "../../src/doc/sqlReads";
import type { SqlSemanticSourceDeliveryV2 } from "../../src/doc/sqlSemanticSourceV2Contract";
import { createUuidV7 } from "../../src/lib/ids";
import type { RitualPermissionResponseV1 } from "../../src/offline/permissionContract";

/** Synthetic source/permission fixtures only; no database engine initialization. */
export function semanticSourceFixture(version: "1" | "2" = "1") {
  const request = {
    version: 2 as const,
    requestId: createUuidV7(),
    expectedActorId: createUuidV7(),
    ritualId: createUuidV7(),
  };
  const revisionId = createUuidV7();
  const permission: RitualPermissionResponseV1 = {
    version: 1,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    ritualId: request.ritualId,
    kind: "granted",
    grant: {
      version: 1,
      leaseId: createUuidV7(),
      ownerId: request.expectedActorId,
      ritualId: request.ritualId,
      checkedAtMs: 100,
      respondedAtMs: 101,
      expiresAtMs: 200,
      sourceEdit: true,
    },
    rendered: { kind: "temporarily-unavailable" },
    editor: { currentRevisionId: revisionId, parentVersion: 4 },
  };
  const source = {
    title: "Synthetic saved source",
    revisionId,
    parentVersion: 4,
    sourceFormat: "magickli-semantic-json" as const,
    sourceFormatVersion: version,
    source:
      " \r\n" +
      JSON.stringify(
        {
          format: "magickli-ritual",
          version: Number(version),
          nodes: [
            {
              kind: "text",
              text: "Frater Stolistes, he keeps his wand. שלום 🌍\u2028\u2029",
            },
          ],
        },
        null,
        2,
      ).replace(/\n/g, "\r\n") +
      "\r\n ",
  };
  const selected: SqlRitualSourceRead = {
    ritual: {
      id: request.ritualId,
      title: source.title,
      createdAt: null,
      updatedAt: null,
      canEdit: true,
    },
    currentRevisionId: revisionId,
    version: 4,
    revision: {
      id: revisionId,
      ritualId: request.ritualId,
      authorId: request.expectedActorId,
      createdAt: new Date("2026-11-23T12:00:00.000Z"),
      updatedAt: new Date("2026-11-23T12:00:00.000Z"),
      // Orchestration fake only. Real SQL tests compute the actual TEXT hash.
      sourceSha256: "0".repeat(64),
      sourceFormat: source.sourceFormat,
      sourceFormatVersion: version,
      source: source.source,
    },
  };
  const delivery: SqlSemanticSourceDeliveryV2 = {
    version: 2,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    ritualId: request.ritualId,
    permission,
    source,
  };
  return { request, permission, source, selected, delivery };
}

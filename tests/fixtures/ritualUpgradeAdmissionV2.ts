import historic from "../../src/doc/fixtures/ritualUpgradeOperationV1.json";
import {
  parseSqlSemanticSourceDeliveryV2,
  type SqlSemanticSourceV2,
} from "../../src/doc/sqlSemanticSourceV2Contract";
import { semanticSourceFixture } from "./sqlSemanticSourceV2";

/** Synthetic server envelope passed through the production client parser. */
export function upgradeAdmissionDelivery(
  sourceOverrides: Partial<SqlSemanticSourceV2> = {},
) {
  const f = semanticSourceFixture("2");
  if (f.permission.kind !== "granted") throw Error("Expected synthetic grant");
  const ownerId = historic.confirmed.ownerId,
    ritualId = historic.confirmed.ritualId;
  const source: SqlSemanticSourceV2 = {
    title: "Synthetic fresh SQL source",
    revisionId: historic.confirmed.outcome.revisionId,
    parentVersion: historic.confirmed.outcome.version,
    sourceFormat: "magickli-semantic-json",
    sourceFormatVersion: "2",
    source: historic.confirmed.request.source,
    ...sourceOverrides,
  };
  const request = { ...f.request, expectedActorId: ownerId, ritualId };
  const permission = {
    ...f.permission,
    ownerId,
    ritualId,
    grant: { ...f.permission.grant, ownerId, ritualId },
    editor: {
      currentRevisionId: source.revisionId,
      parentVersion: source.parentVersion,
    },
  };
  const accepted = parseSqlSemanticSourceDeliveryV2(
    request,
    {
      version: 2,
      requestId: request.requestId,
      ownerId,
      ritualId,
      permission,
      source,
    },
    { status: 200, sameOrigin: true, uncached: true },
  );
  if (!accepted || accepted.permission.kind !== "granted" || !accepted.source)
    throw Error("Invalid synthetic accepted source");
  return {
    ...accepted,
    permission: accepted.permission,
    source: accepted.source,
  };
}

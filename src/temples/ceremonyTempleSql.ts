import "server-only";
import {
  type CeremonyTempleResponse,
  parseCeremonyTempleRequest,
} from "../offline/ceremonyTempleContract";
import { createSqlCeremonyService } from "./ceremonySql";
import type { OfficerSqlDatabase } from "./officerRead";

/** Own current metadata, authorized anew without loading a ritual or its current artifact. */
export function createSqlCeremonyTempleDirectory(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  const service = createSqlCeremonyService(database, getVerifiedActorId);
  return async (input: unknown): Promise<CeremonyTempleResponse | null> => {
    const request = parseCeremonyTempleRequest(input);
    if (!request) return null;
    const result = await service.listOwnTemples(request);
    const scope = {
      version: 1 as const,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
    };
    if (result.ok)
      return Object.freeze({
        ...scope,
        kind: "available",
        temples: result.temples,
      });
    const kind =
      result.code === "NOT_AUTHENTICATED" || result.code === "ACCOUNT_CHANGED"
        ? "authentication-required"
        : "temporarily-unavailable";
    return Object.freeze({ ...scope, kind });
  };
}

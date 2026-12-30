import "server-only";
import {
  type CeremonyDiscoveryResponse,
  ceremonyDiscoveryScope,
  parseCeremonyDiscoveryRequest,
} from "../offline/ceremonyDiscoveryContract";
import { createSqlCeremonyService } from "./ceremonySql";
import type { OfficerSqlDatabase } from "./officerRead";

/** Member metadata adapter; one fresh service transaction, no publication grant. */
export function createSqlCeremonyDiscovery(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  const service = createSqlCeremonyService(database, getVerifiedActorId);
  return async (input: unknown): Promise<CeremonyDiscoveryResponse | null> => {
    const request = parseCeremonyDiscoveryRequest(input);
    if (!request) return null;
    const result = await service.discoverPublished(request);
    const scope = ceremonyDiscoveryScope(request);
    if (result.ok)
      return Object.freeze({
        ...scope,
        kind: "available",
        ceremonies: result.ceremonies,
        nextCursor: result.nextCursor,
      });
    const kind =
      result.code === "NOT_FOUND"
        ? "denied"
        : result.code === "NOT_AUTHENTICATED" ||
            result.code === "ACCOUNT_CHANGED"
          ? "authentication-required"
          : "temporarily-unavailable";
    return Object.freeze({ ...scope, kind });
  };
}

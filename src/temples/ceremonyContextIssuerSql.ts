import "server-only";
import {
  type CeremonyContextResponse,
  ceremonyContextResponseScope,
  parseCeremonyContextRequest,
} from "../offline/ceremonyContextContract";
import { createSqlCeremonyService } from "./ceremonySql";
import type { OfficerSqlDatabase } from "./officerRead";

/** The shared kernel owns the single fresh READ COMMITTED transaction; no second grant transaction. */
export function createSqlCeremonyContextIssuer(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  const service = createSqlCeremonyService(database, getVerifiedActorId);
  return async (input: unknown): Promise<CeremonyContextResponse | null> => {
    const request = parseCeremonyContextRequest(input);
    if (!request) return null;
    const result = await service.issueContext(request);
    if (result.ok) return result.response;
    const kind =
      result.code === "NOT_FOUND"
        ? "denied"
        : result.code === "NOT_AUTHENTICATED" ||
            result.code === "ACCOUNT_CHANGED"
          ? "authentication-required"
          : "temporarily-unavailable";
    return Object.freeze({ ...ceremonyContextResponseScope(request), kind });
  };
}

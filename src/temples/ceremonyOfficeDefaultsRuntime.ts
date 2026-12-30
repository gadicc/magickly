import "server-only";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { createCeremonyOfficeDefaultsHttpHandler } from "./ceremonyOfficeDefaultsHttp";
import { createSqlRitualOfficeMappingService } from "./ritualOfficeMappingSql";

const service = createSqlRitualOfficeMappingService(db, getCurrentSqlUserId);
/** Dedicated read composition; independent from mutation outcomes and reader/profile activation. */
export const ceremonyOfficeDefaultsHttp =
  createCeremonyOfficeDefaultsHttpHandler(
    (request) => service.resolveOfficeDefaults(request),
    getCurrentSqlUserId,
  );

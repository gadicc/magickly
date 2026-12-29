import "server-only";
import { asc, eq } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import {
  templeOfficerAppointments,
  templeOfficerTerms,
} from "../db/schema/templeOfficers";

/** Plain fact reads only. Caller first authorizes the temple and locks its counter;
 * clocks, consistency checks and current/historic holder policy stay with callers. */
export async function selectTempleOfficerHistoryRows(
  tx: Pick<PgDatabase<PgQueryResultHKT>, "select">,
  templeId: string,
) {
  const termRows = await tx
    .select()
    .from(templeOfficerTerms)
    .where(eq(templeOfficerTerms.templeId, templeId))
    .orderBy(asc(templeOfficerTerms.id));
  const appointmentRows = await tx
    .select()
    .from(templeOfficerAppointments)
    .where(eq(templeOfficerAppointments.templeId, templeId))
    .orderBy(asc(templeOfficerAppointments.id));
  return { termRows, appointmentRows };
}

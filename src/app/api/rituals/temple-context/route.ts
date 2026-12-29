import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { createTempleContextHttpHandler } from "@/offline/templeContextHttp";
import {
  templeRitualContextIdentity,
  templeRitualWithdrawalIdentity,
} from "@/secrets";
import { createSqlTempleContextIssuer } from "@/temples/templeContextIssuerSql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** No key operation runs at module evaluation or prerender time. */
export async function POST(request: Request) {
  return createTempleContextHttpHandler(
    createSqlTempleContextIssuer(db, getCurrentSqlUserId, {
      context: templeRitualContextIdentity,
      withdrawal: templeRitualWithdrawalIdentity,
    }),
  )(request);
}

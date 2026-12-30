import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { createCeremonyContextHttpHandler } from "@/offline/ceremonyContextHttp";
import { createSqlCeremonyContextIssuer } from "@/temples/ceremonyContextIssuerSql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A ceremony context grants neither ritual content nor historical-artifact access. */
export async function POST(request: Request) {
  return createCeremonyContextHttpHandler(
    createSqlCeremonyContextIssuer(db, getCurrentSqlUserId),
  )(request);
}

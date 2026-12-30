import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { createCeremonyTempleHttpHandler } from "@/offline/ceremonyTempleHttp";
import { createSqlCeremonyTempleDirectory } from "@/temples/ceremonyTempleSql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Own-account names only. Ritual policy and context authority are checked separately. */
export async function POST(request: Request) {
  return createCeremonyTempleHttpHandler(
    createSqlCeremonyTempleDirectory(db, getCurrentSqlUserId),
  )(request);
}

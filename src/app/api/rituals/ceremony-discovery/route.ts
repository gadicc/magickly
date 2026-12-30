import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { createCeremonyDiscoveryHttpHandler } from "@/offline/ceremonyDiscoveryHttp";
import { createSqlCeremonyDiscovery } from "@/temples/ceremonyDiscoverySql";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Published metadata only, paired with the reader chooser and member-label admin disclosure. */
export async function POST(request: Request) {
  return createCeremonyDiscoveryHttpHandler(
    createSqlCeremonyDiscovery(db, getCurrentSqlUserId),
  )(request);
}

import "server-only";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { createCeremonyEditorHttpHandlers } from "./ceremonyEditorHttp";
import { createSqlCeremonyService } from "./ceremonySql";

/** Protected editor-only composition; independent from reader format/profile activation. */
export const ceremonyEditorHttp = createCeremonyEditorHttpHandlers(
  createSqlCeremonyService(db, getCurrentSqlUserId),
  getCurrentSqlUserId,
);

import "server-only";
import { ipAddress } from "@vercel/functions";
import { renderPhrase } from "@/app/enochian/pronunciation/voice/phrase";
import { sqlAuthOptions } from "@/auth/runtime";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { clientSubject } from "@/limits/client";
import { READING_CLIENT } from "@/limits/policies";
import type { SpeakDependencies } from "./respond.ts";

/**
 * The speaker route's real dependencies (plan 116, §3): the transactional
 * database and the session as the reading has them, the signed-out
 * client's bucket keyed as the reading's (they share `READING_CLIENT`),
 * and the voice through the gateway.
 */
export const speakDependencies: SpeakDependencies = {
  db,
  userId: getCurrentSqlUserId,
  clientSubject: (request, day) =>
    clientSubject(
      sqlAuthOptions.secret,
      READING_CLIENT,
      ipAddress(request),
      day,
    ),
  render: renderPhrase,
};

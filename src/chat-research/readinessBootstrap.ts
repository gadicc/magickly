/** Login-only assembly over ordinary site auth; no new private DB credential is loaded. */
import "server-only";
import { createResearchReadinessPageReader } from "./readinessSession";

export const readResearchReadinessPageSession =
  createResearchReadinessPageReader({
    async reserve(request, now, check) {
      const [{ db }, counters, policies, { requestClientSubject }] =
        await Promise.all([
          import("../db/neon"),
          import("../limits/counters"),
          import("../limits/policies"),
          import("../limits/request"),
        ]);
      check();
      const result = await counters.reserveTogether(
        db,
        [
          counters.clientBucket(
            policies.RESEARCH_READINESS_CLIENT,
            requestClientSubject(
              request,
              policies.RESEARCH_READINESS_CLIENT,
              now,
            ),
          ),
          counters.poolBucket(policies.RESEARCH_READINESS_POOL),
        ],
        1,
        now,
      );
      return result.ok;
    },
    async readSession(headers, check) {
      const [{ sqlAuth }, { getFreshSqlSession }] = await Promise.all([
        import("../auth/runtime"),
        import("../auth/sqlAuth"),
      ]);
      check();
      return getFreshSqlSession(sqlAuth, headers);
    },
  });

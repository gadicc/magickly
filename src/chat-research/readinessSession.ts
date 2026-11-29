/** Fresh normal-site login only; no corpus, source, ledger or model imports. */
import "server-only";
import { createHash } from "node:crypto";
import { isUuidV7 } from "../lib/ids";
import { withinResearchDeadline } from "./boundedWork";
import {
  prepareResearchReadinessDeployment,
  type ResearchReadinessDeployment,
} from "./readinessDeployment";

interface Session {
  user: { id: string };
  session: { id: string; userId: string; expiresAt: Date };
}
/** Production supplies the existing quota and uncached, non-refreshing SQL session readers. */
export interface ResearchReadinessReaders {
  reserve(request: Request, now: Date, check: () => void): Promise<boolean>;
  readSession(headers: Headers, check: () => void): Promise<Session | null>;
}

/** Request-scoped hint only. A browser result never creates permission to activate an answer trial. */
export function createResearchReadinessPageReader(
  readers: ResearchReadinessReaders,
) {
  const reserve = readers.reserve,
    readSession = readers.readSession;
  return async (
    input: ResearchReadinessDeployment,
    headers: Headers,
    signal: AbortSignal,
  ) => {
    const started = performance.now(),
      wall = Date.now();
    try {
      const deployment = prepareResearchReadinessDeployment(input),
        owned = new Headers(headers),
        origin = new URL(deployment.origin);
      const end = Math.min(
        started + 8000,
        started + deployment.expiresAtMs - wall,
      );
      let lastWall = wall;
      const active = () => {
        signal.throwIfAborted();
        const now = Date.now();
        if (
          now < lastWall ||
          now < deployment.beginsAtMs ||
          now >= deployment.expiresAtMs ||
          performance.now() >= end
        )
          throw Error();
        lastWall = now;
      };
      active();
      const cookie = owned.get("cookie");
      if (
        !cookie ||
        cookie.length > 16384 ||
        owned.get("host") !== origin.host ||
        owned.has("forwarded") ||
        owned.get("sec-fetch-site") === "cross-site" ||
        (owned.has("origin") && owned.get("origin") !== deployment.origin) ||
        [
          ["x-forwarded-host", origin.host],
          ["x-forwarded-proto", "https"],
          ["x-forwarded-port", origin.port || "443"],
        ].some(([key, value]) => owned.has(key) && owned.get(key) !== value)
      )
        return null;
      return await withinResearchDeadline(
        signal,
        async (bounded) => {
          const check = () => {
            active();
            bounded.throwIfAborted();
          };
          check();
          if (
            !(await reserve(
              new Request(deployment.origin + "/chat/research", {
                headers: owned,
              }),
              new Date(lastWall),
              check,
            ))
          )
            return null;
          check();
          const session = await readSession(new Headers(owned), check);
          active();
          bounded.throwIfAborted();
          if (
            !session ||
            session.user.id !== deployment.operatorId ||
            session.session.userId !== session.user.id ||
            !isUuidV7(session.session.id) ||
            session.session.id !== session.session.id.toLowerCase() ||
            !(session.session.expiresAt instanceof Date)
          )
            return null;
          const expiresAt = Math.min(
            session.session.expiresAt.getTime(),
            deployment.expiresAtMs,
          );
          if (!Number.isSafeInteger(expiresAt) || expiresAt <= lastWall)
            return null;
          const identity = createHash("sha256")
            .update(
              JSON.stringify([
                session.user.id,
                session.session.id,
                deployment.scopeSha256,
                expiresAt,
              ]),
            )
            .digest("hex");
          active();
          bounded.throwIfAborted();
          if (expiresAt <= lastWall) return null;
          return Object.freeze({ identity, expiresAt });
        },
        end,
      );
    } catch {
      return null;
    }
  };
}

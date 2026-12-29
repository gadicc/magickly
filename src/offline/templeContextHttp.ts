import "server-only";
import { parseUniqueRitualJson } from "../doc/ritualJson";
import { privateRitualJson, readPrivateRitualJson } from "./privateRitualJson";
import {
  parseTempleContextRequest,
  type TempleContextResponse,
} from "./templeContextContract";

/** Bounded read-only POST boundary; each issuer call freshly authenticates and authorizes its exact scope. */
export function createTempleContextHttpHandler(
  issue: (input: unknown) => Promise<TempleContextResponse | null>,
) {
  return async (request: Request): Promise<Response> => {
    if (
      request.method !== "POST" ||
      request.headers
        .get("content-type")
        ?.split(";", 1)[0]
        .trim()
        .toLowerCase() !== "application/json"
    )
      return privateRitualJson({ error: "INVALID_REQUEST" }, 400);
    let input: unknown;
    try {
      input = await readPrivateRitualJson(request, parseUniqueRitualJson);
    } catch {
      return privateRitualJson({ error: "INVALID_REQUEST" }, 400);
    }
    const parsed = parseTempleContextRequest(input);
    if (!parsed) return privateRitualJson({ error: "INVALID_REQUEST" }, 400);
    try {
      const reply = await issue(parsed);
      return reply
        ? privateRitualJson(reply)
        : privateRitualJson({ error: "UNAVAILABLE" }, 503);
    } catch {
      return privateRitualJson({ error: "UNAVAILABLE" }, 503);
    }
  };
}

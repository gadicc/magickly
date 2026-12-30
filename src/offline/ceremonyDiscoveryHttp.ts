import "server-only";
import { parseUniqueRitualJson } from "../doc/ritualJson";
import {
  CEREMONY_DISCOVERY_RESPONSE_MAX_BYTES,
  parseCeremonyDiscoveryRequest,
  readCeremonyDiscoveryResponse,
} from "./ceremonyDiscoveryContract";
import {
  privateRitualJson,
  privateRitualJsonText,
  readPrivateRitualJson,
} from "./privateRitualJson";

/** Internal factory only: no member route is mounted until label disclosure ships. */
export function createCeremonyDiscoveryHttpHandler(
  discover: (input: unknown) => Promise<unknown>,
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
    let parsed;
    try {
      parsed = parseCeremonyDiscoveryRequest(
        await readPrivateRitualJson(request, parseUniqueRitualJson),
      );
    } catch {
      return privateRitualJson({ error: "INVALID_REQUEST" }, 400);
    }
    if (!parsed) return privateRitualJson({ error: "INVALID_REQUEST" }, 400);
    try {
      const reply = readCeremonyDiscoveryResponse(
        await discover(parsed),
        parsed,
      );
      if (reply) {
        const text = JSON.stringify(reply);
        if (
          new TextEncoder().encode(text).byteLength <=
          CEREMONY_DISCOVERY_RESPONSE_MAX_BYTES
        )
          return privateRitualJsonText(text);
      }
    } catch {
      /* Private provider/driver details never enter transport errors. */
    }
    return privateRitualJson({ error: "UNAVAILABLE" }, 503);
  };
}

import "server-only";
import { parseUniqueRitualJson } from "../doc/ritualJson";
import {
  parseCeremonyTempleRequest,
  readCeremonyTempleResponse,
} from "./ceremonyTempleContract";
import {
  privateRitualJson,
  privateRitualJsonText,
  readPrivateRitualJson,
} from "./privateRitualJson";
import { TEMPLE_CONTEXT_PICKER_MAX_BYTES } from "./templeContextContract";

/** Internal factory only: no member route is mounted until the reader controls and label disclosure ship. */
export function createCeremonyTempleHttpHandler(
  listOwnTemples: (input: unknown) => Promise<unknown>,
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
      parsed = parseCeremonyTempleRequest(
        await readPrivateRitualJson(request, parseUniqueRitualJson),
      );
    } catch {
      return privateRitualJson({ error: "INVALID_REQUEST" }, 400);
    }
    if (!parsed) return privateRitualJson({ error: "INVALID_REQUEST" }, 400);
    try {
      const reply = readCeremonyTempleResponse(
        await listOwnTemples(parsed),
        parsed,
      );
      if (reply) {
        const text = JSON.stringify(reply);
        if (
          new TextEncoder().encode(text).byteLength <=
          TEMPLE_CONTEXT_PICKER_MAX_BYTES
        )
          return privateRitualJsonText(text);
      }
    } catch {
      /* Private provider/driver details never enter transport errors. */
    }
    return privateRitualJson({ error: "UNAVAILABLE" }, 503);
  };
}

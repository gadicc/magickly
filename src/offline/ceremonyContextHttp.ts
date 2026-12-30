import "server-only";
import { parseUniqueRitualJson } from "../doc/ritualJson";
import {
  CEREMONY_CONTEXT_RESPONSE_MAX_BYTES,
  parseCeremonyContextRequest,
  readCeremonyContextEnvelope,
} from "./ceremonyContextContract";
import {
  privateRitualJson,
  privateRitualJsonText,
  readPrivateRitualJson,
} from "./privateRitualJson";

/** Small read-only POST; every issue call freshly authorizes the exact pin in its SQL transaction. */
export function createCeremonyContextHttpHandler(
  issue: (input: unknown) => Promise<unknown>,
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
    const parsed = parseCeremonyContextRequest(input);
    if (!parsed) return privateRitualJson({ error: "INVALID_REQUEST" }, 400);
    try {
      const reply = readCeremonyContextEnvelope(await issue(parsed), parsed);
      if (reply) {
        const text = JSON.stringify(reply);
        if (
          new TextEncoder().encode(text).byteLength <=
          CEREMONY_CONTEXT_RESPONSE_MAX_BYTES
        )
          return privateRitualJsonText(text);
      }
    } catch {
      /* Driver/provider details never enter private transport errors. */
    }
    return privateRitualJson({ error: "UNAVAILABLE" }, 503);
  };
}

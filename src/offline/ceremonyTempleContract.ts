import { isWellFormedRitualText } from "../doc/ritualUnicode";
import { isParticipantSettingsId } from "../temples/participantSettings";
import {
  readRitualWireArrayUpTo,
  readRitualWireRecord,
  ritualWireKeys,
} from "./ritualReadContractV2";
import {
  TEMPLE_CONTEXT_PICKER_MAX_BYTES,
  TEMPLE_CONTEXT_PICKER_MAX_ENTRIES,
} from "./templeContextContract";

/** Own-account directory metadata only; independent of any current ritual artifact. */
export interface CeremonyTempleRequest {
  readonly version: 1;
  readonly requestId: string;
  readonly expectedActorId: string;
}
/** Names are transient display text; neither entries nor this response grant ritual access. */
export type CeremonyTempleResponse = Readonly<{
  version: 1;
  requestId: string;
  ownerId: string;
}> &
  (
    | Readonly<{
        kind: "available";
        temples: readonly Readonly<{ templeId: string; name: string }>[];
      }>
    | Readonly<{ kind: "authentication-required" | "temporarily-unavailable" }>
  );
/** Exact caller correlation, without getters or inferred authentication. */
export function parseCeremonyTempleRequest(
  value: unknown,
): CeremonyTempleRequest | null {
  try {
    const r = readRitualWireRecord(value);
    return ritualWireKeys(r, ["version", "requestId", "expectedActorId"]) &&
      r.version === 1 &&
      isParticipantSettingsId(r.requestId) &&
      isParticipantSettingsId(r.expectedActorId)
      ? Object.freeze({
          version: 1,
          requestId: r.requestId,
          expectedActorId: r.expectedActorId,
        })
      : null;
  } catch {
    return null;
  }
}
/** Same picker limits and Unicode policy as C1, using its underlying pure wire/text primitives. */
export function readCeremonyTempleResponse(
  value: unknown,
  expected: CeremonyTempleRequest,
): CeremonyTempleResponse | null {
  try {
    const request = parseCeremonyTempleRequest(expected),
      r = readRitualWireRecord(value);
    if (
      !request ||
      !r ||
      r.version !== 1 ||
      r.requestId !== request.requestId ||
      r.ownerId !== request.expectedActorId
    )
      return null;
    const scope = {
      version: 1 as const,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
    };
    let reply: CeremonyTempleResponse;
    if (r.kind === "available") {
      if (
        !ritualWireKeys(r, [
          "version",
          "requestId",
          "ownerId",
          "kind",
          "temples",
        ])
      )
        return null;
      const rows = readRitualWireArrayUpTo(
        r.temples,
        TEMPLE_CONTEXT_PICKER_MAX_ENTRIES,
      );
      if (!rows) return null;
      const temples: { templeId: string; name: string }[] = [],
        seen = new Set<string>();
      for (const value of rows) {
        const row = readRitualWireRecord(value);
        if (
          !ritualWireKeys(row, ["templeId", "name"]) ||
          !isParticipantSettingsId(row.templeId) ||
          seen.has(row.templeId) ||
          typeof row.name !== "string" ||
          !isWellFormedRitualText(row.name)
        )
          return null;
        seen.add(row.templeId);
        temples.push(Object.freeze({ templeId: row.templeId, name: row.name }));
      }
      reply = { ...scope, kind: "available", temples: Object.freeze(temples) };
    } else {
      if (
        !ritualWireKeys(r, ["version", "requestId", "ownerId", "kind"]) ||
        (r.kind !== "authentication-required" &&
          r.kind !== "temporarily-unavailable")
      )
        return null;
      reply = { ...scope, kind: r.kind };
    }
    return new TextEncoder().encode(JSON.stringify(reply)).byteLength <=
      TEMPLE_CONTEXT_PICKER_MAX_BYTES
      ? Object.freeze(reply)
      : null;
  } catch {
    return null;
  }
}

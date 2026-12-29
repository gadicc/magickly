import { parseUniqueRitualJson } from "../doc/ritualJson";
import type { RitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { isWellFormedRitualText } from "../doc/ritualUnicode";
import { isParticipantSettingsId } from "../temples/participantSettings";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "./lease";
import type { PermissionTransportAcceptance } from "./permissionContract";
import { readRitualWireRecord, ritualWireKeys } from "./ritualReadContractV2";
import {
  parseTempleContextProjection,
  parseTempleContextRequest,
  TEMPLE_CONTEXT_PICKER_MAX_BYTES,
  TEMPLE_CONTEXT_PICKER_MAX_ENTRIES,
  type TempleContextAuthorization,
  type TempleContextProjection,
  type TempleContextRequest,
  type TempleContextResponse,
  templeContextResponseMaxBytes,
} from "./templeContextContract";

const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const instant = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  !Object.is(value, -0);
const utf8 = new TextEncoder();
/** Portable browser/server UTF8 digest; malformed Unicode never acquires a replacement-character identity. */
export async function templeContextSha256(text: string): Promise<string> {
  if (!isWellFormedRitualText(text))
    throw new TypeError("Invalid context text");
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    utf8.encode(text),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
/** Successful transport parsing still needs the caller's current account/epoch/artifact memory fence. */
export type AcceptedTempleContextResponse =
  | Exclude<TempleContextResponse, { kind: "available" }>
  | (Extract<TempleContextResponse, { kind: "available" }> & {
      readonly projection: TempleContextProjection;
    });
const acceptedReplies = new WeakSet<object>();
function accepted<T extends AcceptedTempleContextResponse>(reply: T): T {
  acceptedReplies.add(reply);
  return reply;
}
/** Only this module's successful transport/request/hash/schema validation can produce a consumable reply. */
export function isAcceptedTempleContextResponse(
  value: unknown,
): value is AcceptedTempleContextResponse {
  return (
    value !== null && typeof value === "object" && acceptedReplies.has(value)
  );
}
/** Hash the exact JSON before structural projection; a malformed reply never revokes content or context. */
export async function parseTempleContextResponse(
  input: TempleContextRequest,
  value: unknown,
  schema: RitualParticipantBindingSchema,
  transport: PermissionTransportAcceptance,
): Promise<AcceptedTempleContextResponse | null> {
  try {
    const request = parseTempleContextRequest(input),
      row = readRitualWireRecord(value);
    if (
      !request ||
      transport.status !== 200 ||
      transport.sameOrigin !== true ||
      transport.uncached !== true ||
      !row
    )
      return null;
    // Also prove this is a locally owned profile before accepting a denial.
    templeContextResponseMaxBytes(schema);
    const baseKeys = [
      "version",
      "requestId",
      "ownerId",
      "templeId",
      "ritualId",
      "locale",
      "contentSha256",
      "kind",
    ];
    if (
      row.version !== 1 ||
      row.requestId !== request.requestId ||
      row.ownerId !== request.expectedActorId ||
      row.ritualId !== request.ritualId ||
      row.locale !== request.locale ||
      row.contentSha256 !== request.expectedContentSha256
    )
      return null;
    const base = {
      version: 1 as const,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      templeId: request.templeId,
      ritualId: request.ritualId,
      locale: "en" as const,
      contentSha256: request.expectedContentSha256,
    };
    if (row.kind === "available") {
      if (
        !ritualWireKeys(row, [...baseKeys, "contextJson", "authorization"]) ||
        !isParticipantSettingsId(row.templeId) ||
        (request.templeId !== null && row.templeId !== request.templeId) ||
        typeof row.contextJson !== "string"
      )
        return null;
      const authorization = readRitualWireRecord(row.authorization);
      if (
        !ritualWireKeys(authorization, [
          "version",
          "leaseId",
          "ownerId",
          "templeId",
          "ritualId",
          "locale",
          "contentSha256",
          "contextIdentity",
          "withdrawalIdentity",
          "contextSha256",
          "checkedAtMs",
          "respondedAtMs",
          "expiresAtMs",
        ]) ||
        authorization.version !== 1 ||
        !isParticipantSettingsId(authorization.leaseId) ||
        authorization.ownerId !== base.ownerId ||
        authorization.templeId !== row.templeId ||
        authorization.ritualId !== base.ritualId ||
        authorization.locale !== base.locale ||
        authorization.contentSha256 !== base.contentSha256 ||
        !hash(authorization.contextIdentity) ||
        !hash(authorization.withdrawalIdentity) ||
        !hash(authorization.contextSha256) ||
        !instant(authorization.checkedAtMs) ||
        !instant(authorization.respondedAtMs) ||
        !instant(authorization.expiresAtMs) ||
        authorization.expiresAtMs - authorization.checkedAtMs !==
          OFFLINE_AUTHORIZATION_WINDOW_MS ||
        authorization.respondedAtMs < authorization.checkedAtMs ||
        authorization.respondedAtMs >= authorization.expiresAtMs
      )
        return null;
      if (
        utf8.encode(row.contextJson).byteLength >
          templeContextResponseMaxBytes(schema) ||
        (await templeContextSha256(row.contextJson)) !==
          authorization.contextSha256
      )
        return null;
      const projection = parseTempleContextProjection(row.contextJson, schema);
      if (!projection) return null;
      return accepted(
        Object.freeze({
          ...base,
          templeId: row.templeId,
          kind: "available",
          contextJson: row.contextJson,
          projection,
          authorization: Object.freeze({
            ...authorization,
          }) as unknown as TempleContextAuthorization,
        }),
      );
    }
    if (row.templeId !== request.templeId) return null;
    if (row.kind === "temple-selection-required") {
      if (
        request.templeId !== null ||
        !ritualWireKeys(row, [...baseKeys, "temples"]) ||
        !Array.isArray(row.temples) ||
        Object.getPrototypeOf(row.temples) !== Array.prototype ||
        row.temples.length > TEMPLE_CONTEXT_PICKER_MAX_ENTRIES ||
        Reflect.ownKeys(row.temples).length !== row.temples.length + 1
      )
        return null;
      const temples: { templeId: string; name: string }[] = [],
        seen = new Set<string>();
      for (let i = 0; i < row.temples.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(
          row.temples,
          String(i),
        );
        if (!descriptor?.enumerable || !("value" in descriptor)) return null;
        const temple = readRitualWireRecord(descriptor.value);
        if (
          !ritualWireKeys(temple, ["templeId", "name"]) ||
          !isParticipantSettingsId(temple.templeId) ||
          seen.has(temple.templeId) ||
          typeof temple.name !== "string" ||
          !isWellFormedRitualText(temple.name)
        )
          return null;
        seen.add(temple.templeId);
        temples.push(
          Object.freeze({ templeId: temple.templeId, name: temple.name }),
        );
      }
      const reply = {
        ...base,
        templeId: null,
        kind: "temple-selection-required" as const,
        temples: Object.freeze(temples),
      };
      return utf8.encode(JSON.stringify(reply)).byteLength <=
        TEMPLE_CONTEXT_PICKER_MAX_BYTES
        ? accepted(Object.freeze(reply))
        : null;
    }
    if (
      !ritualWireKeys(row, baseKeys) ||
      (row.kind !== "authentication-required" &&
        row.kind !== "denied" &&
        row.kind !== "content-changed" &&
        row.kind !== "unavailable")
    )
      return null;
    return accepted(Object.freeze({ ...base, kind: row.kind }));
  } catch {
    return null;
  }
}
/** Bounded fatal UTF8 decoding, with no Response.json allocation before enforcing the actual owned-profile limit. */
export async function readTempleContextResponse(
  response: Response,
  request: TempleContextRequest,
  schema: RitualParticipantBindingSchema,
  transport: PermissionTransportAcceptance,
): Promise<AcceptedTempleContextResponse | null> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    if (
      transport.status !== 200 ||
      response.status !== 200 ||
      !transport.sameOrigin ||
      !transport.uncached ||
      !response.body
    )
      return null;
    const limit = templeContextResponseMaxBytes(schema),
      length = response.headers.get("content-length");
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))
      return null;
    reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0,
      text = "";
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > limit) return null;
      text += decoder.decode(next.value, { stream: true });
    }
    text += decoder.decode();
    return await parseTempleContextResponse(
      request,
      parseUniqueRitualJson(text),
      schema,
      transport,
    );
  } catch {
    return null;
  } finally {
    reader?.releaseLock();
  }
}

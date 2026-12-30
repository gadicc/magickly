import { readFileSync } from "node:fs";
import type {
  CeremonyContextRequest,
  CeremonyContextResponse,
} from "../../src/offline/ceremonyContextContract";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "../../src/offline/lease";
import { ceremonySchema } from "./ceremonySchema";

export const ceremonyContextId = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
/** Independent first-party golden values and a real module-owned schema; no database startup. */
export function ceremonyContextFixture() {
  const source = readFileSync(
    new URL("./ceremonyPayloadV1.txt", import.meta.url),
    "utf8",
  );
  const pin = JSON.parse(source).pin;
  const request: CeremonyContextRequest = {
    version: 1,
    requestId: ceremonyContextId(43),
    expectedActorId: ceremonyContextId(42),
    pin,
    expectedPayloadSha256:
      "c977057e70fb02f2da6a34daad7f367826e739c0382148f9dfd9a3c468a9ef1e",
  };
  const scope = {
    version: 1 as const,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    pin,
    payloadSha256: request.expectedPayloadSha256,
  };
  const available: CeremonyContextResponse = {
    ...scope,
    kind: "available",
    source,
    authorization: {
      version: 1,
      leaseId: ceremonyContextId(44),
      ownerId: request.expectedActorId,
      pin,
      payloadSha256: request.expectedPayloadSha256,
      checkedAtMs: 100,
      expiresAtMs: 100 + OFFLINE_AUTHORIZATION_WINDOW_MS,
      respondedAtMs: 120,
    },
  };
  const withdrawn: CeremonyContextResponse = {
    ...scope,
    kind: "withdrawn",
    tombstoneJson: JSON.stringify({
      version: 1,
      kind: "withdrawn",
      pin,
      payloadSha256: request.expectedPayloadSha256,
    }),
  };
  return {
    source,
    pin,
    request,
    scope,
    available,
    withdrawn,
    binding: { contentSha256: pin.contentSha256, schema: ceremonySchema() },
  };
}

import { createHash } from "node:crypto";
import { createParticipantReadingFixture } from "../../doc/fixtures/ritualParticipantReading";
import { semanticV2ToJrt } from "../../doc/semanticV2";
import { createUuidV7 } from "../../lib/ids";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "../lease";
import type { RitualReadRequest } from "../ritualReadContractV2";

/** Synthetic transport and public template fixtures; no account or temple data. */
export const readTransport = { status: 200, sameOrigin: true, uncached: true };
export const readHash = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
export const readRequest = () => ({
  version: 3 as const,
  requestId: createUuidV7(),
  expectedActorId: createUuidV7(),
  ritualId: createUuidV7(),
});
export const checkRequest = (request = readRequest()) => ({
  ...request,
  version: 4 as const,
});
export const readPermission = (
  request: RitualReadRequest = readRequest(),
  profile: "1" | "2" = "2",
) => ({
  version: 2 as const,
  requestId: request.requestId,
  ownerId: request.expectedActorId,
  ritualId: request.ritualId,
  kind: "granted" as const,
  grant: {
    version: 1 as const,
    leaseId: createUuidV7(),
    ownerId: request.expectedActorId,
    ritualId: request.ritualId,
    checkedAtMs: 100,
    respondedAtMs: 200,
    expiresAtMs: 100 + OFFLINE_AUTHORIZATION_WINDOW_MS,
    sourceEdit: true,
  },
  editor: { currentRevisionId: createUuidV7(), parentVersion: 0 },
  rendered: {
    kind: "available" as const,
    descriptor: {
      descriptorSha256: "a".repeat(64),
      contentSha256: "b".repeat(64),
      outputFormat: "json-rich-text" as const,
      outputFormatVersion: profile,
    },
  },
});
/** Raw participant atom at root expands before the following image. */
export function readProfile2() {
  const profile = JSON.parse(
    JSON.stringify(semanticV2ToJrt(createParticipantReadingFixture())),
  );
  profile.children.splice(profile.children.length - 1, 0, {
    type: "person",
    referenceId: "RawAddress000001",
    role: "stolistes",
    form: "address",
    label: "Stolistes",
    authoredTitle: "Frater",
    sourceLocale: "en",
  });
  return profile;
}
/** Complete immutable metadata only; manifest parsing never fetches the synthetic image. */
export function readManifest2(request = readRequest()) {
  const renderedJson = JSON.stringify(readProfile2());
  const descriptor = {
    descriptorSha256: "a".repeat(64),
    contentSha256: readHash(renderedJson),
    outputFormat: "json-rich-text" as const,
    outputFormatVersion: "2" as const,
  };
  const bundleId = createUuidV7(),
    assetKey = createUuidV7();
  const manifest = {
    version: 2 as const,
    bundleId,
    ritualId: request.ritualId,
    descriptor,
    title: "Synthetic participant reading",
    renderedJson,
    assets: [
      {
        key: assetKey,
        reference: "/synthetic-participant.svg",
        sha256: readHash("<svg/>"),
        mime: "image/svg+xml" as const,
        bytes: 6,
        purpose: "read" as const,
      },
    ],
    occurrences: [
      {
        path: [JSON.parse(renderedJson).children.length - 1],
        src: "/synthetic-participant.svg",
        displayFragment: "",
        assetKey,
      },
    ],
  };
  const manifestJson = JSON.stringify(manifest),
    manifestSha256 = readHash(manifestJson);
  return {
    request,
    manifest,
    manifestJson,
    manifestSha256,
    expected: {
      bundleId,
      ritualId: request.ritualId,
      descriptor,
      manifestSha256,
    },
  };
}

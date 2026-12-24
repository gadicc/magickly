import { createHash } from "node:crypto";
import { vi } from "vitest";
import type { PreparedRitualBundle } from "../src/offline/prepareRitualBundle";
import type { RitualBundleStorageReceiptV1 } from "../src/offline/ritualBundlePublication";
import { createRitualPublicationService } from "../src/offline/ritualPublicationService";
import type { ReservedRitualBundle } from "../src/offline/sqlRitualBundlePublications";
import type { RitualPublicationSelection } from "../src/offline/sqlRitualPublicationSelection";

/** Callback doubles prove orchestration only. Opaque prepared/reservation payloads
 * are not parsing, SQL-policy or provider evidence; the integration tests use the
 * actual selection, preparation, publisher and owned image bytes. */
export function createPublicationServicePorts() {
  type Dependencies = Parameters<typeof createRitualPublicationService>[0];
  const id = (n: number) =>
    `019af009-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
  const ids = {
    operation: id(1),
    actor: id(2),
    ritual: id(3),
    revision: id(4),
    artifact: id(5),
    bundle: id(6),
    claim: id(7),
    assets: [id(8), id(9)],
  };
  const sha = createHash("sha256")
    .update("opaque synthetic service ports")
    .digest("hex");
  const selection: RitualPublicationSelection = {
    ritualId: ids.ritual,
    title: "Synthetic service control",
    contentJson: "{}",
    currentRevisionId: ids.revision,
    currentCompiledArtifactId: ids.artifact,
    version: 3,
    descriptor: {
      descriptorSha256: sha,
      contentSha256: sha,
      outputFormat: "json-rich-text",
      outputFormatVersion: "1",
    },
  };
  const request = {
    version: 1 as const,
    operationId: ids.operation,
    expectedActorId: ids.actor,
    ritualId: ids.ritual,
    expectedRevisionId: ids.revision,
    expectedVersion: 3,
  };
  const assets = ids.assets.map((key, assetIndex) => ({
    operationId: ids.operation,
    bundleId: ids.bundle,
    ritualId: ids.ritual,
    key,
    assetIndex,
    reference: `/synthetic-${assetIndex}.png`,
    sha256: sha,
    mime: "image/png" as const,
    byteSize: 3,
    storageProvider: "r2:synthetic",
    bucket: "synthetic-private",
    objectKey: `synthetic/${ids.bundle}/${key}`,
  }));
  const claim = {
    operationId: ids.operation,
    actorId: ids.actor,
    bundleId: ids.bundle,
    ritualId: ids.ritual,
    manifestSha256: sha,
    claimId: ids.claim,
    claimStartedAtMs: 1,
    claimExpiresAtMs: 10000,
    intentExpiresAtMs: 20000,
    assets,
  };
  const receipt = {
    operationId: ids.operation,
    bundleId: ids.bundle,
    ritualId: ids.ritual,
    manifestSha256: sha,
    descriptorSha256: sha,
    publishedAtMs: 2,
  };
  const publicReceipt = {
    operationId: ids.operation,
    bundleId: ids.bundle,
    ritualId: ids.ritual,
    publishedAtMs: 2,
  };
  const reservation: ReservedRitualBundle = {
    operationId: ids.operation,
    actorId: ids.actor,
    bundleId: ids.bundle,
    ritualId: ids.ritual,
    manifestJson: "{}",
    manifestSha256: sha,
    planJson: "{}",
    planSha256: sha,
    publicationPolicyId: "synthetic-service-v1",
    intentExpiresAtMs: 20000,
    assets,
  };
  const events: string[] = [],
    copies: Uint8Array[] = [];
  const value: PreparedRitualBundle = {
    kind: "prepared",
    manifest: {} as PreparedRitualBundle["manifest"],
    manifestJson: "{}",
    manifestSha256: sha,
    plan: {} as PreparedRitualBundle["plan"],
    copyBytes: vi.fn((key: string) => {
      const index = ids.assets.indexOf(key);
      events.push(`copy:${index}`);
      const bytes = Uint8Array.from([index + 1, 2, 3]);
      copies.push(bytes);
      return bytes;
    }),
    dispose: vi.fn(() => {
      events.push("dispose");
    }),
  };
  const loadSelection = vi.fn<Dependencies["loadSelection"]>(async () => {
    events.push("select");
    return structuredClone(selection);
  });
  const buildPrepared = vi.fn<Dependencies["buildPrepared"]>(async () => {
    events.push("prepare");
    return value;
  });
  const publisher = {
    initiate: vi.fn<Dependencies["publisher"]["initiate"]>(async () => {
      events.push("initiate");
      return { kind: "reserved", replayed: false, reservation };
    }),
    claim: vi.fn<Dependencies["publisher"]["claim"]>(async () => {
      events.push("claim");
      return { kind: "claimed", claim, reservation };
    }),
    publish: vi.fn<Dependencies["publisher"]["publish"]>(async () => {
      events.push("publish");
      return receipt;
    }),
    releaseClaim: vi.fn<Dependencies["publisher"]["releaseClaim"]>(async () => {
      events.push("release");
    }),
  };
  const storage = {
    ensureAsset: vi.fn<Dependencies["storage"]["ensureAsset"]>(
      async ({ assetKey }) => {
        events.push(`storage:${ids.assets.indexOf(assetKey)}`);
        const asset = assets.find((row) => row.key === assetKey)!;
        return {
          profile: "magickli-ritual-bundle-object-receipt-v1",
          operationId: ids.operation,
          bundleId: ids.bundle,
          assetKey,
          claimId: ids.claim,
          storageProvider: asset.storageProvider,
          bucket: asset.bucket,
          objectKey: asset.objectKey,
          sha256: sha,
          mime: "image/png",
          byteSize: 3,
          verifiedAtMs: 2,
        } satisfies RitualBundleStorageReceiptV1;
      },
    ),
  };
  const ports = { loadSelection, buildPrepared, publisher, storage };
  return {
    ids,
    selection,
    request,
    claim,
    receipt,
    publicReceipt,
    reservation,
    assets,
    events,
    copies,
    value,
    ports,
    loadSelection,
    buildPrepared,
    publisher,
    storage,
    publish: createRitualPublicationService(ports),
  };
}

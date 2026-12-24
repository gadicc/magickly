/** Synthetic persisted evidence. This fixture neither publishes nor grants access. */
import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import type {
  ritualBundleAssets,
  ritualBundlePublicationIntents,
  ritualBundles,
} from "../src/db/schema/ritualBundles";
import type { PrivateRitualImageCatalog } from "../src/files/privateRitualImageCatalogTypes";
import { formatRitualFileLocator } from "../src/files/ritualFileLocator";
import { createStaticRitualImageCatalog } from "../src/files/staticRitualImageCatalog";
import { readProfile2 } from "../src/offline/fixtures/ritualReadV2";
import {
  type PreparedRitualBundle,
  prepareRitualBundle,
  prepareRitualBundleV2,
} from "../src/offline/prepareRitualBundle";
import {
  createRitualAssetPlan,
  type RitualAssetPlan,
} from "../src/offline/ritualAssetPlan";
import { createRitualAssetPlanV2 } from "../src/offline/ritualAssetPlanV2";
import type { RitualBundleManifestAnyV } from "../src/offline/ritualBundleManifest";
import {
  bundleTextSha256 as hash,
  type RitualBundleStorageReceiptV1,
  ritualBundleRequestHash,
} from "../src/offline/ritualBundlePublication";
import { createRitualRenderDescriptor } from "../src/offline/ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "../src/offline/ritualRenderDescriptorV2";

export const EVIDENCE_TIME = Date.parse("2026-11-17T12:00:00.000Z");
export const EVIDENCE_POLICY = "synthetic-ritual-evidence-v1";
export const evidenceId = (value: number) =>
  `019af002-0000-7000-8000-${value.toString(16).padStart(12, "0")}`;
const inline = (bytes: Uint8Array | string, mime: string) =>
  `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;

export async function createRitualBundleEvidenceFixture(
  options: {
    version?: 1 | 2;
    artifact?: boolean;
    privateImage?: boolean;
    offset?: number;
    ritualId?: string;
  } = {},
) {
  const offset = options.offset ?? 0,
    id = (n: number) => evidenceId(offset + n);
  const version = options.version ?? 1;
  const parent = {
    id: options.ritualId ?? id(1),
    currentRevisionId: id(2),
    currentCompiledArtifactId: options.artifact === false ? null : id(3),
    version: 2,
  };
  const catalog = await createStaticRitualImageCatalog({
    publicDirectory: path.resolve("public"),
    paths: [],
  });
  let privateCatalog: PrivateRitualImageCatalog | undefined;
  let plan: RitualAssetPlan | undefined;
  let prepared: PreparedRitualBundle<RitualBundleManifestAnyV> | undefined;
  const dispose = () => {
    prepared?.dispose();
    plan?.dispose();
    privateCatalog?.dispose();
    catalog.dispose();
  };
  try {
    const png = await sharp({
      create: { width: 3, height: 2, channels: 4, background: "red" },
    })
      .png()
      .toBuffer();
    let raster = inline(png, "image/png");
    if (options.privateImage) {
      const locator = {
        ritualId: parent.id,
        attachmentId: id(10),
        fileId: id(11),
      };
      raster = formatRitualFileLocator(locator);
      const entry = {
        kind: "available" as const,
        referenceSha256: hash(raster),
        ...locator,
        sourceSha256: createHash("sha256").update(png).digest("hex"),
        sha256: createHash("sha256").update(png).digest("hex"),
        bytes: png.length,
        validationKind: "raster" as const,
        mime: "image/png" as const,
        width: 3,
        frameHeight: 2,
        frames: 1,
        decodedPixels: 6,
      };
      // A trusted captured test port, following the existing asset-plan fixtures.
      // Actual bytes/facts go through the real planner. This is not an auth proof.
      const identity = {
        profile: "magickli-private-ritual-image-catalog-v1" as const,
        validationSha256: catalog.metadata.validationSha256,
        entries: [entry],
      };
      let captured: Uint8Array | null = Uint8Array.from(png);
      privateCatalog = {
        metadata: { ...identity, sha256: hash(JSON.stringify(identity)) },
        copyBytes: (sha) =>
          captured && sha === entry.referenceSha256
            ? Uint8Array.from(captured)
            : null,
        dispose() {
          captured?.fill(0);
          captured = null;
        },
      };
    }
    const svg = inline(
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L1 1"/></svg>',
      "image/svg+xml",
    );
    const images = [
      { type: "img", src: raster + "#first" },
      { type: "img", src: svg },
      { type: "img", src: raster + "#second" },
    ];
    const raw =
      version === 1
        ? {
            children: [
              { type: "text", value: "\uFEFF exact e\u0301 é 🌍\r\n" },
              ...images,
            ],
          }
        : readProfile2();
    if (version === 2)
      raw.children.splice(raw.children.length - 1, 1, ...images);
    const contentJson = JSON.stringify(raw, null, 2),
      contentSha256 = hash(contentJson);
    const planOptions = {
      contentSha256,
      knownAppOrigins: [],
      staticCatalog: catalog,
      privateCatalog,
    };
    plan = await (version === 1
      ? createRitualAssetPlan(contentJson, planOptions)
      : createRitualAssetPlanV2(contentJson, planOptions));
    const common = {
      ritualId: parent.id,
      title: "Synthetic stored evidence",
      contentJson,
      plan,
      identity: {
        bundleId: id(5),
        assetKeys: plan.metadata.assets.map((_, index) => id(6 + index)),
      },
    };
    if (version === 1)
      prepared = await prepareRitualBundle({
        ...common,
        descriptor: createRitualRenderDescriptor(parent, { contentSha256 }),
      });
    else {
      if (parent.currentCompiledArtifactId === null)
        throw Error("Synthetic V2 fixture requires an artifact");
      prepared = await prepareRitualBundleV2({
        ...common,
        descriptor: createRitualRenderDescriptorV2(
          {
            ...parent,
            currentCompiledArtifactId: parent.currentCompiledArtifactId,
          },
          { contentSha256 },
        ),
      });
    }
    return {
      parent,
      prepared,
      actorId: id(4),
      operationId: id(8),
      claimId: id(9),
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** No provider operations: these records exercise the decoder's evidence contract. */
export function ritualBundleEvidenceRecords(
  fixture: Awaited<ReturnType<typeof createRitualBundleEvidenceFixture>>,
  completed = false,
) {
  const { parent, prepared, operationId, actorId, claimId } = fixture;
  const { sha256: planSha256, ...plan } = prepared.plan;
  const intent: typeof ritualBundlePublicationIntents.$inferSelect = {
    operationId,
    actorId,
    bundleId: prepared.manifest.bundleId,
    ritualId: parent.id,
    currentRevisionId: parent.currentRevisionId,
    currentCompiledArtifactId: parent.currentCompiledArtifactId,
    parentVersion: parent.version,
    descriptorSha256: prepared.manifest.descriptor.descriptorSha256,
    contentSha256: prepared.manifest.descriptor.contentSha256,
    publicationPolicyId: EVIDENCE_POLICY,
    manifestJson: prepared.manifestJson,
    manifestSha256: prepared.manifestSha256,
    planJson: JSON.stringify(plan),
    planSha256,
    requestHash: "",
    createdAt: new Date(EVIDENCE_TIME),
    expiresAt: new Date(EVIDENCE_TIME + 86_400_000),
    claimId,
    claimStartedAt: new Date(EVIDENCE_TIME),
    claimExpiresAt: new Date(EVIDENCE_TIME + 120_000),
    completedAt: completed ? new Date(EVIDENCE_TIME + 10) : null,
  };
  intent.requestHash = ritualBundleRequestHash(intent);
  const rows: (typeof ritualBundleAssets.$inferSelect)[] =
    prepared.manifest.assets.map((asset, assetIndex) => ({
      operationId,
      bundleId: intent.bundleId,
      ritualId: parent.id,
      key: asset.key,
      assetIndex,
      reference: asset.reference,
      sha256: asset.sha256,
      mime: asset.mime,
      byteSize: asset.bytes,
      storageProvider: "r2-private",
      bucket: "synthetic-private",
      objectKey: `synthetic/${intent.bundleId}/${asset.key}`,
      receiptJson: null,
      receiptSha256: null,
      verifiedAt: null,
    }));
  if (completed)
    for (const row of rows) {
      const receipt: RitualBundleStorageReceiptV1 = {
        profile: "magickli-ritual-bundle-object-receipt-v1",
        operationId,
        bundleId: intent.bundleId,
        assetKey: row.key,
        claimId,
        storageProvider: row.storageProvider,
        bucket: row.bucket,
        objectKey: row.objectKey,
        sha256: row.sha256,
        byteSize: row.byteSize,
        mime: row.mime,
        verifiedAtMs: EVIDENCE_TIME + 5,
      };
      row.receiptJson = JSON.stringify(receipt);
      row.receiptSha256 = hash(row.receiptJson);
      row.verifiedAt = new Date(EVIDENCE_TIME + 5);
    }
  const marker: typeof ritualBundles.$inferSelect | undefined = completed
    ? {
        bundleId: intent.bundleId,
        operationId,
        ritualId: parent.id,
        currentRevisionId: parent.currentRevisionId,
        publishedAt: new Date(EVIDENCE_TIME + 10),
      }
    : undefined;
  return { intent, rows, marker };
}

export const LEGACY_EVIDENCE_CASES = [
  "pending",
  "completed",
  "historical",
  "archive",
  "private",
] as const;
export async function createLegacyRitualEvidenceCase(
  name: (typeof LEGACY_EVIDENCE_CASES)[number],
) {
  const fixture = await createRitualBundleEvidenceFixture({
    artifact: name !== "archive",
    privateImage: name === "private",
  });
  const records = ritualBundleEvidenceRecords(fixture, name !== "pending");
  if (name === "historical") {
    const plan = JSON.parse(records.intent.planJson);
    plan.profile = "magickli-ritual-asset-plan-v4";
    plan.inventoryProfile = "magickli-jrt-assets-v2";
    delete plan.privateCatalogSha256;
    records.intent.planJson = JSON.stringify(plan);
    records.intent.planSha256 = hash(records.intent.planJson);
    records.intent.requestHash = ritualBundleRequestHash(records.intent);
  }
  return { fixture, records };
}

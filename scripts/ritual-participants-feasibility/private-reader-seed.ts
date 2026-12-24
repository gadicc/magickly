import {
  createParticipantLimitFixture,
  createParticipantReadingFixture,
} from "../../src/doc/fixtures/ritualParticipantReading";
import { semanticV2ToJrt } from "../../src/doc/semanticV2";
import { createUuidV7 } from "../../src/lib/ids";
import type {
  OfflineAccount,
  PendingPermissionCheck,
  PermissionReply,
} from "../../src/offline/lease";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "../../src/offline/lease";
import { OfflineRitualRepository } from "../../src/offline/repository";
import type { RitualRenderDescriptorAnyV } from "../../src/offline/ritualReadContractV2";
import type { RitualBundleAnyV, StoredAsset } from "../../src/offline/storage";
import { RitualOfflineDatabase } from "../../src/offline/storage";

/** Test-only browser fixture entry; production modules never import this file. */
export function openSyntheticReaderRepository() {
  const database = new RitualOfflineDatabase();
  return { database, repository: new OfflineRitualRepository(database) };
}

export const SYNTHETIC_READER_OWNER = "019af085-0000-7000-8000-000000000001";
export const SYNTHETIC_READER_RITUAL = "019af085-0000-7000-8000-000000000002";
export const SYNTHETIC_READER_TITLE = "Synthetic private participant reading";
const image =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="16" viewBox="0 0 24 16"><path id="part" fill="#048" d="M0 0h24v16H0z"/></svg>';
/** Synthetic DTO bytes only; works in native browsers and the injected Node fixture. */
export async function syntheticReaderHash(value: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}
/** Public repository fixture input, never an app runtime or authorization shortcut. */
export interface SyntheticReaderDelivery {
  bundle: RitualBundleAnyV;
  assets: StoredAsset[];
}

/** Synthetic wire bytes for real transport tests, unlike the storage-only seed identity. */
export interface SyntheticWireReaderDelivery extends SyntheticReaderDelivery {
  manifestJson: string;
  descriptor: RitualRenderDescriptorAnyV;
}
/** Build unresolved output with a root person before the image's original raw path. */
export async function createSyntheticReaderDelivery(
  account: OfflineAccount,
  version: 1 | 2 = 2,
  ritualId = SYNTHETIC_READER_RITUAL,
  imageCount: 1 | 2 = 1,
  includeHall = false,
  imageBytes?: number,
  title = SYNTHETIC_READER_TITLE,
): Promise<SyntheticReaderDelivery> {
  const baseBytes = new TextEncoder().encode(image).byteLength;
  if (
    imageBytes !== undefined &&
    (!Number.isSafeInteger(imageBytes) ||
      imageBytes < baseBytes + 7 ||
      imageBytes > 1024 * 1024)
  )
    throw Error("Invalid synthetic image size");
  const imageText =
    imageBytes === undefined
      ? image
      : image.replace(
          "</svg>",
          `<!--${".".repeat(imageBytes - baseBytes - 7)}--></svg>`,
        );
  const bundleId = createUuidV7(),
    assetKey = createUuidV7();
  const entry = {
    key: assetKey,
    reference: "/synthetic-participant.svg",
    sha256: await syntheticReaderHash(imageText),
    mime: "image/svg+xml",
    bytes: new TextEncoder().encode(imageText).byteLength,
    purpose: "read" as const,
  };
  // This synthetic fixture contains only element rows; the owned clone is mutable.
  const profile = (
    version === 2
      ? structuredClone(semanticV2ToJrt(createParticipantReadingFixture()))
      : {
          children: [
            {
              type: "note",
              children: [
                { type: "text", value: "Synthetic legacy reader body" },
              ],
            },
            {
              type: "img",
              src: entry.reference,
              alt: "Synthetic illustration",
            },
          ],
        }
  ) as { children: Record<string, unknown>[] };
  if (version === 2)
    profile.children.splice(profile.children.length - 1, 0, {
      type: "person",
      referenceId: "RawAddress000001",
      role: "stolistes",
      form: "address",
      label: "Stolistes",
      authoredTitle: "Frater",
      sourceLocale: "en",
    });
  if (includeHall && version === 2)
    profile.children.splice(profile.children.length - 1, 0, {
      type: "gdHall",
      children: [{ type: "caption", text: "Synthetic native hall" }],
    });
  const occurrences = [
    {
      path: [profile.children.length - 1],
      src: entry.reference,
      displayFragment: "#part",
      assetKey,
    },
  ];
  // The captured source includes exactly the fragment recorded by its occurrence.
  (profile.children.at(-1) as { src: string }).src += "#part";
  occurrences[0].src += "#part";
  const entries = [entry];
  if (imageCount === 2) {
    const second = {
      ...entry,
      key: createUuidV7(),
      reference: "/synthetic-participant-2.svg",
    };
    entries.push(second);
    occurrences.push({
      path: [profile.children.length],
      src: second.reference + "#part",
      displayFragment: "#part",
      assetKey: second.key,
    });
    profile.children.push({
      type: "img",
      src: second.reference + "#part",
      alt: "Second synthetic illustration",
    });
  }
  const finalJson = JSON.stringify(profile),
    finalSha256 = await syntheticReaderHash(finalJson);
  const common = {
    ownerId: account.ownerId,
    ritualId,
    bundleId,
    manifestSha256: await syntheticReaderHash(
      JSON.stringify({
        version,
        bundleId,
        ritualId,
        renderedSha256: finalSha256,
        assets: entries,
        occurrences,
      }),
    ),
    title,
    renderedJson: finalJson,
    renderedSha256: finalSha256,
    assets: entries,
    occurrences,
  };
  const bundle: RitualBundleAnyV =
    version === 2
      ? { ...common, version: 2, rendererFormat: "jrt-v2" }
      : { ...common, version: 1, rendererFormat: "jrt-v1" };
  return {
    bundle,
    assets: entries.map((entry) => ({
      ...entry,
      ownerId: account.ownerId,
      ritualId,
      bundleId,
      blob: new Blob([imageText], { type: entry.mime }),
    })),
  };
}
/** Build and hash a genuine wire manifest before the synthetic copy is installed. */
export async function createSyntheticWireReaderDelivery(
  account: OfflineAccount,
  version: 1 | 2 = 1,
  imageBytes?: number,
): Promise<SyntheticWireReaderDelivery> {
  const delivery = await createSyntheticReaderDelivery(
    account,
    version,
    SYNTHETIC_READER_RITUAL,
    1,
    false,
    imageBytes,
  );
  const { bundle } = delivery;
  const common = {
    descriptorSha256: await syntheticReaderHash(
      JSON.stringify([
        "synthetic-wire-reader",
        version,
        bundle.bundleId,
        bundle.renderedSha256,
      ]),
    ),
    contentSha256: bundle.renderedSha256,
    outputFormat: "json-rich-text" as const,
  };
  const descriptor: RitualRenderDescriptorAnyV =
    version === 2
      ? { ...common, outputFormatVersion: "2" }
      : { ...common, outputFormatVersion: "1" };
  const manifestJson = JSON.stringify({
    version,
    bundleId: bundle.bundleId,
    ritualId: bundle.ritualId,
    descriptor,
    title: bundle.title,
    renderedJson: bundle.renderedJson,
    assets: bundle.assets,
    occurrences: bundle.occurrences,
  });
  bundle.manifestSha256 = await syntheticReaderHash(manifestJson);
  return { ...delivery, manifestJson, descriptor };
}

/** A schema-shaped synthetic server grant, bound to a real pending check. */
export function syntheticReaderGrant(
  pending: PendingPermissionCheck,
): Extract<PermissionReply, { kind: "granted" }> {
  return {
    requestId: pending.requestId,
    ownerId: pending.ownerId,
    ritualId: pending.ritualId,
    kind: "granted",
    grant: {
      version: 1,
      leaseId: createUuidV7(),
      ownerId: pending.ownerId,
      ritualId: pending.ritualId,
      checkedAtMs: pending.startedAtMs,
      respondedAtMs: pending.startedAtMs,
      expiresAtMs: pending.startedAtMs + OFFLINE_AUTHORIZATION_WINDOW_MS,
      sourceEdit: false,
    },
  };
}
/** Accept/renew through the actual repository; mutation callers separately signal changed(). */
export async function authorizeSyntheticReader(
  repository: OfflineRitualRepository,
  account: OfflineAccount,
  bundle: RitualBundleAnyV,
) {
  const pending = await repository.beginCheck(account, bundle.ritualId);
  const result = await repository.acceptPermission(
    pending,
    syntheticReaderGrant(pending),
    {
      bundleId: bundle.bundleId,
      manifestSha256: bundle.manifestSha256,
      ...(bundle.version === 2 ? { outputFormatVersion: "2" as const } : {}),
    },
  );
  if (result !== "accepted") throw Error("Synthetic permission not accepted");
  return pending;
}
/** Install through the public API, preserving its hash, metadata and lease checks. */
export async function installSyntheticReader(
  repository: OfflineRitualRepository,
  account: OfflineAccount,
  delivery: SyntheticReaderDelivery,
) {
  const pending = await authorizeSyntheticReader(
    repository,
    account,
    delivery.bundle,
  );
  if (
    !(await repository.installBundle(pending, delivery.bundle, delivery.assets))
  )
    throw Error("Synthetic bundle not installed");
}

/** Distinct cached hall copies, including an independently viewable prose-limit fixture. */
export async function createSyntheticHallDelivery(
  account: OfflineAccount,
  version: 1 | 2,
  ritualId: string,
  labels: { title: string; caption: string; context: string },
  captions = [labels.caption],
  options: { limit?: boolean; probeUrls?: boolean } = {},
) {
  const delivery = await createSyntheticReaderDelivery(
    account,
    version,
    ritualId,
    1,
    false,
    undefined,
    labels.title,
  );
  const raw = options.limit
    ? structuredClone(semanticV2ToJrt(createParticipantLimitFixture()))
    : JSON.parse(delivery.bundle.renderedJson);
  if (options.limit) {
    delivery.bundle.assets = [];
    delivery.bundle.occurrences = [];
    delivery.assets = [];
  }
  raw.children.push({ type: "title", text: labels.context });
  for (const [index, caption] of captions.entries()) {
    const children: Record<string, unknown>[] = [
      { type: "caption", text: caption },
    ];
    if (options.probeUrls) {
      // Inventory rejects gdHall href/src before installation. A nested image
      // must be captured even though the hall renderer never draws it.
      const entry = {
        ...delivery.bundle.assets[0],
        key: createUuidV7(),
        reference: `/synthetic-hall-probe-nested-${index}`,
        purpose: "read" as const,
      };
      delivery.bundle.assets.push(entry);
      delivery.assets.push({ ...delivery.assets[0], ...entry });
      delivery.bundle.occurrences.push({
        path: [raw.children.length, 1],
        src: entry.reference,
        displayFragment: "",
        assetKey: entry.key,
      });
      children.push({ type: "img", src: entry.reference });
    }
    raw.children.push({
      type: "gdHall",
      ...(options.probeUrls
        ? {
            fill: "url(/synthetic-hall-probe-fill)",
            style: { backgroundImage: "url(/synthetic-hall-probe-style)" },
          }
        : {}),
      children,
    });
  }
  delivery.bundle.renderedJson = JSON.stringify(raw);
  delivery.bundle.renderedSha256 = await syntheticReaderHash(
    delivery.bundle.renderedJson,
  );
  delivery.bundle.manifestSha256 = await syntheticReaderHash(
    JSON.stringify(delivery.bundle),
  );
  return delivery;
}

/** Native-only reserved metadata; the real server still negotiates profile1. */
export async function seedSyntheticHallCatalog() {
  const { database, repository } = openSyntheticReaderRepository();
  try {
    const account = await repository.activateAccount(SYNTHETIC_READER_OWNER);
    const rows = [
      {
        id: "019af085-0000-7000-8000-000000000021",
        version: 1 as const,
        title: "Synthetic legacy catalog entry",
        caption: "Legacy catalog hall",
        context: "Legacy opening",
      },
      {
        id: "019af085-0000-7000-8000-000000000022",
        version: 2 as const,
        title: "Synthetic participant catalog entry",
        caption: "Participant catalog hall",
        context: "Participant opening",
      },
      {
        id: "019af085-0000-7000-8000-000000000023",
        version: 2 as const,
        title: "Synthetic limited catalog entry",
        caption: "Limited catalog hall",
        context: "Limited opening",
      },
    ];
    for (const row of rows) {
      const captions =
        row.version === 2 && row.id.endsWith("22")
          ? [row.caption, "Second participant catalog hall"]
          : [row.caption];
      const delivery = await createSyntheticHallDelivery(
        account,
        row.version,
        row.id,
        row,
        captions,
        { limit: row.id.endsWith("23"), probeUrls: row.id.endsWith("22") },
      );
      await installSyntheticReader(repository, account, delivery);
    }
    changedSyntheticReader();
    return rows.map((row) => ({
      ...row,
      hallCount: row.id.endsWith("22") ? 2 : 1,
      templeSlug: "synthetic-catalog",
      templeName: "Synthetic catalog temple",
    }));
  } finally {
    database.close();
  }
}

/** Test peer notification; distinct same-document channels reach the app listener. */
function changedSyntheticReader(epoch?: string) {
  const channel = new BroadcastChannel("magickli-ritual-offline-v1");
  channel.postMessage({
    version: 1,
    sender: createUuidV7(),
    id: createUuidV7(),
    kind: epoch ? "closing" : "changed",
    ...(epoch ? { epoch } : {}),
  });
  channel.close();
}
/** Seed before app scripts; no repository/runtime handle is exported to the app. */
export async function seedSyntheticPrivateReader(
  version: 1 | 2 = 2,
  imageCount: 1 | 2 = 1,
) {
  const { database, repository } = openSyntheticReaderRepository();
  try {
    const account = await repository.activateAccount(SYNTHETIC_READER_OWNER);
    const delivery = await createSyntheticReaderDelivery(
      account,
      version,
      SYNTHETIC_READER_RITUAL,
      imageCount,
      true,
      version === 1 ? 64 * 1024 : 256 * 1024,
    );
    await installSyntheticReader(repository, account, delivery);
    return {
      ownerId: account.ownerId,
      ritualId: delivery.bundle.ritualId,
      title: delivery.bundle.title,
      bundleId: delivery.bundle.bundleId,
      manifestSha256: delivery.bundle.manifestSha256,
      assetBytes: delivery.bundle.assets[0].bytes,
    };
  } finally {
    database.close();
  }
}
/** Renew the exact current copy, letting the actual app coordinator revalidate it. */
export async function renewSyntheticPrivateReader() {
  const { database, repository } = openSyntheticReaderRepository();
  try {
    const account = await repository.activateAccount(SYNTHETIC_READER_OWNER);
    const bundle = await repository.readSupportedBundle(
      account,
      SYNTHETIC_READER_RITUAL,
    );
    if (!bundle) throw Error("Missing synthetic copy");
    await authorizeSyntheticReader(repository, account, bundle);
    changedSyntheticReader();
    return { bundleId: bundle.bundleId, manifestSha256: bundle.manifestSha256 };
  } finally {
    database.close();
  }
}

/** Seed authentic profile-1 transport identity and retain only synthetic response bytes. */
export async function seedSyntheticRepairablePrivateReader() {
  const { database, repository } = openSyntheticReaderRepository();
  try {
    const account = await repository.activateAccount(SYNTHETIC_READER_OWNER);
    const wire = await createSyntheticWireReaderDelivery(account, 1, 64 * 1024);
    await installSyntheticReader(repository, account, wire);
    return {
      ownerId: account.ownerId,
      ritualId: wire.bundle.ritualId,
      title: wire.bundle.title,
      bundleId: wire.bundle.bundleId,
      manifestSha256: wire.bundle.manifestSha256,
      assetBytes: wire.assets[0].bytes,
      manifestJson: wire.manifestJson,
      descriptor: wire.descriptor,
      assets: await Promise.all(
        wire.assets.map(async ({ blob, ...row }) => ({
          ...row,
          body: await blob.text(),
        })),
      ),
    };
  } finally {
    database.close();
  }
}
/** Install a new artifact, using the same public repository path as initial seeding. */
export async function replaceSyntheticPrivateReader() {
  const result = await seedSyntheticPrivateReader();
  changedSyntheticReader();
  return result;
}
/** Fault only synthetic bytes while preserving metadata, to exercise read integrity. */
export async function corruptSyntheticPrivateReaderAsset(index = 0) {
  const { database, repository } = openSyntheticReaderRepository();
  try {
    const account = await repository.activateAccount(SYNTHETIC_READER_OWNER);
    const bundle = await repository.readSupportedBundle(
      account,
      SYNTHETIC_READER_RITUAL,
    );
    const asset = bundle?.assets[index];
    if (!bundle || !asset) throw Error("Missing synthetic asset");
    const key: [string, string, string, string] = [
      account.ownerId,
      bundle.ritualId,
      bundle.bundleId,
      asset.key,
    ];
    const row = await database.assets.get(key);
    if (!row) throw Error("Missing synthetic asset row");
    await database.assets.put({
      ...row,
      blob: new Blob(["X".repeat(asset.bytes)], { type: asset.mime }),
    });
    changedSyntheticReader();
  } finally {
    database.close();
  }
}
/** Real durable signout plus peer fencing, without accessing the app singleton. */
export async function signOutSyntheticPrivateReader() {
  const { database, repository } = openSyntheticReaderRepository();
  try {
    const account = await repository.activateAccount(SYNTHETIC_READER_OWNER);
    changedSyntheticReader(account.epoch);
    await repository.signOut(account);
    changedSyntheticReader();
  } finally {
    database.close();
  }
}
/** Small fingerprints/counts for privacy assertions; no raw profile is retained. */
export async function inspectSyntheticPrivateReader() {
  const { database } = openSyntheticReaderRepository();
  try {
    const bundles = await database.bundles.toArray();
    return {
      bundleIdentities: bundles.map(
        ({ ownerId, ritualId, version, bundleId, manifestSha256 }) => ({
          ownerId,
          ritualId,
          version,
          bundleId,
          manifestSha256,
        }),
      ),
      bundleDigests: await Promise.all(
        bundles.map((bundle) => syntheticReaderHash(JSON.stringify(bundle))),
      ),
      drafts: await database.drafts.count(),
      outbox: await database.outbox.count(),
      devices: (await database.device.toArray()).map((row) => row.key),
      assetCount: await database.assets.count(),
    };
  } finally {
    database.close();
  }
}
/** Valid raw bytes exceed the fixed limit only after actual-origin URL substitution. */
export async function seedNearLimitSyntheticPrivateReader() {
  const probe = URL.createObjectURL(new Blob(["synthetic probe"]));
  const urlLength = probe.length;
  URL.revokeObjectURL(probe);
  const { database, repository } = openSyntheticReaderRepository();
  try {
    const account = await repository.activateAccount(SYNTHETIC_READER_OWNER);
    const delivery = await createSyntheticReaderDelivery(account);
    const raw = JSON.parse(delivery.bundle.renderedJson);
    raw.children.push({ type: "text", value: "" });
    const growth = urlLength - delivery.bundle.assets[0].reference.length;
    if (growth <= 1) throw Error("Synthetic URL does not exercise expansion");
    const targetBytes = 4 * 1024 * 1024 - growth + 1;
    const emptyBytes = new TextEncoder().encode(JSON.stringify(raw)).byteLength;
    raw.children.at(-1).value = "X".repeat(targetBytes - emptyBytes);
    delivery.bundle.renderedJson = JSON.stringify(raw);
    delivery.bundle.renderedSha256 = await syntheticReaderHash(
      delivery.bundle.renderedJson,
    );
    delivery.bundle.manifestSha256 = await syntheticReaderHash(
      JSON.stringify(delivery.bundle),
    );
    await installSyntheticReader(repository, account, delivery);
    return {
      rawBytes: new TextEncoder().encode(delivery.bundle.renderedJson)
        .byteLength,
      growth,
      urlLength,
      substitutedBytes: targetBytes + growth,
      ritualId: delivery.bundle.ritualId,
    };
  } finally {
    database.close();
  }
}

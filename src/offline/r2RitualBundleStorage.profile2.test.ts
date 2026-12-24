import { Readable } from "node:stream";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";
import { createPublicationPlanFixture } from "../../tests/ritualPublicationPlanFixtures";
import { readProfile2 } from "./fixtures/ritualReadV2";
import { createR2RitualBundleStorage } from "./r2RitualBundleStorage";
import {
  parseRitualBundleStorageReceipt,
  type RitualBundlePublicationClaim,
} from "./ritualBundlePublication";
import { createRitualPublicationPlanBuilderV2 } from "./ritualPublicationPlan";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";

vi.mock("server-only", () => ({}));

let f: Awaited<ReturnType<typeof createPublicationPlanFixture>>;
const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected network request");
    }),
  );
});
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
  vi.unstubAllGlobals();
});
beforeAll(async () => {
  f = await createPublicationPlanFixture();
});
afterAll(() => f.dispose());
interface Request {
  method: string;
  hostname: string;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}

it("accepts actual prepared2 PNG/SVG assets with unchanged storage, strict receipts and owned transport bytes", async () => {
  // A common transport claim is constructed here; persistence-before-storage is
  // proved separately by the actual-SQL service2 integration, not this handler.
  const body = readProfile2();
  body.children.splice(
    body.children.length - 1,
    1,
    { type: "img", src: f.alias + "#png" },
    { type: "img", src: "/pics/candidate-hexagram.svg#svg" },
  );
  const contentJson = JSON.stringify(body);
  const selection = {
    ...f.selection(contentJson),
    descriptor: createRitualRenderDescriptorV2(
      {
        id: f.ids.ritual,
        currentRevisionId: f.ids.revision,
        currentCompiledArtifactId: f.ids.artifact,
        version: 4,
      },
      { contentSha256: f.hash(contentJson) },
    ),
  };
  const prepared = await createRitualPublicationPlanBuilderV2({
    publicDirectory: f.publicDirectory,
    environment: {},
    readAuthorizedPrivateFile: async () => {
      throw new Error("Unexpected private acquisition");
    },
    loadLegacySources: async () => {
      throw new Error("Unexpected legacy acquisition");
    },
  })({ selection, operationId: f.ids.operation });
  cleanup.push(() => prepared.dispose());
  const requests: Request[] = [],
    streams: Readable[] = [],
    putBodies: Uint8Array[] = [],
    callerCopies: Uint8Array[] = [];
  const objects = new Map<
    string,
    { bytes: Uint8Array; headers: Record<string, string> }
  >();
  const response = (
    statusCode: number,
    headers: Record<string, string> = {},
    bytes?: Uint8Array,
  ) => {
    const stream = bytes
      ? Readable.from([Buffer.from(bytes)])
      : Readable.from([]);
    streams.push(stream);
    return { response: { statusCode, headers, body: stream } };
  };
  const error = (status = 404, code = "NoSuchKey") =>
    response(
      status,
      { "content-type": "application/xml" },
      Buffer.from(
        `<Error><Code>${code}</Code><Message>synthetic transport</Message></Error>`,
      ),
    );
  const handle = vi.fn(async (request: Request) => {
    requests.push(request);
    const key = request.hostname + request.path;
    if (request.method === "GET") {
      const object = objects.get(key);
      if (!object) return error();
      return response(
        200,
        {
          ...Object.fromEntries(
            Object.entries(object.headers).filter(([name]) =>
              name.startsWith("x-amz-meta-"),
            ),
          ),
          "content-length": String(object.bytes.length),
          "content-type": object.headers["content-type"],
        },
        object.bytes,
      );
    }
    if (request.method === "PUT") {
      if (objects.has(key)) return error(412, "PreconditionFailed");
      if (!(request.body instanceof Uint8Array))
        throw new Error("Expected bounded SDK bytes");
      putBodies.push(request.body);
      objects.set(key, {
        bytes: Uint8Array.from(request.body),
        headers: { ...request.headers },
      });
      return response(200);
    }
    throw new Error("Unexpected transport operation");
  });
  const time = Date.parse("2026-11-21T12:00:00.000Z");
  const api = createR2RitualBundleStorage(
    {
      kind: "r2",
      endpoint:
        "https://00000000000000000000000000000000.r2.cloudflarestorage.com",
      bucket: "synthetic-profile2-private",
      credentials: {
        accessKeyId: "SYNTHETIC",
        secretAccessKey: "synthetic-only",
      },
      bundlePrefix: "ritual-bundles/v1",
      reservedPrefixes: ["ritual-staging", "ritual-canonical"],
    },
    { requestHandler: { handle }, now: () => time },
  );
  cleanup.push(() => api.destroy());
  try {
    expect(prepared.manifest.version).toBe(2);
    expect(prepared.manifest.assets.map((asset) => asset.mime)).toEqual([
      "image/png",
      "image/svg+xml",
    ]);
    const claim: RitualBundlePublicationClaim = {
      operationId: f.ids.operation,
      actorId: f.ids.actor,
      bundleId: prepared.manifest.bundleId,
      ritualId: f.ids.ritual,
      manifestSha256: prepared.manifestSha256,
      claimId: f.ids.nextOperation,
      claimStartedAtMs: time,
      claimExpiresAtMs: time + 10000,
      intentExpiresAtMs: time + 60000,
      assets: prepared.manifest.assets.map((asset, assetIndex) => ({
        operationId: f.ids.operation,
        bundleId: prepared.manifest.bundleId,
        ritualId: f.ids.ritual,
        key: asset.key,
        assetIndex,
        reference: asset.reference,
        sha256: asset.sha256,
        mime: asset.mime,
        byteSize: asset.bytes,
        ...api.locations({
          operationId: f.ids.operation,
          bundleId: prepared.manifest.bundleId,
          ritualId: f.ids.ritual,
          asset,
        }),
      })),
    };
    for (const asset of claim.assets) {
      expect(asset.reference).not.toContain("#");
      const bytes = prepared.copyBytes(asset.key)!;
      callerCopies.push(bytes);
      const original = bytes.slice();
      const receipt = await api.ensureAsset({
        claim,
        assetKey: asset.key,
        bytes,
      });
      expect(bytes).toStrictEqual(original); // Only the adapter's own copy is cleared.
      const receiptJson = JSON.stringify(receipt);
      expect(
        parseRitualBundleStorageReceipt(receiptJson, f.hash(receiptJson), {
          ...asset,
          claimId: claim.claimId,
          claimStartedAtMs: claim.claimStartedAtMs,
          claimExpiresAtMs: claim.claimExpiresAtMs,
        }),
      ).toStrictEqual(receipt);
      expect(receipt).toMatchObject({
        mime: asset.mime,
        sha256: asset.sha256,
        byteSize: asset.byteSize,
        verifiedAtMs: time,
      });
      expect(
        await api.ensureAsset({ claim, assetKey: asset.key }),
      ).toStrictEqual(receipt);
      const retained = prepared.copyBytes(asset.key)!;
      expect(retained).toStrictEqual(original);
      retained.fill(0);
    }
    expect(requests.map((request) => request.method)).toEqual([
      "GET",
      "PUT",
      "GET",
      "GET",
      "GET",
      "PUT",
      "GET",
      "GET",
    ]);
    expect(objects.size).toBe(2);
    for (const request of requests.filter((entry) => entry.method === "PUT")) {
      expect(request.headers["if-none-match"]).toBe("*");
      expect(request.headers["x-amz-meta-magickli-manifest-sha256"]).toBe(
        prepared.manifestSha256,
      );
      expect(request.headers["x-amz-meta-magickli-profile"]).toBe(
        "magickli-ritual-bundle-object-v1",
      );
      const object = objects.get(request.hostname + request.path)!;
      expect(f.hash(object.bytes)).toBe(request.headers["x-amz-meta-sha256"]);
      expect(object.bytes.some((byte) => byte !== 0)).toBe(true);
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(putBodies).toHaveLength(2);
    expect(putBodies.every((bytes) => bytes.every((byte) => byte === 0))).toBe(
      true,
    );
    expect(streams.every((stream) => stream.destroyed)).toBe(true);
    const count = requests.length;
    const altered = structuredClone(claim);
    altered.assets[0].reference += "#not-a-network-reference";
    await expect(
      api.ensureAsset({ claim: altered, assetKey: altered.assets[0].key }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(requests).toHaveLength(count);
    api.destroy();
    await expect(
      api.ensureAsset({ claim, assetKey: claim.assets[0].key }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(requests).toHaveLength(count);
  } finally {
    for (const bytes of callerCopies) bytes.fill(0);
    for (const stream of streams) stream.destroy();
  }
});

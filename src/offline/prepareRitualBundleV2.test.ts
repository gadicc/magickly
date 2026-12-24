import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, expectTypeOf, it, vi } from "vitest";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "../doc/ritualReaderV2";
import {
  createStaticRitualImageCatalog,
  type StaticRitualImageCatalog,
} from "../files/staticRitualImageCatalog";
import { createUuidV7 } from "../lib/ids";
import {
  readPermission,
  readProfile2,
  readRequest,
  readTransport,
} from "./fixtures/ritualReadV2";
import {
  type PreparedRitualBundle,
  type PreparedRitualBundleV2,
  prepareRitualBundle,
  prepareRitualBundleV2,
} from "./prepareRitualBundle";
import { createRitualAssetPlan, type RitualAssetPlan } from "./ritualAssetPlan";
import type { RitualAssetPlanMetadata } from "./ritualAssetPlanTypes";
import { createRitualAssetPlanV2 } from "./ritualAssetPlanV2";
import {
  parseRitualBundleManifest,
  type RitualBundleManifestV1,
  type RitualBundleManifestV2,
} from "./ritualBundleManifest";
import { parseRitualBundleManifestV2 } from "./ritualBundleManifestV2";
import { parseRitualDeliveryResponseV3 } from "./ritualDeliveryV3Contract";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import { createSqlRitualBundlePublisher } from "./sqlRitualBundlePublications";

vi.mock("server-only", () => ({}));
const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L1 1"/></svg>';
const inline = (value: Uint8Array | string, mime: string) =>
  `data:${mime};base64,${Buffer.from(value).toString("base64")}`;
let catalog: StaticRitualImageCatalog;
let plan: RitualAssetPlan;
let input: Parameters<typeof prepareRitualBundleV2>[0];
let png: Buffer;
let imagePath: number;
const plans: RitualAssetPlan[] = [];
const prepared: PreparedRitualBundleV2[] = [];
beforeEach(async () => {
  catalog = await createStaticRitualImageCatalog({
    publicDirectory: path.resolve("public"),
    paths: [],
  });
  png = await sharp({
    create: { width: 3, height: 2, channels: 4, background: "red" },
  })
    .png()
    .toBuffer();
  const raw = readProfile2();
  imagePath = raw.children.length - 1;
  const raster = inline(png, "image/png");
  raw.children[imagePath].src = raster + "#first";
  raw.children.push(
    { type: "img", src: inline(svg, "image/svg+xml") },
    { type: "img", src: raster + "#second" },
    { type: "text", value: "\uFEFF e\u0301 é 🌍\r\n" },
  );
  const contentJson = JSON.stringify(raw, null, 2);
  plan = await createRitualAssetPlanV2(contentJson, {
    contentSha256: hash(contentJson),
    knownAppOrigins: [],
    staticCatalog: catalog,
  });
  plans.push(plan);
  const ritualId = createUuidV7();
  input = {
    ritualId,
    title: "\uFEFF Exact e\u0301 title\r\n",
    contentJson,
    plan,
    descriptor: createRitualRenderDescriptorV2(
      {
        id: ritualId,
        currentRevisionId: createUuidV7(),
        version: 2,
        currentCompiledArtifactId: createUuidV7(),
      },
      { contentSha256: hash(contentJson) },
    ),
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const bundle of prepared.splice(0)) bundle.dispose();
  for (const value of plans.splice(0)) value.dispose();
  catalog.dispose();
});
async function prepare(overrides: Partial<typeof input> = {}) {
  const result = await prepareRitualBundleV2({ ...input, ...overrides });
  prepared.push(result);
  return result;
}
function altered(change: Partial<RitualAssetPlanMetadata> = {}, rehash = true) {
  const metadata = { ...structuredClone(plan.metadata), ...change };
  if (rehash) {
    const { sha256: _sha, ...identity } = metadata;
    metadata.sha256 = hash(JSON.stringify(identity));
  }
  return {
    metadata,
    copyBytes: vi.fn((index: number) => plan.copyBytes(index)),
    dispose() {},
  };
}

it("prepares real profile2 bytes, original image paths and deduplicated PNG/SVG captures", async () => {
  const result = await prepare(),
    request = { ...readRequest(), ritualId: input.ritualId };
  expectTypeOf(result).toEqualTypeOf<PreparedRitualBundleV2>();
  expectTypeOf(result.manifest).toEqualTypeOf<RitualBundleManifestV2>();
  expectTypeOf<
    Awaited<ReturnType<typeof prepareRitualBundle>>["manifest"]
  >().toEqualTypeOf<RitualBundleManifestV1>();
  // @ts-expect-error Default old prepared/publisher slots remain manifest1 only.
  const old: PreparedRitualBundle = result;
  void old;
  expect(result.manifest).toMatchObject({
    version: 2,
    title: input.title,
    renderedJson: input.contentJson,
    descriptor: input.descriptor,
  });
  expect(result.manifest.assets).toHaveLength(2);
  expect(result.manifest.occurrences.map((row) => row.path)).toEqual([
    [imagePath],
    [imagePath + 1],
    [imagePath + 2],
  ]);
  expect(result.manifest.occurrences.map((row) => row.assetKey)).toEqual([
    result.manifest.assets[0].key,
    result.manifest.assets[1].key,
    result.manifest.assets[0].key,
  ]);
  for (const asset of result.manifest.assets)
    expect(hash(result.copyBytes(asset.key)!)).toBe(asset.sha256);
  expect(result.manifestSha256).toBe(hash(result.manifestJson));
  expect(result.manifestJson).not.toContain("provenance");
  expect(
    await parseRitualBundleManifestV2(result.manifestJson, {
      manifestSha256: result.manifestSha256,
      bundleId: result.manifest.bundleId,
      ritualId: input.ritualId,
      descriptor: input.descriptor,
    }),
  ).toEqual(result.manifest);
  const permission = readPermission(request);
  permission.rendered.descriptor = input.descriptor;
  const accepted = await parseRitualDeliveryResponseV3(
    request,
    {
      version: 3,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      ritualId: request.ritualId,
      routeAlias: null,
      permission,
      bundle: {
        bundleId: result.manifest.bundleId,
        manifestJson: result.manifestJson,
        manifestSha256: result.manifestSha256,
      },
    },
    readTransport,
  );
  expect(accepted?.bundle?.manifest).toEqual(result.manifest);
  for (const local of [
    {},
    {
      stolistes: createEnglishParticipantSettings({
        title: "Soror",
        preset: "they",
      }),
    },
  ]) {
    const output = materializeRitualReaderV2(
      readRitualReaderV2(result.manifest.renderedJson)!,
      { local },
    );
    const index = output.document.children.findIndex(
      (node) =>
        node &&
        typeof node === "object" &&
        !Array.isArray(node) &&
        node.type === "img",
    );
    expect(index).toBeGreaterThan(imagePath);
    expect(result.manifest.occurrences[0].path).toEqual([imagePath]);
    expect(result.manifest.renderedJson).toBe(input.contentJson);
  }
});
it("keeps reserved identities and canonical descriptor order across retries", async () => {
  const identity = {
    bundleId: createUuidV7(),
    assetKeys: plan.metadata.assets.map(() => createUuidV7()),
  };
  const a = await prepare({ identity });
  const descriptor = {
    outputFormatVersion: input.descriptor.outputFormatVersion,
    outputFormat: input.descriptor.outputFormat,
    contentSha256: input.descriptor.contentSha256,
    descriptorSha256: input.descriptor.descriptorSha256,
  };
  const b = await prepare({ identity, descriptor });
  expect(b.manifestJson).toBe(a.manifestJson);
  expect(b.manifestSha256).toBe(a.manifestSha256);
  expect(b.manifest.assets.map((asset) => asset.key)).toEqual(
    identity.assetKeys,
  );
  expect(Object.keys(b.manifest.descriptor)).toEqual([
    "descriptorSha256",
    "contentSha256",
    "outputFormat",
    "outputFormatVersion",
  ]);
});
it("owns caller inputs before the first await and retains independent captured bytes", async () => {
  const wrapper = altered(),
    identity = {
      bundleId: createUuidV7(),
      assetKeys: plan.metadata.assets.map(() => createUuidV7()),
    };
  const options = {
    ...input,
    descriptor: { ...input.descriptor },
    identity,
    plan: wrapper,
  };
  const expectedId = identity.bundleId,
    expectedKeys = [...identity.assetKeys];
  const promise = prepareRitualBundleV2(options);
  options.ritualId = createUuidV7();
  options.title = "late";
  options.contentJson = "{}";
  options.descriptor.contentSha256 = "0".repeat(64);
  identity.bundleId = createUuidV7();
  identity.assetKeys.fill(createUuidV7());
  Reflect.set(wrapper.metadata.assets[0], "sha256", "f".repeat(64));
  const result = await promise;
  prepared.push(result);
  expect(result.manifest).toMatchObject({
    bundleId: expectedId,
    title: input.title,
    renderedJson: input.contentJson,
    descriptor: input.descriptor,
  });
  expect(result.manifest.assets.map((asset) => asset.key)).toEqual(
    expectedKeys,
  );
  expect(Object.isFrozen(wrapper.metadata)).toBe(false);
  expect(Object.isFrozen(result.manifest.assets[0])).toBe(true);
  expect(Object.isFrozen(result.plan.assets[0].provenance)).toBe(true);
  plan.dispose();
  const key = result.manifest.assets[0].key,
    caller = result.copyBytes(key)!;
  caller.fill(0);
  const retained = result.copyBytes(key)!;
  expect(Buffer.from(retained)).toEqual(png);
  result.dispose();
  result.dispose();
  expect(result.copyBytes(key)).toBeNull();
  expect(Buffer.from(retained)).toEqual(png);
  expect(
    wrapper.copyBytes.mock.results[0].value!.every((byte) => byte === 0),
  ).toBe(true);
});
it.each(["person", "leading-bom"])(
  "validates profile2 even with an old unbranded plan: %s",
  async (kind) => {
    const raw = JSON.parse(input.contentJson);
    raw.children.find(
      (node: { type: string }) => node.type === "person",
    ).unexpected = "invalid-profile";
    const contentJson =
      kind === "leading-bom"
        ? "\uFEFF" + input.contentJson
        : JSON.stringify(raw);
    const oldPlan = await createRitualAssetPlan(contentJson, {
      contentSha256: hash(contentJson),
      knownAppOrigins: [],
      staticCatalog: catalog,
    });
    plans.push(oldPlan);
    if (kind === "person")
      expect(oldPlan.metadata.resolutionComplete).toBe(true);
    else expect(oldPlan.metadata.resolutionComplete).toBe(false);
    const copyBytes = vi.fn(oldPlan.copyBytes);
    const valid = await prepare();
    const descriptor = {
      ...input.descriptor,
      contentSha256: hash(contentJson),
    };
    const malformedManifest = JSON.stringify({
      ...valid.manifest,
      descriptor,
      renderedJson: contentJson,
    });
    expect(
      await parseRitualBundleManifestV2(malformedManifest, {
        manifestSha256: hash(malformedManifest),
        bundleId: valid.manifest.bundleId,
        ritualId: input.ritualId,
        descriptor,
      }),
    ).toBeNull();
    await expect(
      prepare({
        contentJson,
        descriptor: { ...input.descriptor, contentSha256: hash(contentJson) },
        plan: { ...oldPlan, copyBytes },
      }),
    ).rejects.toMatchObject({ code: "INCOMPLETE" });
    expect(copyBytes).not.toHaveBeenCalled();
  },
);
it("keeps wrong-profile descriptor and old-publisher runtime boundaries closed", async () => {
  const copies = altered();
  const legacy = { ...input.descriptor, outputFormatVersion: "1" as const };
  await expect(
    // @ts-expect-error New preparation cannot accept descriptor1.
    prepareRitualBundleV2({ ...input, descriptor: legacy, plan: copies }),
  ).rejects.toMatchObject({ code: "INCOMPLETE" });
  await expect(
    // @ts-expect-error Old preparation cannot accept descriptor2.
    prepareRitualBundle({ ...input, plan: copies }),
  ).rejects.toMatchObject({ code: "INCOMPLETE" });
  expect(copies.copyBytes).not.toHaveBeenCalled();
  const result = await prepare();
  expect(
    await parseRitualBundleManifest(result.manifestJson, {
      manifestSha256: result.manifestSha256,
      bundleId: result.manifest.bundleId,
      ritualId: input.ritualId,
      descriptor: legacy,
    }),
  ).toBeNull();
  const transaction = vi.fn(() => {
      throw Error("must not access SQL");
    }),
    actor = vi.fn(async () => createUuidV7()),
    locations = vi.fn(() => {
      throw Error("must not reserve a location");
    });
  const publisher = createSqlRitualBundlePublisher(
    { transaction } as never,
    actor,
    { publicationPolicyId: "synthetic-profile2-test", locations },
  );
  await expect(
    publisher.initiate(
      { operationId: createUuidV7(), expectedActorId: createUuidV7() },
      // @ts-expect-error Even a caller bypassing this type boundary is refused at runtime.
      result,
    ),
  ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  expect(transaction).not.toHaveBeenCalled();
  expect(actor).not.toHaveBeenCalled();
  expect(locations).not.toHaveBeenCalled();
});
it.each(["extra", "version", "hash"])(
  "strict canonical descriptor copy rejects malformed input: %s",
  async (kind) => {
    const descriptor = { ...input.descriptor };
    Reflect.set(
      descriptor,
      kind === "extra"
        ? "private"
        : kind === "version"
          ? "outputFormatVersion"
          : "descriptorSha256",
      "bad",
    );
    const wrapper = altered();
    await expect(prepare({ descriptor, plan: wrapper })).rejects.toMatchObject({
      code: "INCOMPLETE",
    });
    expect(wrapper.copyBytes).not.toHaveBeenCalled();
  },
);
it.each(["plan-hash", "content", "descriptor", "coverage"])(
  "rejects snapshot/resource disagreement before capture: %s",
  async (kind) => {
    const wrapper =
      kind === "plan-hash"
        ? altered({ validationSha256: "0".repeat(64) }, false)
        : kind === "coverage"
          ? altered({ occurrences: plan.metadata.occurrences.slice(1) })
          : altered();
    await expect(
      prepare({
        plan: wrapper,
        ...(kind === "content" ? { contentJson: input.contentJson + " " } : {}),
        ...(kind === "descriptor"
          ? {
              descriptor: {
                ...input.descriptor,
                contentSha256: "0".repeat(64),
              },
            }
          : {}),
      }),
    ).rejects.toMatchObject({
      code: kind === "coverage" ? "INCOMPLETE" : "SNAPSHOT_MISMATCH",
    });
    expect(wrapper.copyBytes).not.toHaveBeenCalled();
  },
);
it.each(["missing", "size", "hash", "throws", "abort", "timeout"])(
  "wipes all owned captures on failure: %s",
  async (kind) => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const controller = new AbortController(),
      wrapper = altered(),
      copies: Uint8Array[] = [];
    wrapper.copyBytes.mockImplementation((index) => {
      if (index === 1 && kind === "missing") return null;
      if (index === 1 && kind === "throws")
        throw Error("synthetic protected provider detail");
      const bytes =
        index === 1 && kind === "size"
          ? new Uint8Array(1)
          : plan.copyBytes(index)!;
      if (index === 1 && kind === "hash") bytes[0] ^= 1;
      copies.push(bytes);
      if (index === 1 && kind === "abort")
        controller.abort("synthetic private reason");
      if (index === 1 && kind === "timeout") now = 100;
      return bytes;
    });
    const code =
      kind === "abort"
        ? "ABORTED"
        : kind === "timeout"
          ? "TIMEOUT"
          : kind === "size" || kind === "hash"
            ? "SNAPSHOT_MISMATCH"
            : "INCOMPLETE";
    await expect(
      prepare({ plan: wrapper, signal: controller.signal, timeoutMs: 10 }),
    ).rejects.toMatchObject({ code, message: code });
    expect(copies.length).toBeGreaterThan(0);
    for (const bytes of copies)
      expect(bytes.every((value) => value === 0)).toBe(true);
    expect(Buffer.from(plan.copyBytes(0)!)).toEqual(png);
  },
);
it("observes cancellation before work and while manifest hashing yields", async () => {
  const wrapper = altered();
  await expect(
    prepare({
      plan: wrapper,
      signal: AbortSignal.abort("synthetic private reason"),
    }),
  ).rejects.toMatchObject({ code: "ABORTED", message: "ABORTED" });
  const controller = new AbortController(),
    promise = prepare({ plan: wrapper, signal: controller.signal });
  controller.abort();
  await expect(promise).rejects.toMatchObject({ code: "ABORTED" });
  expect(wrapper.copyBytes).not.toHaveBeenCalled();
});

it("reads scalar getters once and maps wrapper snapshot faults to safe failures", async () => {
  const title = vi.fn(() => input.title),
    content = vi.fn(() => input.contentJson),
    ritual = vi.fn(() => input.ritualId);
  const result = await prepareRitualBundleV2({
    ...input,
    get title() {
      return title();
    },
    get contentJson() {
      return content();
    },
    get ritualId() {
      return ritual();
    },
  });
  prepared.push(result);
  expect(title).toHaveBeenCalledTimes(1);
  expect(content).toHaveBeenCalledTimes(1);
  expect(ritual).toHaveBeenCalledTimes(1);
  const bad = {
    ...input,
    get title(): string {
      throw Error("synthetic protected caller metadata");
    },
  };
  await expect(prepareRitualBundleV2(bad)).rejects.toMatchObject({
    name: "PrepareRitualBundleError",
    code: "INVALID_INPUT",
    message: "INVALID_INPUT",
  });
});

it("records why future issuance must never label profile2 bytes as profile1", async () => {
  // This is a synthetic misuse probe, not a supported publication path. The old
  // grammar intentionally stays unchanged; SQL issuance must select its real profile.
  const legacy = await prepareRitualBundle({
    ...input,
    descriptor: { ...input.descriptor, outputFormatVersion: "1" },
  });
  try {
    expect(legacy.manifest.version).toBe(1);
    expect(legacy.manifest.renderedJson).toBe(input.contentJson);
    expect(JSON.parse(legacy.manifest.renderedJson).version).toBe(2);
  } finally {
    legacy.dispose();
  }
});

it("retains inherited cancellation and timeout options", async () => {
  const wrapper = altered();
  const aborted = Object.assign(
    Object.create({ signal: AbortSignal.abort() }),
    { ...input, plan: wrapper },
  );
  await expect(prepareRitualBundleV2(aborted)).rejects.toMatchObject({
    code: "ABORTED",
  });
  const limited = Object.assign(Object.create({ timeoutMs: 0 }), {
    ...input,
    plan: wrapper,
  });
  await expect(prepareRitualBundleV2(limited)).rejects.toMatchObject({
    code: "INVALID_INPUT",
  });
  expect(wrapper.copyBytes).not.toHaveBeenCalled();
});

it.each(["aborted", "timeout", "ritual"])(
  "pins descriptor-before-core rejection precedence: %s",
  async (kind) => {
    const wrapper = altered(),
      descriptor = { ...input.descriptor, descriptorSha256: "invalid" };
    await expect(
      prepare({
        descriptor,
        plan: wrapper,
        ...(kind === "aborted" ? { signal: AbortSignal.abort() } : {}),
        ...(kind === "timeout" ? { timeoutMs: 0 } : {}),
        ...(kind === "ritual" ? { ritualId: "invalid" } : {}),
      }),
    ).rejects.toMatchObject({ code: "INCOMPLETE", message: "INCOMPLETE" });
    expect(wrapper.copyBytes).not.toHaveBeenCalled();
  },
);

it("rejects null options safely before descriptor validation", async () => {
  await expect(prepareRitualBundleV2(null as never)).rejects.toMatchObject({
    code: "INVALID_INPUT",
    message: "INVALID_INPUT",
  });
});

it("refuses legacy bytes labeled as profile2 even with a complete old plan", async () => {
  const contentJson = '{"children":[{"type":"text","value":"Legacy bytes"}]}';
  const old = await createRitualAssetPlan(contentJson, {
    contentSha256: hash(contentJson),
    knownAppOrigins: [],
    staticCatalog: catalog,
  });
  plans.push(old);
  expect(old.metadata.resolutionComplete).toBe(true);
  const copyBytes = vi.fn(old.copyBytes);
  await expect(
    prepare({
      contentJson,
      descriptor: { ...input.descriptor, contentSha256: hash(contentJson) },
      plan: { ...old, copyBytes },
    }),
  ).rejects.toMatchObject({ code: "INCOMPLETE" });
  expect(copyBytes).not.toHaveBeenCalled();
});

it("pins literal V2 manifest bytes and profile-only schema changes", async () => {
  const contentJson =
    '{"version":2,"locale":"en","participantFallbacks":{},"children":[{"type":"text","value":"Exact"}]}';
  const empty = await createRitualAssetPlanV2(contentJson, {
    contentSha256: hash(contentJson),
    knownAppOrigins: [],
    staticCatalog: catalog,
  });
  plans.push(empty);
  const result = await prepare({
    ritualId: "019af001-0000-7000-8000-000000000001",
    title: "Synthetic golden",
    contentJson,
    plan: empty,
    descriptor: {
      descriptorSha256: "a".repeat(64),
      contentSha256: hash(contentJson),
      outputFormat: "json-rich-text",
      outputFormatVersion: "2",
    },
    identity: {
      bundleId: "019af001-0000-7000-8000-000000000002",
      assetKeys: [],
    },
  });
  expect(result.manifestJson).toBe(
    '{"version":2,"bundleId":"019af001-0000-7000-8000-000000000002","ritualId":"019af001-0000-7000-8000-000000000001","descriptor":{"descriptorSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","contentSha256":"fc82e7f9d7c4a1d1d23fb4c4cea859e434ec7597076d2f2740d53356962d28da","outputFormat":"json-rich-text","outputFormatVersion":"2"},"title":"Synthetic golden","renderedJson":"{\\"version\\":2,\\"locale\\":\\"en\\",\\"participantFallbacks\\":{},\\"children\\":[{\\"type\\":\\"text\\",\\"value\\":\\"Exact\\"}]}","assets":[],"occurrences":[]}',
  );
  expect(result.manifestSha256).toBe(
    "1b373325f0863704d935536bdbcb83c6eb7512d5bce3cda140583e6c66905f9f",
  );
});

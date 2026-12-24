import {
  afterAll,
  beforeAll,
  beforeEach,
  expect,
  expectTypeOf,
  it,
  vi,
} from "vitest";
import { createPublicationPlanFixture } from "../../tests/ritualPublicationPlanFixtures";
import { readRitualReaderV2 } from "../doc/ritualReaderV2";
import { createExternalRitualImageCatalog } from "../files/externalRitualImageCatalog";
import { createGeneratedRitualImageCatalog } from "../files/generatedRitualImageCatalog";
import { LEGACY_FILE_RELOCATION_BUCKET } from "../files/legacyFileLocation";
import {
  createLegacyRitualImageCatalog,
  type LegacyRitualImageSource,
} from "../files/legacyRitualImageCatalog";
import { createPrivateRitualImageCatalog } from "../files/privateRitualImageCatalog";
import type { RitualFileLocator } from "../files/ritualFileLocator";
import type { AuthorizedRitualFile } from "../files/ritualFileService";
import { createStaticRitualImageCatalog } from "../files/staticRitualImageCatalog";
import { readProfile2 } from "./fixtures/ritualReadV2";
import {
  type PreparedRitualBundleV2,
  PrepareRitualBundleError,
  prepareRitualBundleV2,
} from "./prepareRitualBundle";
import { RITUAL_ASSET_INVENTORY_LIMITS } from "./ritualAssetInventory";
import { inventoryRitualAssetJsonV2 } from "./ritualAssetInventoryV2";
import { createRitualAssetPlanV2 } from "./ritualAssetPlanV2";
import { RITUAL_BUNDLE_MANIFEST_LIMITS } from "./ritualBundleManifest";
import { deriveRitualPublicationIdentity } from "./ritualPublicationIdentity";
import {
  createRitualPublicationPlanBuilder,
  createRitualPublicationPlanBuilderV2,
} from "./ritualPublicationPlan";
import { createRitualPublicationService } from "./ritualPublicationService";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";
import type {
  RitualPublicationSelection,
  RitualPublicationSelectionV2,
} from "./sqlRitualPublicationSelection";

const trace = vi.hoisted(() => ({
  events: [] as string[],
  expectPreflight: true,
}));
vi.mock("server-only", () => ({}));
vi.mock("../doc/ritualReaderV2", async (original) => {
  const actual = await original<typeof import("../doc/ritualReaderV2")>();
  return { ...actual, readRitualReaderV2: vi.fn(actual.readRitualReaderV2) };
});
vi.mock("./ritualAssetInventoryV2", async (original) => {
  const actual = await original<typeof import("./ritualAssetInventoryV2")>();
  return {
    ...actual,
    inventoryRitualAssetJsonV2: vi.fn(actual.inventoryRitualAssetJsonV2),
  };
});
vi.mock("./ritualRenderDescriptorV2", async (original) => {
  const actual = await original<typeof import("./ritualRenderDescriptorV2")>();
  return {
    ...actual,
    createRitualRenderDescriptorV2: vi.fn(
      actual.createRitualRenderDescriptorV2,
    ),
  };
});
vi.mock("../files/staticRitualImageCatalog", async (original) => {
  const actual =
    await original<typeof import("../files/staticRitualImageCatalog")>();
  return {
    ...actual,
    createStaticRitualImageCatalog: vi.fn(async (options) => {
      // Parser calls must precede the very first acquisition; no total is pinned.
      if (trace.expectPreflight) expect(readRitualReaderV2).toHaveBeenCalled();
      trace.events.push("static");
      const catalog = await actual.createStaticRitualImageCatalog(options);
      return {
        ...catalog,
        dispose: vi.fn(() => {
          trace.events.push("dispose-static");
          catalog.dispose();
        }),
      };
    }),
  };
});
vi.mock("../files/privateRitualImageCatalog", async (original) => {
  const actual =
    await original<typeof import("../files/privateRitualImageCatalog")>();
  return {
    ...actual,
    createPrivateRitualImageCatalog: vi.fn(async (options) => {
      trace.events.push("private");
      const catalog = await actual.createPrivateRitualImageCatalog(options);
      return {
        ...catalog,
        dispose: vi.fn(() => {
          trace.events.push("dispose-private");
          catalog.dispose();
        }),
      };
    }),
  };
});
// Transport is deliberately absent: these tests prove orchestration, not providers.
vi.mock("../files/externalRitualImageCatalog", () => ({
  createExternalRitualImageCatalog: vi.fn(async () => {
    throw new Error("Unexpected synthetic external acquisition");
  }),
}));
vi.mock("../files/generatedRitualImageCatalog", () => ({
  createGeneratedRitualImageCatalog: vi.fn(async () => {
    throw new Error("Unexpected synthetic generated acquisition");
  }),
}));
vi.mock("../files/legacyRitualImageCatalog", () => ({
  createLegacyRitualImageCatalog: vi.fn(async () => {
    throw new Error("Unexpected synthetic legacy acquisition");
  }),
}));
vi.mock("./ritualAssetPlan", async (original) => {
  const actual = await original<typeof import("./ritualAssetPlan")>();
  return {
    ...actual,
    createRitualAssetPlan: vi.fn(async (contentJson, options) => {
      trace.events.push("plan");
      const plan = await actual.createRitualAssetPlan(contentJson, options);
      return {
        ...plan,
        dispose: vi.fn(() => {
          trace.events.push("dispose-plan");
          plan.dispose();
        }),
      };
    }),
  };
});
vi.mock("./ritualAssetPlanV2", async (original) => {
  const actual = await original<typeof import("./ritualAssetPlanV2")>();
  return {
    ...actual,
    createRitualAssetPlanV2: vi.fn(actual.createRitualAssetPlanV2),
  };
});
vi.mock("./prepareRitualBundle", async (original) => {
  const actual = await original<typeof import("./prepareRitualBundle")>();
  return {
    ...actual,
    prepareRitualBundleV2: vi.fn(actual.prepareRitualBundleV2),
  };
});

let f: Awaited<ReturnType<typeof createPublicationPlanFixture>>;
let read: ReturnType<
  typeof vi.fn<
    (locator: RitualFileLocator) => Promise<AuthorizedRitualFile | null>
  >
>;
let load: ReturnType<
  typeof vi.fn<
    (digests: readonly string[]) => Promise<LegacyRitualImageSource[]>
  >
>;
beforeAll(async () => {
  f = await createPublicationPlanFixture();
});
afterAll(() => f.dispose());
beforeEach(() => {
  trace.events.length = 0;
  vi.clearAllMocks();
  read = vi.fn(f.read);
  load = vi.fn(async () => []);
});
const dependencies = () => ({
  publicDirectory: f.publicDirectory,
  environment: {},
  readAuthorizedPrivateFile: read,
  loadLegacySources: load,
});
function raw() {
  const value = readProfile2();
  const task = value.children.find((node) => node.type === "task");
  task.say = false;
  task.do = true;
  task.children.push({
    type: "img",
    src: "/pics/candidate-hexagram.svg#nested",
  });
  value.children.splice(
    value.children.length - 1,
    1,
    { type: "img", src: f.alias + "#first" },
    { type: "img", src: f.privateSource },
    { type: "img", src: f.alias + "#again" },
  );
  return value;
}
function selected(value = raw()): RitualPublicationSelectionV2 {
  const contentJson = JSON.stringify(value);
  return {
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
}
const input = () => ({ selection: selected(), operationId: f.ids.operation });
function noAcquisition() {
  for (const factory of [
    createStaticRitualImageCatalog,
    createPrivateRitualImageCatalog,
    createExternalRitualImageCatalog,
    createGeneratedRitualImageCatalog,
    createLegacyRitualImageCatalog,
    createRitualAssetPlanV2,
    prepareRitualBundleV2,
    read,
    load,
  ])
    expect(factory).not.toHaveBeenCalled();
  expect(trace.events).toEqual([]);
}
async function refusal(
  value: Parameters<ReturnType<typeof createRitualPublicationPlanBuilderV2>>[0],
  code: PrepareRitualBundleError["code"],
  parsed = false,
  signal?: AbortSignal,
) {
  const failure = await createRitualPublicationPlanBuilderV2(dependencies())(
    value,
    signal,
  ).then(
    () => null,
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(PrepareRitualBundleError);
  expect(failure).toMatchObject({ code, message: code });
  noAcquisition();
  if (!parsed) expect(readRitualReaderV2).not.toHaveBeenCalled();
}

it("builds raw profile2 nested/alias/private images with original paths and independently owned bytes", async () => {
  const value = input(),
    prepared = await createRitualPublicationPlanBuilderV2(dependencies())(
      value,
    );
  try {
    expect(prepared.manifest.version).toBe(2);
    expect(prepared.plan.profile).toBe("magickli-ritual-asset-plan-v5");
    expect(prepared.plan.inventoryProfile).toBe("magickli-jrt-assets-v3");
    expect(prepared.manifest.renderedJson).toBe(value.selection.contentJson);
    expect(prepared.manifest.descriptor).toStrictEqual(
      value.selection.descriptor,
    );
    const root = JSON.parse(value.selection.contentJson),
      taskIndex = root.children.findIndex((node) => node.type === "task");
    const taskImageIndex = root.children[taskIndex].children.length - 1;
    const tail = root.children.length - 3,
      identity = deriveRitualPublicationIdentity(f.ids.operation, 3);
    expect(["person", "message"]).toContain(root.children[tail - 1].type);
    expect(
      root.children.some(
        (node) => node.type === "person" && node.form === "address",
      ),
    ).toBe(true);
    expect(
      root.children[taskIndex].children.some((node) => node.type === "person"),
    ).toBe(true);
    expect(
      root.children[taskIndex].children.some((node) => node.type === "message"),
    ).toBe(true);
    expect(prepared.manifest.bundleId).toBe(identity.bundleId);
    expect(
      prepared.manifest.assets.map((asset) => ({
        key: asset.key,
        reference: asset.reference,
        mime: asset.mime,
      })),
    ).toStrictEqual([
      {
        key: identity.assetKeys[0],
        reference: "/pics/candidate-hexagram.svg",
        mime: "image/svg+xml",
      },
      { key: identity.assetKeys[1], reference: f.alias, mime: "image/png" },
      {
        key: identity.assetKeys[2],
        reference: f.privateSource,
        mime: "image/png",
      },
    ]);
    expect(prepared.manifest.occurrences).toStrictEqual([
      {
        path: [taskIndex, taskImageIndex],
        src: "/pics/candidate-hexagram.svg#nested",
        displayFragment: "#nested",
        assetKey: identity.assetKeys[0],
      },
      {
        path: [tail],
        src: f.alias + "#first",
        displayFragment: "#first",
        assetKey: identity.assetKeys[1],
      },
      {
        path: [tail + 1],
        src: f.privateSource,
        displayFragment: "",
        assetKey: identity.assetKeys[2],
      },
      {
        path: [tail + 2],
        src: f.alias + "#again",
        displayFragment: "#again",
        assetKey: identity.assetKeys[1],
      },
    ]);
    expect(read).toHaveBeenCalledWith(f.locator);
    expect(createRitualAssetPlanV2).toHaveBeenCalledWith(
      value.selection.contentJson,
      expect.objectContaining({
        contentSha256: value.selection.descriptor.contentSha256,
      }),
    );
    expect(trace.events).toEqual([
      "static",
      "private",
      "plan",
      "dispose-plan",
      "dispose-private",
      "dispose-static",
    ]);
    const a = prepared.copyBytes(identity.assetKeys[1])!;
    expect(a).toStrictEqual(f.png);
    a.fill(0);
    const b = prepared.copyBytes(identity.assetKeys[1])!;
    expect(b).toStrictEqual(f.png);
    expect(prepared.copyBytes(identity.assetKeys[2])).toStrictEqual(f.png);
    const svg = prepared.copyBytes(identity.assetKeys[0])!;
    expect(f.hash(svg)).toBe(prepared.manifest.assets[0].sha256);
    expect(Buffer.from(svg).toString("utf8")).toBe(f.svg);
    prepared.dispose();
    expect(prepared.copyBytes(identity.assetKeys[1])).toBeNull();
    expect(b).toStrictEqual(f.png);
  } finally {
    prepared.dispose();
  }
});
it("prepares image-free output2 and disposes the empty static catalog", async () => {
  const body = raw();
  body.children = [];
  const value = { selection: selected(body), operationId: f.ids.operation };
  const prepared = await createRitualPublicationPlanBuilderV2(dependencies())(
    value,
  );
  try {
    expect(prepared.manifest.version).toBe(2);
    expect(prepared.manifest.assets).toEqual([]);
    expect(prepared.manifest.occurrences).toEqual([]);
    expect(createStaticRitualImageCatalog).toHaveBeenCalledWith(
      expect.objectContaining({ paths: [] }),
    );
    expect(trace.events).toEqual([
      "static",
      "plan",
      "dispose-plan",
      "dispose-static",
    ]);
    expect(read).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  } finally {
    prepared.dispose();
  }
});
it.each(["none", "root", "person", "unselected-person", "unselected-image"])(
  "checks rebuilt raw grammar before any acquisition: %s",
  async (kind) => {
    const body = raw();
    if (kind === "root") body.version = 99;
    if (kind === "person")
      body.children.find((node) => node.type === "person").role = "undeclared";
    const message = body.children
      .find((node) => node.type === "task")
      .children.find((node) => node.type === "message").message;
    expect(body.participantFallbacks.stolistes.verbAgreement).toBe(
      "singular-verb",
    );
    expect(message.model.variants[1].keys).toStrictEqual([
      { type: "literal", value: "plural-verb" },
    ]);
    if (kind === "unselected-person")
      message.model.variants[1].value.find(
        (part) => part.name === "person",
      ).options.role.value = "undeclared";
    if (kind === "unselected-image")
      message.model.variants[1].value.find(
        (part) => part.name === "person",
      ).name = "img";
    const value = { selection: selected(body), operationId: f.ids.operation };
    if (kind === "none") {
      const prepared = await createRitualPublicationPlanBuilderV2(
        dependencies(),
      )(value);
      try {
        expect(prepared.manifest.version).toBe(2);
        expect(read).toHaveBeenCalledOnce();
      } finally {
        prepared.dispose();
      }
    } else await refusal(value, "INVALID_INPUT", true);
  },
);
it.each([
  ["ritualId", "NOT-AN-ID"],
  ["currentRevisionId", "NOT-AN-ID"],
  ["currentCompiledArtifactId", null],
  ["version", -0],
  ["version", -1],
  ["version", Number.NaN],
  ["title", null],
  ["contentJson", null],
])("rejects malformed %s before reader/catalog work", async (key, invalid) => {
  const value = input();
  Reflect.set(value.selection, key, invalid);
  await refusal(value, "INVALID_INPUT");
});
it.each(["uppercase", "invalid"])(
  "rejects %s operation identity before acquisition",
  async (kind) => {
    const value = input();
    value.operationId =
      kind === "uppercase" ? f.ids.operation.toUpperCase() : "invalid";
    await refusal(value, "INVALID_INPUT");
  },
);
it.each([
  "title-units",
  "title-bytes",
  "title-unicode",
  "content-units",
  "content-min-bytes",
  "content-bytes",
  "content-unicode",
])("bounds %s before parsing or hashing", async (kind) => {
  const value = input();
  if (kind === "title-units")
    value.selection.title = "a".repeat(
      RITUAL_BUNDLE_MANIFEST_LIMITS.titleBytes + 1,
    );
  if (kind === "title-bytes")
    value.selection.title = "א".repeat(
      RITUAL_BUNDLE_MANIFEST_LIMITS.titleBytes / 2 + 1,
    );
  if (kind === "title-unicode") value.selection.title = "\ud800";
  if (kind === "content-units")
    value.selection.contentJson = "a".repeat(
      RITUAL_ASSET_INVENTORY_LIMITS.jsonBytes + 1,
    );
  if (kind === "content-min-bytes")
    value.selection.contentJson = "a".repeat(
      Math.min(
        RITUAL_ASSET_INVENTORY_LIMITS.jsonBytes,
        RITUAL_BUNDLE_MANIFEST_LIMITS.renderedBytes,
      ) + 1,
    );
  if (kind === "content-bytes")
    value.selection.contentJson = "א".repeat(
      RITUAL_ASSET_INVENTORY_LIMITS.jsonBytes / 2 + 1,
    );
  if (kind === "content-unicode") value.selection.contentJson = "\ud800";
  await refusal(value, "INVALID_INPUT");
});
it.each(["shape", "version", "accessor"])(
  "rejects a noncanonical descriptor (%s) with preparer2's INCOMPLETE precedence",
  async (kind) => {
    const value = input();
    value.selection.ritualId = "also invalid";
    if (kind === "shape")
      Reflect.set(value.selection.descriptor, "extra", true);
    if (kind === "version")
      Reflect.set(value.selection.descriptor, "outputFormatVersion", "1");
    const getter = vi.fn(() => "a".repeat(64));
    if (kind === "accessor")
      Object.defineProperty(value.selection.descriptor, "descriptorSha256", {
        enumerable: true,
        get: getter,
      });
    await refusal(value, "INCOMPLETE");
    expect(getter).not.toHaveBeenCalled();
  },
);
it.each([
  "raw-sha",
  "descriptor-sha",
  "domain1",
  "artifact",
  "revision",
  "version",
  "ritual",
])(
  "rejects exact selected binding mismatch (%s) before reader/catalog work",
  async (kind) => {
    const value = input();
    if (kind === "raw-sha")
      value.selection.descriptor.contentSha256 = "a".repeat(64);
    if (kind === "descriptor-sha")
      value.selection.descriptor.descriptorSha256 = "a".repeat(64);
    if (kind === "domain1")
      value.selection.descriptor.descriptorSha256 =
        createRitualRenderDescriptor(
          {
            id: f.ids.ritual,
            currentRevisionId: f.ids.revision,
            currentCompiledArtifactId: f.ids.artifact,
            version: 4,
          },
          { contentSha256: f.hash(value.selection.contentJson) },
        ).descriptorSha256;
    if (kind === "artifact")
      value.selection.currentCompiledArtifactId = f.ids.file;
    if (kind === "revision") value.selection.currentRevisionId = f.ids.file;
    if (kind === "version") value.selection.version++;
    if (kind === "ritual") value.selection.ritualId = f.ids.file;
    await refusal(value, "SNAPSHOT_MISMATCH");
  },
);
it("rejects incomplete inventory before acquisition as builder2's own INCOMPLETE contract", async () => {
  const body = raw();
  body.children.push({ type: "stylesheet", href: "/synthetic.css" });
  await refusal(
    { selection: selected(body), operationId: f.ids.operation },
    "INCOMPLETE",
    true,
  );
});
it("also refuses incomplete enumeration with an empty issue list", async () => {
  const value = input();
  vi.mocked(inventoryRitualAssetJsonV2).mockReturnValueOnce({
    profile: "magickli-jrt-assets-v3",
    occurrences: [],
    issues: [],
    enumerationComplete: false,
  });
  await refusal(value, "INCOMPLETE");
});
it("maps an unexpected parser throw to a safe preflight error", async () => {
  const value = input();
  vi.mocked(readRitualReaderV2).mockImplementationOnce(() => {
    throw new Error("synthetic protected parser details");
  });
  await refusal(value, "INVALID_INPUT", true);
});
it("maps an unexpected descriptor constructor throw without exposing details", async () => {
  const value = input();
  vi.mocked(createRitualRenderDescriptorV2).mockImplementationOnce(() => {
    throw new TypeError("synthetic protected descriptor details");
  });
  await refusal(value, "INVALID_INPUT");
});
it("checks pre-abort before even a throwing caller read", async () => {
  const value = input(),
    getter = vi.fn(() => {
      throw new Error("synthetic protected getter details");
    });
  Object.defineProperty(value, "selection", { get: getter });
  await refusal(value, "ABORTED", false, AbortSignal.abort());
  expect(getter).not.toHaveBeenCalled();
});
it("maps a throwing named read safely before descriptor parsing", async () => {
  const value = input();
  Object.defineProperty(value.selection, "title", {
    get() {
      throw new Error("synthetic protected getter details");
    },
  });
  await refusal(value, "INVALID_INPUT");
});
it("owns each inherited named field once without freezing the caller", async () => {
  const original = input(),
    counts = new Map<string, number>();
  const selection = Object.create({});
  for (const key of Object.keys(original.selection))
    Object.defineProperty(Object.getPrototypeOf(selection), key, {
      get() {
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return Reflect.get(original.selection, key);
      },
    });
  let inputReads = 0,
    operationReads = 0;
  const value = {
    get selection(): RitualPublicationSelectionV2 {
      inputReads++;
      return selection;
    },
    get operationId() {
      operationReads++;
      return original.operationId;
    },
  };
  const prepared = await createRitualPublicationPlanBuilderV2(dependencies())(
    value,
  );
  try {
    expect(inputReads).toBe(1);
    expect(operationReads).toBe(1);
    expect([...counts.values()]).toEqual(Array(7).fill(1));
    expect(Object.isFrozen(original.selection)).toBe(false);
    expect(Object.isFrozen(original.selection.descriptor)).toBe(false);
  } finally {
    prepared.dispose();
  }
});
it("keeps selection and operation snapshots through an awaited private-file read", async () => {
  const value = input(),
    original = structuredClone(value);
  let enter!: () => void, finish!: () => void;
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  read.mockImplementationOnce(async () => {
    enter();
    await gate;
    return f.read();
  });
  const pending = createRitualPublicationPlanBuilderV2(dependencies())(value);
  await entered;
  value.selection.title = "Synthetic mutated title";
  value.selection.descriptor.contentSha256 = "b".repeat(64);
  value.selection.contentJson = "{}";
  value.selection.currentCompiledArtifactId = f.ids.file;
  value.operationId = f.ids.nextOperation;
  value.selection = selected();
  finish();
  const prepared = await pending;
  try {
    expect(prepared.manifest.title).toBe(original.selection.title);
    expect(prepared.manifest.renderedJson).toBe(original.selection.contentJson);
    expect(prepared.manifest.descriptor).toStrictEqual(
      original.selection.descriptor,
    );
    expect(prepared.manifest.bundleId).toBe(
      deriveRitualPublicationIdentity(original.operationId, 3).bundleId,
    );
  } finally {
    prepared.dispose();
  }
});
it("keeps private denial and reverse teardown after clean preflight", async () => {
  read.mockResolvedValueOnce(null);
  await expect(
    createRitualPublicationPlanBuilderV2(dependencies())(input()),
  ).rejects.toMatchObject({ code: "INCOMPLETE" });
  expect(trace.events).toEqual([
    "static",
    "private",
    "plan",
    "dispose-plan",
    "dispose-private",
    "dispose-static",
  ]);
});
it("keeps delegated abort and disposes the catalog already returned", async () => {
  const controller = new AbortController();
  let returned: Uint8Array | undefined;
  read.mockImplementationOnce(async () => {
    const result = await f.read();
    returned = result.bytes;
    controller.abort();
    return result;
  });
  await expect(
    createRitualPublicationPlanBuilderV2(dependencies())(
      input(),
      controller.signal,
    ),
  ).rejects.toMatchObject({ code: "ABORTED" });
  expect(trace.events).toEqual(["static", "private", "dispose-static"]);
  expect(returned?.every((byte) => byte === 0)).toBe(true);
  expect(createRitualAssetPlanV2).not.toHaveBeenCalled();
});
it("keeps prepare failure identity and plan-first reverse catalog cleanup", async () => {
  const stop = new Error("synthetic prepare failure");
  vi.mocked(prepareRitualBundleV2).mockRejectedValueOnce(stop);
  await expect(
    createRitualPublicationPlanBuilderV2(dependencies())(input()),
  ).rejects.toBe(stop);
  expect(trace.events).toEqual([
    "static",
    "private",
    "plan",
    "dispose-plan",
    "dispose-private",
    "dispose-static",
  ]);
});
it("reaches fixed legacy credential wiring without any provider transport", async () => {
  const body = raw(),
    digest = "a".repeat(64);
  body.children.push({ type: "img", src: `/api/file2?sha256=${digest}` });
  const source = { relocation: {} } as LegacyRitualImageSource,
    stop = new Error("synthetic legacy wiring stop");
  load.mockResolvedValueOnce([source]);
  vi.mocked(createLegacyRitualImageCatalog).mockRejectedValueOnce(stop);
  const deps = {
    ...dependencies(),
    environment: {
      FILES_STORAGE_PROVIDER: "cloudflare-r2",
      FILES_S3_REGION: "auto",
      FILES_S3_FORCE_PATH_STYLE: "true",
      FILES_S3_ENDPOINT:
        "https://00000000000000000000000000000000.r2.cloudflarestorage.com",
      FILES_S3_BUCKET: LEGACY_FILE_RELOCATION_BUCKET,
      FILES_S3_ACCESS_KEY_ID: "SYNTHETIC",
      FILES_S3_SECRET_ACCESS_KEY: "synthetic-only",
    },
  };
  await expect(
    createRitualPublicationPlanBuilderV2(deps)({
      selection: selected(body),
      operationId: f.ids.operation,
    }),
  ).rejects.toBe(stop);
  expect(load).toHaveBeenCalledWith([digest]);
  expect(createLegacyRitualImageCatalog).toHaveBeenCalledWith(
    expect.objectContaining({
      sources: [source],
      storage: [
        expect.objectContaining({
          bucket: LEGACY_FILE_RELOCATION_BUCKET,
          region: "auto",
        }),
      ],
    }),
  );
  expect(trace.events).toEqual([
    "static",
    "private",
    "dispose-private",
    "dispose-static",
  ]);
  expect(createExternalRitualImageCatalog).not.toHaveBeenCalled();
  expect(createGeneratedRitualImageCatalog).not.toHaveBeenCalled();
});

function compileControls(
  one: RitualPublicationSelection,
  two: RitualPublicationSelectionV2,
  either: RitualPublicationSelection | RitualPublicationSelectionV2,
  deps: Parameters<typeof createRitualPublicationPlanBuilder>[0],
  services: Parameters<typeof createRitualPublicationService>[0],
  returnOnly: (
    input: { selection: RitualPublicationSelection; operationId: string },
    signal?: AbortSignal,
  ) => Promise<PreparedRitualBundleV2>,
) {
  const build2 = createRitualPublicationPlanBuilderV2(deps);
  void build2({ selection: two, operationId: "type-only" });
  // @ts-expect-error V1 descriptor cannot enter the V2 builder.
  void build2({ selection: one, operationId: "type-only" });
  // @ts-expect-error A caller must select the concrete profile before calling.
  void build2({ selection: either, operationId: "type-only" });
  const invalid: Parameters<typeof createRitualPublicationService>[0] = {
    ...services,
    // @ts-expect-error Prepared2 cannot enter the existing V1 service.
    buildPrepared: build2,
  };
  const valid: Parameters<typeof createRitualPublicationService>[0] = {
    ...services,
    buildPrepared: createRitualPublicationPlanBuilder(deps),
  };
  const rejectedReturn: Parameters<typeof createRitualPublicationService>[0] = {
    ...services,
    // @ts-expect-error Prepared2's return alone cannot satisfy buildPrepared.
    buildPrepared: returnOnly,
  };
  void rejectedReturn;
  void invalid;
  void valid;
}
void compileControls;
it("states the concrete new builder API independently", () => {
  expectTypeOf<
    ReturnType<typeof createRitualPublicationPlanBuilderV2>
  >().toEqualTypeOf<
    (
      input: { selection: RitualPublicationSelectionV2; operationId: string },
      signal?: AbortSignal,
    ) => Promise<PreparedRitualBundleV2>
  >();
});

it("keeps legacy inventory acceptance separate from the new raw reader2 boundary", async () => {
  const body = raw();
  body.version = 99;
  const value = { selection: selected(body), operationId: f.ids.operation };
  await refusal(value, "INVALID_INPUT", true);
  const parserCalls = vi.mocked(readRitualReaderV2).mock.calls.length;
  trace.expectPreflight = false;
  try {
    const prepared = await createRitualPublicationPlanBuilder(dependencies())({
      selection: f.selection(value.selection.contentJson),
      operationId: f.ids.operation,
    });
    try {
      expect(prepared.manifest.version).toBe(1);
      expect(prepared.manifest.renderedJson).toBe(value.selection.contentJson);
      expect(readRitualReaderV2).toHaveBeenCalledTimes(parserCalls);
    } finally {
      prepared.dispose();
    }
  } finally {
    trace.expectPreflight = true;
  }
});

it("hands every sorted catalog to the planner and reverses only returned resources on failure", async () => {
  // Orchestration-only adapters: the mocked planner rejects before inspecting
  // these synthetic empty metadata records. No provider/asset proof is claimed.
  const digest = "a".repeat(64),
    sha256 = "b".repeat(64),
    body = raw();
  const externalRefs = [
    "https://external.example/z.png",
    "https://external.example/a.png",
  ];
  const generatedRef = "/api/render/tree-of-life?fmt=svg";
  for (const src of [
    ...externalRefs,
    externalRefs[0],
    generatedRef,
    `/api/file2?sha256=${digest}`,
  ])
    body.children.push({ type: "img", src });
  const external = {
    metadata: {
      profile: "magickli-external-image-catalog-v1" as const,
      policySha256: sha256,
      validationSha256: sha256,
      sha256,
      entries: [],
    },
    copyBytes: () => null,
    dispose: vi.fn(() => trace.events.push("dispose-external")),
  } satisfies Awaited<ReturnType<typeof createExternalRitualImageCatalog>>;
  const generated = {
    metadata: {
      profile: "magickli-generated-image-catalog-v1" as const,
      validationSha256: sha256,
      sha256,
      entries: [],
    },
    copyBytes: () => null,
    dispose: vi.fn(() => trace.events.push("dispose-generated")),
  } satisfies Awaited<ReturnType<typeof createGeneratedRitualImageCatalog>>;
  const legacy = {
    metadata: {
      profile: "magickli-legacy-image-catalog-v1" as const,
      validationSha256: sha256,
      sha256,
      entries: [],
    },
    copyBytes: () => null,
    dispose: vi.fn(() => trace.events.push("dispose-legacy")),
  } satisfies Awaited<ReturnType<typeof createLegacyRitualImageCatalog>>;
  vi.mocked(createExternalRitualImageCatalog).mockResolvedValueOnce(external);
  vi.mocked(createGeneratedRitualImageCatalog).mockResolvedValueOnce(generated);
  vi.mocked(createLegacyRitualImageCatalog).mockResolvedValueOnce(legacy);
  load.mockResolvedValueOnce([{ relocation: {} } as LegacyRitualImageSource]);
  const stop = new Error("synthetic pre-plan orchestration stop");
  vi.mocked(createRitualAssetPlanV2).mockRejectedValueOnce(stop);
  const deps = {
    ...dependencies(),
    environment: {
      FILES_STORAGE_PROVIDER: "cloudflare-r2",
      FILES_S3_REGION: "auto",
      FILES_S3_FORCE_PATH_STYLE: "true",
      FILES_S3_ENDPOINT:
        "https://00000000000000000000000000000000.r2.cloudflarestorage.com",
      FILES_S3_BUCKET: LEGACY_FILE_RELOCATION_BUCKET,
      FILES_S3_ACCESS_KEY_ID: "SYNTHETIC",
      FILES_S3_SECRET_ACCESS_KEY: "synthetic-only",
    },
  };
  await expect(
    createRitualPublicationPlanBuilderV2(deps)({
      selection: selected(body),
      operationId: f.ids.operation,
    }),
  ).rejects.toBe(stop);
  expect(createExternalRitualImageCatalog).toHaveBeenCalledWith(
    expect.objectContaining({ references: [...externalRefs].sort() }),
  );
  expect(createGeneratedRitualImageCatalog).toHaveBeenCalledWith(
    expect.objectContaining({ references: [generatedRef] }),
  );
  expect(load).toHaveBeenCalledWith([digest]);
  expect(createRitualAssetPlanV2).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      externalCatalog: external,
      generatedCatalog: generated,
      legacyCatalog: legacy,
    }),
  );
  expect(trace.events).toEqual([
    "static",
    "private",
    "dispose-legacy",
    "dispose-generated",
    "dispose-external",
    "dispose-private",
    "dispose-static",
  ]);
  for (const catalog of [external, generated, legacy])
    expect(catalog.dispose).toHaveBeenCalledOnce();
});
it.each([
  createRitualPublicationPlanBuilder,
  createRitualPublicationPlanBuilderV2,
])(
  "keeps constructor-time canonical directory validation in both fixed factories",
  (factory) => {
    expect(() =>
      factory({ ...dependencies(), publicDirectory: "../public" }),
    ).toThrow("Invalid ritual publication public directory");
    expect(() =>
      factory({ ...dependencies(), publicDirectory: f.publicDirectory + "/." }),
    ).toThrow("Invalid ritual publication public directory");
    noAcquisition();
  },
);
it("observes an abort raised during preflight before entering the first catalog", async () => {
  const value = input(),
    controller = new AbortController();
  const actual = await vi.importActual<
    typeof import("./ritualAssetInventoryV2")
  >("./ritualAssetInventoryV2");
  vi.mocked(inventoryRitualAssetJsonV2).mockImplementationOnce((...args) => {
    const result = actual.inventoryRitualAssetJsonV2(...args);
    controller.abort();
    return result;
  });
  await refusal(value, "ABORTED", true, controller.signal);
});

it("retains noncanonical raw JSON whitespace instead of reserializing the selected rendering", async () => {
  const value = input();
  value.selection.contentJson =
    JSON.stringify(JSON.parse(value.selection.contentJson), null, 2) + "\n";
  value.selection.descriptor = createRitualRenderDescriptorV2(
    {
      id: value.selection.ritualId,
      currentRevisionId: value.selection.currentRevisionId,
      currentCompiledArtifactId: value.selection.currentCompiledArtifactId,
      version: value.selection.version,
    },
    { contentSha256: f.hash(value.selection.contentJson) },
  );
  const prepared = await createRitualPublicationPlanBuilderV2(dependencies())(
    value,
  );
  try {
    expect(prepared.manifest.renderedJson).toBe(value.selection.contentJson);
    expect(prepared.manifest.descriptor).toStrictEqual(
      value.selection.descriptor,
    );
    expect(prepared.plan.contentSha256).toBe(
      f.hash(value.selection.contentJson),
    );
    expect(prepared.manifest.renderedJson).toContain("\n  ");
    expect(prepared.manifest.renderedJson.endsWith("\n")).toBe(true);
  } finally {
    prepared.dispose();
  }
});

it.each([
  "getter-before-descriptor",
  "descriptor-before-bounds",
  "binding-before-grammar",
])("pins compound preflight precedence: %s", async (kind) => {
  const value = input();
  let code: PrepareRitualBundleError["code"] = "INVALID_INPUT";
  if (kind === "getter-before-descriptor") {
    Reflect.set(value.selection.descriptor, "extra", true);
    Object.defineProperty(value.selection, "title", {
      get() {
        throw new Error("synthetic protected getter detail");
      },
    });
  }
  if (kind === "descriptor-before-bounds") {
    Reflect.set(value.selection.descriptor, "outputFormatVersion", "1");
    value.selection.title = "a".repeat(
      RITUAL_BUNDLE_MANIFEST_LIMITS.titleBytes + 1,
    );
    code = "INCOMPLETE";
  }
  if (kind === "binding-before-grammar") {
    const body = raw();
    body.version = 99;
    value.selection.contentJson = JSON.stringify(body);
    code = "SNAPSHOT_MISMATCH";
  }
  await refusal(value, code);
});
it.each(["ascii", "hebrew"])(
  "accepts a title at the exact byte limit (%s)",
  async (kind) => {
    const body = raw();
    body.children = [];
    const value = { selection: selected(body), operationId: f.ids.operation };
    value.selection.title =
      kind === "ascii"
        ? "a".repeat(RITUAL_BUNDLE_MANIFEST_LIMITS.titleBytes)
        : "א".repeat(RITUAL_BUNDLE_MANIFEST_LIMITS.titleBytes / 2);
    expect(Buffer.byteLength(value.selection.title)).toBe(
      RITUAL_BUNDLE_MANIFEST_LIMITS.titleBytes,
    );
    const prepared = await createRitualPublicationPlanBuilderV2(dependencies())(
      value,
    );
    try {
      expect(prepared.manifest.title).toBe(value.selection.title);
    } finally {
      prepared.dispose();
    }
  },
);

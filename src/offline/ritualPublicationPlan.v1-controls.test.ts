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
import type { LegacyRitualImageSource } from "../files/legacyRitualImageCatalog";
import { createPrivateRitualImageCatalog } from "../files/privateRitualImageCatalog";
import type { RitualFileLocator } from "../files/ritualFileLocator";
import type { AuthorizedRitualFile } from "../files/ritualFileService";
import { createStaticRitualImageCatalog } from "../files/staticRitualImageCatalog";
import {
  type PreparedRitualBundle,
  prepareRitualBundle,
} from "./prepareRitualBundle";
import { createRitualAssetPlan } from "./ritualAssetPlan";
import { deriveRitualPublicationIdentity } from "./ritualPublicationIdentity";
import { createRitualPublicationPlanBuilder } from "./ritualPublicationPlan";
import type { RitualPublicationSelection } from "./sqlRitualPublicationSelection";

const trace = vi.hoisted(() => ({ events: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("../files/staticRitualImageCatalog", async (original) => {
  const actual =
    await original<typeof import("../files/staticRitualImageCatalog")>();
  return {
    ...actual,
    createStaticRitualImageCatalog: vi.fn(async (options) => {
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
vi.mock("./prepareRitualBundle", async (original) => {
  const actual = await original<typeof import("./prepareRitualBundle")>();
  return { ...actual, prepareRitualBundle: vi.fn(actual.prepareRitualBundle) };
});

let f: Awaited<ReturnType<typeof createPublicationPlanFixture>>;
beforeAll(async () => {
  f = await createPublicationPlanFixture();
});
afterAll(() => f.dispose());
beforeEach(() => {
  trace.events.length = 0;
  vi.clearAllMocks();
});
const dependencies = () => ({
  publicDirectory: f.publicDirectory,
  environment: {},
  readAuthorizedPrivateFile: f.read,
  loadLegacySources: async () => [],
});

it("pins V1 image-free preparation and static/plan teardown before extraction", async () => {
  const selected = f.selection('{"children":[]}');
  const prepared = await createRitualPublicationPlanBuilder(dependencies())({
    selection: selected,
    operationId: f.ids.operation,
  });
  try {
    expect(prepared.manifest).toStrictEqual({
      version: 1,
      bundleId: deriveRitualPublicationIdentity(f.ids.operation, 0).bundleId,
      ritualId: f.ids.ritual,
      descriptor: selected.descriptor,
      title: selected.title,
      renderedJson: selected.contentJson,
      assets: [],
      occurrences: [],
    });
    expect(trace.events).toEqual([
      "static",
      "plan",
      "dispose-plan",
      "dispose-static",
    ]);
    expect(createStaticRitualImageCatalog).toHaveBeenCalledWith(
      expect.objectContaining({ paths: [] }),
    );
    expect(createPrivateRitualImageCatalog).not.toHaveBeenCalled();
  } finally {
    prepared.dispose();
  }
});
it("pins V1 alias/private occurrences and independent bytes after reverse teardown", async () => {
  const selected = f.selection(f.contentJson);
  const prepared = await createRitualPublicationPlanBuilder(dependencies())({
    selection: selected,
    operationId: f.ids.operation,
  });
  try {
    const identity = deriveRitualPublicationIdentity(f.ids.operation, 2);
    expect(prepared.manifest.renderedJson).toBe(f.contentJson);
    expect(prepared.manifest.descriptor).toStrictEqual(selected.descriptor);
    expect(prepared.manifest.assets).toStrictEqual([
      {
        key: identity.assetKeys[0],
        reference: f.alias,
        sha256: f.hash(f.png),
        mime: "image/png",
        bytes: f.png.length,
        purpose: "read",
      },
      {
        key: identity.assetKeys[1],
        reference: f.privateSource,
        sha256: f.hash(f.png),
        mime: "image/png",
        bytes: f.png.length,
        purpose: "read",
      },
    ]);
    expect(prepared.manifest.occurrences).toStrictEqual([
      {
        path: [0],
        src: f.alias + "#first",
        displayFragment: "#first",
        assetKey: identity.assetKeys[0],
      },
      {
        path: [1],
        src: f.privateSource,
        displayFragment: "",
        assetKey: identity.assetKeys[1],
      },
      {
        path: [2],
        src: f.alias + "#again",
        displayFragment: "#again",
        assetKey: identity.assetKeys[0],
      },
    ]);
    expect(trace.events).toEqual([
      "static",
      "private",
      "plan",
      "dispose-plan",
      "dispose-private",
      "dispose-static",
    ]);
    const first = prepared.copyBytes(identity.assetKeys[0])!;
    expect(first).toStrictEqual(f.png);
    first.fill(0);
    expect(prepared.copyBytes(identity.assetKeys[0])).toStrictEqual(f.png);
    expect(prepared.copyBytes(identity.assetKeys[1])).toStrictEqual(f.png);
  } finally {
    prepared.dispose();
  }
});
it("preserves V1's original late selection/operation reads across private acquisition", async () => {
  let selected = f.selection(f.contentJson),
    reads = 0;
  const input = {
    get selection() {
      reads++;
      return selected;
    },
    operationId: f.ids.operation,
  };
  const deps = dependencies();
  deps.readAuthorizedPrivateFile = async () => {
    selected = {
      ...f.selection(f.contentJson, 5),
      title: "Synthetic late selection",
    };
    input.operationId = f.ids.nextOperation;
    return f.read();
  };
  const prepared = await createRitualPublicationPlanBuilder(deps)(input);
  try {
    expect(reads).toBe(7);
    expect(prepared.manifest.title).toBe("Synthetic late selection");
    expect(prepared.manifest.descriptor).toStrictEqual(selected.descriptor);
    expect(prepared.manifest.bundleId).toBe(
      deriveRitualPublicationIdentity(f.ids.nextOperation, 2).bundleId,
    );
  } finally {
    prepared.dispose();
  }
});
it("keeps private denial as INCOMPLETE and still disposes plan then reverse catalogs", async () => {
  await expect(
    createRitualPublicationPlanBuilder({
      ...dependencies(),
      readAuthorizedPrivateFile: async () => null,
    })({ selection: f.selection(f.contentJson), operationId: f.ids.operation }),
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
it("preserves prepare failure identity and cleanup of the already-created plan", async () => {
  const stop = new Error("synthetic prepare stop");
  vi.mocked(prepareRitualBundle).mockRejectedValueOnce(stop);
  await expect(
    createRitualPublicationPlanBuilder(dependencies())({
      selection: f.selection(f.contentJson),
      operationId: f.ids.operation,
    }),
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
it("cleans only received catalogs when the next catalog factory rejects", async () => {
  const stop = new Error("synthetic catalog stop");
  vi.mocked(createPrivateRitualImageCatalog).mockRejectedValueOnce(stop);
  await expect(
    createRitualPublicationPlanBuilder(dependencies())({
      selection: f.selection(f.contentJson),
      operationId: f.ids.operation,
    }),
  ).rejects.toBe(stop);
  expect(trace.events).toEqual(["static", "dispose-static"]);
  expect(createRitualAssetPlan).not.toHaveBeenCalled();
});

type OriginalFactory = (dependencies: {
  publicDirectory: string;
  environment: Readonly<Record<string, string | undefined>>;
  readAuthorizedPrivateFile(
    locator: RitualFileLocator,
  ): Promise<AuthorizedRitualFile | null>;
  loadLegacySources(
    sha256: readonly string[],
  ): Promise<LegacyRitualImageSource[]>;
}) => (
  input: { selection: RitualPublicationSelection; operationId: string },
  signal?: AbortSignal,
) => Promise<PreparedRitualBundle>;
it("pins the independently stated original public factory API", () => {
  expectTypeOf<
    typeof createRitualPublicationPlanBuilder
  >().toEqualTypeOf<OriginalFactory>();
});

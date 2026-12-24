import { createHash } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as reader from "../doc/ritualReaderV2";
import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import {
  createStaticRitualImageCatalog,
  type StaticRitualImageCatalog,
} from "../files/staticRitualImageCatalog";
import { readProfile2 } from "./fixtures/ritualReadV2";
import { RITUAL_ASSET_INVENTORY_LIMITS } from "./ritualAssetInventory";
import { inventoryRitualAssetJsonV2 } from "./ritualAssetInventoryV2";
import { createRitualAssetPlan, type RitualAssetPlan } from "./ritualAssetPlan";
import { createRitualAssetPlanV2 } from "./ritualAssetPlanV2";
import { RITUAL_BUNDLE_MANIFEST_LIMITS } from "./ritualBundleManifest";

vi.mock("server-only", () => ({}));
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
let catalog: StaticRitualImageCatalog;
const plans: RitualAssetPlan[] = [];
beforeEach(async () => {
  catalog = await createStaticRitualImageCatalog({
    publicDirectory: path.resolve("public"),
    paths: [],
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const plan of plans.splice(0)) plan.dispose();
  catalog.dispose();
});
function source() {
  const raw = readProfile2();
  raw.children = raw.children.filter(
    (node: { type: string }) => node.type !== "img",
  );
  return JSON.stringify(raw);
}
const options = (raw: string) => ({
  contentSha256: hash(raw),
  knownAppOrigins: [] as string[],
  staticCatalog: catalog,
});

it("keeps the old v5 plan and v3 inventory identity for exact unresolved bytes", async () => {
  const raw = source(),
    fetch = vi.spyOn(globalThis, "fetch");
  const old = await createRitualAssetPlan(raw, options(raw));
  plans.push(old);
  const current = await createRitualAssetPlanV2(raw, options(raw));
  plans.push(current);
  expect(current.metadata).toEqual(old.metadata);
  expect(current.metadata).toMatchObject({
    profile: "magickli-ritual-asset-plan-v5",
    inventoryProfile: "magickli-jrt-assets-v3",
    resolutionComplete: true,
    contentSha256: hash(raw),
    assets: [],
    occurrences: [],
    issues: [],
  });
  expect(fetch).not.toHaveBeenCalled();
});
it("delegates in this tick before caller mutation and reads options once", async () => {
  const raw = source(),
    original = options(raw);
  const signal = vi.fn(() => undefined);
  const owned = {
    ...original,
    get signal() {
      return signal();
    },
  };
  const promise = createRitualAssetPlanV2(raw, owned);
  owned.contentSha256 = "0".repeat(64);
  owned.staticCatalog = null as never;
  owned.knownAppOrigins.push("https://later.invalid");
  const result = await promise;
  plans.push(result);
  expect(signal).toHaveBeenCalledTimes(1);
  expect(result.metadata.contentSha256).toBe(hash(raw));
  expect(result.metadata.resolutionComplete).toBe(true);
});

it("retains inherited signal and limits and safely rejects option getter faults", async () => {
  const raw = source();
  const aborted = Object.assign(
    Object.create({ signal: AbortSignal.abort("synthetic private reason") }),
    options(raw),
  );
  await expect(createRitualAssetPlanV2(raw, aborted)).rejects.toMatchObject({
    code: "ABORTED",
    message: "ABORTED",
  });
  const limited = Object.assign(
    Object.create({ limits: { timeoutMs: 0 } }),
    options(raw),
  );
  await expect(createRitualAssetPlanV2(raw, limited)).rejects.toMatchObject({
    code: "INVALID_LIMITS",
  });
  const bad = {
    ...options(raw),
    get limits(): never {
      throw Error("synthetic protected metadata");
    },
  };
  await expect(createRitualAssetPlanV2(raw, bad)).rejects.toMatchObject({
    name: "RitualAssetPlanError",
    code: "INVALID_INPUT",
    message: "INVALID_INPUT",
  });
});
it.each([null, undefined, 42, "{}", "[]", '{"children":[]}', "\uFEFF{}"])(
  "rejects invalid reader input before any catalog lookup (%#)",
  async (raw) => {
    const metadata = vi.fn(() => {
      throw Error("synthetic forbidden catalog access");
    });
    const result = createRitualAssetPlanV2(raw as never, {
      ...options("{}"),
      staticCatalog: {
        get metadata() {
          return metadata();
        },
      } as never,
    });
    expect(result).toBeInstanceOf(Promise);
    await expect(result).rejects.toMatchObject({
      code: "INVALID_INPUT",
      message: "INVALID_INPUT",
    });
    expect(metadata).not.toHaveBeenCalled();
  },
);
it("bounds code units before invoking the reader", async () => {
  const parse = vi.spyOn(reader, "readRitualReaderV2");
  await expect(
    createRitualAssetPlanV2(
      "x".repeat(RITUAL_ASSET_INVENTORY_LIMITS.jsonBytes + 1),
      options("{}"),
    ),
  ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  expect(parse).not.toHaveBeenCalled();
});
it("maps an unexpected reader throw to a source-free rejection", async () => {
  const raw = source();
  vi.spyOn(reader, "readRitualReaderV2").mockImplementationOnce(() => {
    throw Error("synthetic protected text");
  });
  await expect(
    createRitualAssetPlanV2(raw, options(raw)),
  ).rejects.toMatchObject({
    name: "RitualAssetPlanError",
    code: "INVALID_INPUT",
    message: "INVALID_INPUT",
  });
});
it("pins abort, invalid-profile and delegate-limit error precedence", async () => {
  const raw = source(),
    invalid = { ...options(raw), limits: { timeoutMs: 0 } };
  await expect(
    createRitualAssetPlanV2("{}", {
      ...invalid,
      signal: AbortSignal.abort("synthetic private reason"),
    }),
  ).rejects.toMatchObject({ code: "ABORTED", message: "ABORTED" });
  await expect(createRitualAssetPlanV2("{}", invalid)).rejects.toMatchObject({
    code: "INVALID_INPUT",
  });
  await expect(createRitualAssetPlanV2(raw, invalid)).rejects.toMatchObject({
    code: "INVALID_LIMITS",
  });
});
it("pins matching reader/inventory/rendered bounds and larger manifest envelope", () => {
  expect(RITUAL_V2_LIMITS.sourceBytes).toBe(4 * 1024 * 1024);
  expect(RITUAL_ASSET_INVENTORY_LIMITS.jsonBytes).toBe(
    RITUAL_V2_LIMITS.sourceBytes,
  );
  expect(RITUAL_BUNDLE_MANIFEST_LIMITS.renderedBytes).toBe(
    RITUAL_V2_LIMITS.sourceBytes,
  );
  expect(RITUAL_BUNDLE_MANIFEST_LIMITS.manifestBytes).toBe(16 * 1024 * 1024);
});
it("rejects a leading BOM consistently while preserving an embedded BOM", async () => {
  const raw = source(),
    leading = "\uFEFF" + raw;
  expect(reader.readRitualReaderV2(leading)).toBeNull();
  expect(
    inventoryRitualAssetJsonV2(leading, {
      knownAppOrigins: [],
      staticPaths: [],
    }).enumerationComplete,
  ).toBe(false);
  await expect(
    createRitualAssetPlanV2(leading, options(leading)),
  ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  const embedded = JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: {},
    children: [{ type: "text", value: "\uFEFF e\u0301 é 🌍\r\n" }],
  });
  const plan = await createRitualAssetPlanV2(embedded, options(embedded));
  plans.push(plan);
  expect(plan.metadata).toMatchObject({
    resolutionComplete: true,
    contentSha256: hash(embedded),
  });
});

it.each([
  "settings-extra",
  "settings-value",
  "person-child",
  "message-child",
  "binding",
  "declaration",
  "pattern",
  "variant0",
  "variant1",
  "variant2",
  "person-markup",
  "variable-markup",
])(
  "rejects resources in every interpreted grammar position: %s",
  async (position) => {
    const raw = readProfile2();
    const person = raw.children.find(
      (node: { type: string }) => node.type === "person",
    );
    const wrapper = raw.children[1].children.find(
      (node: { type: string }) => node.type === "message",
    );
    const message = wrapper.message;
    const image = { type: "img", src: "https://synthetic.invalid/hidden.svg" };
    const markup = {
      type: "markup",
      kind: "standalone",
      name: "img",
      options: {
        "u:id": { type: "literal", value: "Hidden0000000001" },
        src: { type: "literal", value: image.src },
      },
    };
    if (position === "settings-extra")
      raw.participantFallbacks.stolistes.children = [image];
    if (position === "settings-value")
      raw.participantFallbacks.stolistes.subject = image;
    if (position === "person-child") person.children = [image];
    if (position === "message-child") wrapper.children = [image];
    if (position === "binding")
      message.bindings.candidateVerb.children = [image];
    if (position === "declaration")
      message.model.declarations[0].value.functionRef.options = {
        src: { type: "literal", value: image.src },
      };
    if (position === "pattern") {
      message.model = {
        type: "message",
        declarations: [],
        pattern: ["Literal ", markup],
      };
      message.bindings = {};
    }
    if (position.startsWith("variant"))
      message.model.variants[Number(position.slice(-1))].value.push(markup);
    if (position === "person-markup")
      message.model.variants[0].value[0].options.src = {
        type: "literal",
        value: image.src,
      };
    if (position === "variable-markup")
      message.model.variants[0].value[2].options.src = {
        type: "literal",
        value: image.src,
      };
    const json = JSON.stringify(raw);
    expect(reader.readRitualReaderV2(json)).toBeNull();
    expect(
      inventoryRitualAssetJsonV2(json, {
        knownAppOrigins: [],
        staticPaths: [],
      }),
    ).toMatchObject({
      enumerationComplete: false,
      issues: [{ code: "unsupported-reader-profile", path: [] }],
    });
    const metadata = vi.fn(() => {
      throw Error("forbidden catalog work");
    });
    await expect(
      createRitualAssetPlanV2(json, {
        ...options(json),
        staticCatalog: {
          get metadata() {
            return metadata();
          },
        } as never,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(metadata).not.toHaveBeenCalled();
  },
);

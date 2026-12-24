import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "../doc/ritualReaderV2";
import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import { readManifest2 } from "./fixtures/ritualReadV2";
import {
  prepareRitualReaderView,
  verifyRitualReaderAsset,
} from "./ritualReaderView";
import type { RitualBundle, RitualBundleV2 } from "./storage";

function fixture(): RitualBundleV2 {
  const data = readManifest2();
  return {
    version: 2,
    ownerId: data.request.expectedActorId,
    ritualId: data.request.ritualId,
    bundleId: data.manifest.bundleId,
    manifestSha256: data.manifestSha256,
    title: data.manifest.title,
    renderedJson: data.manifest.renderedJson,
    renderedSha256: data.manifest.descriptor.contentSha256,
    rendererFormat: "jrt-v2",
    assets: data.manifest.assets,
    occurrences: data.manifest.occurrences,
  };
}
function urls(bundle = fixture()) {
  return new Map(
    bundle.assets.map((asset) => [
      asset.key,
      "blob:https://synthetic.invalid/verified",
    ]),
  );
}
it("binds original raw paths before a root participant expands and preserves input bytes", () => {
  const bundle = fixture();
  bundle.occurrences[0].displayFragment = "#synthetic";
  const before = structuredClone(bundle);
  const prepared = prepareRitualReaderView(bundle)!;
  expect(prepared.assets).toEqual(bundle.assets);
  const bound = prepared.bind(urls(bundle));
  expect(bound?.version).toBe(2);
  if (bound?.version !== 2) throw Error("Expected profile2");
  const raw = JSON.parse(bound.contentJson);
  const index = bundle.occurrences[0].path[0];
  expect(raw.children[index].src).toBe(
    "blob:https://synthetic.invalid/verified#synthetic",
  );
  const rendered = materializeRitualReaderV2(
    readRitualReaderV2(bound.contentJson)!,
  );
  expect(
    rendered.document.children.findIndex(
      (node) =>
        !!node &&
        typeof node === "object" &&
        !Array.isArray(node) &&
        node.type === "img",
    ),
  ).toBeGreaterThan(index);
  expect(bundle).toEqual(before);
});
it("requires original raw2 unique keys before serialization can erase them", () => {
  const bundle = fixture();
  bundle.renderedJson = bundle.renderedJson.replace(
    '"version":2',
    '"version":2,"version":2',
  );
  expect(JSON.parse(bundle.renderedJson).version).toBe(2);
  expect(prepareRitualReaderView(bundle)).toBeNull();
});
it("preserves legacy JSON parse policy and accepts a typeless root", () => {
  const bundle: RitualBundle = {
    ...fixture(),
    version: 1,
    rendererFormat: "jrt-v1",
    assets: [],
    occurrences: [],
    renderedJson: '{"children":[],"children":[{"type":"text","value":"last"}]}',
  };
  expect(prepareRitualReaderView(bundle)?.bind(new Map())).toEqual({
    version: 1,
    document: { children: [{ type: "text", value: "last" }] },
  });
  for (const renderedJson of ["null", "[]", "false", "{invalid"])
    expect(prepareRitualReaderView({ ...bundle, renderedJson })).toBeNull();
});
it("reads each referenced key once and rejects source-purpose, unknown and ambiguous keys", () => {
  const bundle = fixture();
  const second = { ...bundle.occurrences[0], path: [1] };
  bundle.occurrences.push(second);
  expect(prepareRitualReaderView(bundle)?.assets).toHaveLength(1);
  expect(prepareRitualReaderView({ ...bundle, assets: [] })).toBeNull();
  expect(
    prepareRitualReaderView({
      ...bundle,
      assets: [...bundle.assets, bundle.assets[0]],
    }),
  ).toBeNull();
  const legacy: RitualBundle = {
    ...bundle,
    version: 1,
    rendererFormat: "jrt-v1",
    assets: bundle.assets.map((a) => ({ ...a, purpose: "source" })),
  };
  expect(prepareRitualReaderView(legacy)).toBeNull();
});
it.each(["missing-url", "src", "path", "nonobject", "duplicate"] as const)(
  "withholds the whole view for %s occurrence defects",
  (kind) => {
    const bundle = fixture();
    if (kind === "src") bundle.occurrences[0].src = "/wrong.svg";
    if (kind === "path") bundle.occurrences[0].path = [-1];
    if (kind === "nonobject") bundle.occurrences[0].path = [0, 0];
    if (kind === "duplicate")
      bundle.occurrences.push(structuredClone(bundle.occurrences[0]));
    expect(
      prepareRitualReaderView(bundle)?.bind(
        kind === "missing-url" ? new Map() : urls(bundle),
      ),
    ).toBeNull();
  },
);
it("fails closed when origin-dependent URL growth exceeds the original UTF8 bound", () => {
  const bundle = fixture();
  const raw = JSON.parse(bundle.renderedJson);
  raw.children.push({ type: "text", value: "" });
  const base = JSON.stringify(raw);
  raw.children.at(-1).value = "X".repeat(
    RITUAL_V2_LIMITS.sourceBytes - Buffer.byteLength(base),
  );
  bundle.renderedJson = JSON.stringify(raw);
  expect(Buffer.byteLength(bundle.renderedJson)).toBe(
    RITUAL_V2_LIMITS.sourceBytes,
  );
  expect(readRitualReaderV2(bundle.renderedJson)).not.toBeNull();
  const prepared = prepareRitualReaderView(bundle);
  expect(prepared).not.toBeNull();
  expect(prepared?.bind(urls(bundle))).toBeNull();
});
it("mints the same verified bytes with captured MIME even if stored Blob.type differs", async () => {
  const captured = fixture().assets[0];
  const blob = new Blob(["<svg/>"], { type: "text/plain" });
  const read = vi.spyOn(blob, "arrayBuffer");
  const verified = await verifyRitualReaderAsset(blob, captured);
  expect(await verified?.text()).toBe("<svg/>");
  expect(verified?.type).toBe("image/svg+xml");
  expect(read).toHaveBeenCalledOnce();
});
it.each(["size", "hash", "read"] as const)(
  "rejects captured asset %s failure",
  async (kind) => {
    const captured = fixture().assets[0];
    const blob = new Blob([kind === "size" ? "short" : "<svg/>"], {
      type: captured.mime,
    });
    if (kind === "hash")
      captured.sha256 = createHash("sha256").update("other").digest("hex");
    if (kind === "read")
      vi.spyOn(blob, "arrayBuffer").mockRejectedValueOnce(Error("synthetic"));
    expect(await verifyRitualReaderAsset(blob, captured)).toBeNull();
  },
);

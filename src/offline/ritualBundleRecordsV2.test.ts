import { afterEach, beforeEach, expect, expectTypeOf, it, vi } from "vitest";
import {
  createLegacyRitualEvidenceCase,
  createRitualBundleEvidenceFixture,
  EVIDENCE_TIME,
  evidenceId,
  ritualBundleEvidenceRecords,
} from "../../tests/ritualBundleEvidence";
import type { RitualBundleManifestV2 } from "./ritualBundleManifest";
import {
  bundleTextSha256 as hash,
  type RitualBundleAssetReservation,
  ritualBundleRequestHash,
} from "./ritualBundlePublication";
import {
  decodeRitualBundleRecords,
  decodeRitualBundleRecordsV2,
} from "./ritualBundleRecords";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";

vi.mock("server-only", () => ({}));
let fixture: Awaited<ReturnType<typeof createRitualBundleEvidenceFixture>>;
let records: ReturnType<typeof ritualBundleEvidenceRecords>;
beforeEach(async () => {
  fixture = await createRitualBundleEvidenceFixture({ version: 2 });
  records = ritualBundleEvidenceRecords(fixture, true);
});
afterEach(() => {
  vi.restoreAllMocks();
  fixture.dispose();
});
const decode = () =>
  decodeRitualBundleRecordsV2(records.intent, records.rows, records.marker);
function updatePlan(change: (plan: Record<string, unknown>) => void) {
  const plan = JSON.parse(records.intent.planJson);
  change(plan);
  records.intent.planJson = JSON.stringify(plan);
  records.intent.planSha256 = hash(records.intent.planJson);
  records.intent.requestHash = ritualBundleRequestHash(records.intent);
}
function updateManifest(change: (manifest: Record<string, unknown>) => void) {
  const manifest = JSON.parse(records.intent.manifestJson);
  change(manifest);
  records.intent.manifestJson = JSON.stringify(manifest);
  records.intent.manifestSha256 = hash(records.intent.manifestJson);
  records.intent.requestHash = ritualBundleRequestHash(records.intent);
}
function rebindContent(contentJson: string) {
  const { intent } = records;
  const descriptor = createRitualRenderDescriptorV2(
    {
      ...fixture.parent,
      currentCompiledArtifactId: fixture.parent.currentCompiledArtifactId!,
    },
    { contentSha256: hash(contentJson) },
  );
  intent.contentSha256 = descriptor.contentSha256;
  intent.descriptorSha256 = descriptor.descriptorSha256;
  updateManifest((manifest) => {
    manifest.renderedJson = contentJson;
    manifest.descriptor = descriptor;
  });
  updatePlan((plan) => {
    plan.contentSha256 = descriptor.contentSha256;
  });
}
function updateReceipt(change: (receipt: Record<string, unknown>) => void) {
  const receipt = JSON.parse(records.rows[0].receiptJson!);
  change(receipt);
  records.rows[0].receiptJson = JSON.stringify(receipt);
  records.rows[0].receiptSha256 = hash(records.rows[0].receiptJson!);
}

it.each([false, true])(
  "decodes actual prepared2 pending/completed evidence: %s",
  async (completed) => {
    records = ritualBundleEvidenceRecords(fixture, completed);
    const result = await decode();
    expect(result?.manifest).toEqual(fixture.prepared.manifest);
    expect(result?.reservations).toHaveLength(2);
    expect(Object.keys(result!)).toEqual(["manifest", "reservations"]);
    expect(result?.reservations.map((row) => row.key)).toEqual(
      fixture.prepared.manifest.assets.map((asset) => asset.key),
    );
    expectTypeOf(result).toEqualTypeOf<{
      manifest: RitualBundleManifestV2;
      reservations: RitualBundleAssetReservation[];
    } | null>();
    // @ts-expect-error Default decoder/publisher slots remain version 1.
    const legacy: Awaited<ReturnType<typeof decodeRitualBundleRecords>> =
      result;
    void legacy;
    expect(
      await decodeRitualBundleRecords(
        records.intent,
        records.rows,
        records.marker,
      ),
    ).toBeNull();
  },
);
it("retains real planner private-image provenance in current evidence", async () => {
  const other = await createRitualBundleEvidenceFixture({
    version: 2,
    privateImage: true,
    offset: 100,
  });
  try {
    const saved = ritualBundleEvidenceRecords(other, true);
    expect(
      JSON.parse(saved.intent.planJson).assets[0].provenance,
    ).toMatchObject({ kind: "private-ritual", ritualId: other.parent.id });
    expect(
      (
        await decodeRitualBundleRecordsV2(
          saved.intent,
          saved.rows,
          saved.marker,
        )
      )?.manifest,
    ).toEqual(other.prepared.manifest);
  } finally {
    other.dispose();
  }
});
it("owns every source record before asynchronous hashing", async () => {
  const expected = structuredClone(records),
    promise = decode();
  records.intent.manifestJson = "{}";
  records.intent.planJson = "{}";
  records.intent.currentRevisionId = evidenceId(990);
  records.rows[0].objectKey = "late";
  records.rows[0].verifiedAt!.setTime(0);
  records.marker!.publishedAt.setTime(0);
  const result = await promise;
  expect(result?.manifest).toEqual(fixture.prepared.manifest);
  expect(result?.reservations[0].objectKey).toBe(expected.rows[0].objectKey);
  expect(Object.isFrozen(result?.manifest)).toBe(true);
  expect(Object.isFrozen(result?.manifest.assets[0])).toBe(true);
});
it("requires a compiled artifact explicitly", async () => {
  records.intent.currentCompiledArtifactId = null;
  expect(await decode()).toBeNull();
});
it.each([
  "ritual",
  "revision",
  "artifact",
  "parent-version",
  "content",
  "domain",
])("rejects stored descriptor binding changes: %s", async (kind) => {
  records = ritualBundleEvidenceRecords(fixture);
  const { intent } = records;
  if (kind === "ritual") intent.ritualId = evidenceId(991);
  if (kind === "revision") intent.currentRevisionId = evidenceId(992);
  if (kind === "artifact") intent.currentCompiledArtifactId = evidenceId(993);
  if (kind === "parent-version") intent.parentVersion++;
  if (kind === "content") intent.contentSha256 = "c".repeat(64);
  if (kind === "domain") {
    const wrong = createRitualRenderDescriptor(fixture.parent, {
      contentSha256: intent.contentSha256,
    });
    intent.descriptorSha256 = wrong.descriptorSha256;
    updateManifest((manifest) => {
      (manifest.descriptor as Record<string, unknown>).descriptorSha256 =
        wrong.descriptorSha256;
    });
  }
  expect(await decode()).toBeNull();
});
it.each([
  "version1",
  "version3",
  "descriptor1",
  "descriptor-number",
  "body1",
  "person",
  "variant",
  "leading-bom",
])(
  "rejects cross-profile or invalid reader bytes with intact hashes: %s",
  async (kind) => {
    if (kind === "version1" || kind === "version3")
      updateManifest((manifest) => {
        manifest.version = kind === "version1" ? 1 : 3;
      });
    else if (kind === "descriptor1" || kind === "descriptor-number")
      updateManifest((manifest) => {
        (manifest.descriptor as Record<string, unknown>).outputFormatVersion =
          kind === "descriptor1" ? "1" : 2;
      });
    else {
      const raw = JSON.parse(fixture.prepared.manifest.renderedJson);
      if (kind === "person")
        raw.children.find(
          (node: { type: string }) => node.type === "person",
        ).unexpected = "not permitted";
      if (kind === "variant")
        raw.children[1].children
          .find((node: { type: string }) => node.type === "message")
          .message.model.variants[2].value.push({
            type: "markup",
            kind: "standalone",
            name: "img",
            options: {
              "u:id": { type: "literal", value: "Hidden0000000001" },
              src: {
                type: "literal",
                value: "https://synthetic.invalid/hidden.svg",
              },
            },
          });
      const contentJson =
        kind === "body1"
          ? JSON.stringify({ children: raw.children })
          : (kind === "leading-bom" ? "\uFEFF" : "") + JSON.stringify(raw);
      rebindContent(contentJson);
    }
    expect(await decode()).toBeNull();
  },
);
it.each([
  "historical",
  "profile",
  "inventory",
  "private-key",
  "issues",
  "plan-hash",
  "manifest-hash",
  "request-hash",
])(
  "rejects unsupported or corrupt plan/publication evidence: %s",
  async (kind) => {
    if (kind === "plan-hash") records.intent.planSha256 = "a".repeat(64);
    else if (kind === "manifest-hash")
      records.intent.manifestSha256 = "a".repeat(64);
    else if (kind === "request-hash")
      records.intent.requestHash = "a".repeat(64);
    else
      updatePlan((plan) => {
        if (kind === "historical") {
          plan.profile = "magickli-ritual-asset-plan-v4";
          plan.inventoryProfile = "magickli-jrt-assets-v2";
          delete plan.privateCatalogSha256;
        }
        if (kind === "profile") plan.profile = "unsupported";
        if (kind === "inventory")
          plan.inventoryProfile = "magickli-jrt-assets-v2";
        if (kind === "private-key") delete plan.privateCatalogSha256;
        if (kind === "issues") plan.issues = [{ code: "unresolved", path: [] }];
      });
    expect(await decode()).toBeNull();
  },
);
it.each([
  "missing",
  "reversed",
  "duplicate",
  "coverage",
  "src",
  "asset-facts",
  "location",
])("rejects asset or occurrence disagreement: %s", async (kind) => {
  if (kind === "missing") records.rows.pop();
  if (kind === "reversed") records.rows.reverse();
  if (kind === "duplicate") records.rows[1] = { ...records.rows[0] };
  if (kind === "coverage")
    updatePlan((plan) => {
      (plan.occurrences as unknown[]).pop();
    });
  if (kind === "src")
    updatePlan((plan) => {
      (plan.occurrences as { src: string }[])[0].src += "late";
    });
  if (kind === "asset-facts")
    updatePlan((plan) => {
      (plan.assets as { decodedPixels: number }[])[0].decodedPixels++;
    });
  if (kind === "location")
    records.rows[1].objectKey = records.rows[0].objectKey;
  expect(await decode()).toBeNull();
});
it.each([
  "claim",
  "receipt-hash",
  "verified-after-publish",
  "completion-bound",
  "marker",
  "pending-receipt",
])("preserves claim/receipt/completion fences: %s", async (kind) => {
  if (kind === "claim")
    updateReceipt((receipt) => {
      receipt.claimId = evidenceId(994);
    });
  if (kind === "receipt-hash") records.rows[0].receiptSha256 = "d".repeat(64);
  if (kind === "verified-after-publish") {
    updateReceipt((receipt) => {
      receipt.verifiedAtMs = EVIDENCE_TIME + 20;
    });
    records.rows[0].verifiedAt = new Date(EVIDENCE_TIME + 20);
  }
  if (kind === "completion-bound")
    records.marker!.publishedAt = records.intent.completedAt = new Date(
      EVIDENCE_TIME + 120_000,
    );
  if (kind === "marker") records.marker!.currentRevisionId = evidenceId(995);
  if (kind === "pending-receipt") {
    records.intent.completedAt = null;
    records.marker = undefined;
  }
  expect(await decode()).toBeNull();
});
it("returns only safe null for noncloneable records", async () => {
  Reflect.set(records.intent, "unexpected", () => "synthetic protected data");
  expect(await decode()).toBeNull();
});
it("accepts a newly reserved unclaimed V2 intent", async () => {
  records = ritualBundleEvidenceRecords(fixture);
  records.intent.claimId = null;
  records.intent.claimStartedAt = null;
  records.intent.claimExpiresAt = null;
  expect((await decode())?.manifest).toEqual(fixture.prepared.manifest);
});
it("refuses actual V1 evidence through the fixed V2 decoder", async () => {
  const old = await createLegacyRitualEvidenceCase("completed");
  try {
    expect(
      await decodeRitualBundleRecordsV2(
        old.records.intent,
        old.records.rows,
        old.records.marker,
      ),
    ).toBeNull();
  } finally {
    old.fixture.dispose();
  }
});
it("positively controls valid unindented content rebinding", async () => {
  const contentJson = JSON.stringify(
    JSON.parse(fixture.prepared.manifest.renderedJson),
  );
  expect(contentJson).not.toBe(fixture.prepared.manifest.renderedJson);
  rebindContent(contentJson);
  const result = await decode();
  expect(result?.manifest.renderedJson).toBe(contentJson);
  expect(result?.manifest.descriptor.contentSha256).toBe(hash(contentJson));
});

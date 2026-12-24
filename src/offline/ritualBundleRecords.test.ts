import { expect, expectTypeOf, it, vi } from "vitest";
import {
  createLegacyRitualEvidenceCase,
  LEGACY_EVIDENCE_CASES,
} from "../../tests/ritualBundleEvidence";
import golden from "./fixtures/ritualBundleRecordsV1Golden.json";
import type { RitualBundleManifestV1 } from "./ritualBundleManifest";
import {
  bundleTextSha256,
  type RitualBundleAssetReservation,
  ritualBundleRequestHash,
} from "./ritualBundlePublication";
import { decodeRitualBundleRecords } from "./ritualBundleRecords";

vi.mock("server-only", () => ({}));

// Captured from the unchanged V1 decoder at f9777f9c before core extraction.
// Every byte and ID is synthetic; private catalogs are trusted test ports only.
it.each(LEGACY_EVIDENCE_CASES)(
  "preserves literal V1 %s decoder bytes",
  async (name) => {
    const { fixture, records } = await createLegacyRitualEvidenceCase(name);
    try {
      const decoded = await decodeRitualBundleRecords(
        records.intent,
        records.rows,
        records.marker,
      );
      expect(JSON.stringify(decoded)).toBe(JSON.stringify(golden[name]));
      expectTypeOf(decoded).toEqualTypeOf<{
        manifest: RitualBundleManifestV1;
        reservations: RitualBundleAssetReservation[];
      } | null>();
      if (name === "archive")
        expect(records.intent.currentCompiledArtifactId).toBeNull();
      if (name === "private")
        expect(
          JSON.parse(records.intent.planJson).assets[0].provenance.kind,
        ).toBe("private-ritual");
    } finally {
      fixture.dispose();
    }
  },
);

it("retains the V1 historical exclusion of private provenance", async () => {
  const { fixture, records } = await createLegacyRitualEvidenceCase("private");
  try {
    const plan = JSON.parse(records.intent.planJson);
    plan.profile = "magickli-ritual-asset-plan-v4";
    plan.inventoryProfile = "magickli-jrt-assets-v2";
    delete plan.privateCatalogSha256;
    records.intent.planJson = JSON.stringify(plan);
    records.intent.planSha256 = bundleTextSha256(records.intent.planJson);
    records.intent.requestHash = ritualBundleRequestHash(records.intent);
    expect(
      await decodeRitualBundleRecords(
        records.intent,
        records.rows,
        records.marker,
      ),
    ).toBeNull();
  } finally {
    fixture.dispose();
  }
});

it("owns intent, rows and completion before asynchronous parsing", async () => {
  const { fixture, records } =
    await createLegacyRitualEvidenceCase("completed");
  try {
    const promise = decodeRitualBundleRecords(
      records.intent,
      records.rows,
      records.marker,
    );
    records.intent.manifestJson = "{}";
    records.intent.planJson = "{}";
    records.rows[0].objectKey = "changed";
    records.rows[0].verifiedAt!.setTime(0);
    records.marker!.publishedAt.setTime(0);
    expect(JSON.stringify(await promise)).toBe(
      JSON.stringify(golden.completed),
    );
  } finally {
    fixture.dispose();
  }
});

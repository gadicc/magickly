import { describe, expect, it } from "vitest";
import {
  captureRitualUpgradePreviewInputV2,
  isRitualUpgradePreviewScopeV2,
  type RitualUpgradePreviewInputV2,
  ritualUpgradePreviewSourceStatusV2,
  ritualUpgradeProjectionPreviewV2,
  sameRitualUpgradePreviewInputV2,
} from "./ritualUpgradePreviewV2";

const input: RitualUpgradePreviewInputV2 = {
  viewerId: "019a0000-0000-7000-8000-000000000001",
  accessGeneration: "synthetic-access-a",
  ritualId: "019a0000-0000-7000-8000-000000000002",
  baseRevisionId: "019a0000-0000-7000-8000-000000000003",
  baseVersion: 7,
  title: "Synthetic stored title",
  storedSemanticV1Json:
    ' \r\n{"format":"magickli-ritual","version":1,"nodes":[]}\r\n',
};

describe("local upgrade preview ownership", () => {
  it("captures exact primitives without changing the caller or stored text", () => {
    const source = { ...input };
    const snapshot = captureRitualUpgradePreviewInputV2(source);
    expect(snapshot).toEqual(input);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(source)).toBe(false);
    expect(sameRitualUpgradePreviewInputV2(snapshot, { ...input })).toBe(true);
    source.title = "Another display title";
    expect(snapshot.title).toBe(input.title);
    expect(sameRitualUpgradePreviewInputV2(snapshot, source)).toBe(false);
    for (const [field, value] of Object.entries({
      viewerId: input.ritualId,
      accessGeneration: "synthetic-access-b",
      ritualId: input.viewerId,
      baseRevisionId: input.viewerId,
      baseVersion: 8,
      storedSemanticV1Json: input.storedSemanticV1Json.trim(),
    }))
      expect(
        sameRitualUpgradePreviewInputV2(snapshot, { ...input, [field]: value }),
      ).toBe(false);
  });

  it("validates viewer/load identity independently of the supplied source", () => {
    expect(isRitualUpgradePreviewScopeV2(input)).toBe(true);
    expect(
      isRitualUpgradePreviewScopeV2({
        ...input,
        storedSemanticV1Json: "not JSON",
      }),
    ).toBe(true);
    for (const change of [
      { viewerId: "not-an-account" },
      { ritualId: "019A0000-0000-7000-8000-000000000002" },
      { baseRevisionId: "" },
      { baseVersion: -0 },
      { baseVersion: Number.MAX_SAFE_INTEGER + 1 },
      { accessGeneration: "" },
      { accessGeneration: "a".repeat(129) },
      { accessGeneration: "a\0b" },
      { title: "a".repeat(501) },
      { title: "broken\ud800" },
    ])
      expect(isRitualUpgradePreviewScopeV2({ ...input, ...change })).toBe(
        false,
      );
  });

  it("uses the named UTF-8 envelope and refuses lossy original strings", () => {
    const limit = 4 * 1024 * 1024;
    expect(ritualUpgradePreviewSourceStatusV2("a".repeat(limit))).toBe("ready");
    expect(ritualUpgradePreviewSourceStatusV2("a".repeat(limit + 1))).toBe(
      "source-limit",
    );
    expect(ritualUpgradePreviewSourceStatusV2("א".repeat(limit / 2 + 1))).toBe(
      "source-limit",
    );
    expect(ritualUpgradePreviewSourceStatusV2("א".repeat(limit / 2))).toBe(
      "ready",
    );
    expect(ritualUpgradePreviewSourceStatusV2("broken\ud800")).toBe(
      "invalid-text",
    );
    // Escaped JSON code units are ordinary ASCII in the supplied stored string.
    expect(
      ritualUpgradePreviewSourceStatusV2(String.raw`{"text":"\ud800"}`),
    ).toBe("ready");
  });

  it("bounds only the displayed projection and keeps a scalar boundary", () => {
    const projection = `${"a".repeat(32 * 1024 - 1)}🌍\nשלום`;
    const preview = ritualUpgradeProjectionPreviewV2(projection);
    expect(preview.text).toBe("a".repeat(32 * 1024 - 1));
    expect(preview.truncated).toBe(true);
    expect(preview.bytes).toBe(new TextEncoder().encode(projection).byteLength);
    expect(projection.endsWith("🌍\nשלום")).toBe(true);
    expect(ritualUpgradeProjectionPreviewV2("שלום\n")).toEqual({
      text: "שלום\n",
      truncated: false,
      bytes: 9,
    });
  });
});

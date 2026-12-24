import { describe, expect, it, vi } from "vitest";
import { semanticSourceFixture } from "../../tests/fixtures/sqlSemanticSourceV2";
import { createUuidV7 } from "../lib/ids";
import { parseSqlRitualSourceDelivery } from "./sqlEditorContract";
import {
  captureSqlSemanticSourceV2,
  parseSqlSemanticSourceDeliveryV2,
  parseSqlSemanticSourceRequestV2,
  SQL_SEMANTIC_SOURCE_V2_BYTES,
} from "./sqlSemanticSourceV2Contract";

const transport = { status: 200, sameOrigin: true, uncached: true };

describe("semantic-source protocol2", () => {
  it.each(["1", "2"] as const)(
    "preserves exact saved semantic%s TEXT without changing the legacy Pug contract",
    (version) => {
      const f = semanticSourceFixture(version);
      expect(parseSqlSemanticSourceRequestV2(f.request)).toEqual(f.request);
      expect(
        parseSqlSemanticSourceDeliveryV2(f.request, f.delivery, transport),
      ).toEqual({ permission: f.permission, source: f.source });
      expect(
        parseSqlRitualSourceDelivery(
          { ...f.request, version: 1 },
          f.delivery,
          transport,
        )?.source,
      ).toBeNull();
      expect(
        parseSqlSemanticSourceRequestV2({ ...f.request, version: 1 }),
      ).toBeNull();
      expect(
        parseSqlSemanticSourceRequestV2({ ...f.request, future: true }),
      ).toBeNull();
      expect(
        parseSqlSemanticSourceRequestV2({
          ...f.request,
          expectedActorId: "legacy-user",
        }),
      ).toBeNull();
      const invalid = { ...f.request };
      const getter = vi.fn(() => f.request.requestId);
      Object.defineProperty(invalid, "requestId", {
        enumerable: true,
        get: getter,
      });
      expect(parseSqlSemanticSourceRequestV2(invalid)).toBeNull();
      expect(getter).not.toHaveBeenCalled();
    },
  );

  it("retains a structurally broken original for export, with independent UTF8 source bounds", () => {
    const f = semanticSourceFixture();
    const broken = { ...f.source, source: '{"version":1,"version":1}\r\n' };
    expect(captureSqlSemanticSourceV2(broken)).toEqual(broken);
    const exact = {
      ...f.source,
      source: "é".repeat(SQL_SEMANTIC_SOURCE_V2_BYTES / 2),
    };
    expect(captureSqlSemanticSourceV2(exact)?.source).toBe(exact.source);
    expect(
      captureSqlSemanticSourceV2({ ...exact, source: exact.source + "é" }),
    ).toBeNull();
    expect(
      parseSqlSemanticSourceRequestV2({
        ...f.request,
        expectedActorId: "019A0000-0000-7000-8000-000000000001",
      }),
    ).toBeNull();
    expect(
      parseSqlSemanticSourceRequestV2({
        ...f.request,
        ritualId: "019A0000-0000-7000-8000-000000000001",
      }),
    ).toBeNull();
    for (const source of ["bad\ud800", "bad\0text"])
      expect(captureSqlSemanticSourceV2({ ...f.source, source })).toBeNull();
    for (const unsupported of [
      { ...f.source, sourceFormat: "magickli-pug-shortcuts" },
      { ...f.source, sourceFormatVersion: "3" },
      { ...f.source, parentVersion: -0 },
      { ...f.source, extra: true },
    ])
      expect(captureSqlSemanticSourceV2(unsupported)).toBeNull();
  });

  it.each([
    ["missing usable title", null, null],
    ["500 UTF16 units", "x".repeat(500), "x".repeat(500)],
    ["501 UTF16 units", "x".repeat(501), null],
    ["300 astral characters", "🌍".repeat(300), null],
    ["2000 UTF8 bytes", "é".repeat(1000), null],
  ])(
    "retains exact source with %s independently of host title usability",
    (_label, title, expected) => {
      const f = semanticSourceFixture();
      const parsed = parseSqlSemanticSourceDeliveryV2(
        f.request,
        { ...f.delivery, source: { ...f.source, title } },
        transport,
      );
      expect(parsed).toEqual({
        permission: f.permission,
        source: { ...f.source, title: expected },
      });
      expect(parsed?.source?.source).toBe(f.source.source);
    },
  );

  it("refuses malformed title transport without manufacturing a denial or an empty ritual", () => {
    const f = semanticSourceFixture();
    const { title: _title, ...missing } = f.source;
    for (const source of [
      missing,
      { ...f.source, title: "é".repeat(1000) + "a" },
      { ...f.source, title: "bad\ud800" },
      { ...f.source, title: "bad\0" },
    ]) {
      const parsed = parseSqlSemanticSourceDeliveryV2(
        f.request,
        { ...f.delivery, source },
        transport,
      );
      expect(parsed?.permission.kind).toBe("temporarily-unavailable");
      expect(parsed?.source).toBeNull();
    }
  });

  it("requires bound uncached transport and the final source-edit revision/version", () => {
    const f = semanticSourceFixture();
    for (const acceptance of [
      { ...transport, status: 403 },
      { ...transport, sameOrigin: false },
      { ...transport, uncached: false },
    ])
      expect(
        parseSqlSemanticSourceDeliveryV2(f.request, f.delivery, acceptance)
          ?.permission.kind,
      ).toBe("temporarily-unavailable");
    for (const body of [
      null,
      { ...f.delivery, version: 1 },
      { ...f.delivery, ownerId: createUuidV7() },
      { ...f.delivery, requestId: createUuidV7() },
      { ...f.delivery, ritualId: createUuidV7() },
      { ...f.delivery, source: { ...f.source, revisionId: createUuidV7() } },
      { ...f.delivery, source: { ...f.source, parentVersion: 5 } },
      {
        ...f.delivery,
        source: { ...f.source, sourceFormatVersion: "unknown" },
      },
    ]) {
      const parsed = parseSqlSemanticSourceDeliveryV2(
        f.request,
        body,
        transport,
      );
      expect(parsed?.source).toBeNull();
      expect(parsed?.permission.kind).toBe("temporarily-unavailable");
    }
    if (f.permission.kind !== "granted") throw Error("Expected fixture grant");
    expect(
      parseSqlSemanticSourceDeliveryV2(
        f.request,
        {
          ...f.delivery,
          permission: {
            ...f.permission,
            grant: { ...f.permission.grant, sourceEdit: false },
            editor: null,
          },
        },
        transport,
      )?.source,
    ).toBeNull();
  });

  it("preserves a valid explicit denial with no source, never an invalid synthetic denial", () => {
    const f = semanticSourceFixture();
    const denied = {
      version: 1,
      requestId: f.request.requestId,
      ownerId: f.request.expectedActorId,
      ritualId: f.request.ritualId,
      kind: "denied",
    };
    expect(
      parseSqlSemanticSourceDeliveryV2(
        f.request,
        { ...f.delivery, permission: denied, source: null },
        transport,
      ),
    ).toEqual({ permission: denied, source: null });
    expect(
      parseSqlSemanticSourceDeliveryV2(
        f.request,
        { ...f.delivery, permission: denied },
        transport,
      )?.permission.kind,
    ).toBe("temporarily-unavailable");
  });
});

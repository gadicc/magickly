import { afterEach, describe, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import historic from "./fixtures/ritualUpgradeOperationV1.json";
import * as sourceBounds from "./ritualSourceIdentityContract";
import {
  confirmRitualUpgradeOperationV2,
  prepareRitualUpgradeOperationV2,
  type RitualUpgradeOperationInputV2,
  type RitualUpgradeOperationV2,
  readRitualUpgradeOperationV2,
} from "./ritualUpgradeOperationV2";
import * as upgrade from "./ritualUpgradeV2";
import * as wire from "./sqlEditorContract";
import { SQL_RITUAL_WRITE_MESSAGES } from "./sqlWriteContract";

afterEach(() => vi.restoreAllMocks());

type MutableInput = {
  -readonly [Key in keyof RitualUpgradeOperationInputV2]: RitualUpgradeOperationInputV2[Key];
};
function fixture(): MutableInput {
  const originalSource =
    '{\r\n "format": "magickli-ritual", "version": 1,\r\n "nodes": [{"kind":"text","text":"Frater Stolistes, he keeps his wand. 🌍 שלום.\u2028\u2029"}]\r\n}\r\n';
  const prepared = upgrade.prepareRitualUpgradeV2(originalSource);
  if (prepared.status !== "prepared") throw Error("Invalid synthetic fixture");
  return {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 7,
    originalSource,
    candidateSource: prepared.documentJson,
    operationId: createUuidV7(),
    createdAt: 123,
  };
}
const accepted = (operation: RitualUpgradeOperationV2) => ({
  ok: true,
  replayed: false,
  ritualId: operation.ritualId,
  revisionId: createUuidV7(),
  version: operation.baseVersion + 1,
  updatedAt: "2026-11-23T12:00:00.000Z",
});
const read = (value: unknown, input: RitualUpgradeOperationInputV2) =>
  readRitualUpgradeOperationV2(value, input.ownerId, input.ritualId);

describe("durable first-upgrade operation", () => {
  it("reads literal historical pending and confirmed rows without live conversion, limits or wire admission", () => {
    vi.spyOn(upgrade, "prepareRitualUpgradeV2").mockImplementation(() => {
      throw Error("New converter must not run on load");
    });
    vi.spyOn(sourceBounds, "isBoundedRitualSourceV2").mockImplementation(() => {
      throw Error("New editor limit must not run on load");
    });
    vi.spyOn(wire, "parseSqlRitualWriteResult").mockImplementation(() => {
      throw Error("New wire admission must not run on load");
    });
    for (const literal of [historic.pending, historic.confirmed]) {
      const loaded = readRitualUpgradeOperationV2(
        literal,
        literal.ownerId,
        literal.ritualId,
      );
      expect(loaded).toEqual(literal);
      expect(JSON.stringify(loaded)).toBe(JSON.stringify(literal));
      expect(loaded?.originalSource).toContain("\r\n");
      expect(loaded?.request.source).toContain("🌍\u2028\u2029");
    }
  });

  it("captures exact original and reviewed candidate once, without title or projection", () => {
    const input = fixture();
    const operation = prepareRitualUpgradeOperationV2(input)!;
    expect(operation).not.toBeNull();
    expect(operation.originalSource).toBe(input.originalSource);
    expect(operation.request.source).toBe(input.candidateSource);
    expect(operation.request).toEqual({
      version: 4,
      operationId: input.operationId,
      expectedActorId: input.ownerId,
      kind: "save",
      ritualId: input.ritualId,
      expectedRevisionId: input.baseRevisionId,
      expectedVersion: 7,
      source: input.candidateSource,
    });
    expect(
      Object.isFrozen(operation) && Object.isFrozen(operation.request),
    ).toBe(true);
    expect(JSON.parse(operation.request.source).nodes[0].text).toContain(
      "Frater Stolistes, he keeps his wand.",
    );
    input.originalSource = "changed";
    input.candidateSource = "changed";
    expect(operation.originalSource).not.toBe("changed");
    expect(read(structuredClone(operation), { ...input })).toEqual(operation);
    expect("title" in operation.request || "candidateSource" in operation).toBe(
      false,
    );
  });

  it("refuses an unreviewed, noncanonical or no-longer-matching conversion at insertion", () => {
    const input = fixture();
    for (const candidateSource of [
      input.candidateSource.replace("he keeps", "she keeps"),
      JSON.stringify(JSON.parse(input.candidateSource), null, 2),
      "not JSON",
    ])
      expect(
        prepareRitualUpgradeOperationV2({ ...input, candidateSource }),
      ).toBeNull();
    expect(
      prepareRitualUpgradeOperationV2({
        ...input,
        originalSource: '{"version":1,"version":1}',
      }),
    ).toBeNull();
    vi.spyOn(upgrade, "prepareRitualUpgradeV2").mockImplementation(() => {
      throw Error("Synthetic changed converter");
    });
    expect(prepareRitualUpgradeOperationV2(input)).toBeNull();
  });

  it.each([
    "",
    "  Chosen title\r\nשלום 🌍  ",
    "🌍".repeat(250),
    "\u0002\ufffe\uffff",
  ])(
    "captures an explicit title only in record-v2 without normalizing it (%#)",
    (replacementTitle) => {
      const input = { ...fixture(), replacementTitle };
      const operation = prepareRitualUpgradeOperationV2(input)!;
      expect(operation).toMatchObject({
        version: 2,
        request: { title: replacementTitle },
      });
      expect(Object.isFrozen(operation.request)).toBe(true);
      input.replacementTitle = "later input";
      expect(operation.request.title).toBe(replacementTitle);
      expect("replacementTitle" in operation).toBe(false);
      expect(read(structuredClone(operation), input)).toEqual(operation);
      const confirmed = confirmRitualUpgradeOperationV2(
        operation,
        accepted(operation),
      )!;
      expect(confirmed.request).toEqual(operation.request);
      expect(confirmed.version).toBe(2);
      expect(read(structuredClone(confirmed), input)).toEqual(confirmed);
    },
  );

  it("keeps record-v1 source-only and requires a valid own title exactly in record-v2", () => {
    const input = fixture();
    const v1 = prepareRitualUpgradeOperationV2(input)!;
    const v2 = {
      ...v1,
      version: 2,
      request: { ...v1.request, title: "Chosen" },
    };
    expect(read(v2, input)).toEqual(v2);
    for (const invalid of [
      { ...v1, request: v2.request },
      { ...v2, request: v1.request },
      { ...v2, replacementTitle: "duplicated" },
      { ...v2, version: 3 },
      ...[
        undefined,
        null,
        1,
        "x".repeat(501),
        "🌍".repeat(251),
        "\0",
        "\ud800",
      ].map((title) => ({ ...v2, request: { ...v2.request, title } })),
    ])
      expect(read(invalid, input)).toBeNull();
    for (const replacementTitle of [undefined, "x".repeat(501), "\0", "\ud800"])
      expect(
        prepareRitualUpgradeOperationV2({ ...input, replacementTitle }),
      ).toBeNull();
    const getter = vi.fn(() => "Chosen");
    const request = { ...v2.request };
    Object.defineProperty(request, "title", { enumerable: true, get: getter });
    expect(read({ ...v2, request }, input)).toBeNull();
    const accessorInput = { ...input };
    Object.defineProperty(accessorInput, "replacementTitle", {
      enumerable: true,
      get: getter,
    });
    expect(prepareRitualUpgradeOperationV2(accessorInput)).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });

  it("loads a literal title-bearing record without live title/converter/transport policy", () => {
    const literal = {
      ...historic.pending,
      version: 2,
      request: { ...historic.pending.request, title: "  שלום\r\n🌍  " },
    };
    vi.spyOn(upgrade, "prepareRitualUpgradeV2").mockImplementation(() => {
      throw Error("No conversion on load");
    });
    const operation = readRitualUpgradeOperationV2(
      literal,
      literal.ownerId,
      literal.ritualId,
    );
    expect(operation).toEqual(literal);
    expect(operation?.request.source).toBe(historic.pending.request.source);
  });

  it("loads and confirms retired-profile requests without invoking a newer converter or normalizing bytes", () => {
    const input = fixture();
    const initial = prepareRitualUpgradeOperationV2(input)!;
    const old = {
      ...initial,
      converterProfile: "retired-converter/0",
      request: {
        ...initial.request,
        source: "\r\nopaque retained request text 🌍\u2028\u2029\r\n",
      },
    };
    const converter = vi
      .spyOn(upgrade, "prepareRitualUpgradeV2")
      .mockImplementation(() => {
        throw Error("Loading must not call the new converter");
      });
    const restored = read(old, input)!;
    expect(restored.request.source).toBe(old.request.source);
    expect(restored.originalSource).toBe(input.originalSource);
    const confirmed = confirmRitualUpgradeOperationV2(
      restored,
      accepted(restored),
    );
    expect(confirmed?.request.source).toBe(old.request.source);
    expect(read(confirmed, input)).toEqual(confirmed);
    expect(converter).not.toHaveBeenCalled();
  });

  it("accepts a whitespace-heavy 4 MiB original that shrinks to a saveable candidate", () => {
    const input = fixture();
    input.originalSource =
      " ".repeat(4 * 1024 * 1024 - Buffer.byteLength(input.originalSource)) +
      input.originalSource;
    expect(Buffer.byteLength(input.originalSource)).toBe(4 * 1024 * 1024);
    expect(prepareRitualUpgradeOperationV2(input)?.request.source).toBe(
      input.candidateSource,
    );
    expect(
      prepareRitualUpgradeOperationV2({
        ...input,
        originalSource: " " + input.originalSource,
      }),
    ).toBeNull();
  });

  it("bounds raw original and request UTF-8 independently without reparsing on load", () => {
    const input = fixture();
    const operation = prepareRitualUpgradeOperationV2(input)!;
    const boundary = {
      ...operation,
      originalSource: "é".repeat(2 * 1024 * 1024),
      request: { ...operation.request, source: "é".repeat(512 * 1024) },
    };
    expect(read(boundary, input)).toEqual(boundary);
    expect(
      read(
        { ...boundary, originalSource: boundary.originalSource + "é" },
        input,
      ),
    ).toBeNull();
    expect(
      read(
        {
          ...boundary,
          request: {
            ...boundary.request,
            source: boundary.request.source + "é",
          },
        },
        input,
      ),
    ).toBeNull();
  });

  it("refuses wrong identity, bindings, future fields, invalid Unicode and unsafe integers", () => {
    const input = fixture();
    const operation = prepareRitualUpgradeOperationV2(input)!;
    const bad: unknown[] = [
      null,
      [],
      { ...operation, version: 2 },
      { ...operation, format: "other" },
      { ...operation, state: "declined" },
      { ...operation, future: true },
      { ...operation, ownerId: createUuidV7() },
      { ...operation, ritualId: createUuidV7() },
      { ...operation, baseRevisionId: createUuidV7() },
      { ...operation, originalSource: "bad\ud800" },
      { ...operation, originalSource: "bad\0text" },
      { ...operation, converterProfile: "" },
      { ...operation, converterProfile: "x".repeat(129) },
      { ...operation, request: { ...operation.request, version: 3 } },
      { ...operation, request: { ...operation.request, kind: "create" } },
      {
        ...operation,
        request: { ...operation.request, title: "must not save" },
      },
      { ...operation, request: { ...operation.request, source: "bad\ud800" } },
      {
        ...operation,
        request: { ...operation.request, expectedActorId: createUuidV7() },
      },
      {
        ...operation,
        request: { ...operation.request, ritualId: createUuidV7() },
      },
      {
        ...operation,
        request: { ...operation.request, expectedRevisionId: createUuidV7() },
      },
      { ...operation, request: { ...operation.request, expectedVersion: 8 } },
      {
        ...operation,
        request: { ...operation.request, operationId: "not-an-id" },
      },
    ];
    for (const number of [
      -0,
      -1,
      0.5,
      Infinity,
      NaN,
      Number.MAX_SAFE_INTEGER,
    ]) {
      bad.push({ ...operation, baseVersion: number });
      if (number !== Number.MAX_SAFE_INTEGER)
        bad.push({ ...operation, createdAt: number });
    }
    for (const value of bad) expect(read(value, input)).toBeNull();
    expect(
      readRitualUpgradeOperationV2(operation, createUuidV7(), input.ritualId),
    ).toBeNull();
    expect(
      readRitualUpgradeOperationV2(operation, input.ownerId, createUuidV7()),
    ).toBeNull();
  });

  it("does not normalize negative-zero request metadata while loading", () => {
    const input = { ...fixture(), baseVersion: 0 };
    const operation = prepareRitualUpgradeOperationV2(input)!;
    expect(operation).not.toBeNull();
    expect(
      read(
        {
          ...operation,
          request: { ...operation.request, expectedVersion: -0 },
        },
        input,
      ),
    ).toBeNull();
  });

  it("never invokes accessors or accepts hidden/symbol fields in retained data", () => {
    const input = fixture();
    const operation = prepareRitualUpgradeOperationV2(input)!;
    const getter = vi.fn(() => input.ownerId);
    const accessor = { ...operation };
    Object.defineProperty(accessor, "ownerId", {
      enumerable: true,
      get: getter,
    });
    const hidden = { ...operation };
    Object.defineProperty(hidden, "hidden", { value: true });
    expect(read(accessor, input)).toBeNull();
    expect(read(hidden, input)).toBeNull();
    expect(read({ ...operation, [Symbol("future")]: true }, input)).toBeNull();
    expect(
      read({ ...operation, request: Object.create(operation.request) }, input),
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });

  it("confirms only a bound accepted outcome, retaining the original request and accepted revision", () => {
    const input = fixture();
    const pending = prepareRitualUpgradeOperationV2(input)!;
    const result = accepted(pending);
    const confirmed = confirmRitualUpgradeOperationV2(pending, result)!;
    expect(confirmed.state).toBe("confirmed");
    expect(confirmed.outcome.revisionId).toBe(result.revisionId);
    expect(confirmed.request).toEqual(pending.request);
    expect(Object.isFrozen(confirmed.outcome)).toBe(true);
    expect(
      confirmRitualUpgradeOperationV2(confirmed, { ...result, replayed: true }),
    ).toEqual(confirmed);
    expect(
      confirmRitualUpgradeOperationV2(confirmed, {
        ...result,
        revisionId: createUuidV7(),
      }),
    ).toBeNull();
    for (const invalid of [
      null,
      { ...result, version: 99 },
      { ...result, ritualId: createUuidV7() },
      { ...result, revisionId: pending.baseRevisionId },
      { ...result, updatedAt: "not-a-date" },
      { ...result, extra: true },
    ])
      expect(confirmRitualUpgradeOperationV2(pending, invalid)).toBeNull();
    for (const [code, message] of Object.entries(SQL_RITUAL_WRITE_MESSAGES))
      expect(
        confirmRitualUpgradeOperationV2(pending, {
          ok: false,
          code,
          message,
          retryable: code === "RETRYABLE" || code === "UNAVAILABLE",
        }),
      ).toBeNull();
    expect(pending.state).toBe("pending");
  });

  it("refuses unsupported outcome shapes, accessors and noncanonical persisted timestamps", () => {
    const literal = historic.confirmed;
    const getter = vi.fn(() => literal.outcome.revisionId);
    const accessor = { ...literal.outcome };
    Object.defineProperty(accessor, "revisionId", {
      enumerable: true,
      get: getter,
    });
    for (const outcome of [
      accessor,
      { ...literal.outcome, extra: true },
      { ...literal.outcome, version: 9 },
      { ...literal.outcome, updatedAt: "x".repeat(129) },
      { ...literal.outcome, updatedAt: "2026-11-23T12:00:00Z" },
      { ...literal.outcome, updatedAt: "2026-02-30T12:00:00.000Z" },
    ])
      expect(
        readRitualUpgradeOperationV2(
          { ...literal, outcome },
          literal.ownerId,
          literal.ritualId,
        ),
      ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });

  it("keeps recovery pending if wire-admitted outcomes cannot round-trip the frozen reader", () => {
    const input = fixture();
    const pending = prepareRitualUpgradeOperationV2(input)!;
    for (const incompatible of [
      { ...accepted(pending), updatedAt: "2026-11-23T12:00:00Z" },
      { ...accepted(pending), revisionId: pending.baseRevisionId },
    ]) {
      const parser = vi
        .spyOn(wire, "parseSqlRitualWriteResult")
        .mockReturnValue({ ...incompatible, ok: true });
      expect(confirmRitualUpgradeOperationV2(pending, incompatible)).toBeNull();
      expect(parser).toHaveBeenCalledWith(pending.request, incompatible);
      parser.mockRestore();
    }
  });

  it("lets live wire admission own future response fields while persisting only frozen outcome fields", () => {
    const input = fixture();
    const pending = prepareRitualUpgradeOperationV2(input)!;
    const result = {
      ...accepted(pending),
      futureReceiptField: "accepted by future wire",
    };
    const parser = vi
      .spyOn(wire, "parseSqlRitualWriteResult")
      .mockReturnValue({ ...result, ok: true });
    const confirmed = confirmRitualUpgradeOperationV2(pending, result)!;
    expect(parser).toHaveBeenCalledWith(pending.request, result);
    expect(confirmed.state).toBe("confirmed");
    expect("futureReceiptField" in confirmed.outcome).toBe(false);
    expect(read(confirmed, input)).toEqual(confirmed);
  });
});

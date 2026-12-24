import { describe, expect, it, vi } from "vitest";
import { upgradeAdmissionDelivery } from "../../tests/fixtures/ritualUpgradeAdmissionV2";
import { createUuidV7 } from "../lib/ids";
import historic from "./fixtures/ritualUpgradeOperationV1.json";
import type { RitualSourceHostBaseV2 } from "./ritualSourceHostV2Contract";
import { createRitualUpgradeAdmissionV2 } from "./ritualUpgradeAdmissionV2";
import type { ConfirmedRitualUpgradeV2 } from "./ritualUpgradeOperationV2";
import * as conversion from "./ritualUpgradeV2";
import type { SqlSemanticSourceV2 } from "./sqlSemanticSourceV2Contract";

function fixture(
  raw: unknown = historic.confirmed,
  overrides: Partial<SqlSemanticSourceV2> = {},
) {
  const delivery = upgradeAdmissionDelivery(overrides);
  const source = delivery.source;
  const scope = {
    ownerId: delivery.permission.ownerId,
    ritualId: delivery.permission.ritualId,
    source,
  };
  const base: RitualSourceHostBaseV2 = {
    ownerId: scope.ownerId,
    ritualId: scope.ritualId,
    baseRevisionId: source.revisionId,
    baseVersion: source.parentVersion,
    title: source.title!,
    documentJson: source.source,
  };
  let row = structuredClone(raw);
  const store = {
    loadRaw: vi.fn(async () => structuredClone(row)),
    clearConfirmedExact: vi.fn(async (_expected: ConfirmedRitualUpgradeV2) => {
      row = undefined;
      return true;
    }),
  };
  return {
    scope,
    source,
    base,
    store,
    admit: () => createRitualUpgradeAdmissionV2(delivery, store),
    delivery,
    get row() {
      return row;
    },
    set row(value: unknown) {
      row = value;
    },
  };
}

// Business decisions stay engine-free. Actual store/Core composition follows in
// the IndexedDB integration tests; the store's atomic API has its own contracts.
describe("upgrade slot admission decisions", () => {
  it("clears the exact confirmed historical request only from its actual fresh base", async () => {
    const f = fixture();
    const prepare = vi
      .spyOn(conversion, "prepareRitualUpgradeV2")
      .mockImplementation(() => {
        throw Error("Current converter must not run on historical recovery");
      });
    try {
      expect(await f.admit()({ kind: "fresh", base: f.base })).toBe(true);
      expect(f.store.loadRaw).toHaveBeenCalledExactlyOnceWith(
        f.scope.ownerId,
        f.scope.ritualId,
      );
      expect(f.store.clearConfirmedExact).toHaveBeenCalledExactlyOnceWith(
        historic.confirmed,
      );
      expect(f.row).toBeUndefined();
      expect(prepare).not.toHaveBeenCalled();
    } finally {
      prepare.mockRestore();
    }
  });

  it("clears a strictly newer fresh supported V2 head so later restored drafts cannot be trapped", async () => {
    const f = fixture(historic.confirmed, {
      parentVersion: 9,
      revisionId: createUuidV7(),
      source: historic.confirmed.request.source + "\r\n ",
    });
    expect(await f.admit()({ kind: "fresh", base: f.base })).toBe(true);
    expect(f.store.clearConfirmedExact).toHaveBeenCalledExactlyOnceWith(
      historic.confirmed,
    );
    expect(f.row).toBeUndefined();
    expect(
      await f.admit()({
        kind: "restored",
        ownerId: f.base.ownerId,
        ritualId: f.base.ritualId,
      }),
    ).toBe(true);
  });

  it.each([
    historic.pending,
    null,
    { ...historic.confirmed, version: 99 },
    { ...historic.confirmed, ownerId: createUuidV7() },
  ])(
    "preserves pending/unsupported/foreign occupied rows (%#)",
    async (raw) => {
      const f = fixture(raw);
      expect(await f.admit()({ kind: "fresh", base: f.base })).toBe(false);
      expect(f.row).toEqual(raw);
      expect(f.store.clearConfirmedExact).not.toHaveBeenCalled();
    },
  );

  it.each([historic.confirmed, historic.pending, null, { future: true }])(
    "never clears from a restored or unproved load (%#)",
    async (raw) => {
      const f = fixture(raw);
      expect(
        await f.admit()({
          kind: "restored",
          ownerId: f.base.ownerId,
          ritualId: f.base.ritualId,
        }),
      ).toBe(false);
      expect(f.row).toEqual(raw);
      expect(f.store.clearConfirmedExact).not.toHaveBeenCalled();
    },
  );

  it("admits an absent slot only with the exact fresh DTO or reject-only context", async () => {
    const f = fixture(undefined);
    // Explicitly set undefined because the fixture's default argument is historical.
    f.row = undefined;
    expect(await f.admit()({ kind: "fresh", base: f.base })).toBe(true);
    expect(
      await f.admit()({
        kind: "restored",
        ownerId: f.base.ownerId,
        ritualId: f.base.ritualId,
      }),
    ).toBe(true);
    expect(f.store.clearConfirmedExact).not.toHaveBeenCalled();
  });

  it.each([
    { ownerId: createUuidV7() },
    { ritualId: createUuidV7() },
    { baseRevisionId: createUuidV7() },
    { baseVersion: 9 },
    { title: "A display label is not a saved title" },
    { documentJson: historic.confirmed.request.source + " " },
  ])(
    "refuses an unrelated Core base even when the slot is empty (%#)",
    async (mismatch) => {
      const f = fixture();
      f.row = undefined;
      expect(
        await f.admit()({ kind: "fresh", base: { ...f.base, ...mismatch } }),
      ).toBe(false);
      expect(f.store.clearConfirmedExact).not.toHaveBeenCalled();
      expect(f.store.loadRaw).not.toHaveBeenCalled();
      expect(f.store.loadRaw).not.toHaveBeenCalled();
    },
  );

  it.each([
    { parentVersion: 7 },
    { revisionId: createUuidV7() },
    { source: historic.confirmed.request.source + " " },
  ])(
    "refuses an older or nonmatching equal-version source (%#)",
    async (mismatch) => {
      const f = fixture(historic.confirmed, mismatch);
      expect(await f.admit()({ kind: "fresh", base: f.base })).toBe(false);
      expect(f.row).toEqual(historic.confirmed);
      expect(f.store.clearConfirmedExact).not.toHaveBeenCalled();
    },
  );

  it.each(["absent", "unchanged", "new-pending"] as const)(
    "rereads a refused conditional cleanup (%s)",
    async (next) => {
      const f = fixture();
      f.store.clearConfirmedExact.mockImplementationOnce(async () => {
        if (next === "absent") f.row = undefined;
        else if (next === "new-pending") f.row = historic.pending;
        return false;
      });
      expect(await f.admit()({ kind: "fresh", base: f.base })).toBe(
        next === "absent",
      );
      expect(f.store.loadRaw).toHaveBeenCalledTimes(2);
      expect(f.store.clearConfirmedExact).toHaveBeenCalledTimes(1);
      if (next !== "absent")
        expect(f.row).toEqual(
          next === "unchanged" ? historic.confirmed : historic.pending,
        );
    },
  );

  it.each([
    { title: null },
    { title: "x".repeat(501) },
    { sourceFormatVersion: "1" as const },
    { source: "broken saved JSON" },
  ])("refuses unusable title/source before local I/O (%#)", async (invalid) => {
    const f = fixture(historic.confirmed, invalid);
    expect(() => f.admit()).toThrow(TypeError);
    expect(f.store.loadRaw).not.toHaveBeenCalled();
    expect(f.store.clearConfirmedExact).not.toHaveBeenCalled();
  });

  it("captures immutable source/scope primitives before any asynchronous store read", async () => {
    const f = fixture();
    const admit = f.admit();
    Object.assign(f.delivery, {
      permission: { ...f.delivery.permission, ownerId: createUuidV7() },
      source: {
        ...f.source,
        source: "Changed after capture",
        title: "Changed display label",
      },
    });
    expect(await admit({ kind: "fresh", base: f.base })).toBe(true);
    expect(f.store.loadRaw).toHaveBeenCalledWith(
      f.base.ownerId,
      f.base.ritualId,
    );
  });
});

it.each(["ownerId", "ritualId"] as const)(
  "refuses foreign restored %s before local I/O",
  async (field) => {
    const f = fixture();
    f.row = undefined;
    const context = {
      kind: "restored" as const,
      ownerId: f.base.ownerId,
      ritualId: f.base.ritualId,
      [field]: createUuidV7(),
    };
    expect(await f.admit()(context)).toBe(false);
    expect(f.store.loadRaw).not.toHaveBeenCalled();
    expect(f.store.clearConfirmedExact).not.toHaveBeenCalled();
  },
);

it.each([
  "revision",
  "version",
  "denied",
  "sourceEdit",
  "grant-owner",
  "grant-ritual",
] as const)(
  "refuses misbound/ungranted accepted source input (%s) before I/O",
  (mutation) => {
    const f = fixture();
    const permission = structuredClone(f.delivery.permission);
    if (mutation === "revision")
      permission.editor = {
        currentRevisionId: createUuidV7(),
        parentVersion: f.source.parentVersion,
      };
    if (mutation === "version")
      permission.editor = {
        currentRevisionId: f.source.revisionId,
        parentVersion: f.source.parentVersion + 1,
      };
    if (mutation === "denied") Object.assign(permission, { kind: "denied" });
    if (mutation === "sourceEdit") permission.grant.sourceEdit = false;
    if (mutation === "grant-owner") permission.grant.ownerId = createUuidV7();
    if (mutation === "grant-ritual") permission.grant.ritualId = createUuidV7();
    expect(() =>
      createRitualUpgradeAdmissionV2({ ...f.delivery, permission }, f.store),
    ).toThrow(TypeError);
    expect(f.store.loadRaw).not.toHaveBeenCalled();
    expect(f.store.clearConfirmedExact).not.toHaveBeenCalled();
  },
);

it.each([historic.pending, { ...historic.confirmed, version: 99 }])(
  "never clears a newer head's non-confirmed/future record (%#)",
  async (raw) => {
    const f = fixture(raw, { parentVersion: 9, revisionId: createUuidV7() });
    expect(await f.admit()({ kind: "fresh", base: f.base })).toBe(false);
    expect(f.row).toEqual(raw);
    expect(f.store.clearConfirmedExact).not.toHaveBeenCalled();
  },
);

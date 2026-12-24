import { describe, expect, it, vi } from "vitest";
import { semanticSourceFixture } from "../../tests/fixtures/sqlSemanticSourceV2";
import { createUuidV7 } from "../lib/ids";
import { createSqlSemanticSourceV2DeliveryFromServices } from "./sqlSemanticSourceV2Services";

vi.mock("server-only", () => ({}));

describe("dormant semantic source delivery composition", () => {
  it.each([
    "",
    "  Chosen\r\nשלום 🌍  ",
    "\u0002\ufffe\uffff",
    "🌍".repeat(250),
  ])(
    "preserves a usable repair title through real Source2 capture (%#)",
    async (title) => {
      const f = semanticSourceFixture("2");
      f.selected.ritual.title = title;
      const deliver = createSqlSemanticSourceV2DeliveryFromServices(
        vi.fn().mockResolvedValue(f.permission),
        vi.fn().mockResolvedValue(f.selected),
        { enabled: true },
      );
      expect((await deliver(f.request))?.source).toEqual({
        ...f.source,
        title,
      });
    },
  );
  it("stays disabled without an explicit captured opt-in and rejects old requests", async () => {
    const f = semanticSourceFixture();
    const permission = vi.fn().mockResolvedValue(f.permission);
    const read = vi.fn().mockResolvedValue(f.selected);
    const options = { enabled: false };
    const disabled = createSqlSemanticSourceV2DeliveryFromServices(
      permission,
      read,
      options,
    );
    options.enabled = true;
    expect(await disabled(f.request)).toBeNull();
    expect(
      await createSqlSemanticSourceV2DeliveryFromServices(
        permission,
        read,
      )(f.request),
    ).toBeNull();
    const enabled = createSqlSemanticSourceV2DeliveryFromServices(
      permission,
      read,
      { enabled: true },
    );
    expect(await enabled({ ...f.request, version: 1 })).toBeNull();
    expect(
      await enabled({
        ...f.request,
        expectedActorId: "019A0000-0000-7000-8000-000000000001",
      }),
    ).toBeNull();
    expect(
      await enabled({
        ...f.request,
        ritualId: "019A0000-0000-7000-8000-000000000001",
      }),
    ).toBeNull();
    expect(permission).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["1", "2"] as const)(
    "delivers exact stored semantic%s TEXT only between matching permission checks",
    async (version) => {
      const f = semanticSourceFixture(version);
      const permission = vi.fn().mockResolvedValue(f.permission);
      const read = vi.fn().mockResolvedValue(f.selected);
      const deliver = createSqlSemanticSourceV2DeliveryFromServices(
        permission,
        read,
        { enabled: true },
      );
      expect(await deliver(f.request)).toEqual(f.delivery);
      expect(permission).toHaveBeenCalledTimes(2);
      expect(permission).toHaveBeenNthCalledWith(1, {
        ...f.request,
        version: 1,
      });
      expect(permission).toHaveBeenNthCalledWith(2, {
        ...f.request,
        version: 1,
      });
      expect(read).toHaveBeenCalledWith(f.request.ritualId);
      expect(f.source.source).not.toBe(
        JSON.stringify(JSON.parse(f.source.source)),
      );
    },
  );

  it.each([
    "x".repeat(501),
    "🌍".repeat(300),
    "é".repeat(1001),
    "x".repeat(100_000),
  ])(
    "keeps source available when the saved title cannot be used (%#)",
    async (title) => {
      const f = semanticSourceFixture();
      f.selected.ritual.title = title;
      const deliver = createSqlSemanticSourceV2DeliveryFromServices(
        vi.fn().mockResolvedValue(f.permission),
        vi.fn().mockResolvedValue(f.selected),
        { enabled: true },
      );
      expect(await deliver(f.request)).toEqual({
        ...f.delivery,
        source: { ...f.source, title: null },
      });
      expect(f.selected.ritual.title).toBe(title);
    },
  );

  it("does not read protected source without the first account-bound edit grant", async () => {
    const f = semanticSourceFixture();
    const denied = {
      version: 1 as const,
      requestId: f.request.requestId,
      ownerId: f.request.expectedActorId,
      ritualId: f.request.ritualId,
      kind: "denied" as const,
    };
    for (const first of [
      denied,
      { ...denied, ownerId: createUuidV7() },
      null,
    ]) {
      const read = vi.fn().mockResolvedValue(f.selected);
      const deliver = createSqlSemanticSourceV2DeliveryFromServices(
        vi.fn().mockResolvedValue(first),
        read,
        { enabled: true },
      );
      const result = await deliver(f.request);
      expect(result?.source ?? null).toBeNull();
      expect(read).not.toHaveBeenCalled();
    }
  });

  it("returns final revocation without source and cannot pair a new head with old bytes", async () => {
    const f = semanticSourceFixture();
    if (f.permission.kind !== "granted") throw Error("Expected fixture grant");
    const denied = {
      version: 1 as const,
      requestId: f.request.requestId,
      ownerId: f.request.expectedActorId,
      ritualId: f.request.ritualId,
      kind: "denied" as const,
    };
    for (const final of [
      denied,
      null,
      { ...f.permission, ownerId: createUuidV7() },
      {
        ...f.permission,
        editor: { currentRevisionId: createUuidV7(), parentVersion: 5 },
      },
      {
        ...f.permission,
        grant: { ...f.permission.grant, sourceEdit: false },
        editor: null,
      },
    ]) {
      const permission = vi
        .fn()
        .mockResolvedValueOnce(f.permission)
        .mockResolvedValueOnce(final);
      const deliver = createSqlSemanticSourceV2DeliveryFromServices(
        permission,
        vi.fn().mockResolvedValue(f.selected),
        { enabled: true },
      );
      const result = await deliver(f.request);
      expect(result?.source).toBeNull();
      expect(JSON.stringify(result)).not.toContain("Frater Stolistes");
      if (final === denied) expect(result?.permission.kind).toBe("denied");
      if (final === null)
        expect(result?.permission.kind).toBe("temporarily-unavailable");
    }
  });

  it("requires the actual requested parent and child ritual, supported format and source budget", async () => {
    const f = semanticSourceFixture();
    const wrong = [
      { ...f.selected, ritual: { ...f.selected.ritual, id: createUuidV7() } },
      {
        ...f.selected,
        revision: { ...f.selected.revision, ritualId: createUuidV7() },
      },
      {
        ...f.selected,
        revision: { ...f.selected.revision, id: createUuidV7() },
      },
      {
        ...f.selected,
        revision: {
          ...f.selected.revision,
          sourceFormat: "magickli-pug-shortcuts",
        },
      },
      {
        ...f.selected,
        revision: { ...f.selected.revision, sourceFormatVersion: "3" },
      },
      {
        ...f.selected,
        revision: {
          ...f.selected.revision,
          source: "x".repeat(4 * 1024 * 1024 + 1),
        },
      },
    ];
    for (const selected of wrong) {
      const deliver = createSqlSemanticSourceV2DeliveryFromServices(
        vi.fn().mockResolvedValue(f.permission),
        vi.fn().mockResolvedValue(selected),
        { enabled: true },
      );
      expect((await deliver(f.request))?.source).toBeNull();
    }
  });

  it("captures raw TEXT before the asynchronous final check rather than borrowing a mutable selected DTO", async () => {
    const f = semanticSourceFixture();
    const original = f.selected.revision.source;
    const permission = vi
      .fn()
      .mockResolvedValueOnce(f.permission)
      .mockImplementationOnce(async () => {
        f.selected.revision.source = "different later bytes";
        return f.permission;
      });
    const deliver = createSqlSemanticSourceV2DeliveryFromServices(
      permission,
      vi.fn().mockResolvedValue(f.selected),
      { enabled: true },
    );
    expect((await deliver(f.request))?.source?.source).toBe(original);
  });
});

it.each(["bad\ud800", "bad\0"])(
  "keeps source when malformed selected title cannot be transported (%#)",
  async (title) => {
    const f = semanticSourceFixture();
    f.selected.ritual.title = title;
    const deliver = createSqlSemanticSourceV2DeliveryFromServices(
      vi.fn().mockResolvedValue(f.permission),
      vi.fn().mockResolvedValue(f.selected),
      { enabled: true },
    );
    expect((await deliver(f.request))?.source).toEqual({
      ...f.source,
      title: null,
    });
  },
);

it("preserves legal Unicode noncharacters in a usable SQL title", async () => {
  const f = semanticSourceFixture();
  const title = "\ufffe\uffff";
  f.selected.ritual.title = title;
  const deliver = createSqlSemanticSourceV2DeliveryFromServices(
    vi.fn().mockResolvedValue(f.permission),
    vi.fn().mockResolvedValue(f.selected),
    { enabled: true },
  );
  expect((await deliver(f.request))?.source).toEqual({ ...f.source, title });
});

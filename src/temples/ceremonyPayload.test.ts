// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ceremonySchema } from "../../tests/fixtures/ceremonySchema";
import { createEnglishParticipantPronouns } from "../doc/ritualParticipantComponents";
import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import {
  CEREMONY_MAX_INSTANT_MS,
  CEREMONY_MIN_INSTANT_MS,
  ceremonyPayloadMaxBytes,
  createCeremonyPayload,
  createCeremonyTombstone,
  readCeremonyPayloadJson,
  readCeremonyTombstoneJson,
  serializeCeremonyPayload,
  serializeCeremonyTombstone,
} from "./ceremonyPayload";

const golden = readFileSync(
  new URL("../../tests/fixtures/ceremonyPayloadV1.txt", import.meta.url),
  "utf8",
);
const input = () => JSON.parse(golden);
const pin = input().pin,
  schema = ceremonySchema();
const digest = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const read = (source: unknown) => readCeremonyPayloadJson(source, schema, pin);

describe("canonical ceremony value payload", () => {
  it("matches independent golden bytes and SHA-256 without a new hash API", () => {
    const payload = createCeremonyPayload(input(), schema)!;
    expect(payload).not.toBeNull();
    expect(serializeCeremonyPayload(payload)).toBe(golden);
    expect(read(golden)).toEqual(payload);
    expect(digest(golden)).toBe(
      "c977057e70fb02f2da6a34daad7f367826e739c0382148f9dfd9a3c468a9ef1e",
    );
    expect(Object.isFrozen(payload.roles[0].binding)).toBe(true);
  });
  it("normalizes constructor key order but accepts only canonical wire order", () => {
    const value = input();
    value.pin = Object.fromEntries(Object.entries(value.pin).reverse());
    value.roles[0].binding.pronouns = Object.fromEntries(
      Object.entries(value.roles[0].binding.pronouns).reverse(),
    );
    const reordered = Object.fromEntries(Object.entries(value).reverse());
    expect(
      serializeCeremonyPayload(createCeremonyPayload(reordered, schema)!),
    ).toBe(golden);
    expect(read(JSON.stringify(reordered))).toBeNull();
  });
  it("rejects grammar-only key reordering while normalizing it at construction", () => {
    const value = input();
    value.roles[0].binding.pronouns = Object.fromEntries(
      Object.entries(value.roles[0].binding.pronouns).reverse(),
    );
    expect(read(JSON.stringify(value))).toBeNull();
    expect(
      serializeCeremonyPayload(createCeremonyPayload(value, schema)!),
    ).toBe(golden);
  });
  it.each([
    ["leading whitespace", () => ` ${golden}`],
    ["trailing newline", () => `${golden}\n`],
    ["alternate escape", () => golden.replace('"Soror"', '"\\u0053oror"')],
    ["exponent number", () => golden.replace(":1000,", ":1e3,")],
    [
      "duplicate key",
      () => golden.replace('"version":1,', '"version":1,"version":1,'),
    ],
  ] as const)("rejects %s", (_name, mutate) =>
    expect(read(mutate())).toBeNull(),
  );
  it("normalizes builder negative zero and rejects its non-canonical wire token", () => {
    const value = input();
    value.performanceInstantMs = -0;
    const payload = createCeremonyPayload(value, schema)!;
    expect(Object.is(payload.performanceInstantMs, 0)).toBe(true);
    const canonical = serializeCeremonyPayload(payload);
    expect(read(canonical)).toEqual(payload);
    expect(
      read(
        canonical.replace(
          '"performanceInstantMs":0',
          '"performanceInstantMs":-0',
        ),
      ),
    ).toBeNull();
  });
  it.each([CEREMONY_MIN_INSTANT_MS, CEREMONY_MAX_INSTANT_MS])(
    "accepts exact supported instant %s",
    (instant) => {
      const value = input();
      value.performanceInstantMs = instant;
      const payload = createCeremonyPayload(value, schema)!;
      expect(payload).not.toBeNull();
      expect(read(serializeCeremonyPayload(payload))).toEqual(payload);
    },
  );
  it.each([
    CEREMONY_MIN_INSTANT_MS - 1,
    CEREMONY_MAX_INSTANT_MS + 1,
    NaN,
    Infinity,
    1.5,
    "1000",
  ])("rejects invalid instant %s", (instant) => {
    const value = input();
    value.performanceInstantMs = instant;
    expect(createCeremonyPayload(value, schema)).toBeNull();
  });
  it.each([
    "templeId",
    "ceremonyId",
    "revision",
    "ritualId",
    "contentSha256",
    "locale",
  ])("requires matching expected %s", (key) => {
    const expected = {
      ...pin,
      [key]:
        key === "revision"
          ? 3
          : key === "locale"
            ? "he"
            : key === "contentSha256"
              ? "c".repeat(64)
              : "019b085a-0000-7000-8000-000000000099",
    };
    expect(readCeremonyPayloadJson(golden, schema, expected)).toBeNull();
  });
  it("uses full builder zone validation but a case-preserving syntax-only reader", () => {
    const value = input();
    value.timeZone = "utc";
    const payload = createCeremonyPayload(value, schema)!;
    expect(payload.timeZone).toBe("utc");
    const future = input();
    future.timeZone = "Future/New_Zone";
    expect(createCeremonyPayload(future, schema)).toBeNull();
    const spy = vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
      throw Error("Older zone database");
    });
    try {
      expect(read(JSON.stringify(future))?.timeZone).toBe("Future/New_Zone");
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
  it.each(["UTC+2", "GMT+3", "+02:00", "UTC ", "x".repeat(65), ""])(
    "rejects invalid zone syntax %s",
    (zone) => {
      const value = input();
      value.timeZone = zone;
      expect(read(JSON.stringify(value))).toBeNull();
    },
  );
  it.each(["A".repeat(64), "a".repeat(63), "a".repeat(65), null])(
    "rejects invalid nonce %s",
    (nonce) => {
      const value = input();
      value.nonce = nonce;
      expect(createCeremonyPayload(value, schema)).toBeNull();
    },
  );
  it("changes exact bytes and their digest with a fresh nonce", () => {
    const value = input();
    value.nonce = "c".repeat(64);
    const output = serializeCeremonyPayload(
      createCeremonyPayload(value, schema)!,
    );
    expect(output).not.toBe(golden);
    expect(digest(output)).not.toBe(digest(golden));
  });
  it.each(["root", "pin", "role", "needs", "binding", "grammar"])(
    "rejects extra lineage at %s",
    (at) => {
      const value = input(),
        role = value.roles[0];
      const target =
        at === "root"
          ? value
          : at === "pin"
            ? value.pin
            : at === "role"
              ? role
              : at === "needs"
                ? role.needs
                : at === "binding"
                  ? role.binding
                  : role.binding.pronouns;
      target.lineage = { membershipId: pin.templeId };
      expect(createCeremonyPayload(value, schema)).toBeNull();
    },
  );
  it.each([
    "missing",
    "extra",
    "alias",
    "wrong-needs",
    "partial-grammar",
    "null-value",
  ])("rejects malformed role contract %s", (kind) => {
    const value = input(),
      role = value.roles[0];
    if (kind === "missing") value.roles = [];
    if (kind === "extra") value.roles.push({ ...role, role: "stolistes" });
    if (kind === "alias") role.role = "Candidate";
    if (kind === "wrong-needs") role.needs.grammar = false;
    if (kind === "partial-grammar") delete role.binding.pronouns.verbAgreement;
    if (kind === "null-value") {
      role.binding.title = null;
      role.binding.pronouns = null;
    }
    expect(read(JSON.stringify(value))).toBeNull();
  });
  it("normalizes empty projected values and supports explicit component fallbacks", () => {
    const value = input();
    value.roles[0].binding = { kind: "value", title: null, pronouns: null };
    const normalized = createCeremonyPayload(value, schema)!;
    expect(normalized.roles[0].binding).toEqual({ kind: "fallback" });
    value.roles[0].binding = { kind: "value", title: "Soror", pronouns: null };
    expect(
      read(serializeCeremonyPayload(createCeremonyPayload(value, schema)!))
        ?.roles[0].binding,
    ).toEqual(value.roles[0].binding);
  });
  it("copies mutable inputs and rejects forged serialization or a forged owned schema", () => {
    const value = input(),
      payload = createCeremonyPayload(value, schema)!;
    value.roles[0].binding.title = "Later";
    expect(serializeCeremonyPayload(payload)).toBe(golden);
    expect(() => serializeCeremonyPayload({ ...payload })).toThrow(
      "Unvalidated",
    );
    expect(createCeremonyPayload(input(), { ...schema })).toBeNull();
    expect(readCeremonyPayloadJson(golden, { ...schema }, pin)).toBeNull();
  });
  it("rejects getter fields without executing them, sparse arrays and exotic records", () => {
    const value = input(),
      getter = vi.fn(() => "Soror");
    Object.defineProperty(value.roles[0].binding, "title", {
      get: getter,
      enumerable: true,
    });
    expect(createCeremonyPayload(value, schema)).toBeNull();
    expect(getter).not.toHaveBeenCalled();
    const sparse = input();
    delete sparse.roles[0];
    expect(createCeremonyPayload(sparse, schema)).toBeNull();
    const exotic = input();
    Object.setPrototypeOf(exotic.pin, { hidden: true });
    expect(createCeremonyPayload(exotic, schema)).toBeNull();
    const symbol = input();
    symbol[Symbol("extra")] = 1;
    expect(createCeremonyPayload(symbol, schema)).toBeNull();
  });
  it.each(["\ud800", "\u0000", "\u2066"])(
    "rejects malformed or hidden literal forms",
    (text) => {
      const value = input();
      value.roles[0].binding.title = text;
      expect(createCeremonyPayload(value, schema)).toBeNull();
      expect(read(JSON.stringify(value))).toBeNull();
    },
  );
  it("bounds actual Unicode/escaped fields at the real 64-role reader limit", () => {
    expect(RITUAL_V2_LIMITS.participants).toBe(64);
    const large = ceremonySchema(
      Array.from({ length: 64 }, (_, i) => ({
        role: `role${String(i).padStart(2, "0")}`,
        title: true,
        grammar: true,
      })),
    );
    const value = input();
    const grammar = createEnglishParticipantPronouns({ preset: "they" });
    value.roles = large.roles.map((row) => ({
      role: row.role,
      needs: { title: true, grammar: true },
      binding: {
        kind: "value",
        title: "界".repeat(256),
        pronouns: {
          ...grammar,
          subject: '"'.repeat(256),
          object: "\\".repeat(256),
          possessiveDeterminer: "界".repeat(256),
          possessivePronoun: "界".repeat(256),
          reflexive: "界".repeat(256),
        },
      },
    }));
    const payload = createCeremonyPayload(value, large)!;
    expect(payload).not.toBeNull();
    const bytes = serializeCeremonyPayload(payload);
    expect(Buffer.byteLength(bytes)).toBeLessThanOrEqual(
      ceremonyPayloadMaxBytes(large),
    );
    expect(readCeremonyPayloadJson(bytes, large, pin)).toEqual(payload);
    expect(
      readCeremonyPayloadJson(
        " ".repeat(ceremonyPayloadMaxBytes(large) + 1),
        large,
        pin,
      ),
    ).toBeNull();
    expect(() =>
      ceremonySchema(
        Array.from({ length: 65 }, (_, i) => ({
          role: `role${i}`,
          title: true,
          grammar: true,
        })),
      ),
    ).toThrow("Invalid synthetic");
  });
  it("allows empty requirements without inventing a context role", () => {
    const empty = ceremonySchema([]),
      value = input();
    value.roles = [];
    const payload = createCeremonyPayload(value, empty)!;
    expect(
      readCeremonyPayloadJson(serializeCeremonyPayload(payload), empty, pin)
        ?.roles,
    ).toEqual([]);
  });
});

describe("withdrawn ceremony metadata", () => {
  const value = () => ({
    version: 1,
    kind: "withdrawn",
    pin,
    payloadSha256: digest(golden),
  });
  it("owns canonical metadata without retaining a nonce or private forms", () => {
    const owned = createCeremonyTombstone(value())!,
      bytes = serializeCeremonyTombstone(owned);
    expect(readCeremonyTombstoneJson(bytes, pin)).toEqual(owned);
    for (const privateValue of [
      '"nonce"',
      "Soror",
      "plural-verb",
      "membershipId",
    ])
      expect(bytes).not.toContain(privateValue);
    expect(() => serializeCeremonyTombstone({ ...owned })).toThrow(
      "Unvalidated",
    );
    expect(readCeremonyTombstoneJson(` ${bytes}`, pin)).toBeNull();
  });
  it.each(["nonce", "roles", "lineage"])("rejects retained %s", (key) =>
    expect(
      createCeremonyTombstone({ ...value(), [key]: input()[key] }),
    ).toBeNull(),
  );
  it("requires exact scope and canonical bytes", () => {
    const bytes = serializeCeremonyTombstone(createCeremonyTombstone(value())!);
    expect(
      readCeremonyTombstoneJson(bytes, { ...pin, revision: 3 }),
    ).toBeNull();
    expect(
      readCeremonyTombstoneJson(
        bytes.replace('"version":1,', '"version":1,"version":1,'),
        pin,
      ),
    ).toBeNull();
    expect(
      createCeremonyTombstone({ ...value(), payloadSha256: "A".repeat(64) }),
    ).toBeNull();
  });
});

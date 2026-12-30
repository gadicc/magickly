// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  ceremonyContextFixture,
  ceremonyContextId as id,
} from "../../tests/fixtures/ceremonyContext";
import { ceremonySchema } from "../../tests/fixtures/ceremonySchema";
import { ceremonyPayloadMaxBytes } from "../temples/ceremonyPayload";
import {
  CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES,
  CEREMONY_CONTEXT_RESPONSE_MAX_BYTES,
  CEREMONY_CONTEXT_SOURCE_MAX_BYTES,
  ceremonyContextResponseMaxBytes,
  parseCeremonyContextRequest,
  readCeremonyContextEnvelope,
} from "./ceremonyContextContract";

const copy = <T>(value: T): T => structuredClone(value);
describe("exact selected ceremony context contract", () => {
  it("owns an exact request and full pin without adding a bootstrap/latest alias", () => {
    const { request } = ceremonyContextFixture(),
      parsed = parseCeremonyContextRequest(request)!;
    expect(parsed).toEqual(request);
    expect(parsed).not.toBe(request);
    expect(parsed.pin).not.toBe(request.pin);
    expect(Object.isFrozen(parsed.pin)).toBe(true);
    expect(Object.keys(parsed)).toEqual([
      "version",
      "requestId",
      "expectedActorId",
      "pin",
      "expectedPayloadSha256",
    ]);
  });
  it.each([
    { version: 2 },
    { requestId: id(1).toUpperCase() },
    { requestId: "not-an-id" },
    { expectedActorId: null },
    { expectedPayloadSha256: "A".repeat(64) },
    { templeId: id(3) },
    { accountEpoch: id(4) },
    { latest: true },
  ])("rejects request aliases or invalid scalar fields %j", (changes) => {
    const { request } = ceremonyContextFixture();
    expect(parseCeremonyContextRequest({ ...request, ...changes })).toBeNull();
  });
  it.each([
    "templeId",
    "ceremonyId",
    "ritualId",
    "revision",
    "contentSha256",
    "locale",
  ])("requires exact pin field %s", (key) => {
    const { request } = ceremonyContextFixture();
    const pin = { ...request.pin } as Record<string, unknown>;
    delete pin[key];
    expect(parseCeremonyContextRequest({ ...request, pin })).toBeNull();
  });
  it("rejects getters, prototypes, symbols, sparse/array and non-data fields without executing them", () => {
    const { request } = ceremonyContextFixture(),
      getter = vi.fn();
    const withGetter = { ...request };
    Object.defineProperty(withGetter, "pin", { get: getter, enumerable: true });
    const withSymbol = { ...request, [Symbol("extra")]: true };
    for (const value of [
      withGetter,
      withSymbol,
      Object.assign(Object.create({}), request),
      [request],
      null,
    ])
      expect(parseCeremonyContextRequest(value)).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });
  it("accepts the closed available envelope and owns its grant", () => {
    const { request, available } = ceremonyContextFixture(),
      result = readCeremonyContextEnvelope(available, request);
    expect(result).toEqual(available);
    expect(result).not.toBe(available);
    expect(
      result?.kind === "available" && Object.isFrozen(result.authorization.pin),
    ).toBe(true);
  });
  it.each(["requestId", "ownerId", "pin", "payloadSha256"])(
    "rejects wrong response %s",
    (key) => {
      const { request, available } = ceremonyContextFixture();
      expect(
        readCeremonyContextEnvelope(
          {
            ...available,
            [key]: key === "pin" ? { ...request.pin, revision: 3 } : "wrong",
          },
          request,
        ),
      ).toBeNull();
    },
  );
  it.each(["leaseId", "ownerId", "pin", "payloadSha256"])(
    "rejects mismatched or invalid grant %s",
    (key) => {
      const { request, available } = ceremonyContextFixture();
      if (available.kind !== "available") throw Error("Fixture");
      expect(
        readCeremonyContextEnvelope(
          {
            ...available,
            authorization: {
              ...available.authorization,
              [key]: key === "pin" ? { ...request.pin, revision: 3 } : "wrong",
            },
          },
          request,
        ),
      ).toBeNull();
    },
  );
  it.each([
    { checkedAtMs: -0 },
    { checkedAtMs: -1 },
    { checkedAtMs: Infinity },
    { checkedAtMs: 0.5 },
    { expiresAtMs: Number.MAX_SAFE_INTEGER + 1 },
    { expiresAtMs: 200 },
    { respondedAtMs: 99 },
    { respondedAtMs: 100 + 14 * 86400000 },
  ])("rejects invalid or non-window clocks %j", (changes) => {
    const { request, available } = ceremonyContextFixture();
    if (available.kind !== "available") throw Error("Fixture");
    expect(
      readCeremonyContextEnvelope(
        {
          ...available,
          authorization: { ...available.authorization, ...changes },
        },
        request,
      ),
    ).toBeNull();
  });
  it.each([
    "denied",
    "authentication-required",
    "temporarily-unavailable",
  ] as const)(
    "keeps %s scoped and free of authority or private fields",
    (kind) => {
      const { request, scope } = ceremonyContextFixture(),
        value = { ...scope, kind };
      expect(readCeremonyContextEnvelope(value, request)).toEqual(value);
      for (const extra of [
        { source: "private" },
        { authorization: {} },
        { reason: "private" },
        { artifactId: id(9) },
      ])
        expect(
          readCeremonyContextEnvelope({ ...value, ...extra }, request),
        ).toBeNull();
    },
  );
  it("accepts only a canonical nonce-free tombstone for the exact pin/hash and without a lease", () => {
    const { request, withdrawn } = ceremonyContextFixture();
    expect(readCeremonyContextEnvelope(withdrawn, request)).toEqual(withdrawn);
    if (withdrawn.kind !== "withdrawn") throw Error("Fixture");
    for (const tombstoneJson of [
      ` ${withdrawn.tombstoneJson}`,
      withdrawn.tombstoneJson.replace(
        request.expectedPayloadSha256,
        "f".repeat(64),
      ),
      JSON.stringify({
        ...JSON.parse(withdrawn.tombstoneJson),
        nonce: "secret",
      }),
    ])
      expect(
        readCeremonyContextEnvelope({ ...withdrawn, tombstoneJson }, request),
      ).toBeNull();
    expect(
      readCeremonyContextEnvelope({ ...withdrawn, authorization: {} }, request),
    ).toBeNull();
  });
  it("rejects reflected issuer fields, unknown kinds and malformed source text", () => {
    const { request, available } = ceremonyContextFixture();
    for (const change of [
      { artifactId: id(3) },
      { kind: "content-changed" },
      { source: "\ud800" },
      { source: 42 },
      { source: "x".repeat(CEREMONY_CONTEXT_SOURCE_MAX_BYTES + 1) },
    ])
      expect(
        readCeremonyContextEnvelope({ ...available, ...change }, request),
      ).toBeNull();
  });
  it("derives the escaped-wire limit from the owned schema and keeps the global SQL cap separate", () => {
    const { binding } = ceremonyContextFixture();
    expect(CEREMONY_CONTEXT_SOURCE_MAX_BYTES).toBe(8 * 1024 * 1024);
    expect(CEREMONY_CONTEXT_RESPONSE_MAX_BYTES).toBe(16 * 1024 * 1024 + 4096);
    expect(ceremonyContextResponseMaxBytes(binding.schema)).toBe(
      2 * ceremonyPayloadMaxBytes(binding.schema) +
        CEREMONY_CONTEXT_ENVELOPE_MAX_BYTES,
    );
    expect(() =>
      ceremonyContextResponseMaxBytes(copy(ceremonySchema())),
    ).toThrow();
  });
});

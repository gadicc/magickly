import { describe, expect, it } from "vitest";
import {
  discoveryEntry,
  discoveryPage,
  discoveryRequest,
} from "../../tests/fixtures/ceremonyDiscovery";
import {
  CEREMONY_MAX_INSTANT_MS,
  CEREMONY_MIN_INSTANT_MS,
} from "../temples/ceremonyPayload";
import {
  CEREMONY_DISCOVERY_RESPONSE_MAX_BYTES,
  ceremonyDiscoveryPin,
  ceremonyDiscoveryScope,
  parseCeremonyDiscoveryEntry,
  parseCeremonyDiscoveryRequest,
  readCeremonyDiscoveryResponse,
} from "./ceremonyDiscoveryContract";

describe("published ceremony metadata contract", () => {
  it("owns exact requests, pages and canonical pins without a grant or label in the pin", () => {
    const input = discoveryRequest(),
      request = parseCeremonyDiscoveryRequest(input)!;
    const page = readCeremonyDiscoveryResponse(discoveryPage(input), request)!;
    expect(request).toEqual(input);
    expect(request).not.toBe(input);
    expect(Object.isFrozen(request)).toBe(true);
    expect(page.kind).toBe("available");
    if (page.kind !== "available") throw Error("Expected synthetic page");
    expect(Object.isFrozen(page.ceremonies[0])).toBe(true);
    expect(ceremonyDiscoveryPin(page, page.ceremonies[0])).toEqual({
      templeId: request.templeId,
      ritualId: request.ritualId,
      contentSha256: request.expectedContentSha256,
      locale: "en",
      ceremonyId: discoveryEntry().ceremonyId,
      revision: 1,
    });
  });
  it.each([
    { version: 2 },
    { locale: "he" },
    { expectedContentSha256: "A".repeat(64) },
    { requestId: "not-an-id" },
    { expectedActorId: "" },
    { templeId: "" },
    { ritualId: "" },
    { before: undefined },
    { extra: true },
    { before: { ...discoveryEntry() } },
    {
      before: {
        ceremonyId: discoveryEntry().ceremonyId,
        performanceInstantMs: -0,
      },
    },
  ])("rejects invalid request delta %j", (delta) => {
    expect(
      parseCeremonyDiscoveryRequest({ ...discoveryRequest(), ...delta }),
    ).toBeNull();
  });
  it("rejects accessors and exotic records without invoking the data getter", () => {
    let reads = 0;
    const input = discoveryRequest();
    Object.defineProperty(input, "templeId", {
      enumerable: true,
      get: () => {
        reads++;
        throw Error("getter");
      },
    });
    expect(parseCeremonyDiscoveryRequest(input)).toBeNull();
    expect(reads).toBe(0);
    expect(
      parseCeremonyDiscoveryRequest(
        Object.assign(Object.create({ inherited: true }), discoveryRequest()),
      ),
    ).toBeNull();
  });
  it.each([CEREMONY_MIN_INSTANT_MS, -1, 0, CEREMONY_MAX_INSTANT_MS])(
    "accepts full ceremony instant %s",
    (performanceInstantMs) => {
      expect(
        parseCeremonyDiscoveryEntry({
          ...discoveryEntry(),
          performanceInstantMs,
        }),
      ).not.toBeNull();
    },
  );
  it.each([
    { performanceInstantMs: -0 },
    { performanceInstantMs: CEREMONY_MIN_INSTANT_MS - 1 },
    { performanceInstantMs: CEREMONY_MAX_INSTANT_MS + 1 },
    { performanceInstantMs: 0.5 },
    { revision: 0 },
    { revision: 2_147_483_648 },
    { payloadSha256: "a" },
    { timeZone: "UTC+2" },
    { timeZone: "a".repeat(65) },
    { timeZone: "../UTC" },
    { label: " untrimmed" },
    { label: " " },
    { label: "😀".repeat(61) },
    { label: "\u202eHidden" },
    { extra: "private" },
  ])("rejects invalid entry delta %j", (delta) => {
    expect(
      parseCeremonyDiscoveryEntry({ ...discoveryEntry(), ...delta }),
    ).toBeNull();
  });
  it("checks zone syntax without depending on a local timezone database", () => {
    expect(
      parseCeremonyDiscoveryEntry({
        ...discoveryEntry(),
        timeZone: "Future/Zone",
        label: null,
      }),
    ).not.toBeNull();
  });
  it("rejects partial, duplicated, out-of-order or oversized pages", () => {
    const request = discoveryRequest(),
      a = discoveryEntry(2),
      b = discoveryEntry(1);
    expect(
      readCeremonyDiscoveryResponse(discoveryPage(request, [a, b]), request),
    ).not.toBeNull();
    for (const rows of [
      [b, a],
      [a, a],
      [a, { ...b, payloadSha256: "bad" }],
      Array.from({ length: 51 }, (_, i) => discoveryEntry(100 - i)),
    ])
      expect(
        readCeremonyDiscoveryResponse(discoveryPage(request, rows), request),
      ).toBeNull();
    expect(
      readCeremonyDiscoveryResponse(
        { ...discoveryPage(request), ceremonies: Array(1) },
        request,
      ),
    ).toBeNull();
  });
  it("uses ID to order equal dates and enforces the exclusive incoming cursor", () => {
    const a = discoveryEntry(2),
      b = {
        ...discoveryEntry(1),
        performanceInstantMs: a.performanceInstantMs,
      },
      request = discoveryRequest();
    expect(
      readCeremonyDiscoveryResponse(discoveryPage(request, [a, b]), request),
    ).not.toBeNull();
    const laterRequest = {
      ...request,
      before: {
        ceremonyId: a.ceremonyId,
        performanceInstantMs: a.performanceInstantMs,
      },
    };
    expect(
      readCeremonyDiscoveryResponse(
        discoveryPage(laterRequest, [a]),
        laterRequest,
      ),
    ).toBeNull();
    expect(
      readCeremonyDiscoveryResponse(
        discoveryPage(laterRequest, [b]),
        laterRequest,
      ),
    ).not.toBeNull();
  });
  it("accepts only a null cursor or the exact last row boundary", () => {
    const request = discoveryRequest(),
      page = discoveryPage(request, [discoveryEntry(2), discoveryEntry(1)]);
    const last = discoveryEntry(1),
      nextCursor = {
        ceremonyId: last.ceremonyId,
        performanceInstantMs: last.performanceInstantMs,
      };
    expect(
      readCeremonyDiscoveryResponse({ ...page, nextCursor }, request),
    ).not.toBeNull();
    for (const bad of [
      { ...nextCursor, performanceInstantMs: 3 },
      { ...nextCursor, ceremonyId: discoveryEntry(3).ceremonyId },
      { ...nextCursor, extra: true },
    ])
      expect(
        readCeremonyDiscoveryResponse({ ...page, nextCursor: bad }, request),
      ).toBeNull();
    expect(
      readCeremonyDiscoveryResponse(
        { ...page, ceremonies: [], nextCursor },
        request,
      ),
    ).toBeNull();
  });
  it.each([
    "requestId",
    "ownerId",
    "templeId",
    "ritualId",
    "contentSha256",
    "locale",
  ])("rejects changed scope %s", (key) => {
    const request = discoveryRequest();
    expect(
      readCeremonyDiscoveryResponse(
        { ...discoveryPage(request), [key]: "wrong" },
        request,
      ),
    ).toBeNull();
  });
  it.each(["denied", "authentication-required", "temporarily-unavailable"])(
    "owns exact %s responses without partial rows",
    (kind) => {
      const request = discoveryRequest(),
        reply = { ...ceremonyDiscoveryScope(request), kind };
      expect(readCeremonyDiscoveryResponse(reply, request)).toEqual(reply);
      expect(
        readCeremonyDiscoveryResponse({ ...reply, ceremonies: [] }, request),
      ).toBeNull();
    },
  );
  it("bounds maximal valid multibyte labels, zone syntax and all fifty entries", () => {
    const request = discoveryRequest();
    for (const performanceInstantMs of [
      CEREMONY_MIN_INSTANT_MS,
      CEREMONY_MAX_INSTANT_MS,
    ]) {
      const entries = Array.from({ length: 50 }, (_, i) => ({
        ...discoveryEntry(100 - i),
        performanceInstantMs,
        revision: 2_147_483_647,
        label: "界".repeat(120),
        timeZone: "a".repeat(64),
      }));
      const last = entries.at(-1)!,
        page = {
          ...discoveryPage(request, entries),
          nextCursor: { ceremonyId: last.ceremonyId, performanceInstantMs },
        };
      expect(readCeremonyDiscoveryResponse(page, request)).not.toBeNull();
      expect(
        new TextEncoder().encode(JSON.stringify(page)).byteLength,
      ).toBeLessThanOrEqual(CEREMONY_DISCOVERY_RESPONSE_MAX_BYTES);
    }
  });
  it("fails closed on revoked object inputs at every unknown-data boundary", () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(parseCeremonyDiscoveryRequest(proxy)).toBeNull();
    expect(parseCeremonyDiscoveryEntry(proxy)).toBeNull();
    expect(readCeremonyDiscoveryResponse(proxy, discoveryRequest())).toBeNull();
  });
  it("gives publication date precedence over ID for both page order and the incoming cursor", () => {
    const input = discoveryRequest(),
      newer = { ...discoveryEntry(1), performanceInstantMs: 20 },
      older = { ...discoveryEntry(2), performanceInstantMs: 10 };
    expect(newer.ceremonyId < older.ceremonyId).toBe(true);
    expect(
      readCeremonyDiscoveryResponse(
        discoveryPage(input, [newer, older]),
        input,
      ),
    ).not.toBeNull();
    expect(
      readCeremonyDiscoveryResponse(
        discoveryPage(input, [older, newer]),
        input,
      ),
    ).toBeNull();
    const afterNewer = {
      ...input,
      before: {
        ceremonyId: newer.ceremonyId,
        performanceInstantMs: newer.performanceInstantMs,
      },
    };
    expect(
      readCeremonyDiscoveryResponse(
        discoveryPage(afterNewer, [older]),
        afterNewer,
      ),
    ).not.toBeNull();
    expect(
      readCeremonyDiscoveryResponse(
        discoveryPage(afterNewer, [newer]),
        afterNewer,
      ),
    ).toBeNull();
  });
  it("bounds JSON escaping of maximal quote/backslash labels", () => {
    const input = discoveryRequest(),
      entries = Array.from({ length: 50 }, (_, i) => ({
        ...discoveryEntry(100 - i),
        label: String.fromCharCode(34, 92).repeat(60),
      })),
      last = entries.at(-1)!,
      page = {
        ...discoveryPage(input, entries),
        nextCursor: {
          ceremonyId: last.ceremonyId,
          performanceInstantMs: last.performanceInstantMs,
        },
      };
    expect(readCeremonyDiscoveryResponse(page, input)).not.toBeNull();
    expect(
      new TextEncoder().encode(JSON.stringify(page)).byteLength,
    ).toBeLessThanOrEqual(CEREMONY_DISCOVERY_RESPONSE_MAX_BYTES);
  });
});

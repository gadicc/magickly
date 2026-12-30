import { describe, expect, it } from "vitest";
import { ceremonyContextId as id } from "../../tests/fixtures/ceremonyContext";
import {
  parseCeremonyTempleRequest,
  readCeremonyTempleResponse,
} from "./ceremonyTempleContract";
import { TEMPLE_CONTEXT_PICKER_MAX_BYTES as MAX } from "./templeContextContract";

const request = {
  version: 1 as const,
  requestId: id(1),
  expectedActorId: id(2),
};
const page = (
  temples: unknown = [{ templeId: id(3), name: "Synthetic temple" }],
) => ({
  version: 1,
  requestId: request.requestId,
  ownerId: request.expectedActorId,
  kind: "available",
  temples,
});
describe("own-account ceremony temple directory", () => {
  it("owns exact metadata only and preserves C1's permissive well-formed name policy", () => {
    expect(parseCeremonyTempleRequest(request)).toEqual(request);
    expect(parseCeremonyTempleRequest(request)).not.toBe(request);
    for (const name of ["", "  ", "טקס 😀", "\n\u202e"]) {
      const value = page([{ templeId: id(3), name }]);
      expect(readCeremonyTempleResponse(value, request)).toEqual(value);
    }
    const result = readCeremonyTempleResponse(page(), request)!;
    expect(Object.isFrozen(result)).toBe(true);
    if (result.kind !== "available")
      throw Error("Expected synthetic directory");
    expect(Object.isFrozen(result.temples)).toBe(true);
    expect(Object.isFrozen(result.temples[0])).toBe(true);
  });
  it.each([
    { version: 2 },
    { requestId: "invalid" },
    { expectedActorId: "" },
    { extra: true },
    null,
  ])("rejects malformed request %j", (delta) => {
    expect(
      parseCeremonyTempleRequest(
        delta === null ? null : { ...request, ...delta },
      ),
    ).toBeNull();
  });
  it.each([
    { version: 2 },
    { requestId: id(8) },
    { ownerId: id(9) },
    { kind: "denied" },
    { private: "hidden" },
    null,
  ])("rejects unscoped response %j", (delta) => {
    expect(
      readCeremonyTempleResponse(
        delta === null ? null : { ...page(), ...delta },
        request,
      ),
    ).toBeNull();
  });
  it("keeps authentication and unavailable replies exact", () => {
    for (const kind of ["authentication-required", "temporarily-unavailable"]) {
      const { temples: _, ...base } = page();
      expect(readCeremonyTempleResponse({ ...base, kind }, request)).toEqual({
        ...base,
        kind,
      });
      expect(
        readCeremonyTempleResponse({ ...page(), kind }, request),
      ).toBeNull();
    }
    expect(
      readCeremonyTempleResponse(page(), { ...request, version: 2 } as never),
    ).toBeNull();
  });
  it.each(
    [
      [
        { templeId: id(3), name: "ok" },
        { templeId: id(3), name: "duplicate" },
      ],
      [{ templeId: "invalid", name: "ok" }],
      [{ templeId: id(3), name: 7 }],
      [{ templeId: id(3), name: "\ud800" }],
      [{ templeId: id(3), name: "ok", admin: true }],
      Array(1),
      Object.assign([], { extra: true }),
    ].map((temples) => ({ temples })),
  )("rejects malformed rows atomically %#", ({ temples }) => {
    expect(readCeremonyTempleResponse(page(temples), request)).toBeNull();
  });
  it("bounds the exact serialized UTF8 reply, including escaping", () => {
    const rows = Array.from({ length: 128 }, (_, i) => ({
      templeId: id(100 + i),
      name: "Synthetic",
    }));
    expect(readCeremonyTempleResponse(page(rows), request)).not.toBeNull();
    expect(
      readCeremonyTempleResponse(
        page([...rows, { templeId: id(999), name: "overflow" }]),
        request,
      ),
    ).toBeNull();
    const overhead = new TextEncoder().encode(
      JSON.stringify(page([{ templeId: id(3), name: "" }])),
    ).length;
    const exact = page([{ templeId: id(3), name: "x".repeat(MAX - overhead) }]);
    expect(new TextEncoder().encode(JSON.stringify(exact)).length).toBe(MAX);
    expect(readCeremonyTempleResponse(exact, request)).not.toBeNull();
    expect(
      readCeremonyTempleResponse(
        page([{ templeId: id(3), name: "x".repeat(MAX - overhead + 1) }]),
        request,
      ),
    ).toBeNull();
    expect(
      readCeremonyTempleResponse(
        page([{ templeId: id(3), name: "\\".repeat(MAX / 2) }]),
        request,
      ),
    ).toBeNull();
    expect(
      readCeremonyTempleResponse(
        page([{ templeId: id(3), name: "א".repeat(MAX / 2) }]),
        request,
      ),
    ).toBeNull();
  });
  it("never invokes data accessors and catches exotic proxies", () => {
    let reads = 0;
    const bad = { ...request };
    Object.defineProperty(bad, "requestId", {
      enumerable: true,
      get() {
        reads++;
        throw Error("Getter");
      },
    });
    expect(parseCeremonyTempleRequest(bad)).toBeNull();
    const rows = [{ templeId: id(3), name: "ok" }];
    Object.defineProperty(rows, "0", {
      enumerable: true,
      get() {
        reads++;
        throw Error("Getter");
      },
    });
    expect(readCeremonyTempleResponse(page(rows), request)).toBeNull();
    expect(reads).toBe(0);
    const proxy = new Proxy(
      {},
      {
        ownKeys() {
          throw Error("Proxy");
        },
      },
    );
    expect(parseCeremonyTempleRequest(proxy)).toBeNull();
    expect(readCeremonyTempleResponse(proxy, request)).toBeNull();
  });
});

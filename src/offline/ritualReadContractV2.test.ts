import { describe, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import {
  checkRequest,
  readPermission,
  readRequest,
  readTransport,
} from "./fixtures/ritualReadV2";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "./lease";
import {
  parseRitualPermissionRequest,
  parseRitualPermissionResponse,
  type RitualPermissionRequestV1,
} from "./permissionContract";
import {
  CURRENT_RITUAL_CAPABILITIES_HEADER,
  canDeliverRitualOutputV1,
  parseRitualCapabilitiesHeader,
} from "./ritualCapabilities";
import {
  canDeliverRitualReadOutput,
  parseRitualDeliveryRequestV3,
  parseRitualPermissionCheckRequestV4,
  parseRitualReadPermissionResponseV2,
  parseRitualRenderDescriptorAnyV,
  RITUAL_READER_V2_CONTRACTS,
  type RitualDeliveryRequestV3,
  type RitualPermissionCheckRequestV4,
} from "./ritualReadContractV2";

it("keeps request discriminators distinct from legacy and from each other", () => {
  const request = readRequest(),
    check = checkRequest(request);
  expect(parseRitualDeliveryRequestV3(request)).toEqual(request);
  expect(parseRitualPermissionCheckRequestV4(check)).toEqual(check);
  expect(parseRitualDeliveryRequestV3(check)).toBeNull();
  expect(parseRitualPermissionCheckRequestV4(request)).toBeNull();
  expect(parseRitualPermissionRequest(request)).toBeNull();
  // These compile-time assertions prevent erasing protocol tags during refactors.
  // @ts-expect-error delivery3 is not a request1
  const old: RitualPermissionRequestV1 = request;
  // @ts-expect-error check4 is not delivery3
  const delivery: RitualDeliveryRequestV3 = check;
  // @ts-expect-error delivery3 is not check4
  const checking: RitualPermissionCheckRequestV4 = request;
  void [old, delivery, checking];
});
it.each([
  null,
  [],
  {},
  "{}",
  { ...readRequest(), extra: true },
  { ...readRequest(), version: 1 },
  { ...readRequest(), requestId: "invalid" },
])("rejects malformed new request %j", (value) => {
  expect(parseRitualDeliveryRequestV3(value)).toBeNull();
  expect(
    parseRitualReadPermissionResponseV2(
      value as RitualDeliveryRequestV3,
      {},
      readTransport,
    ),
  ).toBeNull();
});
it("never invokes accessors and accepts only own enumerable data properties", () => {
  const request = readRequest(),
    getter = vi.fn(() => {
      throw Error("must not invoke");
    });
  Object.defineProperty(request, "version", { get: getter, enumerable: true });
  expect(parseRitualDeliveryRequestV3(request)).toBeNull();
  expect(
    parseRitualReadPermissionResponseV2(request, {}, readTransport),
  ).toBeNull();
  expect(getter).not.toHaveBeenCalled();
  for (const value of [
    Object.assign(Object.create({}), readRequest()),
    Object.defineProperty(readRequest(), "requestId", {
      value: createUuidV7(),
      enumerable: false,
    }),
    { ...readRequest(), [Symbol()]: true },
  ])
    expect(parseRitualDeliveryRequestV3(value)).toBeNull();
});
it("owns valid grants, editor tokens and descriptors while retaining grant version1", () => {
  const request = readRequest(),
    body = readPermission(request),
    result = parseRitualReadPermissionResponseV2(request, body, readTransport);
  expect(result).toEqual(body);
  body.grant.sourceEdit = false;
  body.editor.parentVersion = 6;
  body.rendered.descriptor.contentSha256 = "c".repeat(64);
  expect(result).toMatchObject({
    version: 2,
    grant: { version: 1, sourceEdit: true },
    editor: { parentVersion: 0 },
    rendered: { descriptor: { contentSha256: "b".repeat(64) } },
  });
});
it("reads original wire properties via data descriptors only, including nested objects", () => {
  const request = readRequest(),
    body = readPermission(request),
    get = vi.fn(() => {
      throw Error("raw get trap");
    });
  body.grant = new Proxy(body.grant, { get });
  body.editor = new Proxy(body.editor, { get });
  body.rendered.descriptor = new Proxy(body.rendered.descriptor, { get });
  body.rendered = new Proxy(body.rendered, { get });
  expect(
    parseRitualReadPermissionResponseV2(
      new Proxy(request, { get }),
      new Proxy(body, { get }),
      readTransport,
    ),
  ).toMatchObject({ version: 2, kind: "granted" });
  expect(get).not.toHaveBeenCalled();
});
it.each([
  "denied",
  "authentication-required",
  "temporarily-unavailable",
] as const)("requires uniform permission2 for %s", (kind) => {
  const request = readRequest(),
    body = {
      version: 2,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      ritualId: request.ritualId,
      kind,
    };
  expect(
    parseRitualReadPermissionResponseV2(request, body, readTransport),
  ).toEqual(body);
  expect(
    parseRitualReadPermissionResponseV2(
      request,
      { ...body, version: 1 },
      readTransport,
    )?.kind,
  ).toBe("temporarily-unavailable");
  expect(
    parseRitualPermissionResponse(
      { ...request, version: 1 },
      body,
      readTransport,
    )?.kind,
  ).toBe("temporarily-unavailable");
});
it("re-applies the available-output editor guard bypassed by temporary-render projection", () => {
  const request = readRequest(),
    body = readPermission(request);
  expect(
    parseRitualReadPermissionResponseV2(
      request,
      { ...body, editor: null },
      readTransport,
    )?.kind,
  ).toBe("temporarily-unavailable");
  expect(
    parseRitualReadPermissionResponseV2(
      request,
      { ...body, editor: null, rendered: { kind: "temporarily-unavailable" } },
      readTransport,
    )?.kind,
  ).toBe("granted");
  body.grant.sourceEdit = false;
  expect(
    parseRitualReadPermissionResponseV2(
      request,
      { ...body, editor: null },
      readTransport,
    )?.kind,
  ).toBe("granted");
  expect(
    parseRitualReadPermissionResponseV2(request, body, readTransport)?.kind,
  ).toBe("temporarily-unavailable");
});
const invalidPermission: Array<
  (body: ReturnType<typeof readPermission>) => void
> = [
  (body) => {
    body.requestId = createUuidV7();
  },
  (body) => {
    body.ownerId = createUuidV7();
  },
  (body) => {
    body.ritualId = createUuidV7();
  },
  (body) => {
    body.grant.ownerId = createUuidV7();
  },
  (body) => {
    body.grant.ritualId = createUuidV7();
  },
  (body) => {
    body.grant.leaseId = "invalid";
  },
  (body) => {
    body.grant.checkedAtMs = -1;
  },
  (body) => {
    body.grant.checkedAtMs = -0;
  },
  (body) => {
    body.grant.respondedAtMs = 99;
  },
  (body) => {
    body.grant.respondedAtMs = body.grant.expiresAtMs;
  },
  (body) => {
    body.grant.expiresAtMs = 101 + OFFLINE_AUTHORIZATION_WINDOW_MS;
  },
  (body) => {
    body.editor.parentVersion = -1;
  },
  (body) => {
    body.editor.parentVersion = 1.2;
  },
  (body) => {
    body.editor.currentRevisionId = "invalid";
  },
  (body) => {
    body.rendered.descriptor.contentSha256 = "not-a-hash";
  },
  (body) => {
    body.rendered.descriptor.descriptorSha256 = "not-a-hash";
  },
];
it.each(invalidPermission.map((mutate, i) => ({ mutate, i })))(
  "retains old permission rejection parity $i",
  ({ mutate }) => {
    const request = readRequest(),
      body = readPermission(request, "1");
    mutate(body);
    const old = parseRitualPermissionResponse(
      { ...request, version: 1 },
      { ...body, version: 1 },
      readTransport,
    );
    const next = parseRitualReadPermissionResponseV2(
      request,
      body,
      readTransport,
    );
    expect(next).toEqual(old && { ...old, version: 2 });
    expect(next?.kind).toBe("temporarily-unavailable");
  },
);
it("retains accepted profile1 parity with old grant validation", () => {
  const request = readRequest(),
    body = readPermission(request, "1");
  const old = parseRitualPermissionResponse(
    { ...request, version: 1 },
    { ...body, version: 1 },
    readTransport,
  );
  expect(
    parseRitualReadPermissionResponseV2(request, body, readTransport),
  ).toEqual(old && { ...old, version: 2 });
});
it.each(["1", "2"] as const)(
  "accepts profile%s in check4 permission",
  (profile) => {
    const request = checkRequest();
    expect(
      parseRitualReadPermissionResponseV2(
        request,
        readPermission(request, profile),
        readTransport,
      )?.kind,
    ).toBe("granted");
  },
);
it.each([
  { status: 403, sameOrigin: true, uncached: true },
  { ...readTransport, sameOrigin: false },
  { ...readTransport, uncached: false },
])("never trusts invalid transport %j", (transport) => {
  const request = readRequest();
  expect(
    parseRitualReadPermissionResponseV2(
      request,
      readPermission(request),
      transport,
    )?.kind,
  ).toBe("temporarily-unavailable");
});
it("accepts only the two exact descriptor pairs", () => {
  const descriptor = readPermission().rendered.descriptor;
  expect(parseRitualRenderDescriptorAnyV(descriptor)).toEqual(descriptor);
  for (const changed of [
    { ...descriptor, outputFormat: "other" },
    { ...descriptor, outputFormatVersion: "3" },
    { ...descriptor, extra: true },
  ])
    expect(parseRitualRenderDescriptorAnyV(changed)).toBeNull();
});
describe("disabled capability groundwork", () => {
  it("pins existing advertised header bytes", () =>
    expect(CURRENT_RITUAL_CAPABILITIES_HEADER).toBe(
      '{"version":1,"contracts":["json-rich-text/1","magickli-ritual-runtime/1","magickli-semantic-json/1","magickli-ritual-pug/1"]}',
    ));
  it("preserves legacy parity and requires both new contracts plus new envelopes", () => {
    const one = { outputFormat: "json-rich-text", outputFormatVersion: "1" },
      two = { ...one, outputFormatVersion: "2" };
    for (const contracts of [
      [],
      ["json-rich-text/1"],
      ["magickli-ritual-runtime/1"],
      ["json-rich-text/1", "magickli-ritual-runtime/1"],
      [...RITUAL_READER_V2_CONTRACTS],
      [RITUAL_READER_V2_CONTRACTS[0]],
      [RITUAL_READER_V2_CONTRACTS[1]],
    ]) {
      const capabilities = parseRitualCapabilitiesHeader(
        JSON.stringify({ version: 1, contracts }),
      )!;
      for (const version of [1, 2, 3, 4] as const) {
        expect(canDeliverRitualReadOutput(capabilities, one, version)).toBe(
          canDeliverRitualOutputV1(capabilities, one),
        );
        expect(canDeliverRitualReadOutput(capabilities, two, version)).toBe(
          version >= 3 &&
            RITUAL_READER_V2_CONTRACTS.every((contract) =>
              contracts.includes(contract),
            ),
        );
      }
    }
    expect(
      canDeliverRitualReadOutput(parseRitualCapabilitiesHeader(null)!, two, 3),
    ).toBe(false);
  });
});
describe("complete legacy rejection vocabulary under permission2", () => {
  function parity(
    input:
      | Record<string, unknown>
      | ((base: ReturnType<typeof readPermission>) => Record<string, unknown>),
  ) {
    const request = readRequest(),
      base = readPermission(request, "1");
    const patch = typeof input === "function" ? input(base) : input;
    const oldBody = { ...base, version: 1, ...patch },
      newBody = { ...base, ...patch };
    const old = parseRitualPermissionResponse(
      { ...request, version: 1 },
      oldBody,
      readTransport,
    );
    const next = parseRitualReadPermissionResponseV2(
      request,
      newBody,
      readTransport,
    );
    expect(old?.kind).toBe("temporarily-unavailable");
    expect(next).toEqual(old && { ...old, version: 2 });
  }
  it.each([
    null,
    undefined,
    false,
    42,
    "denied",
    [],
    {},
    new Error("Synthetic error"),
    { kind: "denied" },
  ])("keeps arbitrary body %j temporary", (body) => {
    const request = readRequest();
    expect(
      parseRitualReadPermissionResponseV2(request, body, readTransport)?.kind,
    ).toBe("temporarily-unavailable");
  });
  it.each([
    ["version", 2],
    ["leaseId", "bad"],
    ["ownerId", createUuidV7()],
    ["ritualId", createUuidV7()],
    ["sourceEdit", 1],
    ["checkedAtMs", NaN],
    ["checkedAtMs", -0],
    ["checkedAtMs", -1],
    ["checkedAtMs", 201],
    ["respondedAtMs", Infinity],
    ["respondedAtMs", 99],
    ["respondedAtMs", 100 + OFFLINE_AUTHORIZATION_WINDOW_MS],
    ["expiresAtMs", 200],
    ["expiresAtMs", NaN],
    ["expiresAtMs", 101 + OFFLINE_AUTHORIZATION_WINDOW_MS],
  ])("keeps grant %s=%s invalid", (key, value) =>
    parity((base) => ({ grant: { ...base.grant, [key]: value } })),
  );
  it.each([null, {}, [], { extra: 1 }])(
    "rejects incomplete grant %j",
    (grant) => parity({ grant }),
  );
  it.each([
    undefined,
    {},
    [],
    { currentRevisionId: "bad", parentVersion: 0 },
    { currentRevisionId: createUuidV7(), parentVersion: -1 },
    { currentRevisionId: createUuidV7(), parentVersion: -0 },
    { currentRevisionId: createUuidV7(), parentVersion: 1.1 },
  ])("rejects malformed editor %j", (editor) => parity({ editor }));
  it.each([
    null,
    {},
    [],
    { kind: "ready" },
    { kind: "temporarily-unavailable", descriptor: {} },
    { kind: "available", descriptor: {} },
  ])("rejects malformed rendering %j", (rendered) => parity({ rendered }));
  it.each([0, 201, 204, 301, 304, 400, 401, 403, 404, 500])(
    "cannot revoke on HTTP%s",
    (status) => {
      const request = readRequest(),
        permission = {
          version: 2,
          requestId: request.requestId,
          ownerId: request.expectedActorId,
          ritualId: request.ritualId,
          kind: "denied",
        };
      expect(
        parseRitualReadPermissionResponseV2(request, permission, {
          ...readTransport,
          status,
        })?.kind,
      ).toBe("temporarily-unavailable");
    },
  );
  it.each(["version", "requestId", "expectedActorId", "ritualId"])(
    "requires canonical own request %s",
    (key) => {
      const request = readRequest();
      for (const value of [
        undefined,
        key === "version" ? 1 : "bad",
        key === "version" ? 4 : createUuidV7().toUpperCase(),
      ])
        expect(
          parseRitualDeliveryRequestV3({ ...request, [key]: value }),
        ).toBeNull();
      const missing = { ...request };
      delete missing[key as keyof typeof missing];
      expect(parseRitualDeliveryRequestV3(missing)).toBeNull();
    },
  );
  it("catches hostile descriptor/prototype traps and null transport without exposing errors", () => {
    const request = readRequest(),
      body = readPermission(request);
    expect(
      parseRitualReadPermissionResponseV2(
        request,
        new Proxy(body, {
          getOwnPropertyDescriptor() {
            throw Error("Synthetic private detail");
          },
        }),
        readTransport,
      )?.kind,
    ).toBe("temporarily-unavailable");
    expect(
      parseRitualDeliveryRequestV3(
        new Proxy(request, {
          getPrototypeOf() {
            throw Error("Synthetic private detail");
          },
        }),
      ),
    ).toBeNull();
    expect(
      parseRitualReadPermissionResponseV2(request, body, null as never)?.kind,
    ).toBe("temporarily-unavailable");
    expect(
      parseRitualDeliveryRequestV3(Object.assign(Object.create(null), request)),
    ).toEqual(request);
  });
});
it("contains descriptor traps and invalid caller bindings before touching authority", () => {
  const request = readRequest(),
    body = readPermission(request),
    descriptor = body.rendered.descriptor;
  expect(
    parseRitualRenderDescriptorAnyV(
      new Proxy(descriptor, {
        getOwnPropertyDescriptor() {
          throw Error("Synthetic private detail");
        },
      }),
    ),
  ).toBeNull();
  expect(
    parseRitualReadPermissionResponseV2(
      new Proxy(request, {
        getPrototypeOf() {
          throw Error("Synthetic private detail");
        },
      }),
      body,
      readTransport,
    ),
  ).toBeNull();
  const excess = {
    ...descriptor,
    ...Object.fromEntries(
      Array.from({ length: 17 }, (_, i) => ["extra" + i, i]),
    ),
  };
  expect(parseRitualRenderDescriptorAnyV(excess)).toBeNull();
});

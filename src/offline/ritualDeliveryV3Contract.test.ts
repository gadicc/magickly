import { afterEach, describe, expect, it, vi } from "vitest";
import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import { createUuidV7 } from "../lib/ids";
import {
  checkRequest,
  readHash,
  readManifest2,
  readPermission,
  readTransport,
} from "./fixtures/ritualReadV2";
import {
  parseRitualBundleManifest,
  RITUAL_BUNDLE_MANIFEST_LIMITS,
} from "./ritualBundleManifest";
import { parseRitualBundleManifestV2 } from "./ritualBundleManifestV2";
import {
  CURRENT_RITUAL_CAPABILITIES_HEADER,
  RITUAL_CAPABILITIES_HEADER,
} from "./ritualCapabilities";
import { parseRitualPermissionCheckResponse } from "./ritualCheckContract";
import { parseRitualDeliveryResponse } from "./ritualDeliveryContract";
import {
  parseRitualDeliveryResponseV3,
  parseRitualPermissionCheckResponseV4,
} from "./ritualDeliveryV3Contract";
import { createRitualHttpHandlers } from "./ritualHttp";

vi.mock("server-only", () => ({}));
afterEach(() => vi.restoreAllMocks());
function fixture() {
  const f = readManifest2(),
    permission = readPermission(f.request);
  permission.rendered.descriptor = f.expected.descriptor;
  const body = {
    version: 3,
    requestId: f.request.requestId,
    ownerId: f.request.expectedActorId,
    ritualId: f.request.ritualId,
    routeAlias: null as string | null,
    permission,
    bundle: {
      bundleId: f.expected.bundleId,
      manifestJson: f.manifestJson,
      manifestSha256: f.manifestSha256,
    },
  };
  return { ...f, body };
}
it("adopts exact profile2 manifest bytes without materializing participant settings", async () => {
  const f = fixture(),
    result = await parseRitualDeliveryResponseV3(
      f.request,
      f.body,
      readTransport,
    );
  expect(result?.permission.kind).toBe("granted");
  expect(result?.bundle?.manifest).toEqual(f.manifest);
  expect(result?.bundle?.manifestJson).toBe(f.manifestJson);
  expect(JSON.stringify(result?.bundle?.manifest)).toBe(f.manifestJson);
  expect(Object.isFrozen(result?.bundle?.manifest)).toBe(true);
  expect(result?.bundle?.manifest.renderedJson).toContain('"type":"person"');
  expect(result?.bundle?.manifest.occurrences[0].path).toEqual(
    f.manifest.occurrences[0].path,
  );
});
it("keeps profile1 manifest bytes and identity when selected by the new envelope", async () => {
  const f = fixture(),
    renderedJson = JSON.stringify({
      children: [{ type: "text", value: "Synthetic legacy ritual" }],
    }),
    descriptor = {
      ...f.expected.descriptor,
      outputFormatVersion: "1" as const,
      contentSha256: readHash(renderedJson),
    };
  const manifest = {
    ...f.manifest,
    version: 1,
    descriptor,
    renderedJson,
    assets: [],
    occurrences: [],
  };
  const manifestJson = JSON.stringify(manifest),
    manifestSha256 = readHash(manifestJson);
  const body = {
    ...f.body,
    permission: {
      ...f.body.permission,
      rendered: { kind: "available", descriptor },
    },
    bundle: { ...f.body.bundle, manifestJson, manifestSha256 },
  };
  const result = await parseRitualDeliveryResponseV3(
    f.request,
    body,
    readTransport,
  );
  expect(result?.bundle?.manifest.version).toBe(1);
  expect(result?.bundle?.bundleId).toBe(f.manifest.bundleId);
  expect(result?.bundle?.manifestJson).toBe(manifestJson);
  expect(JSON.stringify(result?.bundle?.manifest)).toBe(manifestJson);
});
it("owns request, response, descriptor and scalar manifest bindings across asynchronous hashing", async () => {
  const f = fixture(),
    before = structuredClone(f.body),
    request = structuredClone(f.request);
  const pending = parseRitualDeliveryResponseV3(
    f.request,
    f.body,
    readTransport,
  );
  f.request.expectedActorId = createUuidV7();
  f.body.bundle.manifestJson = "{}";
  f.body.bundle.manifestSha256 = "c".repeat(64);
  f.body.bundle.bundleId = createUuidV7();
  f.body.permission.grant.sourceEdit = false;
  f.body.permission.rendered.descriptor.contentSha256 = "d".repeat(64);
  const result = await pending;
  expect(result?.permission).toMatchObject({
    ownerId: request.expectedActorId,
    grant: { sourceEdit: true },
  });
  expect(result?.bundle).toMatchObject(before.bundle);
  const g = fixture(),
    expected = structuredClone(g.expected),
    parsed = parseRitualBundleManifestV2(g.manifestJson, g.expected);
  g.expected.bundleId = createUuidV7();
  g.expected.manifestSha256 = "e".repeat(64);
  g.expected.descriptor.contentSha256 = "f".repeat(64);
  expect(await parsed).toMatchObject({
    bundleId: expected.bundleId,
    descriptor: expected.descriptor,
  });
});
it.each(["requestId", "ownerId", "ritualId", "routeAlias", "version"])(
  "withholds the whole delivery on wrong outer %s",
  async (key) => {
    const f = fixture(),
      body = { ...f.body, [key]: key === "version" ? 4 : createUuidV7() };
    expect(
      (await parseRitualDeliveryResponseV3(f.request, body, readTransport))
        ?.permission.kind,
    ).toBe("temporarily-unavailable");
  },
);
it("accepts only matching optional aliases and explicit uncached same-origin transport", async () => {
  const f = fixture(),
    alias = "a".repeat(24);
  expect(
    (
      await parseRitualDeliveryResponseV3(
        f.request,
        { ...f.body, routeAlias: alias },
        readTransport,
        alias,
      )
    )?.routeAlias,
  ).toBe(alias);
  for (const transport of [
    { ...readTransport, status: 403 },
    { ...readTransport, sameOrigin: false },
    { ...readTransport, uncached: false },
  ])
    expect(
      (await parseRitualDeliveryResponseV3(f.request, f.body, transport))
        ?.permission.kind,
    ).toBe("temporarily-unavailable");
  expect(
    await parseRitualDeliveryResponseV3(
      { ...f.request, version: 4 } as never,
      f.body,
      readTransport,
    ),
  ).toBeNull();
});
it("keeps null-bundle grants valid but rejects any offered bundle without available granted output", async () => {
  const f = fixture();
  expect(
    (
      await parseRitualDeliveryResponseV3(
        f.request,
        { ...f.body, bundle: null },
        readTransport,
      )
    )?.permission.kind,
  ).toBe("granted");
  const denied = {
    version: 2,
    requestId: f.request.requestId,
    ownerId: f.request.expectedActorId,
    ritualId: f.request.ritualId,
    kind: "denied",
  };
  expect(
    (
      await parseRitualDeliveryResponseV3(
        f.request,
        { ...f.body, permission: denied, bundle: null },
        readTransport,
      )
    )?.permission.kind,
  ).toBe("denied");
  for (const permission of [
    denied,
    { ...f.body.permission, rendered: { kind: "temporarily-unavailable" } },
    { ...denied, version: 1 },
  ])
    expect(
      (
        await parseRitualDeliveryResponseV3(
          f.request,
          { ...f.body, permission },
          readTransport,
        )
      )?.permission.kind,
    ).toBe("temporarily-unavailable");
});
it.each(["bundleId", "manifestSha256", "manifestJson"])(
  "rejects wrong bundle %s",
  async (key) => {
    const f = fixture(),
      body = {
        ...f.body,
        bundle: {
          ...f.body.bundle,
          [key]:
            key === "bundleId"
              ? createUuidV7()
              : key === "manifestSha256"
                ? "e".repeat(64)
                : "{}",
        },
      };
    expect(
      (await parseRitualDeliveryResponseV3(f.request, body, readTransport))
        ?.permission.kind,
    ).toBe("temporarily-unavailable");
  },
);
it.each(["version", "descriptor"])(
  "refuses cross-profile manifest %s even with matching manifest checksum",
  async (field) => {
    const f = fixture(),
      manifest = {
        ...f.manifest,
        ...(field === "version"
          ? { version: 1 }
          : {
              descriptor: {
                ...f.manifest.descriptor,
                outputFormatVersion: "1",
              },
            }),
      };
    const manifestJson = JSON.stringify(manifest),
      body = {
        ...f.body,
        bundle: {
          ...f.body.bundle,
          manifestJson,
          manifestSha256: readHash(manifestJson),
        },
      };
    expect(
      (await parseRitualDeliveryResponseV3(f.request, body, readTransport))
        ?.permission.kind,
    ).toBe("temporarily-unavailable");
  },
);
it("preserves all old decoder refusals of new envelope/inner/manifest versions", async () => {
  const f = fixture(),
    old = { ...f.request, version: 1 as const };
  expect(
    (await parseRitualDeliveryResponse(old, f.body, readTransport))?.permission
      .kind,
  ).toBe("temporarily-unavailable");
  expect(
    parseRitualPermissionCheckResponse(
      old,
      { ...f.body, version: 4 },
      readTransport,
    )?.permission.kind,
  ).toBe("temporarily-unavailable");
  expect(
    await parseRitualBundleManifest(f.manifestJson, {
      ...f.expected,
      descriptor: { ...f.expected.descriptor, outputFormatVersion: "1" },
    }),
  ).toBeNull();
  expect(
    (
      await parseRitualDeliveryResponseV3(
        f.request,
        { ...f.body, permission: { ...f.body.permission, version: 1 } },
        readTransport,
      )
    )?.permission.kind,
  ).toBe("temporarily-unavailable");
});
it("rejects alternate or duplicate manifest representations and exact binding changes", async () => {
  const f = fixture();
  for (const wire of [
    f.manifestJson + " ",
    f.manifestJson.replace('"version":2', '"version":2,"version":2'),
  ])
    expect(
      await parseRitualBundleManifestV2(wire, {
        ...f.expected,
        manifestSha256: readHash(wire),
      }),
    ).toBeNull();
  for (const descriptor of [
    { ...f.expected.descriptor, outputFormat: "unknown" },
    { ...f.expected.descriptor, outputFormatVersion: "1" },
    { ...f.expected.descriptor, descriptorSha256: "e".repeat(64) },
  ])
    expect(
      await parseRitualBundleManifestV2(f.manifestJson, {
        ...f.expected,
        descriptor,
      } as never),
    ).toBeNull();
  expect(RITUAL_V2_LIMITS.sourceBytes).toBe(
    RITUAL_BUNDLE_MANIFEST_LIMITS.renderedBytes,
  );
});
describe("identity-only check4", () => {
  it("accepts matching version2 permission but never a manifest", () => {
    const f = fixture(),
      request = checkRequest(f.request),
      body = {
        ...f.body,
        version: 4,
        bundle: {
          bundleId: f.expected.bundleId,
          manifestSha256: f.manifestSha256,
        },
      };
    expect(
      parseRitualPermissionCheckResponseV4(request, body, readTransport),
    ).toMatchObject({
      permission: { version: 2, kind: "granted" },
      bundle: body.bundle,
    });
    for (const bundle of [
      { ...body.bundle, manifestJson: f.manifestJson },
      { ...body.bundle, bundleId: "invalid" },
      { ...body.bundle, manifestSha256: "not-a-hash" },
    ])
      expect(
        parseRitualPermissionCheckResponseV4(
          request,
          { ...body, bundle },
          readTransport,
        )?.permission.kind,
      ).toBe("temporarily-unavailable");
    expect(
      parseRitualPermissionCheckResponseV4(
        f.request as never,
        body,
        readTransport,
      ),
    ).toBeNull();
    expect(
      parseRitualPermissionCheckResponseV4(
        request,
        { ...body, version: 2 },
        readTransport,
      )?.permission.kind,
    ).toBe("temporarily-unavailable");
  });
  it("cannot carry a bundle on a denied or unavailable permission", () => {
    const f = fixture(),
      request = checkRequest(f.request),
      base = {
        ...f.body,
        version: 4,
        bundle: {
          bundleId: f.expected.bundleId,
          manifestSha256: f.manifestSha256,
        },
      };
    const permission = {
      version: 2,
      requestId: request.requestId,
      ownerId: request.expectedActorId,
      ritualId: request.ritualId,
      kind: "denied",
    };
    expect(
      parseRitualPermissionCheckResponseV4(
        request,
        { ...base, permission },
        readTransport,
      )?.permission.kind,
    ).toBe("temporarily-unavailable");
    expect(
      parseRitualPermissionCheckResponseV4(
        request,
        { ...base, permission, bundle: null },
        readTransport,
      )?.permission.kind,
    ).toBe("denied");
  });
});
it.each([3, 4])(
  "captures the current handler's exact disabled refusal of body%s without any SQL/service work",
  async (version) => {
    const fail = () => {
      throw Error("Unexpected service invocation");
    };
    const services = {
      resolveRouteAlias: vi.fn(fail),
      checkPermission: vi.fn(fail),
      getManifest: vi.fn(fail),
      readAsset: vi.fn(fail),
    };
    const handlers = createRitualHttpHandlers(services),
      f = fixture();
    const response = await handlers.permission(
      new Request("https://synthetic.example/api/rituals/permission", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [RITUAL_CAPABILITIES_HEADER]: CURRENT_RITUAL_CAPABILITIES_HEADER,
        },
        body: JSON.stringify({ ...f.request, version }),
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.text()).toBe('{"error":"invalid-request"}');
    expect(Object.fromEntries(response.headers)).toEqual({
      "cache-control": "private, no-store, max-age=0",
      "content-type": "application/json",
      expires: "0",
      pragma: "no-cache",
      vary: "Cookie",
      "x-content-type-options": "nosniff",
    });
    for (const service of Object.values(services))
      expect(service).not.toHaveBeenCalled();
  },
);
it.each([
  undefined,
  [],
  {},
  { bundleId: 1, manifestJson: "{}", manifestSha256: "a".repeat(64) },
  { bundleId: createUuidV7(), manifestJson: 1, manifestSha256: "a".repeat(64) },
  { bundleId: createUuidV7(), manifestJson: "{}", manifestSha256: 1 },
])("refuses malformed offered bundle %j", async (bundle) => {
  const f = fixture();
  expect(
    (
      await parseRitualDeliveryResponseV3(
        f.request,
        { ...f.body, bundle },
        readTransport,
      )
    )?.permission.kind,
  ).toBe("temporarily-unavailable");
});
it("contains hostile wire records in both protocols without leaking exceptions", async () => {
  const f = fixture(),
    hostile = new Proxy(f.body, {
      getPrototypeOf() {
        throw Error("Synthetic private detail");
      },
    });
  expect(
    (await parseRitualDeliveryResponseV3(f.request, hostile, readTransport))
      ?.permission.kind,
  ).toBe("temporarily-unavailable");
  expect(
    parseRitualPermissionCheckResponseV4(
      checkRequest(f.request),
      hostile,
      readTransport,
    )?.permission.kind,
  ).toBe("temporarily-unavailable");
});
it("check4 retains the same transport, inner-version and unavailable-render rules", () => {
  const f = fixture(),
    request = checkRequest(f.request),
    body = {
      ...f.body,
      version: 4,
      bundle: {
        bundleId: f.expected.bundleId,
        manifestSha256: f.manifestSha256,
      },
    };
  expect(
    parseRitualPermissionCheckResponseV4(request, body, {
      ...readTransport,
      uncached: false,
    })?.permission.kind,
  ).toBe("temporarily-unavailable");
  expect(
    parseRitualPermissionCheckResponseV4(
      request,
      { ...body, permission: { ...body.permission, version: 1 } },
      readTransport,
    )?.permission.kind,
  ).toBe("temporarily-unavailable");
  expect(
    parseRitualPermissionCheckResponseV4(
      request,
      {
        ...body,
        permission: {
          ...body.permission,
          rendered: { kind: "temporarily-unavailable" },
        },
      },
      readTransport,
    )?.permission.kind,
  ).toBe("temporarily-unavailable");
  expect(
    parseRitualPermissionCheckResponseV4(
      request,
      {
        ...body,
        permission: {
          ...body.permission,
          rendered: { kind: "temporarily-unavailable" },
        },
        bundle: null,
      },
      readTransport,
    )?.permission.kind,
  ).toBe("granted");
});

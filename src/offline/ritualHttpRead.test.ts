import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import {
  checkRequest,
  readHash,
  readManifest2,
  readPermission,
  readRequest,
} from "./fixtures/ritualReadV2";
import type {
  RitualBundleManifestAnyV,
  RitualBundleManifestV2,
} from "./ritualBundleManifest";
import {
  CURRENT_RITUAL_CAPABILITIES,
  CURRENT_RITUAL_CAPABILITIES_HEADER,
  RITUAL_CAPABILITIES_HEADER,
} from "./ritualCapabilities";
import { parseRitualPermissionCheckResponse } from "./ritualCheckContract";
import { parseRitualDeliveryResponse } from "./ritualDeliveryContract";
import {
  parseRitualDeliveryResponseV3,
  parseRitualPermissionCheckResponseV4,
} from "./ritualDeliveryV3Contract";
import {
  createRitualHttpHandlers,
  type RitualHttpReadOptions,
  type RitualHttpServices,
  type RitualReadHttpManifest,
  type RitualReadHttpServicesV2,
} from "./ritualHttp";
import {
  parseRitualDeliveryRequestV3,
  parseRitualPermissionCheckRequestV4,
  type RitualReadPermissionResponseV2,
  type RitualReadRequest,
  readRitualWireRecord,
} from "./ritualReadContractV2";
import { createSqlRitualReadPermissionChecker } from "./sqlReadPermissionCheck";

vi.mock("server-only", () => ({}));

const alias = "0123456789abcdef01234567";
const header = (contracts: readonly string[]) =>
  JSON.stringify({ version: 1, contracts });
const both = header([
  ...CURRENT_RITUAL_CAPABILITIES.contracts,
  "json-rich-text/2",
  "magickli-ritual-runtime/2",
]);
const capabilities: {
  name: string;
  header: string | null;
  supports: readonly ("1" | "2")[];
}[] = [
  { name: "implicit1", header: null, supports: ["1"] },
  { name: "both", header: both, supports: ["1", "2"] },
  {
    name: "only1",
    header: CURRENT_RITUAL_CAPABILITIES_HEADER,
    supports: ["1"],
  },
  {
    name: "only2",
    header: header(["json-rich-text/2", "magickli-ritual-runtime/2"]),
    supports: ["2"],
  },
  { name: "partial2", header: header(["json-rich-text/2"]), supports: [] },
  { name: "none", header: header([]), supports: [] },
];

function fixture(version: 3 | 4 = 3, profile: "1" | "2" = "2") {
  const seed = readRequest();
  const input: RitualReadRequest = version === 3 ? seed : checkRequest(seed);
  const v2 = readManifest2(seed),
    empty = '{"children":[]}';
  const manifest: RitualBundleManifestAnyV =
    profile === "2"
      ? v2.manifest
      : {
          ...v2.manifest,
          version: 1,
          descriptor: {
            ...v2.manifest.descriptor,
            contentSha256: readHash(empty),
            outputFormatVersion: "1",
          },
          renderedJson: empty,
          assets: [],
          occurrences: [],
        };
  const manifestJson = JSON.stringify(manifest);
  const publication: RitualReadHttpManifest = {
    manifest,
    manifestJson,
    manifestSha256: readHash(manifestJson),
  };
  const p = readPermission(input, profile);
  // Match real checker's inner field order for byte/order assertions.
  const permission: Extract<
    RitualReadPermissionResponseV2,
    { kind: "granted" }
  > = {
    version: 2,
    requestId: input.requestId,
    ownerId: input.expectedActorId,
    ritualId: input.ritualId,
    kind: "granted",
    rendered: {
      kind: "available",
      descriptor: structuredClone(manifest.descriptor),
    },
    editor: p.editor,
    grant: p.grant,
  };
  const events: string[] = [];
  const legacy = {
    resolveRouteAlias: vi.fn<RitualHttpServices["resolveRouteAlias"]>(
      async () => {
        events.push("alias");
        return input.ritualId;
      },
    ),
    checkPermission: vi.fn<RitualHttpServices["checkPermission"]>(
      async () => null,
    ),
    getManifest: vi.fn<RitualHttpServices["getManifest"]>(async () => null),
    readAsset: vi.fn<RitualHttpServices["readAsset"]>(async () => null),
  };
  const read = {
    checkPermission: vi.fn<RitualReadHttpServicesV2["checkPermission"]>(
      async () => {
        events.push("permission");
        return structuredClone(permission);
      },
    ),
    getManifest: vi.fn<RitualReadHttpServicesV2["getManifest"]>(async () => {
      events.push("manifest");
      return structuredClone(publication);
    }),
  };
  return {
    input,
    profile,
    publication,
    permission,
    legacy,
    read,
    events,
    handlers: createRitualHttpHandlers(legacy, { read }),
  };
}
type Fixture = ReturnType<typeof fixture>;
async function exchange(
  f: Fixture,
  options: {
    header?: string | null;
    alias?: string;
    body?: unknown;
    handlers?: ReturnType<typeof createRitualHttpHandlers>;
  } = {},
) {
  const bound = structuredClone(f.input);
  const headers = new Headers({ "Content-Type": "application/json" });
  const caps = options.header === undefined ? both : options.header;
  if (caps !== null) headers.set(RITUAL_CAPABILITIES_HEADER, caps);
  if (options.alias !== undefined)
    headers.set("X-Magickli-Ritual-Alias", options.alias);
  const request = new Request(
    "https://synthetic.example/api/rituals/permission",
    {
      method: "POST",
      headers,
      body: JSON.stringify(
        Object.hasOwn(options, "body") ? options.body : bound,
      ),
    },
  );
  const response = await (options.handlers ?? f.handlers).permission(request);
  const text = await response.clone().text();
  const body = await response.json();
  // Assert outside the handler so expected-error cases cannot swallow a test failure.
  for (const [input] of f.read.checkPermission.mock.calls) {
    expect(input).toStrictEqual(bound);
    expect(Object.isFrozen(input)).toBe(true);
  }
  for (const [input] of f.read.getManifest.mock.calls) {
    expect(Object.keys(input)).toEqual(["expectedActorId", "ritualId"]);
    expect(input).toStrictEqual({
      expectedActorId: bound.expectedActorId,
      ritualId: bound.ritualId,
    });
  }
  expect(response.headers.get("cache-control")).toContain("no-store");
  const transport = {
    status: response.status,
    sameOrigin: true,
    uncached: true,
  };
  const accepted =
    bound.version === 3
      ? await parseRitualDeliveryResponseV3(
          bound,
          body,
          transport,
          options.alias ?? null,
        )
      : parseRitualPermissionCheckResponseV4(
          bound,
          body,
          transport,
          options.alias ?? null,
        );
  return { response, body, text, accepted };
}

describe.each([3, 4] as const)("opt-in HTTP protocol%d", (version) => {
  describe.each(["1", "2"] as const)("selected profile%s", (profile) => {
    it.each(capabilities)("round-trips capability $name", async (caps) => {
      const f = fixture(version, profile),
        { response, body, accepted } = await exchange(f, {
          header: caps.header,
        });
      const supported = caps.supports.includes(profile);
      const expected = supported
        ? f.permission
        : { ...f.permission, rendered: { kind: "temporarily-unavailable" } };
      expect(response.status).toBe(200);
      expect(body.permission).toEqual(expected);
      expect(accepted?.permission).toEqual(expected);
      expect(!!accepted?.bundle).toBe(supported);
      expect(!!body.bundle).toBe(supported);
      expect(f.read.checkPermission).toHaveBeenCalledTimes(supported ? 2 : 1);
      expect(f.read.getManifest).toHaveBeenCalledTimes(supported ? 1 : 0);
      expect(f.legacy.checkPermission).not.toHaveBeenCalled();
      expect(f.legacy.getManifest).not.toHaveBeenCalled();
      expect(f.legacy.readAsset).not.toHaveBeenCalled();
      expect(f.legacy.resolveRouteAlias).not.toHaveBeenCalled();
      if (body.bundle)
        expect(Object.keys(body.bundle)).toEqual(
          version === 3
            ? ["bundleId", "manifestJson", "manifestSha256"]
            : ["bundleId", "manifestSha256"],
        );
    });
    it.each([
      "denied",
      "authentication-required",
      "temporarily-unavailable",
    ] as const)(
      "round-trips initial %s without publication lookup",
      async (kind) => {
        const f = fixture(version, profile);
        const permission: RitualReadPermissionResponseV2 = {
          version: 2,
          requestId: f.input.requestId,
          ownerId: f.input.expectedActorId,
          ritualId: f.input.ritualId,
          kind,
        };
        f.read.checkPermission.mockResolvedValue(permission);
        const { body, accepted } = await exchange(f);
        expect(body.permission).toEqual(permission);
        expect(accepted?.permission).toEqual(permission);
        expect(body.bundle).toBeNull();
        expect(accepted?.bundle).toBeNull();
        expect(f.read.checkPermission).toHaveBeenCalledTimes(1);
        expect(f.read.getManifest).not.toHaveBeenCalled();
      },
    );
    it("still rechecks an absent or rejected publication", async () => {
      const f = fixture(version, profile);
      f.read.getManifest.mockResolvedValue(null);
      const { body, accepted } = await exchange(f);
      expect(body.permission).toEqual(f.permission);
      expect(accepted?.permission).toEqual(f.permission);
      expect(accepted?.bundle).toBeNull();
      expect(f.read.checkPermission).toHaveBeenCalledTimes(2);
    });
    it("pins shared alias sequence and response key order", async () => {
      const f = fixture(version, profile),
        { body, accepted } = await exchange(f, { alias });
      expect(f.events).toEqual([
        "alias",
        "permission",
        "manifest",
        "permission",
      ]);
      expect(f.legacy.resolveRouteAlias).toHaveBeenCalledExactlyOnceWith(alias);
      expect(accepted?.routeAlias).toBe(alias);
      expect(Object.keys(body)).toEqual([
        "version",
        "requestId",
        "ownerId",
        "ritualId",
        "routeAlias",
        "permission",
        "bundle",
      ]);
      expect(Object.keys(body.permission)).toEqual([
        "version",
        "requestId",
        "ownerId",
        "ritualId",
        "kind",
        "rendered",
        "editor",
        "grant",
      ]);
      expect(JSON.stringify(body)).toBe(
        JSON.stringify({
          version,
          requestId: f.input.requestId,
          ownerId: f.input.expectedActorId,
          ritualId: f.input.ritualId,
          routeAlias: alias,
          permission: f.permission,
          bundle:
            version === 3
              ? {
                  bundleId: f.publication.manifest.bundleId,
                  manifestJson: f.publication.manifestJson,
                  manifestSha256: f.publication.manifestSha256,
                }
              : {
                  bundleId: f.publication.manifest.bundleId,
                  manifestSha256: f.publication.manifestSha256,
                },
        }),
      );
    });
  });
  it("composes the actual strict checker with a frozen owned request and no database", async () => {
    const f = fixture(version),
      transaction = vi.fn();
    const session = vi.fn(async () => null),
      check = createSqlRitualReadPermissionChecker({ transaction }, session);
    f.read.checkPermission.mockImplementation(async (input) => {
      expect(Object.isFrozen(input)).toBe(true);
      const owned = readRitualWireRecord(input);
      expect(owned).toStrictEqual(f.input);
      expect(
        version === 3
          ? parseRitualDeliveryRequestV3(owned)
          : parseRitualPermissionCheckRequestV4(owned),
      ).toStrictEqual(f.input);
      return check(input);
    });
    const { body, accepted } = await exchange(f);
    expect(body.permission.kind).toBe("authentication-required");
    expect(accepted?.permission).toEqual(body.permission);
    expect(session).toHaveBeenCalledTimes(1);
    expect(transaction).not.toHaveBeenCalled();
    expect(f.read.getManifest).not.toHaveBeenCalled();
  });
  it.each(["{", "not-json"])(
    "rejects malformed capability %s before all services",
    async (header) => {
      const f = fixture(version),
        { response, accepted } = await exchange(f, { header, alias });
      expect(response.status).toBe(400);
      expect(accepted?.permission.kind).toBe("temporarily-unavailable");
      expect(f.events).toEqual([]);
    },
  );
  it.each([{ extra: true }, { ritualId: "invalid" }])(
    "rejects malformed new body %j before services",
    async (patch) => {
      const f = fixture(version),
        { response, accepted } = await exchange(f, {
          body: { ...f.input, ...patch },
        });
      expect(response.status).toBe(400);
      expect(accepted?.permission.kind).toBe("temporarily-unavailable");
      expect(f.events).toEqual([]);
    },
  );
});

it("keeps port and manifest type boundaries explicit", () => {
  expectTypeOf<RitualHttpServices>().not.toExtend<RitualReadHttpServicesV2>();
  expectTypeOf<RitualReadHttpServicesV2>().not.toExtend<RitualHttpServices>();
  expectTypeOf<
    RitualBundleManifestV2["descriptor"]["outputFormatVersion"]
  >().toEqualTypeOf<"2">();
});
it.each([
  null,
  {},
  { checkPermission: async () => null },
  { getManifest: async () => null },
])("rejects incomplete explicit read port %j at construction", async (read) => {
  const f = fixture();
  expect(() =>
    createRitualHttpHandlers(f.legacy, {
      read,
    } as unknown as RitualHttpReadOptions),
  ).toThrow("Invalid ritual read service port");
});
describe.each([3, 4] as const)(
  "default refusal with new headers%d",
  (version) => {
    it.each(["omitted", "undefined"] as const)(
      "rejects with port%s before every service",
      async (mode) => {
        const f = fixture(version);
        const handlers =
          mode === "omitted"
            ? createRitualHttpHandlers(f.legacy)
            : createRitualHttpHandlers(f.legacy, { read: undefined });
        const { response, text, accepted } = await exchange(f, {
          handlers,
          alias,
        });
        expect(response.status).toBe(400);
        expect(text).toBe('{"error":"invalid-request"}');
        expect(accepted?.permission.kind).toBe("temporarily-unavailable");
        expect(f.events).toEqual([]);
        expect(f.legacy.resolveRouteAlias).not.toHaveBeenCalled();
        expect(f.legacy.checkPermission).not.toHaveBeenCalled();
        expect(f.legacy.getManifest).not.toHaveBeenCalled();
        expect(f.legacy.readAsset).not.toHaveBeenCalled();
        expect(f.read.checkPermission).not.toHaveBeenCalled();
        expect(f.read.getManifest).not.toHaveBeenCalled();
      },
    );
  },
);

const finalStates = [
  "denied",
  "authentication-required",
  "temporarily-unavailable",
  "rendered-unavailable",
  "source-downgrade",
  "descriptor-changed",
  "content-changed",
  "profile-changed",
  "format-unsupported",
] as const;
for (const version of [3, 4] as const) {
  for (const profile of ["1", "2"] as const) {
    describe(`final recheck request${version} profile${profile}`, () => {
      it.each(finalStates)("round-trips final %s", async (state) => {
        const f = fixture(version, profile);
        let final: RitualReadPermissionResponseV2;
        if (
          state === "denied" ||
          state === "authentication-required" ||
          state === "temporarily-unavailable"
        )
          final = {
            version: 2,
            requestId: f.input.requestId,
            ownerId: f.input.expectedActorId,
            ritualId: f.input.ritualId,
            kind: state,
          };
        else {
          final = structuredClone(f.permission);
          if (state === "rendered-unavailable")
            final.rendered = { kind: "temporarily-unavailable" };
          else if (state === "source-downgrade") {
            final.grant.sourceEdit = false;
            final.editor = null;
          } else if (final.rendered.kind === "available") {
            const descriptor = final.rendered.descriptor;
            if (state === "descriptor-changed")
              descriptor.descriptorSha256 = "c".repeat(64);
            if (state === "content-changed")
              descriptor.contentSha256 = "c".repeat(64);
            if (state === "profile-changed")
              Object.assign(descriptor, {
                outputFormatVersion: profile === "1" ? "2" : "1",
              });
            if (state === "format-unsupported")
              Object.assign(descriptor, { outputFormat: "future" });
          }
        }
        const expected =
          state === "format-unsupported"
            ? { ...final, rendered: { kind: "temporarily-unavailable" } }
            : final;
        f.read.checkPermission
          .mockResolvedValueOnce(structuredClone(f.permission))
          .mockResolvedValueOnce(final);
        const { response, body, accepted } = await exchange(f);
        expect(response.status).toBe(200);
        expect(body.permission).toEqual(expected);
        expect(accepted?.permission).toEqual(expected);
        expect(!!body.bundle).toBe(state === "source-downgrade");
        expect(!!accepted?.bundle).toBe(state === "source-downgrade");
        expect(f.read.checkPermission).toHaveBeenCalledTimes(2);
        expect(f.read.getManifest).toHaveBeenCalledTimes(1);
      });
      it("owns publication scalars before the final asynchronous check", async () => {
        const f = fixture(version, profile),
          original = structuredClone(f.publication);
        f.read.getManifest.mockResolvedValue(f.publication);
        f.read.checkPermission
          .mockResolvedValueOnce(structuredClone(f.permission))
          .mockImplementationOnce(async () => {
            Object.assign(f.publication, {
              manifestJson: "mutated",
              manifestSha256: "c".repeat(64),
            });
            Object.assign(f.publication.manifest, {
              bundleId: createUuidV7(),
              ritualId: createUuidV7(),
            });
            f.publication.manifest.descriptor.descriptorSha256 = "c".repeat(64);
            return structuredClone(f.permission);
          });
        const { body, accepted } = await exchange(f);
        expect(accepted?.permission).toEqual(f.permission);
        expect(accepted?.bundle?.bundleId).toBe(original.manifest.bundleId);
        expect(accepted?.bundle?.manifestSha256).toBe(original.manifestSha256);
        if (version === 3)
          expect(body.bundle.manifestJson).toBe(original.manifestJson);
      });
    });
  }
}

const publicationFaults: {
  name: string;
  patch: (value: RitualReadHttpManifest) => void;
}[] = [
  {
    name: "hash scalar type",
    patch: (value) =>
      Object.assign(value, { manifestSha256: ["a".repeat(64)] }),
  },
  {
    name: "missing manifest",
    patch: (value) => Object.assign(value, { manifest: null }),
  },
  {
    name: "undefined manifest",
    patch: (value) => Object.assign(value, { manifest: undefined }),
  },

  {
    name: "ritual",
    patch: (value) =>
      Object.assign(value.manifest, { ritualId: createUuidV7() }),
  },
  {
    name: "schema",
    patch: (value) =>
      Object.assign(value.manifest, {
        version: value.manifest.version === 1 ? 2 : 1,
      }),
  },
  {
    name: "descriptor hash",
    patch: (value) =>
      Object.assign(value.manifest.descriptor, {
        descriptorSha256: "c".repeat(64),
      }),
  },
  {
    name: "content hash",
    patch: (value) =>
      Object.assign(value.manifest.descriptor, {
        contentSha256: "c".repeat(64),
      }),
  },
  {
    name: "output format",
    patch: (value) =>
      Object.assign(value.manifest.descriptor, { outputFormat: "future" }),
  },
  {
    name: "output version",
    patch: (value) =>
      Object.assign(value.manifest.descriptor, {
        outputFormatVersion: value.manifest.version === 1 ? "2" : "1",
      }),
  },
  {
    name: "bundle id",
    patch: (value) => Object.assign(value.manifest, { bundleId: "invalid" }),
  },
  {
    name: "manifest hash",
    patch: (value) => Object.assign(value, { manifestSha256: "invalid" }),
  },
  {
    name: "manifest string type",
    patch: (value) => Object.assign(value, { manifestJson: null }),
  },
  {
    name: "descriptor shape",
    patch: (value) => Object.assign(value.manifest, { descriptor: null }),
  },
];
for (const version of [3, 4] as const)
  for (const profile of ["1", "2"] as const) {
    it.each(publicationFaults)(
      `withholds publication $name and keeps grant for request${version}/profile${profile}`,
      async ({ patch }) => {
        const f = fixture(version, profile),
          fault = structuredClone(f.publication);
        patch(fault);
        f.read.getManifest.mockResolvedValue(fault);
        const { body, accepted } = await exchange(f);
        expect(body.permission).toEqual(f.permission);
        expect(accepted?.permission).toEqual(f.permission);
        expect(body.bundle).toBeNull();
        expect(accepted?.bundle).toBeNull();
        expect(f.read.checkPermission).toHaveBeenCalledTimes(2);
      },
    );
  }

for (const version of [3, 4] as const) {
  it.each([
    "first-null",
    "first-throw",
    "manifest-throw",
    "second-null",
    "second-throw",
  ] as const)(
    `fails closed on ${version}/%s without fallback`,
    async (state) => {
      const f = fixture(version);
      if (state === "first-null")
        f.read.checkPermission.mockResolvedValueOnce(null);
      if (state === "first-throw")
        f.read.checkPermission.mockRejectedValueOnce(
          new Error("Synthetic private fault"),
        );
      if (state === "manifest-throw")
        f.read.getManifest.mockRejectedValueOnce(
          new Error("Synthetic private fault"),
        );
      if (state === "second-null")
        f.read.checkPermission
          .mockResolvedValueOnce(f.permission)
          .mockResolvedValueOnce(null);
      if (state === "second-throw")
        f.read.checkPermission
          .mockResolvedValueOnce(f.permission)
          .mockRejectedValueOnce(new Error("Synthetic private fault"));
      const { response, body, accepted } = await exchange(f);
      expect(response.status).toBe(state === "first-null" ? 400 : 503);
      expect(accepted?.permission.kind).toBe("temporarily-unavailable");
      expect(JSON.stringify(body)).not.toContain("Synthetic private fault");
      expect(f.legacy.checkPermission).not.toHaveBeenCalled();
      expect(f.legacy.getManifest).not.toHaveBeenCalled();
    },
  );
  it.each(["invalid", "mismatch", "throw"] as const)(
    `keeps alias ${version}/%s separate from permission`,
    async (state) => {
      const f = fixture(version);
      if (state === "mismatch")
        f.legacy.resolveRouteAlias.mockResolvedValue(createUuidV7());
      if (state === "throw")
        f.legacy.resolveRouteAlias.mockRejectedValue(
          new Error("Synthetic private fault"),
        );
      const { response, accepted } = await exchange(f, {
        alias: state === "invalid" ? "invalid" : alias,
      });
      expect(response.status).toBe(state === "throw" ? 503 : 400);
      expect(accepted?.permission.kind).toBe("temporarily-unavailable");
      expect(f.read.checkPermission).not.toHaveBeenCalled();
      expect(f.read.getManifest).not.toHaveBeenCalled();
      expect(f.legacy.resolveRouteAlias).toHaveBeenCalledTimes(
        state === "invalid" ? 0 : 1,
      );
    },
  );
  it(`preserves class this and snapshots the read port object for${version}`, async () => {
    const f = fixture(version);
    class Port implements RitualReadHttpServicesV2 {
      checks = 0;
      manifests = 0;
      async checkPermission(input: RitualReadRequest) {
        this.checks++;
        expect(input).toStrictEqual(f.input);
        return structuredClone(f.permission);
      }
      async getManifest() {
        this.manifests++;
        return structuredClone(f.publication);
      }
    }
    const port = new Port(),
      options: RitualHttpReadOptions = { read: port },
      handlers = createRitualHttpHandlers(f.legacy, options);
    options.read = {
      checkPermission: async () => {
        throw Error("Replacement must not run");
      },
      getManifest: async () => null,
    };
    const { accepted } = await exchange(f, { handlers });
    expect(accepted?.permission).toEqual(f.permission);
    expect(accepted?.bundle).not.toBeNull();
    expect(port.checks).toBe(2);
    expect(port.manifests).toBe(1);
  });
}

it.each([1, 2])(
  "keeps legacy protocol%d on old permission/manifest ports even with opt-in present",
  async (version) => {
    const f = fixture(3, "1");
    if (f.publication.manifest.version !== 1)
      throw Error("Synthetic profile1 fixture");
    f.legacy.checkPermission.mockResolvedValue({
      version: 1,
      requestId: f.input.requestId,
      ownerId: f.input.expectedActorId,
      ritualId: f.input.ritualId,
      kind: "granted",
      rendered: {
        kind: "available",
        descriptor: f.publication.manifest.descriptor,
      },
      editor: f.permission.editor,
      grant: f.permission.grant,
    });
    f.legacy.getManifest.mockResolvedValue({
      ...f.publication,
      manifest: f.publication.manifest,
    });
    const { response, body } = await exchange(f, {
      body: { ...f.input, version },
    });
    expect(response.status).toBe(200);
    expect(body.version).toBe(version);
    expect(body.permission.version).toBe(1);
    expect(body.bundle).not.toBeNull();
    const oldInput = { ...f.input, version: 1 as const };
    const transport = {
      status: response.status,
      sameOrigin: true,
      uncached: true,
    };
    const accepted =
      version === 1
        ? await parseRitualDeliveryResponse(oldInput, body, transport)
        : parseRitualPermissionCheckResponse(oldInput, body, transport);
    expect(accepted?.permission).toEqual(body.permission);
    expect(accepted?.bundle?.bundleId).toBe(body.bundle.bundleId);
    expect(f.legacy.checkPermission).toHaveBeenCalledTimes(2);
    expect(f.legacy.getManifest).toHaveBeenCalledTimes(1);
    expect(f.read.checkPermission).not.toHaveBeenCalled();
    expect(f.read.getManifest).not.toHaveBeenCalled();
  },
);

for (const version of [3, 4] as const)
  it.each([200, 400, 503])(
    `pins exact private headers${version}/%d`,
    async (status) => {
      const f = fixture(version);
      if (status === 400) f.read.checkPermission.mockResolvedValueOnce(null);
      if (status === 503)
        f.read.checkPermission.mockRejectedValueOnce(
          Error("Synthetic private fault"),
        );
      const { response } = await exchange(f);
      expect(response.status).toBe(status);
      expect(Object.fromEntries(response.headers)).toEqual({
        "cache-control": "private, no-store, max-age=0",
        "content-type": "application/json",
        expires: "0",
        pragma: "no-cache",
        vary: "Cookie",
        "x-content-type-options": "nosniff",
      });
    },
  );

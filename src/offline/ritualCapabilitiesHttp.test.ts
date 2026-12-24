import { describe, expect, it, vi } from "vitest";
import type { RitualPermissionResponseV1 } from "./permissionContract";
import {
  CURRENT_RITUAL_CAPABILITIES,
  CURRENT_RITUAL_CAPABILITIES_HEADER,
  RITUAL_CAPABILITIES_HEADER,
} from "./ritualCapabilities";
import {
  createRitualHttpHandlers,
  type RitualHttpServices,
} from "./ritualHttp";
import type { SqlRitualBundleManifest } from "./sqlRitualBundleReads";

vi.mock("server-only", () => ({}));

const input = {
  version: 1 as const,
  requestId: "019947c5-abcd-7000-8000-000000000001",
  expectedActorId: "019947c5-abcd-7000-8000-000000000002",
  ritualId: "019947c5-abcd-7000-8000-000000000003",
};
const permission = {
  version: 1 as const,
  requestId: input.requestId,
  ownerId: input.expectedActorId,
  ritualId: input.ritualId,
  kind: "granted" as const,
  grant: {
    version: 1 as const,
    leaseId: "019947c5-abcd-7000-8000-000000000004",
    ownerId: input.expectedActorId,
    ritualId: input.ritualId,
    checkedAtMs: 100,
    respondedAtMs: 100,
    expiresAtMs: 200,
    sourceEdit: true,
  },
  rendered: {
    kind: "available" as const,
    descriptor: {
      outputFormat: "json-rich-text" as const,
      outputFormatVersion: "1" as const,
      descriptorSha256: "a".repeat(64),
      contentSha256: "b".repeat(64),
    },
  },
  editor: {
    currentRevisionId: "019947c5-abcd-7000-8000-000000000005",
    parentVersion: 1,
  },
};
const manifest: SqlRitualBundleManifest = {
  manifestJson: "synthetic manifest marker",
  manifestSha256: "c".repeat(64),
  manifest: {
    version: 1,
    bundleId: "019947c5-abcd-7000-8000-000000000006",
    ritualId: input.ritualId,
    descriptor: permission.rendered.descriptor,
    title: "Synthetic",
    renderedJson: '{"children":[]}',
    assets: [],
    occurrences: [],
  },
};
function boundary() {
  const services = {
    checkPermission: vi.fn<RitualHttpServices["checkPermission"]>(async () =>
      structuredClone(permission),
    ),
    getManifest: vi.fn<RitualHttpServices["getManifest"]>(async () => manifest),
    resolveRouteAlias: vi.fn<RitualHttpServices["resolveRouteAlias"]>(
      async () => null,
    ),
    readAsset: vi.fn(async () => null),
  };
  return { services, handlers: createRitualHttpHandlers(services) };
}
function request(version: number, header?: string) {
  return new Request("https://synthetic.example/api/rituals/permission", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(header === undefined ? {} : { [RITUAL_CAPABILITIES_HEADER]: header }),
    },
    body: JSON.stringify({ ...input, version }),
  });
}
const empty = '{"version":1,"contracts":[]}';
const future = JSON.stringify({
  version: 1,
  contracts: ["json-rich-text/2", "magickli-ritual-runtime/2"],
});
const optimistic = JSON.stringify({
  version: 1,
  contracts: [
    ...CURRENT_RITUAL_CAPABILITIES.contracts,
    "json-rich-text/2",
    "magickli-ritual-runtime/2",
  ],
});

describe.each([1, 2])("capabilities on permission envelope %i", (version) => {
  it.each([undefined, CURRENT_RITUAL_CAPABILITIES_HEADER])(
    "preserves v1 delivery with declaration %s",
    async (header) => {
      const { services, handlers } = boundary();
      const response = await handlers.permission(request(version, header));
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.permission).toEqual(permission);
      expect(body.bundle.bundleId).toBe(manifest.manifest.bundleId);
      expect(body.bundle.manifestJson).toBe(
        version === 1 ? manifest.manifestJson : undefined,
      );
      expect(services.checkPermission).toHaveBeenCalledTimes(2);
      expect(services.checkPermission).toHaveBeenCalledWith(input);
      expect(services.getManifest).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    empty,
    future,
    '{"version":2,"contracts":["json-rich-text/1","magickli-ritual-runtime/1"]}',
    '{"version":1,"contracts":[],"newField":true}',
  ])(
    "withholds incompatible bytes without denying or revoking source recovery: %s",
    async (header) => {
      const { services, handlers } = boundary();
      const response = await handlers.permission(request(version, header));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      const body = await response.json();
      expect(body.version).toBe(version);
      expect(body.permission).toEqual({
        ...permission,
        rendered: { kind: "temporarily-unavailable" },
      });
      expect(body.bundle).toBeNull();
      expect(services.getManifest).not.toHaveBeenCalled();
      expect(permission.rendered.kind).toBe("available");
    },
  );

  it("rejects malformed declarations before alias or permission services run", async () => {
    const { services, handlers } = boundary();
    const malformed = request(version, "{");
    malformed.headers.set(
      "X-Magickli-Ritual-Alias",
      "0123456789abcdef01234567",
    );
    const response = await handlers.permission(malformed);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-request" });
    expect(services.checkPermission).not.toHaveBeenCalled();
    expect(services.resolveRouteAlias).not.toHaveBeenCalled();
    expect(services.getManifest).not.toHaveBeenCalled();
  });

  it.each([
    "denied",
    "authentication-required",
    "temporarily-unavailable",
  ] as const)(
    "never changes an explicit %s reply because of client capabilities",
    async (kind) => {
      const { services, handlers } = boundary();
      const reply: RitualPermissionResponseV1 = {
        version: 1,
        requestId: input.requestId,
        ownerId: input.expectedActorId,
        ritualId: input.ritualId,
        kind,
      };
      services.checkPermission.mockResolvedValue(reply);
      const body = await (
        await handlers.permission(request(version, empty))
      ).json();
      expect(body.permission).toEqual(reply);
      expect(body.bundle).toBeNull();
    },
  );

  it("rechecks capability compatibility after manifest I/O", async () => {
    const { services, handlers } = boundary();
    const unsupported = structuredClone(permission);
    // Simulate a later service implementation returning an unsupported profile.
    Object.assign(unsupported.rendered.descriptor, {
      outputFormatVersion: "2",
    });
    services.checkPermission
      .mockResolvedValueOnce(permission)
      .mockResolvedValueOnce(unsupported);
    const response = await handlers.permission(
      request(version, CURRENT_RITUAL_CAPABILITIES_HEADER),
    );
    const body = await response.json();
    expect(body.permission).toEqual({
      ...permission,
      rendered: { kind: "temporarily-unavailable" },
    });
    expect(body.bundle).toBeNull();
    expect(services.getManifest).toHaveBeenCalledTimes(1);
  });

  it("does not deliver profile 2 inside old envelopes even when the client advertises it", async () => {
    const { services, handlers } = boundary();
    const unsupported = structuredClone(permission);
    Object.assign(unsupported.rendered.descriptor, {
      outputFormatVersion: "2",
    });
    services.checkPermission.mockResolvedValue(unsupported);
    const response = await handlers.permission(request(version, optimistic));
    const body = await response.json();
    expect(body.permission).toEqual({
      ...permission,
      rendered: { kind: "temporarily-unavailable" },
    });
    expect(body.bundle).toBeNull();
    expect(services.getManifest).not.toHaveBeenCalled();
  });
});

describe.each([1, 2])(
  "legacy permission service sequence before/after read negotiation%d",
  (version) => {
    it.each(["available", "denied", "temporary", "unsupported"] as const)(
      "pins %s call order and exact manifest argument",
      async (mode) => {
        const { services, handlers } = boundary();
        const events: string[] = [];
        services.resolveRouteAlias.mockImplementation(async () => {
          events.push("alias");
          return input.ritualId;
        });
        services.checkPermission.mockImplementation(async () => {
          events.push("permission");
          return mode === "denied" || mode === "temporary"
            ? {
                version: 1,
                requestId: input.requestId,
                ownerId: input.expectedActorId,
                ritualId: input.ritualId,
                kind: mode === "denied" ? "denied" : "temporarily-unavailable",
              }
            : structuredClone(permission);
        });
        services.getManifest.mockImplementation(async (value) => {
          events.push("manifest");
          expect(Object.keys(value)).toEqual(["expectedActorId", "ritualId"]);
          expect(value).toStrictEqual({
            expectedActorId: input.expectedActorId,
            ritualId: input.ritualId,
          });
          expect(Object.hasOwn(value, "bundleId")).toBe(false);
          return manifest;
        });
        const req = request(
          version,
          mode === "unsupported" ? empty : CURRENT_RITUAL_CAPABILITIES_HEADER,
        );
        req.headers.set("X-Magickli-Ritual-Alias", "0123456789abcdef01234567");
        const response = await handlers.permission(req);
        expect(response.status).toBe(200);
        expect(events).toEqual(
          mode === "available"
            ? ["alias", "permission", "manifest", "permission"]
            : ["alias", "permission"],
        );
        expect(services.checkPermission).toHaveBeenCalledTimes(
          mode === "available" ? 2 : 1,
        );
        expect(services.readAsset).not.toHaveBeenCalled();
      },
    );
  },
);

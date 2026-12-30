// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS,
  ceremonyOfficeDefaultsKernelFailure,
  parseCeremonyOfficeDefaultsRequest,
  readCeremonyOfficeDefaultsReply,
} from "./ceremonyOfficeDefaults";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const request = {
  version: 1 as const,
  expectedActorId: id(1),
  templeId: id(2),
  ritualId: id(3),
  locale: "en" as const,
  expectedContentSha256: "a".repeat(64),
};
const roles = [
  { role: "candidate", office: null },
  { role: "stolistes", office: "stolistes" },
];
const current = {
  kind: "ready" as const,
  contentSha256: request.expectedContentSha256,
  roles: roles.map((r) => ({
    role: r.role,
    title: true,
    grammar: false,
    officeBindable: r.role !== "candidate",
  })),
};
const reply = () => ({
  ok: true as const,
  templeId: request.templeId,
  ritualId: request.ritualId,
  contentSha256: request.expectedContentSha256,
  roles: structuredClone(roles),
});
describe("ceremony office-default read ownership", () => {
  it("uses the pinned mapping request without extra state or identity", () => {
    expect(parseCeremonyOfficeDefaultsRequest(request)).toEqual(request);
    for (const extra of [
      { ceremonyId: id(4) },
      { roles },
      { expectedRevision: 2 },
    ])
      expect(
        parseCeremonyOfficeDefaultsRequest({ ...request, ...extra }),
      ).toBeNull();
  });
  it("owns exact nullable choices and never exposes received references", () => {
    const raw = reply(),
      owned = readCeremonyOfficeDefaultsReply(raw, request, current);
    expect(owned).toEqual(raw);
    raw.roles[0].office = "sentinel";
    expect(owned?.ok && owned.roles[0].office).toBeNull();
    expect(Object.isFrozen(owned)).toBe(true);
  });
  it.each([
    { templeId: id(9) },
    { ritualId: id(9) },
    { contentSha256: "b".repeat(64) },
    { memberId: id(4) },
    { roles: [roles[1], roles[0]] },
    { roles: [roles[0], roles[0]] },
    { roles: [roles[0]] },
    { roles: [...roles, { role: "z", office: null }] },
    { roles: [{ role: "candidate", office: "sentinel" }, roles[1]] },
    { roles: [roles[0], { role: "stolistes", office: "invalid key" }] },
    { roles: [roles[0], { role: "stolistes", office: undefined }] },
    {
      roles: [
        roles[0],
        { role: "stolistes", office: "stolistes", holder: id(8) },
      ],
    },
  ])("rejects wrong scope, order, roles and reflective fields: %j", (patch) => {
    expect(
      readCeremonyOfficeDefaultsReply(
        { ...reply(), ...patch },
        request,
        current,
      ),
    ).toBeNull();
  });
  it("rejects unavailable or different current content, unexpected statuses and role aliases", () => {
    expect(
      readCeremonyOfficeDefaultsReply(reply(), request, {
        kind: "unavailable",
        code: "INVALID_CONTENT",
      }),
    ).toBeNull();
    expect(
      readCeremonyOfficeDefaultsReply(reply(), request, {
        ...current,
        contentSha256: "b".repeat(64),
      }),
    ).toBeNull();
    expect(
      readCeremonyOfficeDefaultsReply(reply(), request, current, 409),
    ).toBeNull();
    expect(
      readCeremonyOfficeDefaultsReply(
        { ...reply(), roles: [roles[0], { role: "Stolistes", office: null }] },
        request,
        {
          ...current,
          roles: [current.roles[0], { ...current.roles[1], role: "Stolistes" }],
        },
      ),
    ).toBeNull();
  });
  it("does not invoke array or row accessors", () => {
    const getter = vi.fn(() => roles[0]);
    const bad = [...roles];
    Object.defineProperty(bad, 0, { get: getter, enumerable: true });
    expect(
      readCeremonyOfficeDefaultsReply(
        { ...reply(), roles: bad },
        request,
        current,
      ),
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
    const row = { role: "candidate" };
    Object.defineProperty(row, "office", { get: getter, enumerable: true });
    expect(
      readCeremonyOfficeDefaultsReply(
        { ...reply(), roles: [row, roles[1]] },
        request,
        current,
      ),
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });
  it("preserves multi-megabyte keys within the aggregate budget, never a per-role cap", () => {
    const key = "x".repeat(2_000_001),
      large = {
        ...current,
        roles: [
          { role: key, title: true, grammar: false, officeBindable: false },
        ],
      };
    const r = readCeremonyOfficeDefaultsReply(
      { ...reply(), roles: [{ role: key, office: null }] },
      request,
      large,
    );
    expect(r?.ok && r.roles[0].role).toBe(key);
    const tooLarge = "x".repeat(4 * 1024 * 1024 + 1);
    expect(
      readCeremonyOfficeDefaultsReply(
        { ...reply(), roles: [{ role: tooLarge, office: null }] },
        request,
        { ...large, roles: [{ ...large.roles[0], role: tooLarge }] },
      ),
    ).toBeNull();
  });
  it.each(Object.entries(CEREMONY_OFFICE_DEFAULTS_FAILURE_STATUS))(
    "accepts only the exact %s failure/status pair",
    (code, status) => {
      expect(
        readCeremonyOfficeDefaultsReply(
          { ok: false, code },
          request,
          current,
          status,
        ),
      ).toEqual({ ok: false, code });
      expect(
        readCeremonyOfficeDefaultsReply(
          { ok: false, code },
          request,
          current,
          200,
        ),
      ).toBeNull();
      expect(
        readCeremonyOfficeDefaultsReply(
          { ok: false, code, detail: "private" },
          request,
          current,
          status,
        ),
      ).toBeNull();
    },
  );
  it.each([
    "REVISION_CHANGED",
    "INVALID_HISTORY",
    "INVALID_SETTINGS",
    "INVALID_ORIGIN",
    "INVALID_MEDIA_TYPE",
    "BODY_TOO_LARGE",
    undefined,
    "__proto__",
  ])("normalizes unexpected kernel failure %s", (code) => {
    expect(ceremonyOfficeDefaultsKernelFailure(code)).toEqual({
      ok: false,
      code: "UNAVAILABLE",
    });
  });
});

// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  readCeremonyConsentReply,
  readCeremonyCreateReply,
  readCeremonyEraseReply,
  readCeremonyListReply,
  readCeremonyPrepareReply,
  readCeremonyPrivacyReply,
  readCeremonyWithdrawReply,
} from "./ceremonyAdminClient";

const actor = "019a0000-0000-7000-8000-000000000001",
  temple = "019a0000-0000-7000-8000-000000000002",
  ritual = "019a0000-0000-7000-8000-000000000003",
  ceremony = "019a0000-0000-7000-8000-000000000004",
  entry = "019a0000-0000-7000-8000-000000000005";
const sha = "a".repeat(64),
  account = { version: 1 as const, expectedActorId: actor };
const scope = { ...account, templeId: temple, membershipId: entry };
const head = {
  ceremonyId: ceremony,
  templeId: temple,
  ritualId: ritual,
  headVersion: 3,
  latestRevision: 2,
  label: "Meeting",
  performanceInstantMs: 0,
  timeZone: "old/unknown",
  enteredDraftEntries: [
    {
      entryId: entry,
      roles: [{ rolePreview: "Stolistes", roleTruncated: false }],
    },
  ],
  unmanagedDraftChoices: false,
};
const historical = {
  revision: 1,
  contentSha256: sha,
  payloadSha256: sha,
  performanceInstantMs: 0,
  timeZone: "UTC",
  withdrawn: false,
  enteredCopies: [
    { entryId: entry, rolePreview: "Stolistes", roleTruncated: false },
  ],
};
const privacyRequest = {
  ...account,
  templeId: temple,
  ceremonyId: ceremony,
  afterRevision: 0,
};
const privacy = () => ({
  ok: true,
  snapshot: structuredClone(head),
  revisions: [structuredClone(historical)],
  title: "Example",
});
const createRequest = {
  ...account,
  templeId: temple,
  ritualId: ritual,
  ceremonyId: ceremony,
  expectedContentSha256: sha,
  performanceInstantMs: 0,
  timeZone: "UTC",
};
const created = () => ({
  ok: true,
  replayed: false,
  snapshot: {
    ceremonyId: ceremony,
    templeId: temple,
    ritualId: ritual,
    headVersion: 1,
    latestRevision: 0,
    label: null,
    draft: { contentSha256: sha, performanceInstantMs: 0, timeZone: "UTC" },
  },
});

describe("ceremony client wire ownership", () => {
  it("deeply owns privacy rows and allows unknown historical zones", () => {
    const source = privacy(),
      parsed = readCeremonyPrivacyReply(source, privacyRequest, 3);
    expect(parsed?.ok).toBe(true);
    source.snapshot.enteredDraftEntries[0].roles[0].rolePreview = "Changed";
    source.revisions[0].enteredCopies[0].entryId = ritual;
    if (!parsed?.ok) throw Error("expected reply");
    expect(parsed.snapshot.enteredDraftEntries[0].roles[0].rolePreview).toBe(
      "Stolistes",
    );
    expect(parsed.revisions[0].enteredCopies[0].entryId).toBe(entry);
    expect(Object.isFrozen(parsed.revisions[0].enteredCopies[0])).toBe(true);
  });
  it.each([
    (v: ReturnType<typeof privacy>) => {
      v.snapshot.templeId = ritual;
    },
    (v) => {
      v.snapshot.ceremonyId = ritual;
    },
    (v) => {
      v.snapshot.headVersion = 2;
    },
    (v) => {
      v.snapshot.latestRevision = 0;
    },
    (v) => {
      v.revisions.push(structuredClone(historical));
    },
    (v) => {
      v.revisions[0].withdrawn = true;
    },
    (v) => {
      v.snapshot.enteredDraftEntries.push(
        structuredClone(v.snapshot.enteredDraftEntries[0]),
      );
    },
    (v) => {
      v.snapshot.enteredDraftEntries[0].roles[0].rolePreview = "A".repeat(129);
    },
    (v) => {
      Object.assign(v.snapshot, { bindings: [] });
    },
    (v) => {
      Object.defineProperty(v.snapshot, "label", {
        get() {
          throw Error("accessor invoked");
        },
        enumerable: true,
      });
    },
  ])(
    "rejects a mismatched, malformed or widened privacy reply %#",
    (mutate) => {
      const value = privacy();
      mutate(value);
      expect(readCeremonyPrivacyReply(value, privacyRequest, 3)).toBeNull();
    },
  );
  it("bounds revision pages and respects their exclusive boundary", () => {
    expect(
      readCeremonyPrivacyReply(privacy(), {
        ...privacyRequest,
        afterRevision: 1,
      }),
    ).toBeNull();
    const value = privacy();
    value.revisions = Array.from({ length: 101 }, (_, i) => ({
      ...historical,
      revision: i + 1,
    }));
    value.snapshot.latestRevision = 101;
    expect(readCeremonyPrivacyReply(value, privacyRequest)).toBeNull();
  });
  it("keeps erasable IDs with empty previews, without accepting oversized aggregates", () => {
    const value = privacy();
    value.snapshot.enteredDraftEntries[0].roles = [];
    value.snapshot.unmanagedDraftChoices = true;
    expect(readCeremonyPrivacyReply(value, privacyRequest)?.ok).toBe(true);
    value.snapshot.enteredDraftEntries[0].roles = Array.from(
      { length: 65 },
      () => ({ rolePreview: "A", roleTruncated: false }),
    );
    expect(readCeremonyPrivacyReply(value, privacyRequest)).toBeNull();
  });
  it("rejects hostile root proxies and unknown errors", () => {
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    expect(readCeremonyPrivacyReply(revoked.proxy, privacyRequest)).toBeNull();
    expect(
      readCeremonyPrivacyReply(
        { ok: false, code: "SQL_DRIVER_SECRET" },
        privacyRequest,
      ),
    ).toBeNull();
    expect(
      readCeremonyPrivacyReply(
        { ok: false, code: "NOT_FOUND" },
        privacyRequest,
      ),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
  });
  it("scopes list titles and enforces exclusive date/ID paging", () => {
    const row = {
      ceremonyId: ceremony,
      ritualId: ritual,
      label: null,
      headVersion: 1,
      latestRevision: 0,
      performanceInstantMs: 0,
      timeZone: "UTC",
      latestRetained: false,
      retainedCopies: false,
    };
    const value = {
        ok: true,
        templeId: temple,
        ceremonies: [row],
        nextCursor: null,
        titles: [{ id: ritual, title: "Example" }],
      },
      request = { ...account, templeId: temple, before: null };
    expect(readCeremonyListReply(value, request)?.ok).toBe(true);
    expect(
      readCeremonyListReply(value, {
        ...request,
        before: { ceremonyId: ceremony, performanceInstantMs: 0 },
      }),
    ).toBeNull();
    expect(
      readCeremonyListReply(
        { ...value, titles: [{ id: entry, title: "Unrelated" }] },
        request,
      ),
    ).toBeNull();
    expect(
      readCeremonyListReply({ ...value, ceremonies: [row, row] }, request),
    ).toBeNull();
    expect(
      readCeremonyListReply(
        {
          ...value,
          nextCursor: { ceremonyId: ceremony, performanceInstantMs: 0 },
        },
        request,
      ),
    ).toBeNull();
  });
  it("requires a last-row cursor on a full list page and owns decorations", () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({
      ceremonyId: ceremony,
      ritualId: ritual,
      label: null,
      headVersion: 1,
      latestRevision: 0,
      performanceInstantMs: -i,
      timeZone: "UTC",
      latestRetained: false,
      retainedCopies: false,
    }));
    // A repeated ID is invalid even with distinct dates.
    expect(
      readCeremonyListReply(
        {
          ok: true,
          templeId: temple,
          ceremonies: rows,
          nextCursor: null,
          titles: null,
        },
        { ...account, templeId: temple, before: null },
      ),
    ).toBeNull();
    rows.forEach((r, i) => {
      r.ceremonyId = `019a0000-0000-7000-8000-${String(i + 1).padStart(12, "0")}`;
    });
    const v = {
      ok: true,
      templeId: temple,
      ceremonies: rows,
      nextCursor: {
        ceremonyId: rows[49].ceremonyId,
        performanceInstantMs: -49,
      },
      titles: null,
    };
    expect(
      readCeremonyListReply(v, { ...account, templeId: temple, before: null })
        ?.ok,
    ).toBe(true);
    v.nextCursor.performanceInstantMs = -48;
    expect(
      readCeremonyListReply(v, { ...account, templeId: temple, before: null }),
    ).toBeNull();
  });
  it("accepts stored SQL-length labels, without applying an input trim", () => {
    const value = privacy();
    value.snapshot.label = "😀".repeat(120);
    expect(readCeremonyPrivacyReply(value, privacyRequest)?.ok).toBe(true);
  });
  it("requires exact preparation scope and closed current alternatives", () => {
    const request = { ...account, templeId: temple, ritualId: ritual };
    const value = {
      ok: true,
      templeId: temple,
      ritualId: ritual,
      current: { kind: "ready", contentSha256: sha },
      defaultTimeZone: "UTC",
    };
    expect(readCeremonyPrepareReply(value, request)?.ok).toBe(true);
    expect(
      readCeremonyPrepareReply({ ...value, defaultTimeZone: "" }, request),
    ).toBeNull();
    expect(
      readCeremonyPrepareReply({ ...value, ritualId: entry }, request),
    ).toBeNull();
    expect(
      readCeremonyPrepareReply(
        { ...value, current: { ...value.current, roles: [] } },
        request,
      ),
    ).toBeNull();
  });
  it("separates fresh Create from a replay of a subsequently edited head", () => {
    const value = created();
    expect(readCeremonyCreateReply(value, createRequest)?.ok).toBe(true);
    value.snapshot.headVersion = 4;
    value.snapshot.label = "Changed" as never;
    expect(readCeremonyCreateReply(value, createRequest)).toBeNull();
    value.replayed = true;
    expect(readCeremonyCreateReply(value, createRequest)?.ok).toBe(true);
    value.snapshot.ritualId = entry;
    expect(readCeremonyCreateReply(value, createRequest)).toBeNull();
  });
  it("rejects unexpected full draft fields from a Create response", () => {
    const value = created();
    Object.assign(value.snapshot.draft, { bindings: [] });
    expect(readCeremonyCreateReply(value, createRequest)).toBeNull();
  });
  it("validates consent revision, original enrollment and coupled notice", () => {
    const value = {
      ok: true,
      unchanged: true,
      snapshot: {
        templeId: temple,
        membershipId: entry,
        allowed: false,
        revision: 0,
        noticeVersion: null,
      },
    };
    expect(readCeremonyConsentReply(value, scope)?.ok).toBe(true);
    expect(readCeremonyConsentReply(value, scope, 1)).toBeNull();
    expect(
      readCeremonyConsentReply(
        { ...value, snapshot: { ...value.snapshot, membershipId: ritual } },
        scope,
      ),
    ).toBeNull();
    expect(
      readCeremonyConsentReply(
        {
          ...value,
          snapshot: { ...value.snapshot, allowed: true, noticeVersion: 1 },
        },
        scope,
      ),
    ).toBeNull();
    expect(
      readCeremonyConsentReply({ ok: false, code: "CONTENT_CHANGED" }, scope),
    ).toBeNull();
  });
  it("accepts changed consent only at expected+1, and unchanged only for requested state", () => {
    const request = {
        ...scope,
        expectedRevision: 2,
        allowed: true,
        noticeVersion: 1 as const,
      },
      snapshot = {
        templeId: temple,
        membershipId: entry,
        allowed: true,
        revision: 3,
        noticeVersion: 1,
      };
    expect(
      readCeremonyConsentReply(
        { ok: true, unchanged: false, snapshot },
        scope,
        2,
        request,
      )?.ok,
    ).toBe(true);
    expect(
      readCeremonyConsentReply(
        { ok: true, unchanged: false, snapshot: { ...snapshot, revision: 4 } },
        scope,
        2,
        request,
      ),
    ).toBeNull();
    expect(
      readCeremonyConsentReply(
        { ok: true, unchanged: true, snapshot: { ...snapshot, revision: 4 } },
        scope,
        2,
        request,
      )?.ok,
    ).toBe(true);
    expect(
      readCeremonyConsentReply(
        {
          ok: true,
          unchanged: true,
          snapshot: { ...snapshot, allowed: false, noticeVersion: null },
        },
        scope,
        2,
        request,
      ),
    ).toBeNull();
  });
  it("acknowledges only matching current-state erasures and exact withdrawals", () => {
    const cleared = {
      ok: true,
      ceremonyId: ceremony,
      headVersion: 3,
      cleared: false,
    };
    expect(readCeremonyEraseReply(cleared, ceremony, 3)?.ok).toBe(true);
    expect(readCeremonyEraseReply(cleared, ceremony, 4)).toBeNull();
    const erased = {
      ok: true,
      ceremonyId: ceremony,
      entryId: entry,
      headVersion: 3,
      draftChanged: false,
      retiredRevisions: 0,
    };
    expect(readCeremonyEraseReply(erased, ceremony, 3, entry)?.ok).toBe(true);
    expect(readCeremonyEraseReply(erased, ceremony, 3, ritual)).toBeNull();
    const request = {
      ...account,
      pin: {
        templeId: temple,
        ceremonyId: ceremony,
        ritualId: ritual,
        revision: 1,
        contentSha256: sha,
        locale: "en" as const,
      },
      payloadSha256: sha,
    };
    const withdrawn = {
      ok: true,
      pin: request.pin,
      payloadSha256: sha,
      withdrawn: true,
    };
    expect(readCeremonyWithdrawReply(withdrawn, request)?.ok).toBe(true);
    expect(
      readCeremonyWithdrawReply(
        { ...withdrawn, pin: { ...request.pin, revision: 2 } },
        request,
      ),
    ).toBeNull();
  });
});

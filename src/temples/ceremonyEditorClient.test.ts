// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  readCeremonyDraftReply,
  readCeremonyEditorFailure,
  readCeremonyPublishReply,
  readCeremonySaveReply,
} from "./ceremonyEditorClient";
import {
  ceremonyEditorMetadataState,
  ceremonyEditorPublishedBasis,
  ceremonyEditorRolePreview,
  ceremonyEditorValues,
  equalCeremonyEditorValues,
  prepareCeremonyEditorPublish,
  prepareCeremonyEditorSave,
  previewCeremonyContentAdoption,
} from "./ceremonyEditorModel";

const id = (n: number) =>
  `019b085a-0000-7000-8000-${String(n).padStart(12, "0")}`;
const hash = "a".repeat(64),
  newHash = "b".repeat(64);
const scope = {
  version: 1 as const,
  expectedActorId: id(1),
  templeId: id(2),
  ritualId: id(3),
  ceremonyId: id(4),
};
const metadata = () => ({
  ceremonyId: scope.ceremonyId,
  templeId: scope.templeId,
  ritualId: scope.ritualId,
  headVersion: 4,
  latestRevision: 1,
  label: null as string | null,
  draft: { contentSha256: hash, performanceInstantMs: 0, timeZone: "UTC" },
});
const delivery = () => ({
  ok: true as const,
  snapshot: {
    ...metadata(),
    draft: {
      ...metadata().draft,
      bindings: [{ role: "stolistes", kind: "fallback" as const }],
    },
  },
  enteredForms: {},
  current: {
    kind: "ready" as const,
    contentSha256: hash,
    roles: [
      { role: "stolistes", title: true, grammar: false, officeBindable: true },
    ],
  },
});
const ready = { kind: "ready" as const, membershipIds: new Set<string>() };
const save = () =>
  prepareCeremonyEditorSave(
    scope.expectedActorId,
    metadata(),
    ceremonyEditorValues(delivery()),
    delivery().current,
    ready,
  )!;
const publication = () => ({
  version: 1 as const,
  expectedActorId: scope.expectedActorId,
  ceremonyId: scope.ceremonyId,
  expectedHeadVersion: 4,
  expectedContentSha256: hash,
  operationId: id(5),
});
const pin = () => ({
  templeId: scope.templeId,
  ritualId: scope.ritualId,
  ceremonyId: scope.ceremonyId,
  revision: 2,
  contentSha256: hash,
  locale: "en" as const,
});

describe("ceremony editor response ownership", () => {
  it("owns full draft and preserves readable legacy label/zone", () => {
    const source = delivery();
    source.snapshot.label = "X".repeat(240);
    source.snapshot.draft.timeZone = "Former/Unknown";
    const result = readCeremonyDraftReply(source, scope);
    expect(result?.ok).toBe(true);
    source.snapshot.draft.bindings[0].role = "changed";
    expect(result?.ok && result.snapshot.draft.bindings[0].role).toBe(
      "stolistes",
    );
    expect(result?.ok && result.snapshot.draft.timeZone).toBe("Former/Unknown");
  });
  it.each(["templeId", "ritualId", "ceremonyId"] as const)(
    "rejects swapped %s",
    (key) => {
      const value = delivery();
      value.snapshot[key] = id(9);
      expect(readCeremonyDraftReply(value, scope)).toBeNull();
    },
  );
  it("rejects old heads, future fields and wrong status", () => {
    expect(readCeremonyDraftReply(delivery(), scope, 200, 5)).toBeNull();
    expect(
      readCeremonyDraftReply({ ...delivery(), future: 1 }, scope),
    ).toBeNull();
    expect(readCeremonyDraftReply(delivery(), scope, 500)).toBeNull();
  });
  it("does not invoke accessors or throwing proxies", () => {
    let calls = 0;
    expect(
      readCeremonyDraftReply(
        {
          get ok() {
            calls++;
            return true;
          },
        },
        scope,
      ),
    ).toBeNull();
    expect(calls).toBe(0);
    expect(
      readCeremonyDraftReply(
        new Proxy(
          {},
          {
            getPrototypeOf() {
              throw Error("no");
            },
          },
        ),
        scope,
      ),
    ).toBeNull();
  });
  it("retains a two-million-character role without a short identity cap", () => {
    const value = delivery(),
      role = "x".repeat(2_000_000);
    value.snapshot.draft.bindings[0].role = role;
    value.current.roles[0].role = role;
    const result = readCeremonyDraftReply(value, scope);
    expect(
      result?.ok &&
        result.current.kind === "ready" &&
        result.current.roles[0].role,
    ).toBe(role);
  });
  it("rejects inconsistent role flags and extra/missing forms", () => {
    const value = delivery();
    value.current.roles[0].officeBindable = false;
    expect(readCeremonyDraftReply(value, scope)).toBeNull();
    expect(
      readCeremonyDraftReply(
        {
          ...delivery(),
          enteredForms: {
            [id(6)]: { title: "Soror", pronouns: null },
          },
        },
        scope,
      ),
    ).toBeNull();
  });
  it("accepts unavailable current context without inventing a schema", () => {
    const result = readCeremonyDraftReply(
      {
        ...delivery(),
        current: { kind: "unavailable", code: "INVALID_CONTENT" },
      },
      scope,
    );
    expect(result?.ok && result.current.kind).toBe("unavailable");
  });
  it("requires exact changed-save transition and metadata", () => {
    const snapshot = { ...metadata(), headVersion: 5 };
    expect(
      readCeremonySaveReply(
        { ok: true, unchanged: false, snapshot },
        save(),
        metadata(),
      )?.ok,
    ).toBe(true);
    for (const patch of [
      { headVersion: 6 },
      { latestRevision: 2 },
      { label: "changed" },
      { ritualId: id(9) },
    ])
      expect(
        readCeremonySaveReply(
          { ok: true, unchanged: false, snapshot: { ...snapshot, ...patch } },
          save(),
          metadata(),
        ),
      ).toBeNull();
  });
  it("accepts later whole-state equality and adopts both returned versions", () => {
    const result = readCeremonySaveReply(
      {
        ok: true,
        unchanged: true,
        snapshot: { ...metadata(), headVersion: 9, latestRevision: 3 },
      },
      save(),
      metadata(),
    );
    expect(
      result?.ok && [
        result.snapshot.headVersion,
        result.snapshot.latestRevision,
      ],
    ).toEqual([9, 3]);
    expect(
      readCeremonySaveReply(
        {
          ok: true,
          unchanged: true,
          snapshot: { ...metadata(), headVersion: 3 },
        },
        save(),
        metadata(),
      ),
    ).toBeNull();
  });
  it("rejects role/form reflections from small acknowledgements", () => {
    expect(
      readCeremonySaveReply(
        { ok: true, unchanged: true, snapshot: delivery().snapshot },
        save(),
        metadata(),
      ),
    ).toBeNull();
  });
  it.each([false, true])(
    "accepts exact fresh/replayed publication, replay=%s",
    (replayed) => {
      const result = readCeremonyPublishReply(
        {
          ok: true,
          pin: pin(),
          payloadSha256: newHash,
          withdrawn: replayed,
          replayed,
        },
        publication(),
        metadata(),
      );
      expect(result?.ok && result.withdrawn).toBe(replayed);
    },
  );
  it("rejects an impossible fresh withdrawn receipt and impossible unchanged-save version movement", () => {
    expect(
      readCeremonyPublishReply(
        {
          ok: true,
          pin: pin(),
          payloadSha256: newHash,
          withdrawn: true,
          replayed: false,
        },
        publication(),
        metadata(),
      ),
    ).toBeNull();
    expect(
      readCeremonySaveReply(
        {
          ok: true,
          unchanged: true,
          snapshot: { ...metadata(), latestRevision: 2 },
        },
        save(),
        metadata(),
      ),
    ).toBeNull();
    expect(
      readCeremonySaveReply(
        {
          ok: true,
          unchanged: true,
          snapshot: { ...metadata(), headVersion: 5, latestRevision: 3 },
        },
        save(),
        metadata(),
      ),
    ).toBeNull();
  });
  it("rejects swapped or wrongly versioned receipt identities", () => {
    for (const patch of [
      { revision: 1 },
      { revision: 3 },
      { templeId: id(9) },
      { ritualId: id(9) },
      { ceremonyId: id(9) },
      { contentSha256: newHash },
      { locale: "he" },
    ])
      expect(
        readCeremonyPublishReply(
          {
            ok: true,
            pin: { ...pin(), ...patch },
            payloadSha256: newHash,
            withdrawn: false,
            replayed: true,
          },
          publication(),
          metadata(),
        ),
      ).toBeNull();
  });
  it("binds safe failure codes to operation and status", () => {
    expect(
      readCeremonyEditorFailure(
        { ok: false, code: "CONTENT_CHANGED" },
        "save",
        409,
      ),
    ).toEqual({ ok: false, code: "CONTENT_CHANGED" });
    expect(
      readCeremonyEditorFailure(
        { ok: false, code: "CONTENT_CHANGED" },
        "save",
        500,
      ),
    ).toBeNull();
    expect(
      readCeremonyEditorFailure(
        { ok: false, code: "OPERATION_CONFLICT" },
        "save",
        409,
      ),
    ).toBeNull();
    expect(
      readCeremonyEditorFailure(
        { ok: false, code: "REVISION_CHANGED" },
        "draft",
        409,
      ),
    ).toBeNull();
  });
});
describe("ceremony editor content and request preparation", () => {
  it("requires explicit adoption even when only content hash changed", () => {
    const values = ceremonyEditorValues(delivery()),
      current = { ...delivery().current, contentSha256: newHash };
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        values,
        current,
        ready,
      ),
    ).toBeNull();
    const review = previewCeremonyContentAdoption(values, current)!;
    expect(review.hashChanged).toBe(true);
    expect(review.removedRoles).toEqual([]);
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        review.values,
        current,
        ready,
      )?.expectedContentSha256,
    ).toBe(newHash);
    expect(values.contentSha256).toBe(hash);
  });
  it("lists removed roles and dropped draft entries; starts new roles at fallback", () => {
    const values = {
      ...ceremonyEditorValues(delivery()),
      bindings: [{ role: "oldRole", kind: "entered" as const, entryId: id(6) }],
      enteredForms: {
        [id(6)]: { title: "Soror", pronouns: null },
      },
    };
    const review = previewCeremonyContentAdoption(values, delivery().current)!;
    expect(review.removedRoles).toEqual(["oldRole"]);
    expect(review.newRoles).toEqual(["stolistes"]);
    expect(review.droppedEntryIds).toEqual([id(6)]);
    expect(review.values.enteredForms).toEqual({});
    expect(review.values.bindings).toEqual([
      { role: "stolistes", kind: "fallback" },
    ]);
    expect(values.enteredForms[id(6)]).toBeDefined();
  });
  it("does not silently alter legacy input for save", () => {
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        { ...ceremonyEditorValues(delivery()), timeZone: "Former/Unknown" },
        delivery().current,
        ready,
      ),
    ).toBeNull();
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        { ...ceremonyEditorValues(delivery()), label: "X".repeat(240) },
        delivery().current,
        ready,
      ),
    ).toBeNull();
    const label = "X".repeat(240),
      basis = { ...metadata(), label },
      values = { ...ceremonyEditorValues(delivery()), label };
    expect(
      prepareCeremonyEditorPublish(
        scope.expectedActorId,
        id(5),
        basis,
        values,
        values,
        delivery().current,
        ready,
      ),
    ).toBeNull();
  });
  it("blocks missing or unknown selected enrollment even outside the current page", () => {
    const values = {
      ...ceremonyEditorValues(delivery()),
      bindings: [
        { role: "stolistes", kind: "member" as const, membershipId: id(6) },
      ],
    };
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        values,
        delivery().current,
        { kind: "unknown" },
      ),
    ).toBeNull();
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        values,
        delivery().current,
        ready,
      ),
    ).toBeNull();
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        values,
        delivery().current,
        { kind: "ready", membershipIds: new Set([id(6)]) },
      ),
    ).not.toBeNull();
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        values,
        delivery().current,
        { kind: "ready", membershipIds: new Set([id(7)]) },
      ),
    ).toBeNull();
  });
  it("blocks unsupported current content and changed keys", () => {
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        ceremonyEditorValues(delivery()),
        { kind: "unavailable", code: "INVALID_CONTENT" },
        ready,
      ),
    ).toBeNull();
    expect(
      prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        { ...ceremonyEditorValues(delivery()), bindings: [] },
        delivery().current,
        ready,
      ),
    ).toBeNull();
  });
  it("builds canonical complete saves including empty forms and preserves caller input", () => {
    const values = ceremonyEditorValues(delivery()),
      result = prepareCeremonyEditorSave(
        scope.expectedActorId,
        metadata(),
        values,
        delivery().current,
        ready,
      )!;
    expect(result.enteredForms).toEqual({});
    expect(Object.isFrozen(result)).toBe(true);
    expect(result.bindings).not.toBe(values.bindings);
  });
  it("publishes only a clean saved baseline and retains caller operation identity", () => {
    const values = ceremonyEditorValues(delivery());
    expect(
      prepareCeremonyEditorPublish(
        scope.expectedActorId,
        id(5),
        metadata(),
        values,
        values,
        delivery().current,
        ready,
      ),
    ).toEqual(publication());
    expect(
      prepareCeremonyEditorPublish(
        scope.expectedActorId,
        id(5),
        metadata(),
        { ...values, label: "dirty" },
        values,
        delivery().current,
        ready,
      ),
    ).toBeNull();
  });
  it("compares bindings independently of object key order and rejects a changed target", () => {
    const values = ceremonyEditorValues(delivery()),
      member = {
        ...values,
        bindings: [
          { role: "stolistes", kind: "member" as const, membershipId: id(6) },
        ],
      },
      reordered = {
        ...values,
        bindings: [
          { membershipId: id(6), kind: "member" as const, role: "stolistes" },
        ],
      };
    expect(equalCeremonyEditorValues(member, reordered)).toBe(true);
    expect(
      equalCeremonyEditorValues(member, {
        ...reordered,
        bindings: [{ role: "stolistes", kind: "member", membershipId: id(7) }],
      }),
    ).toBe(false);
    const review = previewCeremonyContentAdoption(member, delivery().current)!;
    expect(review.retainedRoles).toEqual([
      { role: "stolistes", kind: "member" },
    ]);
    expect(
      prepareCeremonyEditorPublish(
        scope.expectedActorId,
        id(5),
        metadata(),
        { ...values, label: "different" },
        { ...values, label: "different" },
        delivery().current,
        ready,
      ),
    ).toBeNull();
  });
  it("metadata refresh marks stale without rebasing any draft value", () => {
    const basis = metadata();
    expect(ceremonyEditorMetadataState(basis, 5)).toBe("stale");
    expect(ceremonyEditorMetadataState(basis, 4)).toBe("same");
    expect(ceremonyEditorMetadataState(basis, 3)).toBe("invalid");
    expect(basis.headVersion).toBe(4);
    expect(ceremonyEditorPublishedBasis(basis)).toMatchObject({
      headVersion: 5,
      latestRevision: 2,
    });
  });
  it("bounds visible role previews but preserves both distinguishing ends", () => {
    const role = `A${"x".repeat(2_000_000)}Z`,
      preview = ceremonyEditorRolePreview(role);
    expect(preview.length).toBe(128);
    expect(preview.startsWith("A")).toBe(true);
    expect(preview.endsWith("Z")).toBe(true);
  });
});

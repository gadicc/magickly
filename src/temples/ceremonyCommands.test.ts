import { describe, expect, it } from "vitest";
import {
  CEREMONY_CONSENT_NOTICE_VERSION,
  CEREMONY_MAX_REVISION,
  parseCeremonyConsentScope,
  parseCeremonyDraftBindings,
  parseCreateCeremony,
  parseOpenCeremonyDraft,
  parseOpenCeremonyHead,
  parsePublishCeremony,
  parseReadCeremony,
  parseRedactEnteredParticipant,
  parseSaveCeremonyDraft,
  parseSetCeremonyConsent,
  parseWithdrawCeremony,
} from "./ceremonyCommands";
import {
  CEREMONY_MAX_INSTANT_MS,
  CEREMONY_MIN_INSTANT_MS,
} from "./ceremonyPayload";

const id = (n: number) =>
  `019b0850-0000-7000-8000-${String(n).padStart(12, "0")}`;
const account = { version: 1, expectedActorId: id(1) };
const scope = { ...account, templeId: id(2), membershipId: id(3) };
const consent = {
  ...scope,
  expectedRevision: 0,
  allowed: true,
  noticeVersion: 1,
};
const create = {
  ...account,
  ceremonyId: id(4),
  templeId: id(2),
  ritualId: id(5),
  expectedContentSha256: "a".repeat(64),
  performanceInstantMs: 0,
  timeZone: "Asia/Jerusalem",
};
const draft = {
  ...account,
  ceremonyId: id(4),
  expectedHeadVersion: 1,
  expectedContentSha256: "a".repeat(64),
  performanceInstantMs: 0,
  timeZone: "UTC",
  bindings: [{ role: "candidate", kind: "member", membershipId: id(3) }],
  enteredForms: {},

  label: null,
};
const publish = {
  ...account,
  ceremonyId: id(4),
  expectedHeadVersion: 1,
  expectedContentSha256: "a".repeat(64),
  operationId: id(6),
};
const pin = {
  templeId: id(2),
  ceremonyId: id(4),
  revision: 1,
  ritualId: id(5),
  contentSha256: "a".repeat(64),
  locale: "en",
};
const read = { ...account, pin };
const withdraw = { ...read, payloadSha256: "b".repeat(64) };
const cases = [
  ["consent scope", parseCeremonyConsentScope, scope],
  ["consent set", parseSetCeremonyConsent, consent],
  ["create", parseCreateCeremony, create],
  ["save draft", parseSaveCeremonyDraft, draft],
  ["publish", parsePublishCeremony, publish],
  [
    "head",
    parseOpenCeremonyHead,
    { ...account, ceremonyId: id(4), afterRevision: 0 },
  ],
  ["draft open", parseOpenCeremonyDraft, { ...account, ceremonyId: id(4) }],
  [
    "entry redact",
    parseRedactEnteredParticipant,
    { ...account, ceremonyId: id(4), entryId: id(7) },
  ],
  ["read", parseReadCeremony, read],
  ["withdraw", parseWithdrawCeremony, withdraw],
] as const;
describe.each(cases)("%s exact command", (_name, parse, valid) => {
  it("owns a frozen independent result regardless of input key order", () => {
    const reversed = Object.fromEntries(Object.entries(valid).reverse());
    expect(parse(reversed)).toEqual(valid);
    expect(Object.isFrozen(parse(valid))).toBe(true);
    expect(parse(valid)).not.toBe(valid);
  });
  it("refuses unknown, missing and symbol fields", () => {
    expect(parse({ ...valid, title: "Synthetic forbidden form" })).toBeNull();
    const { expectedActorId: _actor, ...missing } = valid;
    expect(parse(missing)).toBeNull();
    expect(parse({ ...valid, [Symbol("extra")]: true })).toBeNull();
  });
  it("refuses getters and exotic prototypes without reading accessors", () => {
    let reads = 0;
    const accessor = Object.defineProperty({ ...valid }, "expectedActorId", {
      enumerable: true,
      get: () => {
        reads++;
        return id(1);
      },
    });
    expect(parse(accessor)).toBeNull();
    expect(reads).toBe(0);
    expect(parse(Object.assign(Object.create({}), valid))).toBeNull();
  });
  it("requires canonical actor ID and exact version", () => {
    expect(parse({ ...valid, expectedActorId: "legacy-actor" })).toBeNull();
    expect(
      parse({ ...valid, expectedActorId: id(1).replace("019b", "019B") }),
    ).toBeNull();
    expect(parse({ ...valid, version: 2 })).toBeNull();
  });
});
it("requires the current consent notice for every enable, false uses NULL", () => {
  expect(CEREMONY_CONSENT_NOTICE_VERSION).toBe(1);
  for (const noticeVersion of [null, 0, 2, "1", undefined])
    expect(parseSetCeremonyConsent({ ...consent, noticeVersion })).toBeNull();
  expect(
    parseSetCeremonyConsent({
      ...consent,
      allowed: false,
      noticeVersion: null,
    }),
  ).not.toBeNull();
  expect(parseSetCeremonyConsent({ ...consent, allowed: false })).toBeNull();
  expect(parseSetCeremonyConsent({ ...consent, allowed: 1 })).toBeNull();
});
it("bounds CAS versions without equating missing consent and a later revision", () => {
  for (const expectedRevision of [
    -1,
    1.1,
    Infinity,
    CEREMONY_MAX_REVISION + 1,
    "0",
  ])
    expect(
      parseSetCeremonyConsent({ ...consent, expectedRevision }),
    ).toBeNull();
  expect(
    parseSetCeremonyConsent({
      ...consent,
      expectedRevision: CEREMONY_MAX_REVISION,
    }),
  ).not.toBeNull();
  for (const expectedHeadVersion of [0, -1, 1.1, CEREMONY_MAX_REVISION + 1]) {
    expect(
      parsePublishCeremony({ ...publish, expectedHeadVersion }),
    ).toBeNull();
    expect(
      parseSaveCeremonyDraft({ ...draft, expectedHeadVersion }),
    ).toBeNull();
  }
});
it("accepts exact UTC endpoints, normalizes minus zero and preserves zone spelling", () => {
  for (const performanceInstantMs of [
    CEREMONY_MIN_INSTANT_MS,
    CEREMONY_MAX_INSTANT_MS,
  ])
    expect(
      parseCreateCeremony({ ...create, performanceInstantMs })
        ?.performanceInstantMs,
    ).toBe(performanceInstantMs);
  expect(
    Object.is(
      parseCreateCeremony({ ...create, performanceInstantMs: -0 })
        ?.performanceInstantMs,
      -0,
    ),
  ).toBe(false);
  expect(
    parseCreateCeremony({ ...create, timeZone: "asia/jerusalem" })?.timeZone,
  ).toBe("asia/jerusalem");
  for (const performanceInstantMs of [
    CEREMONY_MIN_INSTANT_MS - 1,
    CEREMONY_MAX_INSTANT_MS + 1,
    0.5,
    NaN,
    "0",
  ])
    expect(parseCreateCeremony({ ...create, performanceInstantMs })).toBeNull();
  for (const timeZone of ["Unknown/Zone", "+02:00", "UTC+2", " UTC", "", null])
    expect(parseSaveCeremonyDraft({ ...draft, timeZone })).toBeNull();
});
it("owns sorted member/fallback pointers including non-office roles without forms", () => {
  const input = [{ role: "stolistes", kind: "fallback" }, ...draft.bindings];
  const parsed = parseCeremonyDraftBindings(input);
  expect(parsed?.map((x) => x.role)).toEqual(["candidate", "stolistes"]);
  expect(Object.isFrozen(parsed)).toBe(true);
  expect(Object.isFrozen(parsed?.[0])).toBe(true);
  input[0].role = "changed";
  expect(parsed?.[1].role).toBe("stolistes");
  for (const binding of [
    { role: "hiero", kind: "fallback" },
    { role: "candidate", kind: "office" },
    { role: "candidate", kind: "member", membershipId: "legacy" },
    { role: "candidate", kind: "fallback", title: "Soror" },
    { role: "candidate", kind: "entered", title: "Soror", pronouns: null },
  ])
    expect(parseCeremonyDraftBindings([binding])).toBeNull();
  expect(
    parseCeremonyDraftBindings([...draft.bindings, ...draft.bindings]),
  ).toBeNull();
});
it("matches the actual 64-row limit, with no invented per-role length cap", () => {
  const choices = Array.from({ length: 64 }, (_, i) => ({
    role: `custom${i}`,
    kind: "fallback",
  }));
  expect(parseCeremonyDraftBindings(choices)).toHaveLength(64);
  expect(
    parseCeremonyDraftBindings([
      ...choices,
      { role: "extra", kind: "fallback" },
    ]),
  ).toBeNull();
  expect(
    parseCeremonyDraftBindings([{ role: "a".repeat(1024), kind: "fallback" }]),
  ).not.toBeNull();
  expect(
    parseCeremonyDraftBindings([
      { role: "a".repeat(4 * 1024 * 1024 + 1), kind: "fallback" },
    ]),
  ).toBeNull();
});
it("refuses sparse, accessor, extra-property and nonplain binding arrays", () => {
  expect(parseCeremonyDraftBindings(new Array(1))).toBeNull();
  const accessor = Object.defineProperty([null], "0", {
    enumerable: true,
    get() {
      throw new Error("Do not read");
    },
  });
  expect(parseCeremonyDraftBindings(accessor)).toBeNull();
  expect(
    parseCeremonyDraftBindings(Object.assign([], { extra: true })),
  ).toBeNull();
  expect(
    parseCeremonyDraftBindings(Object.setPrototypeOf([], null)),
  ).toBeNull();
});
it("keeps private forms out of every receipt-bearing command", () => {
  for (const parse of [parseCreateCeremony, parsePublishCeremony]) {
    const valid = parse === parseCreateCeremony ? create : publish;
    expect(parse({ ...valid, bindings: draft.bindings })).toBeNull();
    expect(parse({ ...valid, title: "Synthetic title" })).toBeNull();
    expect(parse({ ...valid, pronouns: null })).toBeNull();
  }
});
it("requires exact complete pin and content/hash syntax", () => {
  expect(
    parseReadCeremony({ ...read, pin: { ...pin, artifactId: id(7) } }),
  ).toBeNull();
  expect(
    parseWithdrawCeremony({ ...withdraw, payloadSha256: "B".repeat(64) }),
  ).toBeNull();
  expect(
    parsePublishCeremony({ ...publish, expectedContentSha256: "a".repeat(63) }),
  ).toBeNull();
  expect(
    parsePublishCeremony({
      ...publish,
      operationId: id(6).replace("019b", "019B"),
    }),
  ).toBeNull();
});

it("bounds the metadata cursor without accepting private filters or a user page size", () => {
  const request = { ...account, ceremonyId: id(4), afterRevision: 0 };
  for (const afterRevision of [-1, 0.5, "0", CEREMONY_MAX_REVISION + 1])
    expect(parseOpenCeremonyHead({ ...request, afterRevision })).toBeNull();
  expect(parseOpenCeremonyHead({ ...request, limit: 10000 })).toBeNull();
});

it("owns office choices in fixed order and accepts canonical custom office keys", () => {
  const row = parseCeremonyDraftBindings([
    { office: "marshal", kind: "office", role: "customRole" },
  ]);
  expect(row).toEqual([
    { role: "customRole", kind: "office", office: "marshal" },
  ]);
  expect(Object.keys(row![0])).toEqual(["role", "kind", "office"]);
  expect(Object.isFrozen(row![0])).toBe(true);
  expect(
    parseCeremonyDraftBindings([
      { role: "stolistes", kind: "office", office: "stolistes" },
    ]),
  ).not.toBeNull();
});
it("keeps participant/group roles and reserved or alias offices out of office choices", () => {
  for (const role of ["all", "candidate", "aspirant", "member", "hiero"])
    expect(
      parseCeremonyDraftBindings([
        { role, kind: "office", office: "stolistes" },
      ]),
    ).toBeNull();
  for (const office of [
    "all",
    "candidate",
    "aspirant",
    "member",
    "hiero",
    "pastHiero",
    "Marshal",
    "x".repeat(65),
    " ",
    null,
  ])
    expect(
      parseCeremonyDraftBindings([
        { role: "stolistes", kind: "office", office },
      ]),
    ).toBeNull();
  expect(
    parseCeremonyDraftBindings([
      { role: "candidate", kind: "member", membershipId: id(3) },
    ]),
  ).not.toBeNull();
  expect(
    parseCeremonyDraftBindings([{ role: "candidate", kind: "fallback" }]),
  ).not.toBeNull();
});
it("rejects combined office/member/wording sources and never reads an office getter", () => {
  for (const extra of [
    { membershipId: id(3) },
    { title: "Soror" },
    { pronouns: null },
  ])
    expect(
      parseCeremonyDraftBindings([
        { role: "stolistes", kind: "office", office: "stolistes", ...extra },
      ]),
    ).toBeNull();
  const row = Object.defineProperty(
    { role: "stolistes", kind: "office" },
    "office",
    {
      enumerable: true,
      get() {
        throw new Error("Do not read");
      },
    },
  );
  expect(parseCeremonyDraftBindings([row])).toBeNull();
});

it("accepts the 64-character office boundary and orders mixed-case role rows", () => {
  const office = "x".repeat(64);
  expect(
    parseCeremonyDraftBindings([
      { role: "zRole", kind: "office", office },
      { role: "aRole", kind: "member", membershipId: id(3) },
      { role: "CustomRole", kind: "fallback" },
    ]),
  ).toEqual([
    { role: "CustomRole", kind: "fallback" },
    { role: "aRole", kind: "member", membershipId: id(3) },
    { role: "zRole", kind: "office", office },
  ]);
});

it("accepts an omitted legacy map only when there are no entered choices", () => {
  const { enteredForms: _forms, ...legacy } = draft;
  expect(parseSaveCeremonyDraft(legacy)).toEqual(parseSaveCeremonyDraft(draft));
  for (const enteredForms of [undefined, null, []])
    expect(parseSaveCeremonyDraft({ ...draft, enteredForms })).toBeNull();
  const entered = {
    ...legacy,
    bindings: [{ role: "candidate", kind: "entered", entryId: id(7) }],
  };
  expect(parseSaveCeremonyDraft(entered)).toBeNull();
  expect(
    parseSaveCeremonyDraft({
      ...entered,
      enteredForms: { [id(7)]: { title: null, pronouns: null } },
    }),
  ).toMatchObject({
    bindings: entered.bindings,
    enteredForms: { [id(7)]: { title: null, pronouns: null } },
  });
});
it("keeps forms out of pointers and matches one map entry across multiple roles", () => {
  const bindings = [
    { role: "candidate", kind: "entered", entryId: id(7) },
    { role: "stolistes", kind: "entered", entryId: id(7) },
  ];
  expect(
    parseSaveCeremonyDraft({
      ...draft,
      bindings,
      enteredForms: { [id(7)]: { title: "Soror", pronouns: null } },
    }),
  ).not.toBeNull();
  for (const extra of [
    { title: "Soror" },
    { pronouns: null },
    { membershipId: id(3) },
  ])
    expect(
      parseCeremonyDraftBindings([{ ...bindings[0], ...extra }]),
    ).toBeNull();
  expect(
    parseSaveCeremonyDraft({
      ...draft,
      bindings,
      enteredForms: {
        [id(7)]: { title: "Soror", pronouns: null },
        [id(8)]: { title: null, pronouns: null },
      },
    }),
  ).toBeNull();
});
it("privacy erasure accepts no stale CAS or opaque operation receipt", () => {
  const request = { ...account, ceremonyId: id(4), entryId: id(7) };
  for (const extra of [
    { expectedHeadVersion: 1 },
    { operationId: id(8) },
    { title: "Soror" },
    { payloadSha256: "a".repeat(64) },
  ])
    expect(parseRedactEnteredParticipant({ ...request, ...extra })).toBeNull();
});

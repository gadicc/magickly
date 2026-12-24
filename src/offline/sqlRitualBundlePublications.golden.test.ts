import { createMemoryPgliteHarness } from "@gadicc/loom/db/testing";
import { asc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from "vitest";
import {
  bundleSchema,
  clearRitualBundleFixture,
  type RitualBundleFixture,
  seedRitualBundleFixture,
} from "../../tests/ritualBundleFixtures";
import { user } from "../db/schema/auth";
import { templeMemberships } from "../db/schema/memberships";
import {
  ritualBundleAssets,
  ritualBundlePublicationIntents,
  ritualBundles,
} from "../db/schema/ritualBundles";
import { ritualCompiledArtifacts, rituals } from "../db/schema/rituals";
import { ritualPublisherV1Golden as golden } from "./fixtures/ritualPublisherV1Golden";
import type {
  PreparedRitualBundle,
  PreparedRitualBundleV2,
} from "./prepareRitualBundle";
import type { RitualAssetPlanMetadata } from "./ritualAssetPlanTypes";
import type {
  RitualBundleManifestAnyV,
  RitualBundleManifestV1,
} from "./ritualBundleManifest";
import type {
  RitualBundleLocation,
  RitualBundlePublicationClaim,
  RitualBundlePublicationReceipt,
} from "./ritualBundlePublication";
import {
  createSqlRitualBundlePublisher,
  type RitualBundleClaimResult,
  type RitualBundleOperation,
  type RitualBundleReservationResult,
  type SqlRitualBundlePublicationDatabase,
} from "./sqlRitualBundlePublications";

vi.mock("server-only", () => ({}));
const guard = vi.hoisted(() => ({
  armed: false,
  queue: [] as string[],
  violations: [] as string[],
}));
vi.mock("../lib/ids", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/ids")>();
  return {
    ...actual,
    createUuidV7() {
      if (!guard.armed) return actual.createUuidV7();
      const next = guard.queue.shift();
      if (!next) {
        guard.violations.push("Unexpected UUID allocation");
        throw new Error("Unexpected UUID allocation");
      }
      return next;
    },
  };
});

// Independently spelled before annotation/extraction; never alias the later interface.
interface OriginalOptions {
  publicationPolicyId: string;
  locations: (input: {
    operationId: string;
    bundleId: string;
    ritualId: string;
    asset: RitualBundleManifestV1["assets"][number];
  }) => RitualBundleLocation;
  now?: () => number;
  intentDurationMs?: number;
  claimDurationMs?: number;
}
interface OriginalPublisher {
  initiate(
    request: RitualBundleOperation,
    prepared: PreparedRitualBundle<RitualBundleManifestV1>,
    signal?: AbortSignal,
  ): Promise<RitualBundleReservationResult>;
  claim(
    request: RitualBundleOperation,
    signal?: AbortSignal,
  ): Promise<RitualBundleClaimResult>;
  publish(
    claim: RitualBundlePublicationClaim,
    receipts: readonly unknown[],
    signal?: AbortSignal,
  ): Promise<RitualBundlePublicationReceipt>;
  releaseClaim(
    claim: RitualBundlePublicationClaim,
    signal?: AbortSignal,
  ): Promise<void>;
}
const id = (n: number) =>
  `019af006-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const TIME = Date.parse("2026-11-21T10:00:00.000Z");
const POLICY = "synthetic-publisher-golden-v1",
  OTHER_POLICY = "synthetic-publisher-other-v1";
const scenarios = golden.scenarios;
type Input = typeof scenarios.images.input | typeof scenarios.empty.input;
type Scenario = typeof scenarios.images | typeof scenarios.empty;
const resultTexts: Readonly<Record<string, string>> = golden.results;
const tableStates: Readonly<Record<string, unknown>> = golden.states;
const dateFields = new Set([
  "createdAt",
  "expiresAt",
  "claimStartedAt",
  "claimExpiresAt",
  "completedAt",
  "verifiedAt",
  "publishedAt",
]);
function expectedState(value: unknown) {
  return JSON.parse(JSON.stringify(value), (key, item) =>
    dateFields.has(key) && typeof item === "string" ? new Date(item) : item,
  );
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
freeze(golden);
function violation(name: string): never {
  guard.violations.push(name);
  throw new Error(name);
}
function prepared(input: Input, plan: RitualAssetPlanMetadata = input.plan) {
  expect(JSON.parse(input.manifestJson)).toStrictEqual(input.manifest);
  // Captured trusted internal input; the SQL service neither copies nor disposes bytes.
  return Object.freeze({
    kind: "prepared",
    manifest: input.manifest,
    manifestJson: input.manifestJson,
    manifestSha256: input.manifestSha256,
    plan,
    copyBytes(_key: string): never {
      return violation("Unexpected prepared byte I/O");
    },
    dispose(): never {
      return violation("Unexpected caller evidence disposal");
    },
  } satisfies PreparedRitualBundle);
}
const h = await createMemoryPgliteHarness({ schema: bundleSchema });
const queries: { text: string; params: unknown[] }[] = [];
const db = drizzle(h.client, {
  schema: bundleSchema,
  logger: {
    logQuery(text, params) {
      queries.push({ text, params });
    },
  },
});
const transaction = vi.spyOn(db, "transaction");
let fixture: RitualBundleFixture, time: number, actorId: string | null;
let actor: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
let locations: ReturnType<typeof vi.fn<OriginalOptions["locations"]>>;
let service: ReturnType<typeof createSqlRitualBundlePublisher>;
let lastCall = {
  queries: [] as typeof queries,
  transactions: 0,
  sessions: 0,
  locations: 0,
};
function publisher(
  options: Partial<OriginalOptions> = {},
  database: SqlRitualBundlePublicationDatabase = db,
) {
  return createSqlRitualBundlePublisher(database, actor, {
    publicationPolicyId: POLICY,
    locations,
    now: () => time,
    intentDurationMs: 500,
    claimDurationMs: 100,
    ...options,
  });
}
async function invoke<T>(
  ids: string[],
  work: () => T | Promise<T>,
): Promise<T> {
  expect(guard.armed).toBe(false);
  const start = {
    queries: queries.length,
    transactions: transaction.mock.calls.length,
    sessions: actor.mock.calls.length,
    locations: locations.mock.calls.length,
  };
  guard.armed = true;
  guard.queue = [...ids];
  try {
    return await work();
  } finally {
    lastCall = {
      queries: queries.slice(start.queries),
      transactions: transaction.mock.calls.length - start.transactions,
      sessions: actor.mock.calls.length - start.sessions,
      locations: locations.mock.calls.length - start.locations,
    };
    const remaining = [...guard.queue];
    guard.armed = false;
    guard.queue = [];
    expect(remaining).toEqual([]);
  }
}
beforeEach(async () => {
  guard.armed = false;
  guard.queue = [];
  guard.violations = [];
  await clearRitualBundleFixture(db);
  let serial = 0;
  fixture = await seedRitualBundleFixture(db, {
    images: false,
    generateId: () => id(++serial),
  });
  fixture.dispose(); // Discard today's seed preparation; literal plans retain captured provenance.
  time = TIME;
  actorId = fixture.actors.creator;
  actor = vi.fn(async () => actorId);
  locations = vi.fn(({ operationId, bundleId, ritualId, asset }) => ({
    storageProvider: "synthetic-private-v1",
    bucket: "golden-private",
    objectKey: `golden/${operationId}/${ritualId}/${bundleId}/${asset.key}`,
  }));
  transaction.mockClear();
  queries.length = 0;
  service = await invoke([], () => publisher());
});
afterEach(() => {
  try {
    expect(guard.violations).toEqual([]);
    expect(guard.queue).toEqual([]);
    expect(guard.armed).toBe(false);
  } finally {
    guard.armed = false;
    guard.queue = [];
    fixture.dispose();
  }
});
afterAll(() => h.close());
async function state() {
  return {
    intents: await db
      .select()
      .from(ritualBundlePublicationIntents)
      .orderBy(asc(ritualBundlePublicationIntents.operationId)),
    assets: await db
      .select()
      .from(ritualBundleAssets)
      .orderBy(
        asc(ritualBundleAssets.operationId),
        asc(ritualBundleAssets.assetIndex),
      ),
    markers: await db
      .select()
      .from(ritualBundles)
      .orderBy(asc(ritualBundles.bundleId)),
  };
}
async function selectInput(input: Input) {
  expect(input.manifest.ritualId).toBe(fixture.parent.id);
  await db
    .update(ritualCompiledArtifacts)
    .set({ contentJson: input.contentJson, contentSha256: input.contentSha256 })
    .where(eq(ritualCompiledArtifacts.id, fixture.artifact.id));
}
function checkResult(scenario: Scenario, label: string, actual: unknown) {
  const steps: Readonly<
    Record<string, { result: string | null; state: string }>
  > = scenario.steps;
  const expected = steps[label];
  expect(expected, `Missing captured step ${label}`).toBeDefined();
  if (expected.result === null) expect(actual).toBeUndefined();
  else {
    const text = resultTexts[expected.result];
    expect(text).toBeTypeOf("string");
    expect(JSON.stringify(actual)).toBe(text);
    expect(actual).toStrictEqual(JSON.parse(text));
  }
  return expected;
}
function checkTransaction(operationId: string) {
  expect(lastCall.transactions).toBe(1);
  expect(lastCall.sessions).toBe(1);
  const locks = lastCall.queries.filter(
    (q) =>
      q.text.startsWith("set transaction") ||
      q.text.includes("set_config('lock_timeout'") ||
      q.text.includes("pg_advisory_xact_lock"),
  );
  const advisory = lastCall.queries.findIndex((q) =>
    q.text.includes("pg_advisory_xact_lock"),
  );
  const intent = lastCall.queries.findIndex((q) =>
    q.text.includes('"ritual_bundle_publication_intents"'),
  );
  const firstRead = lastCall.queries.findIndex((q) =>
    q.text.includes('from "'),
  );
  expect(intent).toBeGreaterThanOrEqual(0);
  expect(firstRead).toBeGreaterThanOrEqual(0);
  expect(advisory).toBeLessThan(intent);
  expect(advisory).toBeLessThan(firstRead);
  expect(locks).toStrictEqual([
    { text: "set transaction isolation level read committed", params: [] },
    { text: "select set_config('lock_timeout','5000',true)", params: [] },
    {
      text: "select pg_advisory_xact_lock(hashtextextended($1,0))",
      params: ["magickli:ritual-bundle:v1:" + operationId],
    },
  ]);
}
async function step(scenario: Scenario, label: string, actual: unknown) {
  const expected = checkResult(scenario, label, actual);
  checkTransaction(scenario.input.request.operationId);
  if (label === "claim1")
    expect(
      lastCall.queries.some((q) => q.text.includes('from "rituals"')),
    ).toBe(true);
  expect(await state()).toStrictEqual(
    expectedState(tableStates[expected.state]),
  );
}
const claim1 = (): RitualBundlePublicationClaim =>
  JSON.parse(scenarios.images.claim1Json);
const claim2 = (): RitualBundlePublicationClaim =>
  JSON.parse(scenarios.images.claim2Json);
async function start() {
  await selectInput(scenarios.images.input);
  await step(
    scenarios.images,
    "initiate",
    await invoke([], () =>
      service.initiate(
        scenarios.images.input.request,
        prepared(scenarios.images.input),
      ),
    ),
  );
  time = TIME + 10;
  await step(
    scenarios.images,
    "claim1",
    await invoke([id(101)], () =>
      service.claim(scenarios.images.input.request),
    ),
  );
  return claim1();
}
async function replacement() {
  await start();
  time = TIME + 20;
  await step(
    scenarios.images,
    "release1",
    await invoke([], () => service.releaseClaim(claim1())),
  );
  time = TIME + 480;
  await step(
    scenarios.images,
    "claim2",
    await invoke([id(102)], () =>
      service.claim(scenarios.images.input.request),
    ),
  );
  return claim2();
}
async function unchanged(code: string, work: () => Promise<unknown>) {
  const before = await state();
  await expect(invoke([], work)).rejects.toMatchObject({
    name: "RitualBundlePublicationError",
    code,
  });
  expect(lastCall.locations).toBe(0);
  expect(await state()).toStrictEqual(before);
}

describe("literal V1 publisher lifecycle captured before extraction", () => {
  it("pins the original inferred API without referring to the later interface", () => {
    expectTypeOf<
      ReturnType<typeof createSqlRitualBundlePublisher>
    >().toEqualTypeOf<OriginalPublisher>();
    expectTypeOf<
      Parameters<typeof createSqlRitualBundlePublisher>
    >().toEqualTypeOf<
      [
        SqlRitualBundlePublicationDatabase,
        () => Promise<string | null>,
        OriginalOptions,
      ]
    >();
    expectTypeOf<
      Parameters<ReturnType<typeof createSqlRitualBundlePublisher>["initiate"]>
    >().toEqualTypeOf<Parameters<OriginalPublisher["initiate"]>>();
    expectTypeOf<
      Parameters<ReturnType<typeof createSqlRitualBundlePublisher>["claim"]>
    >().toEqualTypeOf<Parameters<OriginalPublisher["claim"]>>();
    expectTypeOf<
      Parameters<ReturnType<typeof createSqlRitualBundlePublisher>["publish"]>
    >().toEqualTypeOf<Parameters<OriginalPublisher["publish"]>>();
    expectTypeOf<
      Parameters<
        ReturnType<typeof createSqlRitualBundlePublisher>["releaseClaim"]
      >
    >().toEqualTypeOf<Parameters<OriginalPublisher["releaseClaim"]>>();
    expectTypeOf<keyof OriginalPublisher>().toEqualTypeOf<
      "initiate" | "claim" | "publish" | "releaseClaim"
    >();
    expect(Object.keys(service)).toEqual([
      "initiate",
      "claim",
      "publish",
      "releaseClaim",
    ]);
    const pin = (
      p: ReturnType<typeof createSqlRitualBundlePublisher>,
      req: RitualBundleOperation,
      one: PreparedRitualBundle<RitualBundleManifestV1>,
      two: PreparedRitualBundleV2,
      union: PreparedRitualBundle<RitualBundleManifestAnyV>,
    ) => {
      p.initiate(req, one);
      // @ts-expect-error A real prepared profile2 cannot enter the original profile1 API.
      p.initiate(req, two);
      // @ts-expect-error An unresolved profile union cannot enter the original fixed API.
      p.initiate(req, union);
    };
    expect(pin).toBeTypeOf("function");
  });
  it("pins two ordered assets, retry plans, replacement claims and completed recovery", async () => {
    const s = scenarios.images,
      input = s.input,
      req = input.request,
      p = prepared(input);
    await selectInput(input);
    await step(s, "initiate", await invoke([], () => service.initiate(req, p)));
    expect(JSON.stringify(locations.mock.calls)).toBe(s.locationCallsJson);
    time = TIME + 5;
    await step(
      s,
      "exactReplay",
      await invoke([], () => service.initiate(req, p)),
    );
    time = TIME + 6;
    await step(
      s,
      "provenanceReplay",
      await invoke([], () =>
        service.initiate(req, prepared(input, input.provenancePlan)),
      ),
    );
    time = TIME + 7;
    await step(
      s,
      "inconsistentReplay",
      await invoke([], () =>
        service.initiate(req, prepared(input, input.inconsistentPlan)),
      ),
    );
    expect(locations).toHaveBeenCalledTimes(2);
    time = TIME + 10;
    await step(s, "claim1", await invoke([id(101)], () => service.claim(req)));
    time = TIME + 20;
    await step(
      s,
      "release1",
      await invoke([], () => service.releaseClaim(claim1())),
    );
    time = TIME + 480;
    await step(s, "claim2", await invoke([id(102)], () => service.claim(req)));
    time = TIME + 481;
    await step(
      s,
      "staleRelease1",
      await invoke([], () => service.releaseClaim(claim1())),
    );
    time = TIME + 490;
    await step(
      s,
      "publish",
      await invoke([], () =>
        service.publish(claim2(), JSON.parse(s.receiptsJson)),
      ),
    );
    time = TIME + 600;
    await step(
      s,
      "completedInitiate",
      await invoke([], () => service.initiate(req, p)),
    );
    await step(s, "completedClaim", await invoke([], () => service.claim(req)));
    await step(
      s,
      "completedPublish",
      await invoke([], () => service.publish(claim2(), [])),
    );
    const conflict = await invoke([], () =>
      service.publish(claim1(), []),
    ).catch((error) => error);
    expect(conflict).toMatchObject({
      name: "RitualBundlePublicationError",
      code: "OPERATION_CONFLICT",
    });
    await step(s, "completedOldClaimConflict", { code: conflict.code });
    await step(
      s,
      "completedRelease",
      await invoke([], () => service.releaseClaim(claim2())),
    );
    expect(JSON.stringify(locations.mock.calls)).toBe(s.locationCallsJson);
  });
  it("pins image-free issuance, empty receipts and completed replay", async () => {
    const s = scenarios.empty,
      input = s.input,
      req = input.request,
      p = prepared(input);
    await selectInput(input);
    await step(s, "initiate", await invoke([], () => service.initiate(req, p)));
    time = TIME + 5;
    await step(
      s,
      "exactReplay",
      await invoke([], () => service.initiate(req, p)),
    );
    time = TIME + 10;
    await step(s, "claim1", await invoke([id(201)], () => service.claim(req)));
    const c = (): RitualBundlePublicationClaim => JSON.parse(s.claim1Json);
    time = TIME + 25;
    await step(
      s,
      "publish",
      await invoke([], () => service.publish(c(), JSON.parse(s.receiptsJson))),
    );
    time = TIME + 600;
    await step(
      s,
      "completedInitiate",
      await invoke([], () => service.initiate(req, p)),
    );
    await step(s, "completedClaim", await invoke([], () => service.claim(req)));
    await step(
      s,
      "completedPublish",
      await invoke([], () => service.publish(c(), [])),
    );
    await step(
      s,
      "completedRelease",
      await invoke([], () => service.releaseClaim(c())),
    );
    expect(locations).not.toHaveBeenCalled();
  });
});

describe("original publisher error and cleanup ordering", () => {
  it.each(["stale", "revoked", "policy"])(
    "refuses matching-nonce cleanup under %s selection",
    async (kind) => {
      const claim = await start();
      if (kind === "stale")
        await db
          .update(rituals)
          .set({ version: fixture.parent.version + 1 })
          .where(eq(rituals.id, fixture.parent.id));
      if (kind === "revoked")
        await db
          .delete(templeMemberships)
          .where(eq(templeMemberships.userId, actorId!));
      const target =
        kind === "policy"
          ? await invoke([], () =>
              publisher({ publicationPolicyId: OTHER_POLICY }),
            )
          : service;
      await unchanged(kind === "revoked" ? "FORBIDDEN" : "STALE", () =>
        target.releaseClaim(claim),
      );
    },
  );
  it("clears an expired matching nonce without consulting its deadlines", async () => {
    const claim = await start();
    time = TIME + 600;
    const before = await state();
    await expect(
      invoke([], () => service.releaseClaim(claim)),
    ).resolves.toBeUndefined();
    expect(await state()).toStrictEqual({
      ...before,
      intents: before.intents.map((row) => ({
        ...row,
        claimId: null,
        claimStartedAt: null,
        claimExpiresAt: null,
      })),
    });
  });
  it("replays an active claim's reservation but refuses a second claim", async () => {
    await start();
    const before = await state();
    time = TIME + 11;
    checkResult(
      scenarios.images,
      "exactReplay",
      await invoke([], () =>
        service.initiate(
          scenarios.images.input.request,
          prepared(scenarios.images.input),
        ),
      ),
    );
    expect(await state()).toStrictEqual(before);
    await unchanged("BUSY", () =>
      service.claim(scenarios.images.input.request),
    );
  });
  it("keeps clock-before-created EXPIRED ahead of BUSY", async () => {
    await start();
    time = TIME - 1;
    await unchanged("EXPIRED", () =>
      service.claim(scenarios.images.input.request),
    );
  });
  it.each(["manifest", "policy"])(
    "conflicts on changed %s before inspecting revoked access",
    async (kind) => {
      await start();
      await db
        .delete(templeMemberships)
        .where(eq(templeMemberships.userId, actorId!));
      const target =
        kind === "policy"
          ? await invoke([], () =>
              publisher({ publicationPolicyId: OTHER_POLICY }),
            )
          : service;
      const candidate = prepared(
        kind === "manifest" ? scenarios.empty.input : scenarios.images.input,
      );
      await unchanged("OPERATION_CONFLICT", () =>
        target.initiate(scenarios.images.input.request, candidate),
      );
      expect(
        lastCall.queries.some((q) => q.text.includes('from "rituals"')),
      ).toBe(false);
    },
  );
  it("checks the current session before missing-operation cleanup", async () => {
    actorId = fixture.actors.global;
    await unchanged("ACTOR_CHANGED", () =>
      service.releaseClaim({ ...claim1(), operationId: id(999) }),
    );
    expect(lastCall.transactions).toBe(0);
    expect(lastCall.sessions).toBe(1);
  });
  it("checks the persisted row owner before mismatched-nonce cleanup", async () => {
    await start();
    actorId = fixture.actors.global;
    await unchanged("ACTOR_CHANGED", () =>
      service.releaseClaim({
        ...claim1(),
        actorId: actorId!,
        claimId: id(999),
      }),
    );
    expect(lastCall.transactions).toBe(1);
  });
  it("requires a session before any cleanup transaction", async () => {
    actorId = null;
    await unchanged("AUTH_REQUIRED", () =>
      service.releaseClaim({ ...claim1(), operationId: id(999) }),
    );
    expect(lastCall.transactions).toBe(0);
    expect(lastCall.sessions).toBe(1);
  });
  it("requires the persisted principal before missing-operation cleanup", async () => {
    actorId = fixture.actors.outsider;
    await db.delete(user).where(eq(user.id, actorId));
    await unchanged("AUTH_REQUIRED", () =>
      service.releaseClaim({
        ...claim1(),
        actorId: actorId!,
        operationId: id(999),
      }),
    );
    expect(lastCall.transactions).toBe(1);
    expect(lastCall.sessions).toBe(1);
  });
  it("rejects invalid operation binding before session and SQL", async () => {
    await unchanged("INVALID_REQUEST", () =>
      service.releaseClaim({ ...claim1(), operationId: "invalid" }),
    );
    expect(lastCall.transactions).toBe(0);
    expect(lastCall.sessions).toBe(0);
  });
  it("keeps matching-actor missing-operation cleanup as one transaction and no inspection", async () => {
    const before = await state();
    await expect(
      invoke([], () =>
        service.releaseClaim({ ...claim1(), operationId: id(999) }),
      ),
    ).resolves.toBeUndefined();
    expect(lastCall.transactions).toBe(1);
    expect(lastCall.sessions).toBe(1);
    expect(
      lastCall.queries.some((q) => q.text.includes('from "rituals"')),
    ).toBe(false);
    expect(await state()).toStrictEqual(before);
  });
  it("rejects the exact claim end while intent is live before receipt validation", async () => {
    await start();
    time = TIME + 110;
    await unchanged("EXPIRED", () =>
      service.publish(claim1(), JSON.parse(scenarios.images.receiptsJson)),
    );
  });
  it("rejects time before claim start while intent is live before receipt validation", async () => {
    await replacement();
    time = TIME + 479;
    await unchanged("EXPIRED", () =>
      service.publish(claim2(), JSON.parse(scenarios.images.receiptsJson)),
    );
  });
  it("reclaims at exactly the old worker end, with only claim fields changed", async () => {
    await start();
    const before = await state();
    time = TIME + 110;
    const actual = await invoke([id(103)], () =>
      service.claim(scenarios.images.input.request),
    );
    const expected = JSON.parse(
      resultTexts[scenarios.images.steps.claim1.result],
    );
    Object.assign(expected.claim, {
      claimId: id(103),
      claimStartedAtMs: TIME + 110,
      claimExpiresAtMs: TIME + 210,
    });
    expect(actual).toStrictEqual(expected);
    expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
    expect(await state()).toStrictEqual({
      ...before,
      intents: before.intents.map((row) => ({
        ...row,
        claimId: id(103),
        claimStartedAt: new Date(TIME + 110),
        claimExpiresAt: new Date(TIME + 210),
      })),
    });
    checkTransaction(scenarios.images.input.request.operationId);
  });
  it.each(["claim", "initiate"] as const)(
    "refuses pending %s at exactly intent expiry after inspection",
    async (method) => {
      await start();
      time = TIME + 500;
      await unchanged("EXPIRED", () =>
        method === "claim"
          ? service.claim(scenarios.images.input.request)
          : service.initiate(
              scenarios.images.input.request,
              prepared(scenarios.images.input),
            ),
      );
      expect(
        lastCall.queries.some((q) => q.text.includes('from "ritual_bundles"')),
      ).toBe(true);
      expect(
        lastCall.queries.some((q) =>
          q.text.includes('from "ritual_bundle_assets"'),
        ),
      ).toBe(true);
      checkTransaction(scenarios.images.input.request.operationId);
    },
  );
  it.each([499, 500])(
    "keeps clipped publication boundary half-open at T+%s",
    async (offset) => {
      const claim = await replacement();
      time = TIME + offset;
      if (offset === 500) {
        await unchanged("EXPIRED", () =>
          service.publish(claim, JSON.parse(scenarios.images.receiptsJson)),
        );
        return;
      }
      const result = await invoke([], () =>
        service.publish(claim, JSON.parse(scenarios.images.receiptsJson)),
      );
      const expectedResult = JSON.parse(
        resultTexts[scenarios.images.steps.publish.result],
      );
      expectedResult.publishedAtMs = TIME + 499;
      expect(result).toStrictEqual(expectedResult);
      expect(JSON.stringify(result)).toBe(JSON.stringify(expectedResult));
      const expected = expectedState(
        tableStates[scenarios.images.steps.publish.state],
      );
      expected.intents[0].completedAt = new Date(TIME + 499);
      expected.markers[0].publishedAt = new Date(TIME + 499);
      expect(await state()).toStrictEqual(expected);
      checkTransaction(scenarios.images.input.request.operationId);
    },
  );
  it("leaves all evidence unchanged for matching-nonce altered claim fields", async () => {
    const claim = await replacement(),
      before = await state();
    const altered = structuredClone(claim);
    altered.assets[0].objectKey += "-altered";
    await expect(
      invoke([], () => service.releaseClaim(altered)),
    ).resolves.toBeUndefined();
    expect(await state()).toStrictEqual(before);
    checkTransaction(scenarios.images.input.request.operationId);
  });
  it("preserves claim key-order sensitivity for both publish and matching-nonce release", async () => {
    const claim = await replacement(),
      before = await state();
    const { operationId, ...rest } = claim,
      reordered = { ...rest, operationId };
    expect(reordered).toStrictEqual(claim);
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(claim));
    await unchanged("OPERATION_CONFLICT", () =>
      service.publish(reordered, JSON.parse(scenarios.images.receiptsJson)),
    );
    await expect(
      invoke([], () => service.releaseClaim(reordered)),
    ).resolves.toBeUndefined();
    expect(await state()).toStrictEqual(before);
    checkTransaction(scenarios.images.input.request.operationId);
  });
  it.each([
    ["23505", "OPERATION_CONFLICT"],
    ["40P01", "BUSY"],
    ["unknown", "UNAVAILABLE"],
  ])(
    "maps direct driver %s to %s without changing evidence",
    async (code, expected) => {
      const target = await invoke([], () =>
        publisher(
          {},
          {
            transaction: async () => {
              throw { code };
            },
          },
        ),
      );
      await unchanged(expected, () =>
        target.initiate(
          scenarios.images.input.request,
          prepared(scenarios.images.input),
        ),
      );
    },
  );
  it("pins transaction, timeout and advisory key SQL without freezing unrelated selects", async () => {
    await selectInput(scenarios.images.input);
    await invoke([], () =>
      service.initiate(
        scenarios.images.input.request,
        prepared(scenarios.images.input),
      ),
    );
    expect(lastCall.transactions).toBe(1);
    expect(lastCall.sessions).toBe(1);
    expect(transaction.mock.calls.at(-1)?.[1]).toEqual({
      isolationLevel: "read committed",
    });
    const locks = lastCall.queries.filter(
      (q) =>
        q.text.startsWith("set transaction") ||
        q.text.includes("set_config('lock_timeout'") ||
        q.text.includes("pg_advisory_xact_lock"),
    );
    expect(locks).toStrictEqual([
      { text: "set transaction isolation level read committed", params: [] },
      { text: "select set_config('lock_timeout','5000',true)", params: [] },
      {
        text: "select pg_advisory_xact_lock(hashtextextended($1,0))",
        params: [
          "magickli:ritual-bundle:v1:" +
            scenarios.images.input.request.operationId,
        ],
      },
    ]);
  });
  it("observes the actual transaction-local timeout on the same connection", async () => {
    let observed: unknown;
    const database: SqlRitualBundlePublicationDatabase = {
      transaction(work, config) {
        return db.transaction(async (tx) => {
          const execute = tx.execute.bind(tx);
          let statements = 0;
          const wrapped = new Proxy(tx, {
            get(target, key) {
              if (key !== "execute") return Reflect.get(target, key, target);
              return async (...args: Parameters<typeof execute>) => {
                const result = await execute(...args);
                if (++statements === 2)
                  observed = await tx.execute(
                    sql`select current_setting('lock_timeout') as timeout,
                      exists(select 1 from pg_locks where locktype='advisory'
                        and pid=pg_backend_pid() and granted and objsubid=1
                        and classid::bigint = ((hashtextextended(${"magickli:ritual-bundle:v1:" + scenarios.images.input.request.operationId},0) >> 32) & 4294967295)
                        and objid::bigint = (hashtextextended(${"magickli:ritual-bundle:v1:" + scenarios.images.input.request.operationId},0) & 4294967295)) as advisory`,
                  );
                return result;
              };
            },
          });
          return work(wrapped);
        }, config);
      },
    };
    const target = await invoke([], () => publisher({}, database));
    await selectInput(scenarios.images.input);
    await invoke([], () =>
      target.initiate(
        scenarios.images.input.request,
        prepared(scenarios.images.input),
      ),
    );
    expect(observed).toMatchObject({
      rows: [{ timeout: "5s", advisory: true }],
    });
  });
});

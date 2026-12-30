// @vitest-environment node
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createCeremonyServiceSubject } from "../../tests/ceremonyServiceFixtures";
import { discoveryRequest } from "../../tests/fixtures/ceremonyDiscovery";
import { createTempleCeremonyFixture } from "../../tests/templeCeremonyFixture";
import * as schema from "../db/schema";
import { createUuidV7 as id } from "../lib/ids";
import type { CeremonyDiscoveryRequest } from "../offline/ceremonyDiscoveryContract";
import { createCeremonyDiscoveryHttpHandler } from "../offline/ceremonyDiscoveryHttp";
import { readCeremonyDiscoveryPage } from "../offline/ceremonyDiscoveryTransport";
import { createSqlCeremonyDiscovery } from "./ceremonyDiscoverySql";
import { CEREMONY_MIN_INSTANT_MS } from "./ceremonyPayload";
import { createSqlCeremonyService } from "./ceremonySql";
import * as ritualScope from "./templeRitualScopeSql";

vi.mock("server-only", () => ({}));
let fixture: Awaited<ReturnType<typeof createTempleCeremonyFixture>>;
let db: ReturnType<typeof drizzle<typeof schema>>;
const queries: string[] = [];
beforeAll(async () => {
  fixture = await createTempleCeremonyFixture();
  db = drizzle(fixture.client, {
    schema,
    logger: { logQuery: (query) => queries.push(query) },
  });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await fixture?.close();
});
type Subject = Awaited<ReturnType<typeof createCeremonyServiceSubject>>;
const seed = () => createCeremonyServiceSubject(db);
function request(s: Subject): CeremonyDiscoveryRequest {
  return {
    ...discoveryRequest(),
    requestId: id(),
    expectedActorId: s.member,
    templeId: s.templeId,
    ritualId: s.ritualId,
    expectedContentSha256: s.create.expectedContentSha256,
  };
}
async function publish(
  s: Subject,
  performanceInstantMs = 0,
  ritualId = s.ritualId,
) {
  const ceremonyId = id();
  expect(
    (
      await s.service.create({
        ...s.create,
        ceremonyId,
        performanceInstantMs,
        ritualId,
      })
    ).ok,
  ).toBe(true);
  const result = await s.service.publish({
    version: 1,
    expectedActorId: s.admin,
    ceremonyId,
    expectedHeadVersion: 1,
    expectedContentSha256: s.create.expectedContentSha256,
    operationId: id(),
  });
  if (!result.ok) throw Error(`Synthetic publication: ${result.code}`);
  return result;
}
async function page(s: Subject, input = request(s)) {
  const reply = await createSqlCeremonyDiscovery(
    db,
    async () => s.member,
  )(input);
  expect(reply?.kind).toBe("available");
  if (reply?.kind !== "available")
    throw Error(`Synthetic discovery: ${reply?.kind}`);
  return reply;
}

describe("actual member publication discovery", () => {
  it("serves an ordinary non-admin, selects metadata only, and distinguishes an allowed empty page", async () => {
    const s = await seed();
    expect((await page(s)).ceremonies).toEqual([]);
    const published = await publish(s);
    queries.length = 0;
    const reply = await page(s);
    expect(reply.ceremonies).toEqual([
      {
        ceremonyId: published.pin.ceremonyId,
        revision: 1,
        payloadSha256: published.payloadSha256,
        performanceInstantMs: 0,
        timeZone: "UTC",
        label: null,
      },
    ]);
    expect(Object.keys(reply).sort()).toEqual(
      [
        "version",
        "requestId",
        "ownerId",
        "templeId",
        "ritualId",
        "contentSha256",
        "locale",
        "kind",
        "ceremonies",
        "nextCursor",
      ].sort(),
    );
    const statement = queries.find(
      (query) =>
        query.includes('"ceremony_discovery_enrollment"') &&
        query.includes("left join lateral"),
    );
    expect(statement).toBeDefined();
    expect(statement).toContain('"source" is not null');
    expect(statement!.slice(0, statement!.indexOf(" from "))).not.toMatch(
      /source|bindings|entered_forms|membership_id/,
    );
    expect(statement).not.toMatch(/for (?:share|update|no key update)/);
    expect(
      queries.some((query) =>
        /temple_ceremony_lineage|temple_officer_histories/.test(query),
      ),
    ).toBe(false);
  });
  it("skips draft-only events and a withdrawn latest revision, without falling back to its older retained copy", async () => {
    const s = await seed();
    expect((await s.service.create(s.create)).ok).toBe(true);
    expect((await page(s)).ceremonies).toEqual([]);
    const first = await publish(s),
      second = await s.service.publish({
        version: 1,
        expectedActorId: s.admin,
        ceremonyId: first.pin.ceremonyId,
        expectedHeadVersion: 2,
        expectedContentSha256: s.create.expectedContentSha256,
        operationId: id(),
      });
    if (!second.ok) throw Error("Synthetic second publication failed");
    expect(second.pin.revision).toBe(2);
    expect(
      (
        await s.service.withdraw({
          version: 1,
          expectedActorId: s.admin,
          pin: second.pin,
          payloadSha256: second.payloadSha256,
        })
      ).ok,
    ).toBe(true);
    expect((await page(s)).ceremonies).toEqual([]);
    const [older] = await db
      .select({ source: schema.templeCeremonyPayloads.source })
      .from(schema.templeCeremonyPayloads)
      .where(
        and(
          eq(schema.templeCeremonyPayloads.ceremonyId, first.pin.ceremonyId),
          eq(schema.templeCeremonyPayloads.revision, 1),
        ),
      );
    expect(older.source).not.toBeNull();
    const list = await s.service.list({
      version: 1,
      expectedActorId: s.admin,
      templeId: s.templeId,
      before: null,
    });
    expect(list).toMatchObject({
      ok: true,
      ceremonies: [
        {
          ceremonyId: first.pin.ceremonyId,
          latestRevision: 2,
          latestRetained: false,
          retainedCopies: true,
        },
        {
          ceremonyId: s.create.ceremonyId,
          latestRevision: 0,
          latestRetained: false,
          retainedCopies: false,
        },
      ],
    });
  });
  it("uses the immutable date/zone while exposing saved current labels and independent label erasure", async () => {
    const s = await seed(),
      first = await publish(s, 0),
      later = await publish(s, 20);
    expect(
      (
        await s.service.saveDraft({
          version: 1,
          expectedActorId: s.admin,
          ceremonyId: first.pin.ceremonyId,
          expectedHeadVersion: 2,
          expectedContentSha256: s.create.expectedContentSha256,
          performanceInstantMs: 100,
          timeZone: "Asia/Jerusalem",
          bindings: [
            { role: "candidate", kind: "fallback" },
            { role: "stolistes", kind: "fallback" },
          ],
          enteredForms: {},
          label: "Synthetic public ceremony label",
        })
      ).ok,
    ).toBe(true);
    const reply = await page(s);
    expect(reply.ceremonies.map((row) => row.ceremonyId)).toEqual([
      later.pin.ceremonyId,
      first.pin.ceremonyId,
    ]);
    expect(reply.ceremonies[1]).toMatchObject({
      label: "Synthetic public ceremony label",
      performanceInstantMs: 0,
      timeZone: "UTC",
    });
    expect(
      (
        await s.service.clearLabel({
          version: 1,
          expectedActorId: s.admin,
          ceremonyId: first.pin.ceremonyId,
        })
      ).ok,
    ).toBe(true);
    expect((await page(s)).ceremonies[1].label).toBeNull();
  });
  it("rejects a database-legal label that violates the stricter JS UTF16 limit", async () => {
    const s = await seed(),
      published = await publish(s);
    await db
      .update(schema.templeCeremonies)
      .set({
        label: "😀".repeat(61),
        headVersion: sql`${schema.templeCeremonies.headVersion}+1`,
      })
      .where(eq(schema.templeCeremonies.id, published.pin.ceremonyId));
    expect(
      await createSqlCeremonyService(
        db,
        async () => s.member,
      ).discoverPublished(request(s)),
    ).toEqual({ ok: false, code: "INVALID_CONTENT" });
    expect(
      (await createSqlCeremonyDiscovery(db, async () => s.member)(request(s)))
        ?.kind,
    ).toBe("temporarily-unavailable");
  });
  it("rechecks enrollment after genuine authority in the same transaction and rolls back the controlled closure", async () => {
    const s = await seed();
    await publish(s);
    const original = ritualScope.loadAuthorizedTempleRitualPolicy;
    let injected = false;
    vi.spyOn(
      ritualScope,
      "loadAuthorizedTempleRitualPolicy",
    ).mockImplementation(async (tx, scope, principal) => {
      const parent = await original(tx, scope, principal);
      await tx.execute(
        sql`update public.temple_membership_periods set left_at=greatest(now(),recorded_at) where membership_id=${s.membershipId}`,
      );
      injected = true;
      return parent;
    });
    expect(
      await createSqlCeremonyService(
        db,
        async () => s.member,
      ).discoverPublished(request(s)),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(injected).toBe(true);
    const [period] = await db
      .select({ leftAt: schema.templeMembershipPeriods.leftAt })
      .from(schema.templeMembershipPeriods)
      .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
    expect(period.leftAt).toBeNull();
  });
  it("rejects a former member, non-member and global administrator without enrollment", async () => {
    const s = await seed();
    await publish(s);
    const input = request(s);
    await db
      .update(schema.templeMembershipPeriods)
      .set({ leftAt: sql`greatest(now(),recorded_at)` })
      .where(eq(schema.templeMembershipPeriods.membershipId, s.membershipId));
    expect(
      await createSqlCeremonyService(
        db,
        async () => s.member,
      ).discoverPublished(input),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    const outsider = { ...input, expectedActorId: s.outsider };
    expect(
      (await createSqlCeremonyDiscovery(db, async () => s.outsider)(outsider))
        ?.kind,
    ).toBe("denied");
    await db
      .insert(schema.userAccess)
      .values({ userId: s.outsider, admin: true });
    expect(
      (await createSqlCeremonyDiscovery(db, async () => s.outsider)(outsider))
        ?.kind,
    ).toBe("denied");
  });
  it("preserves original ritual policy for an enrolled member", async () => {
    const s = await seed();
    await publish(s);
    await db
      .update(schema.rituals)
      .set({ minGrade: 1 })
      .where(eq(schema.rituals.id, s.ritualId));
    expect(
      await createSqlCeremonyService(
        db,
        async () => s.member,
      ).discoverPublished(request(s)),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
  });
  it("filters another artifact hash instead of loading the current artifact", async () => {
    const s = await seed();
    await publish(s);
    expect(
      (await page(s, { ...request(s), expectedContentSha256: "f".repeat(64) }))
        .ceremonies,
    ).toEqual([]);
  });
  it("discovers older independently authorized artifacts after the current pointer changes", async () => {
    const s = await seed(),
      published = await publish(s);
    const [old] = await db
      .select()
      .from(schema.ritualCompiledArtifacts)
      .where(eq(schema.ritualCompiledArtifacts.id, s.artifactId));
    const contentJson = s.content + " ",
      artifactId = id();
    await db.insert(schema.ritualCompiledArtifacts).values({
      ...old,
      id: artifactId,
      contentJson,
      contentSha256: createHash("sha256").update(contentJson).digest("hex"),
    });
    await db
      .update(schema.rituals)
      .set({ currentCompiledArtifactId: artifactId })
      .where(eq(schema.rituals.id, s.ritualId));
    expect((await page(s)).ceremonies[0].ceremonyId).toBe(
      published.pin.ceremonyId,
    );
  });
  it("carries the minimum historical date through actual SQL, HTTP and streaming transport", async () => {
    const s = await seed();
    await publish(s, CEREMONY_MIN_INSTANT_MS);
    const input = request(s),
      handler = createCeremonyDiscoveryHttpHandler(
        createSqlCeremonyDiscovery(db, async () => s.member),
      );
    const response = await handler(
      new Request("https://example.invalid/discovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const reply = await readCeremonyDiscoveryPage(response, input, {
      status: 200,
      sameOrigin: true,
      uncached: true,
    });
    expect(reply?.kind).toBe("available");
    if (reply?.kind !== "available")
      throw Error("Synthetic minimum-date page missing");
    expect(reply.ceremonies[0].performanceInstantMs).toBe(
      CEREMONY_MIN_INSTANT_MS,
    );
  });
  it("separates temple and ritual predicates even when both other scopes are independently readable", async () => {
    const a = await seed(),
      b = await seed();
    await db
      .update(schema.rituals)
      .set({ scope: "public", templeId: null, minGrade: null })
      .where(eq(schema.rituals.id, a.ritualId));
    await db
      .update(schema.rituals)
      .set({ scope: "public", templeId: null, minGrade: null })
      .where(eq(schema.rituals.id, b.ritualId));
    const own = await publish(a, 0);
    await publish(b, 20, a.ritualId);
    await publish(a, 10, b.ritualId);
    expect((await page(a)).ceremonies.map((row) => row.ceremonyId)).toEqual([
      own.pin.ceremonyId,
    ]);
  });
  it("denies a ritual scoped to another temple despite valid selected-temple enrollment", async () => {
    const a = await seed(),
      b = await seed();
    await publish(a);
    // Policy read succeeds through temple A; selected-temple scope must still
    // reject the request for B, rather than merely failing membership in A.
    await db.insert(schema.templeMemberships).values({
      id: id(),
      userId: b.member,
      templeId: a.templeId,
      grade: 0,
      admin: false,
      addedAt: new Date(),
    });
    expect(
      await createSqlCeremonyService(
        db,
        async () => b.member,
      ).discoverPublished({
        ...request(a),
        expectedActorId: b.member,
      }),
    ).toMatchObject({
      ok: true,
      ceremonies: [{ ceremonyId: expect.any(String) }],
    });
    expect(
      await createSqlCeremonyService(
        db,
        async () => b.member,
      ).discoverPublished({ ...request(b), ritualId: a.ritualId }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
  });
  it("keeps labels on draft-only or withdrawn publications out of discovery", async () => {
    const s = await seed();
    expect((await s.service.create(s.create)).ok).toBe(true);
    expect(
      (
        await s.service.saveDraft({
          version: 1,
          expectedActorId: s.admin,
          ceremonyId: s.create.ceremonyId,
          expectedHeadVersion: 1,
          expectedContentSha256: s.create.expectedContentSha256,
          performanceInstantMs: 0,
          timeZone: "UTC",
          label: "Synthetic draft-only label",
          bindings: [
            { role: "candidate", kind: "fallback" },
            { role: "stolistes", kind: "fallback" },
          ],
          enteredForms: {},
        })
      ).ok,
    ).toBe(true);
    expect((await page(s)).ceremonies).toEqual([]);
    const published = await s.service.publish({
      version: 1,
      expectedActorId: s.admin,
      ceremonyId: s.create.ceremonyId,
      expectedHeadVersion: 2,
      expectedContentSha256: s.create.expectedContentSha256,
      operationId: id(),
    });
    if (!published.ok) throw Error("Synthetic labeled publication failed");
    expect((await page(s)).ceremonies[0].label).toBe(
      "Synthetic draft-only label",
    );
    expect(
      (
        await s.service.withdraw({
          version: 1,
          expectedActorId: s.admin,
          pin: published.pin,
          payloadSha256: published.payloadSha256,
        })
      ).ok,
    ).toBe(true);
    expect((await page(s)).ceremonies).toEqual([]);
  });
  it("paginates actual publications at50,51 and101 with dates opposite to creation order", async () => {
    const s = await seed(),
      ids: string[] = [];
    for (let n = 0; n < 101; n++) {
      ids.push(
        (await publish(s, n < 50 ? 300 : n < 80 ? 200 : 100)).pin.ceremonyId,
      );
      if (n === 49) {
        const fifty = await page(s);
        expect(fifty.ceremonies).toHaveLength(50);
        expect(fifty.nextCursor).toBeNull();
      }
      if (n === 50) {
        const fiftyOne = await page(s);
        expect(fiftyOne.ceremonies).toHaveLength(50);
        expect(fiftyOne.nextCursor).not.toBeNull();
      }
    }
    // Two mutable head dates outside the first51 immutable entries must not
    // displace published rows even if an inner query's sort regresses.
    const expected = [
      ids.slice(0, 50),
      ids.slice(50, 80),
      ids.slice(80),
    ].flatMap((group) => [...group].sort().reverse());
    for (const ceremonyId of expected.slice(-2)) {
      expect(
        (
          await s.service.saveDraft({
            version: 1,
            expectedActorId: s.admin,
            ceremonyId,
            expectedHeadVersion: 2,
            expectedContentSha256: s.create.expectedContentSha256,
            performanceInstantMs: 400,
            timeZone: "UTC",
            label: null,
            bindings: [
              { role: "candidate", kind: "fallback" },
              { role: "stolistes", kind: "fallback" },
            ],
            enteredForms: {},
          })
        ).ok,
      ).toBe(true);
    }
    const first = await page(s),
      second = await page(s, { ...request(s), before: first.nextCursor }),
      third = await page(s, { ...request(s), before: second.nextCursor });
    expect([
      first.ceremonies.length,
      second.ceremonies.length,
      third.ceremonies.length,
    ]).toEqual([50, 50, 1]);
    expect(third.nextCursor).toBeNull();
    expect(
      second.ceremonies.some(
        (row) =>
          row.performanceInstantMs < first.nextCursor!.performanceInstantMs &&
          row.ceremonyId > first.nextCursor!.ceremonyId,
      ),
    ).toBe(true);
    expect(
      [...first.ceremonies, ...second.ceremonies, ...third.ceremonies].map(
        (row) => row.ceremonyId,
      ),
    ).toEqual(expected);
  });
  it("maps absent or changed authentication and provider failures without partial metadata", async () => {
    const s = await seed(),
      input = request(s);
    expect(
      (await createSqlCeremonyDiscovery(db, async () => null)(input))?.kind,
    ).toBe("authentication-required");
    expect(
      (await createSqlCeremonyDiscovery(db, async () => s.admin)(input))?.kind,
    ).toBe("authentication-required");
    const failed = await createSqlCeremonyDiscovery(db, async () => {
      throw Error("Synthetic provider detail");
    })(input);
    expect(failed?.kind).toBe("temporarily-unavailable");
    expect(failed).not.toHaveProperty("ceremonies");
    const actor = vi.fn(async () => s.member);
    expect(
      await createSqlCeremonyDiscovery(db, actor)({ ...input, extra: true }),
    ).toBeNull();
    expect(actor).not.toHaveBeenCalled();
  });
});

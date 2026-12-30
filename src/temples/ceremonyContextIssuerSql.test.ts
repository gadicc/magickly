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
import { createTempleCeremonyFixture } from "../../tests/templeCeremonyFixture";
import * as schema from "../db/schema";
import { readRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { liveRitual } from "../doc/sqlPolicy";
import { createUuidV7 as id } from "../lib/ids";
import type { CeremonyContextRequest } from "../offline/ceremonyContextContract";
import { createCeremonyContextHttpHandler } from "../offline/ceremonyContextHttp";
import {
  parseCeremonyContextResponse,
  readCeremonyContextResponse,
} from "../offline/ceremonyContextTransport";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "../offline/lease";
import { createSqlCeremonyContextIssuer } from "./ceremonyContextIssuerSql";
import { createSqlCeremonyService } from "./ceremonySql";
import type { OfficerSqlDatabase } from "./officerRead";
import * as databaseClock from "./officerSqlRows";

vi.mock("server-only", () => ({}));
let fixture: Awaited<ReturnType<typeof createTempleCeremonyFixture>>,
  db: ReturnType<typeof drizzle<typeof schema>>;
const queries: string[] = [];
beforeAll(async () => {
  fixture = await createTempleCeremonyFixture();
  db = drizzle(fixture.client, {
    schema,
    logger: { logQuery: (q) => queries.push(q) },
  });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await fixture?.close();
});
const hash = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
const trusted = { status: 200, sameOrigin: true, uncached: true };
async function published(copied = false) {
  const s = await createCeremonyServiceSubject(db);
  if (copied) {
    expect((await s.preferences()).ok).toBe(true);
    expect((await s.enable()).ok).toBe(true);
  }
  const command = await s.setup(),
    receipt = await s.service.publish(command);
  expect(receipt.ok).toBe(true);
  if (!receipt.ok) throw Error("Synthetic publication failed");
  const request: CeremonyContextRequest = {
    version: 1,
    requestId: id(),
    expectedActorId: s.other,
    pin: receipt.pin,
    expectedPayloadSha256: receipt.payloadSha256,
  };
  return {
    ...s,
    receipt,
    request,
    issue: createSqlCeremonyContextIssuer(db, async () => s.other),
  };
}
describe("actual SQL exact-pin ceremony context issuance", () => {
  it("allows an ordinary current member, preserves the old read exactly, and issues no content capability", async () => {
    const s = await published(true),
      oldInput = { version: 1, expectedActorId: s.other, pin: s.receipt.pin },
      old = createSqlCeremonyService(db, async () => s.other),
      before = await old.read(oldInput);
    const result = await s.issue(s.request);
    expect(result?.kind).toBe("available");
    if (result?.kind !== "available") throw Error("Expected available");
    expect(result.source).toBe(before.ok ? before.source : undefined);
    expect(
      result.authorization.expiresAtMs - result.authorization.checkedAtMs,
    ).toBe(OFFLINE_AUTHORIZATION_WINDOW_MS);
    expect(result.authorization.respondedAtMs).toBeGreaterThanOrEqual(
      result.authorization.checkedAtMs,
    );
    expect(await old.read(oldInput)).toEqual(before);
    expect(Object.keys(result).sort()).toEqual(
      [
        "version",
        "requestId",
        "ownerId",
        "pin",
        "payloadSha256",
        "kind",
        "source",
        "authorization",
      ].sort(),
    );
    for (const privateKey of [
      "artifactId",
      "membershipId",
      "settingsRevision",
      "lineage",
      "label",
      "sourceEdit",
    ])
      expect(JSON.stringify(result)).not.toContain(privateKey);
    expect(JSON.stringify(result)).not.toContain(s.membershipId);
    const accepted = await parseCeremonyContextResponse(
      s.request,
      result,
      {
        contentSha256: s.receipt.pin.contentSha256,
        schema: readRitualParticipantBindingSchema(s.content)!,
      },
      trusted,
    );
    expect(accepted?.kind).toBe("available");
  });
  it("samples the clock, then makes a separate fresh plain enrollment join before the response clock", async () => {
    const s = await published();
    queries.length = 0;
    expect((await s.issue(s.request))?.kind).toBe("available");
    const payload = queries.findIndex(
        (q) =>
          q.includes('from "temple_ceremony_payloads"') &&
          q.includes("for share"),
      ),
      clocks = queries.flatMap((q, i) =>
        q.includes("clock_timestamp") ? [i] : [],
      ),
      recheck = queries.findIndex((q) =>
        q.includes('inner join "temple_membership_periods"'),
      );
    expect(payload).toBeGreaterThan(0);
    expect(clocks).toHaveLength(2);
    expect(clocks[0]).toBeGreaterThan(payload);
    expect(recheck).toBeGreaterThan(clocks[0]);
    expect(clocks[1]).toBeGreaterThan(recheck);
    expect(
      queries
        .slice(payload + 1)
        .filter((q) =>
          /\bfor (?:share|update|no key update|key share)\b/i.test(q),
        ),
    ).toEqual([]);
    expect(queries.some((q) => q.includes('"ritual_compiled_artifacts"'))).toBe(
      false,
    );
    expect(queries.some((q) => q.includes('"temple_ceremony_lineage"'))).toBe(
      false,
    );
    expect(queries.some((q) => q.includes('"temple_officer_histories"'))).toBe(
      false,
    );
  });
  it("rechecks the open-period predicate after a controlled same-transaction clock-boundary closure", async () => {
    const s = await published();
    let active: Parameters<Parameters<typeof db.transaction>[0]>[0] | undefined;
    const observed: OfficerSqlDatabase = {
      transaction: (work, config) =>
        db.transaction(async (tx) => {
          active = tx;
          return work(tx);
        }, config),
    };
    const originalClock = databaseClock.officerDatabaseClock;
    let injected = false;
    vi.spyOn(databaseClock, "officerDatabaseClock").mockImplementation(
      async (reader, templeId) => {
        const sampled = await originalClock(reader, templeId);
        if (!injected) {
          injected = true;
          if (!active) throw Error("Missing owned fixture transaction");
          await active.execute(
            sql`update public.temple_membership_periods set left_at=greatest(date_trunc('milliseconds',clock_timestamp()),recorded_at) where membership_id=${s.otherMembership}`,
          );
        }
        return sampled;
      },
    );
    // This proves the predicate/control flow, not concurrent visibility; native
    // independent connections certify that separate property.
    const result = await createSqlCeremonyContextIssuer(
      observed,
      async () => s.other,
    )(s.request);
    expect(injected).toBe(true);
    expect(result?.kind).toBe("denied");
    expect(result).not.toHaveProperty("source");
    const [restored] = await db
      .select({ leftAt: schema.templeMembershipPeriods.leftAt })
      .from(schema.templeMembershipPeriods)
      .where(
        eq(schema.templeMembershipPeriods.membershipId, s.otherMembership),
      );
    expect(restored.leftAt).toBeNull(); // Refusal rolled the controlled test write back.
  });
  it("checks expected receipt hash before locking a payload and never reveals withdrawal for a wrong hash", async () => {
    const s = await published();
    expect(
      (
        await s.service.withdraw({
          version: 1,
          expectedActorId: s.admin,
          pin: s.receipt.pin,
          payloadSha256: s.receipt.payloadSha256,
        })
      ).ok,
    ).toBe(true);
    queries.length = 0;
    const denied = await s.issue({
      ...s.request,
      expectedPayloadSha256: "f".repeat(64),
    });
    expect(denied?.kind).toBe("denied");
    expect(
      queries.some((q) => q.includes('from "temple_ceremony_payloads"')),
    ).toBe(false);
    expect(denied).not.toHaveProperty("tombstoneJson");
    expect(denied).not.toHaveProperty("source");
    const missing = await s.issue({
      ...s.request,
      pin: { ...s.request.pin, ceremonyId: id() },
    });
    expect(missing?.kind).toBe("denied");
    expect(Object.keys(missing!).sort()).toEqual(Object.keys(denied!).sort());
  });
  it("returns a canonical nonce-free tombstone without a lease after explicit withdrawal", async () => {
    const s = await published();
    expect(
      (
        await s.service.withdraw({
          version: 1,
          expectedActorId: s.admin,
          pin: s.receipt.pin,
          payloadSha256: s.receipt.payloadSha256,
        })
      ).ok,
    ).toBe(true);
    const result = await s.issue(s.request);
    expect(result?.kind).toBe("withdrawn");
    expect(result).not.toHaveProperty("authorization");
    expect(JSON.stringify(result)).not.toContain("nonce");
    expect(
      (
        await parseCeremonyContextResponse(
          s.request,
          result,
          {
            contentSha256: s.receipt.pin.contentSha256,
            schema: readRitualParticipantBindingSchema(s.content)!,
          },
          trusted,
        )
      )?.kind,
    ).toBe("withdrawn");
  });
  it("observes retirement after the original member revokes copy permission", async () => {
    const s = await published(true);
    expect(
      (
        await s.copy.set({
          ...s.target,
          expectedRevision: 1,
          allowed: false,
          noticeVersion: null,
        })
      ).ok,
    ).toBe(true);
    expect((await s.issue(s.request))?.kind).toBe("withdrawn");
  });
  it("does not confuse a historical publication with the current ritual artifact", async () => {
    const s = await published(),
      content = s.content.replaceAll("Frater", "Alternate"),
      revisionId = id(),
      artifactId = id(),
      source = "Synthetic changed source.";
    await db.insert(schema.ritualRevisions).values({
      id: revisionId,
      ritualId: s.ritualId,
      authorId: s.admin,
      source,
      sourceSha256: hash(source),
      sourceFormat: "synthetic",
      sourceFormatVersion: "1",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await db.insert(schema.ritualCompiledArtifacts).values({
      id: artifactId,
      revisionId,
      sourceSha256: hash(source),
      compilerVersion: "synthetic",
      outputFormat: "json-rich-text",
      outputFormatVersion: "2",
      transformations: [],
      contentJson: content,
      contentSha256: hash(content),
      compiledAt: new Date(),
    });
    await db
      .update(schema.rituals)
      .set({
        currentRevisionId: revisionId,
        currentCompiledArtifactId: artifactId,
      })
      .where(and(eq(schema.rituals.id, s.ritualId), liveRitual));
    const result = await s.issue(s.request);
    expect(result?.kind).toBe("available");
    expect(
      await parseCeremonyContextResponse(
        s.request,
        result,
        {
          contentSha256: hash(content),
          schema: readRitualParticipantBindingSchema(content)!,
        },
        trusted,
      ),
    ).toBeNull();
    expect(
      (
        await parseCeremonyContextResponse(
          s.request,
          result,
          {
            contentSha256: s.request.pin.contentSha256,
            schema: readRitualParticipantBindingSchema(s.content)!,
          },
          trusted,
        )
      )?.kind,
    ).toBe("available");
  });
  it("still authorizes member context separately when ritual content is public", async () => {
    const s = await published();
    await db
      .update(schema.rituals)
      .set({ scope: "public", templeId: null, minGrade: null })
      .where(and(eq(schema.rituals.id, s.ritualId), liveRitual));
    expect((await s.issue(s.request))?.kind).toBe("available");
    await db
      .insert(schema.userAccess)
      .values({ userId: s.outsider, admin: true });
    const result = await createSqlCeremonyContextIssuer(
      db,
      async () => s.outsider,
    )({ ...s.request, expectedActorId: s.outsider });
    expect(result?.kind).toBe("denied");
    expect(result).not.toHaveProperty("source");
  });
  it("denies a departed original enrollment and a raw closed period while its grant remains", async () => {
    for (const kind of ["grant-delete", "raw-close"]) {
      const s = await published();
      if (kind === "grant-delete")
        await db
          .delete(schema.templeMemberships)
          .where(eq(schema.templeMemberships.id, s.otherMembership));
      else
        await db.execute(
          sql`update public.temple_membership_periods set left_at=greatest(date_trunc('milliseconds',clock_timestamp()),recorded_at) where membership_id=${s.otherMembership}`,
        );
      expect((await s.issue(s.request))?.kind).toBe("denied");
    }
  });
  it("denies another-temple policy, a deleted ritual, an unjoined group and a mismatched full pin", async () => {
    for (const kind of ["other-temple", "deleted", "private-group", "pin"]) {
      const s = await published();
      if (kind === "other-temple") {
        const templeId = id();
        await db.insert(schema.temples).values({
          id: templeId,
          name: "Synthetic other temple",
          slug: `context-${templeId}`,
        });
        await db
          .update(schema.rituals)
          .set({ templeId })
          .where(and(eq(schema.rituals.id, s.ritualId), liveRitual));
      }
      if (kind === "deleted") {
        const at = new Date();
        await db
          .update(schema.rituals)
          .set({ deletedAt: at, deletedById: s.admin, purgeAfter: at })
          .where(and(eq(schema.rituals.id, s.ritualId), liveRitual));
      }
      if (kind === "private-group") {
        const groupId = id();
        await db
          .insert(schema.userGroups)
          .values({ id: groupId, name: "Synthetic private group" });
        await db
          .update(schema.rituals)
          .set({
            scope: "group",
            groupId,
            templeId: null,
            minGrade: null,
            creatorId: null,
          })
          .where(and(eq(schema.rituals.id, s.ritualId), liveRitual));
      }
      const result = await s.issue(
        kind === "pin"
          ? {
              ...s.request,
              pin: { ...s.request.pin, revision: s.request.pin.revision + 1 },
            }
          : s.request,
      );
      expect(result?.kind).toBe("denied");
    }
  });
  it("keeps a missing/changed account distinct from access denial and invalid input", async () => {
    const s = await published();
    for (const actor of [null, s.admin]) {
      const result = await createSqlCeremonyContextIssuer(
        db,
        async () => actor,
      )(s.request);
      expect(result?.kind).toBe("authentication-required");
      expect(result).not.toHaveProperty("source");
    }
    const actor = vi.fn(async () => s.other);
    expect(
      await createSqlCeremonyContextIssuer(
        db,
        actor,
      )({ ...s.request, latest: true }),
    ).toBeNull();
    expect(actor).not.toHaveBeenCalled();
  });
  it.each([
    [100, 99],
    [100, 100 + OFFLINE_AUTHORIZATION_WINDOW_MS],
    [NaN, 120],
    [-1, 120],
    [-0, 120],
    [Number.MAX_SAFE_INTEGER - 100, Number.MAX_SAFE_INTEGER - 90],
    [100, NaN],
    [100, 120.5],
  ])(
    "refuses injected invalid/exhausted clocks %s/%s after real SQL authority",
    async (first, second) => {
      const s = await published();
      vi.spyOn(databaseClock, "officerDatabaseClock")
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second);
      expect((await s.issue(s.request))?.kind).toBe("temporarily-unavailable");
    },
  );
  it.each(["missing", "hash-corruption"])(
    "handles owner-injected payload %s without leaking data",
    async (kind) => {
      const s = await published();
      // Owned disposable fixture only. Runtime cannot bypass these triggers.
      // Keep FKs enabled and restore every production user trigger before the read.
      await fixture.client.exec(
        "alter table public.temple_ceremony_payloads disable trigger user",
      );
      try {
        if (kind === "missing")
          await db
            .delete(schema.templeCeremonyPayloads)
            .where(
              eq(
                schema.templeCeremonyPayloads.ceremonyId,
                s.receipt.pin.ceremonyId,
              ),
            );
        else
          await db.execute(
            sql`update public.temple_ceremony_payloads set source=source || ' ' where ceremony_id=${s.receipt.pin.ceremonyId}`,
          );
      } finally {
        await fixture.client.exec(
          "alter table public.temple_ceremony_payloads enable trigger user",
        );
      }
      const result = await s.issue(s.request);
      expect(result?.kind).toBe(
        kind === "missing" ? "denied" : "temporarily-unavailable",
      );
      expect(result).not.toHaveProperty("source");
      expect(result).not.toHaveProperty("authorization");
      const original = await createSqlCeremonyService(
        db,
        async () => s.other,
      ).read({ version: 1, expectedActorId: s.other, pin: s.receipt.pin });
      expect(original).toEqual({
        ok: false,
        code: kind === "missing" ? "NOT_FOUND" : "INVALID_CONTENT",
      });
    },
  );
  it("composes actual SQL authority through handler and portable canonical transport", async () => {
    const s = await published(true),
      handler = createCeremonyContextHttpHandler(s.issue),
      response = await handler(
        new Request("https://example.invalid/api/rituals/ceremony-context", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(s.request),
        }),
      );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const result = await readCeremonyContextResponse(
      response,
      s.request,
      {
        contentSha256: s.request.pin.contentSha256,
        schema: readRitualParticipantBindingSchema(s.content)!,
      },
      trusted,
    );
    expect(result?.kind).toBe("available");
  });
});

// @vitest-environment node
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCeremonyServiceSubject } from "../../tests/ceremonyServiceFixtures";
import { createTempleCeremonyFixture } from "../../tests/templeCeremonyFixture";
import * as schema from "../db/schema";
import { createUuidV7 as id } from "../lib/ids";
import {
  readCeremonyDraftReply,
  readCeremonyPublishReply,
  readCeremonySaveReply,
} from "./ceremonyEditorClient";
import { createCeremonyEditorHttpHandlers } from "./ceremonyEditorHttp";
import {
  ceremonyEditorValues,
  prepareCeremonyEditorSave,
} from "./ceremonyEditorModel";
import {
  readCeremonyMemberPage,
  readCeremonySelectedMembers,
} from "./ceremonyMemberChoices";
import { createSqlCeremonyMemberChoices } from "./ceremonyMemberChoicesSql";

vi.mock("server-only", () => ({}));
vi.mock("../db/neonFull", () => ({ db: {} }));
let fixture: Awaited<ReturnType<typeof createTempleCeremonyFixture>>,
  db: ReturnType<typeof drizzle<typeof schema>>;
beforeAll(async () => {
  fixture = await createTempleCeremonyFixture();
  db = drizzle(fixture.client, { schema });
});
afterAll(async () => {
  await fixture?.close();
});
const seed = () => createCeremonyServiceSubject(db);
type Subject = Awaited<ReturnType<typeof seed>>;
const list = (s: Subject) => ({
  version: 1 as const,
  expectedActorId: s.admin,
  templeId: s.templeId,
  after: null,
});
const selected = (s: Subject, ids: string[]) => ({
  version: 1 as const,
  expectedActorId: s.admin,
  templeId: s.templeId,
  membershipIds: [...ids].sort(),
});
const service = (s: Subject, actor: string | null = s.admin) =>
  createSqlCeremonyMemberChoices(db, async () => actor);
describe("ceremony current member SQL choices", () => {
  it("delivers actual SQL drafts, complete saves and immutable withdrawn receipt replays through the protected transport", async () => {
    const s = await seed();
    expect((await s.service.create(s.create)).ok).toBe(true);
    const api = createCeremonyEditorHttpHandlers(
      s.service,
      async () => s.admin,
    );
    const request = (input: unknown) =>
      new Request("https://synthetic.example/api/temples/ceremonies/draft", {
        method: "POST",
        headers: {
          Origin: "https://synthetic.example",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
      });
    const scope = {
      version: 1 as const,
      expectedActorId: s.admin,
      ceremonyId: s.create.ceremonyId,
      templeId: s.templeId,
      ritualId: s.ritualId,
    };
    const opened = await api.draft(
      request({
        version: 1,
        expectedActorId: s.admin,
        ceremonyId: s.create.ceremonyId,
      }),
    );
    const draft = readCeremonyDraftReply(
      await opened.json(),
      scope,
      opened.status,
    );
    expect(draft?.ok).toBe(true);
    if (!draft?.ok) return;
    const entryId = id(),
      values = {
        ...ceremonyEditorValues(draft),
        label: "Synthetic occasion",
        bindings: draft.snapshot.draft.bindings.map((b) =>
          b.role === "candidate"
            ? { role: b.role, kind: "entered" as const, entryId }
            : b,
        ),
        enteredForms: { [entryId]: { title: "Soror", pronouns: null } },
      };
    const command = prepareCeremonyEditorSave(
      s.admin,
      draft.snapshot,
      values,
      draft.current,
      { kind: "ready", membershipIds: new Set() },
    );
    expect(command).not.toBeNull();
    if (!command) return;
    const saved = await api.save(request(command)),
      ack = readCeremonySaveReply(
        await saved.json(),
        command,
        draft.snapshot,
        saved.status,
      );
    expect(ack?.ok).toBe(true);
    if (!ack?.ok) return;
    expect(ack.snapshot.headVersion).toBe(2);
    expect(JSON.stringify(ack)).not.toContain(entryId);
    expect(JSON.stringify(ack)).not.toContain("Soror");
    const publication = {
      version: 1 as const,
      expectedActorId: s.admin,
      ceremonyId: s.create.ceremonyId,
      expectedHeadVersion: 2,
      expectedContentSha256: s.create.expectedContentSha256,
      operationId: id(),
    };
    const published = await api.publish(request(publication)),
      receipt = readCeremonyPublishReply(
        await published.json(),
        publication,
        ack.snapshot,
        published.status,
      );
    expect(receipt?.ok).toBe(true);
    if (!receipt?.ok) return;
    expect(receipt).toMatchObject({
      replayed: false,
      withdrawn: false,
      pin: { revision: 1 },
    });
    expect(
      (
        await s.service.redactEnteredParticipant({
          version: 1,
          expectedActorId: s.admin,
          ceremonyId: s.create.ceremonyId,
          entryId,
        })
      ).ok,
    ).toBe(true);
    const replay = await api.publish(request(publication));
    expect(
      readCeremonyPublishReply(
        await replay.json(),
        publication,
        ack.snapshot,
        replay.status,
      ),
    ).toMatchObject({
      ok: true,
      replayed: true,
      withdrawn: true,
      pin: receipt.pin,
    });
  });
  it("requires fresh actor/current admin enrollment including global admins", async () => {
    const s = await seed();
    expect(await service(s, null).list(list(s))).toEqual({
      ok: false,
      code: "NOT_AUTHENTICATED",
    });
    expect(await service(s, s.member).list(list(s))).toEqual({
      ok: false,
      code: "ACCOUNT_CHANGED",
    });
    expect(
      await service(s, s.member).list({
        ...list(s),
        expectedActorId: s.member,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
    await db
      .insert(schema.userAccess)
      .values({ userId: s.outsider, admin: true });
    expect(
      await service(s, s.outsider).selected({
        ...selected(s, [s.membershipId]),
        expectedActorId: s.outsider,
      }),
    ).toEqual({ ok: false, code: "NOT_FOUND" });
  });
  it("bounds projections, uses SQL whitespace consistently and returns no settings or identities", async () => {
    const s = await seed();
    await db
      .insert(schema.userProfile)
      .values({ userId: s.member, displayName: `  ${"😀".repeat(130)}  ` });
    await db
      .update(schema.templeMemberships)
      .set({ motto: "M".repeat(130) })
      .where(eq(schema.templeMemberships.id, s.membershipId));
    const request = selected(s, [s.membershipId]),
      result = await service(s).selected(request);
    expect(readCeremonySelectedMembers(result, request)).toEqual(result);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.members).toEqual([
      {
        membershipId: s.membershipId,
        displayName: "😀".repeat(128),
        sortKey: "😀".repeat(128),
        nameTruncated: true,
        motto: "M".repeat(128),
        mottoTruncated: true,
      },
    ]);
    expect(Object.keys(result.members[0]).sort()).toEqual(
      [
        "membershipId",
        "displayName",
        "sortKey",
        "nameTruncated",
        "motto",
        "mottoTruncated",
      ].sort(),
    );
  });
  it("pages by the same bounded C key and exact enrollment tie breaker", async () => {
    const s = await seed();
    const ids = Array.from({ length: 54 }, () => ({
      userId: id(),
      membershipId: id(),
    }));
    await db.insert(schema.user).values(
      ids.map((v, i) => ({
        id: v.userId,
        name:
          i < 52 ? `  ${"A".repeat(128)}${i}  ` : i === 52 ? "\ue000" : "😀",
        email: `${v.userId}@example.invalid`,
      })),
    );
    await db.insert(schema.templeMemberships).values(
      ids.map((v) => ({
        id: v.membershipId,
        userId: v.userId,
        templeId: s.templeId,
        grade: 0,
        addedAt: new Date(),
      })),
    );
    const request = list(s),
      first = await service(s).list(request);
    expect(readCeremonyMemberPage(first, request)).toEqual(first);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.members).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
    const secondRequest = { ...request, after: first.nextCursor },
      second = await service(s).list(secondRequest);
    expect(readCeremonyMemberPage(second, secondRequest)).toEqual(second);
    if (!second.ok) return;
    const all = [...first.members, ...second.members];
    expect(all).toHaveLength(57);
    expect(new Set(all.map((v) => v.membershipId)).size).toBe(57);
    expect(all.at(-2)?.displayName).toBe("\ue000");
    expect(all.at(-1)?.displayName).toBe("😀");
    const offPage = second.members.at(-1)!;
    expect(
      await service(s).selected(selected(s, [offPage.membershipId])),
    ).toMatchObject({
      ok: true,
      members: [{ membershipId: offPage.membershipId }],
    });
  });
  it("never crosses a temple or returns an unrequested enrollment", async () => {
    const s = await seed(),
      other = await seed();
    const request = selected(s, [s.membershipId, other.membershipId]),
      result = await service(s).selected(request);
    expect(result).toMatchObject({
      ok: true,
      members: [{ membershipId: s.membershipId }],
    });
    const page = await service(s).list(list(s));
    expect(
      page.ok &&
        page.members.every((v) => v.membershipId !== other.membershipId),
    ).toBe(true);
  });
  it("requires an open matching original enrollment and never relinks a rejoin", async () => {
    const s = await seed();
    await db
      .update(schema.templeMembershipPeriods)
      .set({ leftAt: new Date() })
      .where(
        eq(schema.templeMembershipPeriods.membershipId, s.otherMembership),
      );
    expect(
      await service(s).selected(selected(s, [s.otherMembership])),
    ).toMatchObject({ ok: true, members: [] });
    await db
      .delete(schema.templeMemberships)
      .where(eq(schema.templeMemberships.id, s.membershipId));
    const rejoin = id();
    await db.insert(schema.templeMemberships).values({
      id: rejoin,
      userId: s.member,
      templeId: s.templeId,
      grade: 0,
      addedAt: new Date(),
    });
    await db
      .update(schema.user)
      .set({ name: "New private live profile" })
      .where(eq(schema.user.id, s.member));
    expect(
      await service(s).selected(selected(s, [s.membershipId])),
    ).toMatchObject({ ok: true, members: [] });
    expect(await service(s).selected(selected(s, [rejoin]))).toMatchObject({
      ok: true,
      members: [
        { membershipId: rejoin, displayName: "New private live profile" },
      ],
    });
  });
});

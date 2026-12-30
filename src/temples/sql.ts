import "server-only";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import type {
  PgDatabase,
  PgQueryResultHKT,
  PgTransactionConfig,
} from "drizzle-orm/pg-core";
import { resolveLegacyId } from "../db/legacyIds";
import { user } from "../db/schema/auth";
import {
  templeInvites,
  templeMemberships,
  temples,
} from "../db/schema/memberships";
import { templeSettings } from "../db/schema/templeOfficers";
import { userAccess, userProfile } from "../db/schema/userProfile";
import { createUuidV7, isUuidV7 } from "../lib/ids";
import { reserveJoinAttempt, returnJoinAttempt } from "./joinAttempts";
import { generateJoinCode, isJoinCode, normalizeJoinCode } from "./joinCode";
import { isOfficerTimeZone } from "./officerCommands";

type SelectDatabase = Pick<
  PgDatabase<PgQueryResultHKT>,
  "select" | "insert" | "update"
>;
type Transaction = Pick<
  PgDatabase<PgQueryResultHKT>,
  "select" | "insert" | "update" | "delete"
>;
export interface TempleDatabase extends SelectDatabase {
  transaction<T>(
    work: (tx: Transaction) => Promise<T>,
    config?: PgTransactionConfig,
  ): Promise<T>;
}

type RouteEntity = "temples" | "templeMemberships";

/** Accepts canonical UUIDv7 routes or an exact, collection-scoped legacy alias. */
export async function resolveTempleRouteId(
  database: SelectDatabase,
  entityType: RouteEntity,
  routeId: string,
): Promise<string | null> {
  const value: unknown = routeId;
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 200 ||
    value.includes("\0") ||
    !value.isWellFormed()
  )
    return null;
  const valueIsUuidV7: boolean = isUuidV7(value);
  if (valueIsUuidV7) return value === value.toLowerCase() ? value : null;
  const objectId = /^[0-9a-f]{24}$/i.test(value);
  return resolveLegacyId(database, {
    sourceSystem: "mongodb",
    entityType,
    legacyIdType: objectId ? "objectid" : "string",
    legacyIdValue: objectId ? value.toLowerCase() : value,
  });
}

async function loadIdentity(database: SelectDatabase, actorId: string) {
  if (!isUuidV7(actorId) || actorId !== actorId.toLowerCase()) return null;
  const [identity] = await database
    .select({ userId: user.id, globalAdmin: userAccess.admin })
    .from(user)
    .leftJoin(userAccess, eq(userAccess.userId, user.id))
    .where(eq(user.id, actorId));
  return identity
    ? { userId: identity.userId, globalAdmin: identity.globalAdmin === true }
    : null;
}

export interface TempleListItem {
  id: string;
  name: string;
  slug: string;
  membership: { id: string; grade: number; admin: boolean };
}

export interface TempleAdminListItem {
  id: string;
  name: string;
  slug: string;
}

export interface TempleAdminMember {
  membershipId: string;
  userId: string;
  displayName: string;
  grade: number;
  admin: boolean;
  motto: string | null;
  addedAt: Date;
  memberSince: Date | null;
}

export type Hemisphere = typeof templeSettings.$inferSelect.hemisphere;
export interface TempleAdminView extends TempleAdminListItem {
  hemisphere: Hemisphere;
  hasSettings: boolean;
  timeZone: string | null;
  joinPass: string | null;
  members: TempleAdminMember[];
}

/** What the join page may show for a slug and code (plan 098). */
export type TempleJoinPreview =
  | { status: "found"; temple: TempleAdminListItem; alreadyMember: boolean }
  | { status: "notFound" }
  /** This account has used up today's failed lookups; nothing was looked up. */
  | { status: "limited" };

export interface TempleMembershipAdminView {
  temple: TempleAdminListItem;
  membership: TempleAdminMember;
}

/** Own current-grant metadata only; callers must separately authorize any selected ritual context. */
export async function readSqlOwnTempleChoices(
  database: SelectDatabase,
  actorId: string | null,
  limit?: number,
): Promise<TempleListItem[]> {
  if (!actorId || !(await loadIdentity(database, actorId))) return [];
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw new TypeError("Invalid temple choice limit");
  const query = database
    .select({
      id: temples.id,
      name: temples.name,
      slug: temples.slug,
      membershipId: templeMemberships.id,
      grade: templeMemberships.grade,
      admin: templeMemberships.admin,
    })
    .from(templeMemberships)
    .innerJoin(temples, eq(temples.id, templeMemberships.templeId))
    .where(eq(templeMemberships.userId, actorId))
    .orderBy(asc(temples.name), asc(temples.id));
  const rows = await (limit === undefined ? query : query.limit(limit));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    membership: {
      id: row.membershipId,
      grade: row.grade,
      admin: row.admin,
    },
  }));
}

/** SQL projections for temple pages; privileged columns are selected only after access checks. */
export function createSqlTempleReader(
  database: TempleDatabase,
  options: { now?: () => Date } = {},
) {
  const now = options.now ?? (() => new Date());
  return {
    getMyTemples: (actorId: string | null) =>
      readSqlOwnTempleChoices(database, actorId),

    async getManageableTemples(actorId: string | null): Promise<{
      globalAdmin: boolean;
      temples: TempleAdminListItem[];
    }> {
      if (!actorId) return { globalAdmin: false, temples: [] };
      const identity = await loadIdentity(database, actorId);
      if (!identity) return { globalAdmin: false, temples: [] };
      const rows = identity.globalAdmin
        ? await database
            .select({ id: temples.id, name: temples.name, slug: temples.slug })
            .from(temples)
            .orderBy(asc(temples.name), asc(temples.id))
        : await database
            .select({ id: temples.id, name: temples.name, slug: temples.slug })
            .from(templeMemberships)
            .innerJoin(temples, eq(temples.id, templeMemberships.templeId))
            .where(
              and(
                eq(templeMemberships.userId, actorId),
                eq(templeMemberships.admin, true),
              ),
            )
            .orderBy(asc(temples.name), asc(temples.id));
      return { globalAdmin: identity.globalAdmin, temples: rows };
    },

    async getAdminTemple(
      actorId: string | null,
      routeId: string,
    ): Promise<TempleAdminView | null> {
      if (!actorId) return null;
      return database.transaction(async (tx) => {
        const templeId = await resolveTempleRouteId(tx, "temples", routeId);
        if (!templeId) return null;
        try {
          await lockActorAndAuthorize(tx, actorId, templeId);
        } catch (error) {
          if (error instanceof TempleFailure) return null;
          throw error;
        }
        const [temple] = await tx
          .select({
            id: temples.id,
            name: temples.name,
            slug: temples.slug,
            joinPass: templeInvites.joinPass,
            hemisphere: templeSettings.hemisphere,
            timeZone: templeSettings.timeZone,
          })
          .from(temples)
          .leftJoin(templeInvites, eq(templeInvites.templeId, temples.id))
          .leftJoin(templeSettings, eq(templeSettings.templeId, temples.id))
          .where(eq(temples.id, templeId));
        if (!temple) return null;
        const members = await tx
          .select({
            membershipId: templeMemberships.id,
            userId: user.id,
            accountName: user.name,
            profileName: userProfile.displayName,
            grade: templeMemberships.grade,
            admin: templeMemberships.admin,
            motto: templeMemberships.motto,
            addedAt: templeMemberships.addedAt,
            memberSince: templeMemberships.memberSince,
          })
          .from(templeMemberships)
          .innerJoin(user, eq(user.id, templeMemberships.userId))
          .leftJoin(userProfile, eq(userProfile.userId, user.id))
          .where(eq(templeMemberships.templeId, templeId))
          .orderBy(desc(templeMemberships.addedAt), asc(templeMemberships.id));
        return {
          ...temple,
          hasSettings: temple.hemisphere !== null,
          hemisphere: temple.hemisphere ?? "north",
          // A stored code in another format (only a rerun of the legacy
          // import could write one) can never match, so it is no code.
          joinPass: isJoinCode(temple.joinPass) ? temple.joinPass : null,
          members: members.map(
            ({ accountName, profileName, ...membership }) => ({
              ...membership,
              displayName: profileName?.trim() || accountName,
            }),
          ),
        };
      });
    },

    async getAdminMembership(
      actorId: string | null,
      templeRouteId: string,
      membershipRouteId: string,
    ): Promise<TempleMembershipAdminView | null> {
      if (!actorId) return null;
      return database.transaction(async (tx) => {
        const templeId = await resolveTempleRouteId(
          tx,
          "temples",
          templeRouteId,
        );
        const membershipId = await resolveTempleRouteId(
          tx,
          "templeMemberships",
          membershipRouteId,
        );
        if (!templeId || !membershipId) return null;
        try {
          await lockActorAndAuthorize(tx, actorId, templeId);
        } catch (error) {
          if (error instanceof TempleFailure) return null;
          throw error;
        }
        const [row] = await tx
          .select({
            templeId: temples.id,
            templeName: temples.name,
            templeSlug: temples.slug,
            membershipId: templeMemberships.id,
            userId: user.id,
            accountName: user.name,
            profileName: userProfile.displayName,
            grade: templeMemberships.grade,
            admin: templeMemberships.admin,
            motto: templeMemberships.motto,
            addedAt: templeMemberships.addedAt,
            memberSince: templeMemberships.memberSince,
          })
          .from(templeMemberships)
          .innerJoin(temples, eq(temples.id, templeMemberships.templeId))
          .innerJoin(user, eq(user.id, templeMemberships.userId))
          .leftJoin(userProfile, eq(userProfile.userId, user.id))
          .where(
            and(
              eq(templeMemberships.id, membershipId),
              eq(templeMemberships.templeId, templeId),
            ),
          );
        if (!row) return null;
        return {
          temple: {
            id: row.templeId,
            name: row.templeName,
            slug: row.templeSlug,
          },
          membership: {
            membershipId: row.membershipId,
            userId: row.userId,
            displayName: row.profileName?.trim() || row.accountName,
            grade: row.grade,
            admin: row.admin,
            motto: row.motto,
            addedAt: row.addedAt,
            memberSince: row.memberSince,
          },
        };
      });
    },

    /**
     * Looks up a slug and join code for the join page. Every lookup is
     * counted against the account's daily misses first and given back
     * when the code matched, so the page cannot be used to guess codes.
     */
    async getJoinPreview(
      actorId: string | null,
      slug: string,
      joinPass: string,
    ): Promise<TempleJoinPreview | null> {
      if (!actorId || !(await loadIdentity(database, actorId))) return null;
      const attemptedAt = now();
      if (!(await reserveJoinAttempt(database, actorId, attemptedAt)))
        return { status: "limited" };
      const code = normalizeJoinCode(joinPass);
      if (!code || !validSlug(slug)) return { status: "notFound" };
      const [temple] = await database
        .select({ id: temples.id, name: temples.name, slug: temples.slug })
        .from(temples)
        .innerJoin(templeInvites, eq(templeInvites.templeId, temples.id))
        .where(
          and(
            sql`lower(btrim(${temples.slug})) = lower(btrim(${slug}))`,
            eq(templeInvites.joinPass, code),
          ),
        );
      if (!temple) return { status: "notFound" };
      // As in `join`: a failed refund costs the account one attempt and
      // must not turn a matching code into an error page.
      await returnJoinAttempt(database, actorId, attemptedAt).catch(
        () => undefined,
      );
      const [membership] = await database
        .select({ id: templeMemberships.id })
        .from(templeMemberships)
        .where(
          and(
            eq(templeMemberships.templeId, temple.id),
            eq(templeMemberships.userId, actorId),
          ),
        );
      return { status: "found", temple, alreadyMember: Boolean(membership) };
    },
  };
}

type FailureCode =
  | "INVALID_REQUEST"
  | "NOT_AUTHENTICATED"
  | "ACCOUNT_CHANGED"
  | "NOT_AUTHORIZED"
  | "NOT_FOUND"
  | "INVALID_INVITE"
  | "TOO_MANY_ATTEMPTS"
  | "LAST_ADMIN"
  | "UNAVAILABLE";
const failureMessages: Record<FailureCode, string> = {
  INVALID_REQUEST: "Check the submitted values and try again.",
  NOT_AUTHENTICATED: "Sign in and try again.",
  ACCOUNT_CHANGED: "Your signed-in account changed. Switch back and try again.",
  NOT_AUTHORIZED: "You do not have permission to manage this temple.",
  NOT_FOUND: "The temple or membership was not found.",
  INVALID_INVITE: "No temple matches that slug and join code.",
  TOO_MANY_ATTEMPTS:
    "Too many incorrect join codes from your account today. Try again tomorrow.",
  LAST_ADMIN:
    "A temple needs an administrator. Make another member an administrator first.",
  UNAVAILABLE: "The temple service is temporarily unavailable. Try again.",
};
export type TempleWriteResult =
  | {
      ok: true;
      templeId: string;
      membershipId?: string;
      alreadyMember?: boolean;
      /** The membership removed was the caller's own. */
      removedSelf?: boolean;
    }
  | { ok: false; code: FailureCode; message: string };

class TempleFailure extends Error {
  constructor(readonly code: FailureCode) {
    super(code);
  }
}

/** Classify only this policy's own authentication/authorization failures across SQL services. */
export function templeAuthorizationFailureCode(
  error: unknown,
): "NOT_AUTHENTICATED" | "NOT_AUTHORIZED" | null {
  return error instanceof TempleFailure &&
    (error.code === "NOT_AUTHENTICATED" || error.code === "NOT_AUTHORIZED")
    ? error.code
    : null;
}
function reject(code: FailureCode): never {
  throw new TempleFailure(code);
}
function ownKeys(row: Record<string, unknown>, expected: readonly string[]) {
  return (
    Object.keys(row).length === expected.length &&
    expected.every((key) => Object.hasOwn(row, key))
  );
}
function canonical(value: unknown): value is string {
  return (
    typeof value === "string" &&
    isUuidV7(value) &&
    value === value.toLowerCase()
  );
}
function validText(value: unknown, max: number, allowEmpty = false) {
  return (
    typeof value === "string" &&
    value.length <= max &&
    (allowEmpty || value.length > 0) &&
    !value.includes("\0") &&
    value.isWellFormed()
  );
}
function validSlug(slug: unknown): slug is string {
  return validText(slug, 200) && !(slug as string).includes("/");
}
function writeFailure(error: unknown): TempleWriteResult {
  const code = error instanceof TempleFailure ? error.code : "UNAVAILABLE";
  return { ok: false, code, message: failureMessages[code] };
}

async function verifiedActor(
  getVerifiedActorId: () => Promise<string | null>,
  expectedActorId: unknown,
) {
  if (!canonical(expectedActorId)) reject("INVALID_REQUEST");
  const current = await getVerifiedActorId();
  if (!canonical(current)) reject("NOT_AUTHENTICATED");
  if (current !== expectedActorId) reject("ACCOUNT_CHANGED");
  return current;
}

/** Locks the caller's identity and grants, then requires a temple or global admin. */
export async function lockActorAndAuthorize(
  tx: Transaction,
  actorId: string,
  templeId: string,
) {
  const [identity] = await tx
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, actorId))
    .for("key share");
  if (!identity) reject("NOT_AUTHENTICATED");
  const [access] = await tx
    .select({ admin: userAccess.admin })
    .from(userAccess)
    .where(eq(userAccess.userId, actorId))
    .for("share");
  if (access?.admin === true) return;
  const [membership] = await tx
    .select({ admin: templeMemberships.admin })
    .from(templeMemberships)
    .where(
      and(
        eq(templeMemberships.userId, actorId),
        eq(templeMemberships.templeId, templeId),
      ),
    )
    .for("share");
  if (membership?.admin !== true) reject("NOT_AUTHORIZED");
}

/**
 * Deletes one membership while keeping the temple's last administrator. The
 * caller holds the temple row lock, so concurrent removals and demotions
 * serialise. A removed member's ritual access ends with the row: reads and
 * writes load memberships fresh.
 */
async function deleteMembership(
  tx: Transaction,
  templeId: string,
  membershipId: string,
): Promise<{ userId: string }> {
  const [target] = await tx
    .select({
      id: templeMemberships.id,
      userId: templeMemberships.userId,
      admin: templeMemberships.admin,
    })
    .from(templeMemberships)
    .where(
      and(
        eq(templeMemberships.id, membershipId),
        eq(templeMemberships.templeId, templeId),
      ),
    )
    .for("update");
  if (!target) reject("NOT_FOUND");
  if (target.admin) {
    const admins = await tx
      .select({ id: templeMemberships.id })
      .from(templeMemberships)
      .where(
        and(
          eq(templeMemberships.templeId, templeId),
          eq(templeMemberships.admin, true),
        ),
      )
      .orderBy(asc(templeMemberships.id))
      .for("update");
    if (admins.length <= 1) reject("LAST_ADMIN");
  }
  await tx
    .delete(templeMemberships)
    .where(
      and(
        eq(templeMemberships.id, membershipId),
        eq(templeMemberships.templeId, templeId),
      ),
    );
  return { userId: target.userId };
}

/** Transactional temple joins and administrator edits with fresh SQL authorization. */
export function createSqlTempleWriter(
  database: TempleDatabase,
  getVerifiedActorId: () => Promise<string | null>,
  options: {
    now?: () => Date;
    generateId?: () => string;
    /** Tests and the screenshot fixture pass a fixed code. */
    generateJoinCode?: () => string;
  } = {},
) {
  const now = options.now ?? (() => new Date());
  const generateId = options.generateId ?? createUuidV7;
  const makeJoinCode = options.generateJoinCode ?? generateJoinCode;

  /** The checks every temple setting change shares: a fresh actor, the temple's row lock, admin rights. */
  async function changeSetting(
    input: unknown,
    change: (tx: Transaction, templeId: string) => Promise<void>,
  ): Promise<TempleWriteResult> {
    try {
      if (!input || typeof input !== "object" || Array.isArray(input))
        reject("INVALID_REQUEST");
      const request = input as Record<string, unknown>;
      if (
        !ownKeys(request, ["version", "expectedActorId", "templeId"]) ||
        request.version !== 1 ||
        !validText(request.templeId, 200)
      )
        reject("INVALID_REQUEST");
      const actorId = await verifiedActor(
        getVerifiedActorId,
        request.expectedActorId,
      );
      return await database.transaction(async (tx) => {
        const templeId = await resolveTempleRouteId(
          tx,
          "temples",
          request.templeId as string,
        );
        if (!templeId) reject("NOT_FOUND");
        const [temple] = await tx
          .select({ id: temples.id })
          .from(temples)
          .where(eq(temples.id, templeId))
          .for("no key update");
        if (!temple) reject("NOT_FOUND");
        await lockActorAndAuthorize(tx, actorId, templeId);
        await change(tx, templeId);
        return { ok: true as const, templeId };
      });
    } catch (error) {
      return writeFailure(error);
    }
  }

  return {
    async join(input: unknown): Promise<TempleWriteResult> {
      try {
        if (!input || typeof input !== "object" || Array.isArray(input))
          reject("INVALID_REQUEST");
        const request = input as Record<string, unknown>;
        if (
          !ownKeys(request, [
            "version",
            "expectedActorId",
            "slug",
            "joinPass",
          ]) ||
          request.version !== 1 ||
          !validSlug(request.slug) ||
          !validText(request.joinPass, 200)
        )
          reject("INVALID_REQUEST");
        const slug = request.slug;
        const actorId = await verifiedActor(
          getVerifiedActorId,
          request.expectedActorId,
        );
        // Counted before the lookup and given back if the code matched,
        // as on the join page (plan 098).
        const attemptedAt = now();
        if (!(await reserveJoinAttempt(database, actorId, attemptedAt)))
          reject("TOO_MANY_ATTEMPTS");
        const code = normalizeJoinCode(request.joinPass);
        if (!code) reject("INVALID_INVITE");
        let matched = false;
        try {
          return await database.transaction(async (tx) => {
            const [candidate] = await tx
              .select({ id: temples.id })
              .from(temples)
              .innerJoin(templeInvites, eq(templeInvites.templeId, temples.id))
              .where(
                and(
                  sql`lower(btrim(${slug})) = lower(btrim(${temples.slug}))`,
                  eq(templeInvites.joinPass, code),
                ),
              );
            if (!candidate) reject("INVALID_INVITE");
            matched = true;
            const [temple] = await tx
              .select({ id: temples.id })
              .from(temples)
              .where(eq(temples.id, candidate.id))
              .for("no key update");
            if (!temple) reject("INVALID_INVITE");
            const [invite] = await tx
              .select({ templeId: templeInvites.templeId })
              .from(templeInvites)
              .where(
                and(
                  eq(templeInvites.templeId, temple.id),
                  eq(templeInvites.joinPass, code),
                ),
              );
            if (!invite) reject("INVALID_INVITE");
            const [identity] = await tx
              .select({ id: user.id })
              .from(user)
              .where(eq(user.id, actorId))
              .for("key share");
            if (!identity) reject("NOT_AUTHENTICATED");
            const [existing] = await tx
              .select({ id: templeMemberships.id })
              .from(templeMemberships)
              .where(
                and(
                  eq(templeMemberships.templeId, temple.id),
                  eq(templeMemberships.userId, actorId),
                ),
              );
            if (existing)
              return {
                ok: true as const,
                templeId: temple.id,
                membershipId: existing.id,
                alreadyMember: true,
              };
            const membershipId = generateId();
            const createdAt = now();
            if (
              !canonical(membershipId) ||
              !(createdAt instanceof Date) ||
              !Number.isFinite(createdAt.getTime())
            )
              reject("UNAVAILABLE");
            const [inserted] = await tx
              .insert(templeMemberships)
              .values({
                id: membershipId,
                templeId: temple.id,
                userId: actorId,
                grade: 0,
                admin: false,
                addedAt: createdAt,
                createdAt,
                updatedAt: createdAt,
              })
              .onConflictDoNothing({
                target: [templeMemberships.userId, templeMemberships.templeId],
              })
              .returning({ id: templeMemberships.id });
            if (inserted)
              return {
                ok: true as const,
                templeId: temple.id,
                membershipId: inserted.id,
                alreadyMember: false,
              };
            const [concurrent] = await tx
              .select({ id: templeMemberships.id })
              .from(templeMemberships)
              .where(
                and(
                  eq(templeMemberships.templeId, temple.id),
                  eq(templeMemberships.userId, actorId),
                ),
              );
            if (!concurrent) reject("UNAVAILABLE");
            return {
              ok: true as const,
              templeId: temple.id,
              membershipId: concurrent.id,
              alreadyMember: true,
            };
          });
        } finally {
          // Outside the transaction, so a later rollback cannot keep a
          // matched code counted as a miss. A failed refund costs the
          // account one attempt and must not turn a join into an error.
          if (matched)
            await returnJoinAttempt(database, actorId, attemptedAt).catch(
              () => undefined,
            );
        }
      } catch (error) {
        return writeFailure(error);
      }
    },

    /**
     * Makes a new join code for a temple, replacing any it had; the old
     * link and QR code stop working at once (plan 098). Admins never
     * choose the code.
     */
    async regenerateInvite(input: unknown): Promise<TempleWriteResult> {
      return changeSetting(input, async (tx, templeId) => {
        const joinPass = makeJoinCode();
        if (!isJoinCode(joinPass)) reject("UNAVAILABLE");
        await tx
          .insert(templeInvites)
          .values({ templeId, joinPass })
          .onConflictDoUpdate({
            target: templeInvites.templeId,
            set: { joinPass },
          });
      });
    },

    /** Turns invitations off: the temple has no join code until a new one is made. */
    async disableInvite(input: unknown): Promise<TempleWriteResult> {
      return changeSetting(input, async (tx, templeId) => {
        await tx
          .delete(templeInvites)
          .where(eq(templeInvites.templeId, templeId));
      });
    },

    async setScheduleDefaults(
      input: unknown,
      hemisphere: unknown,
      timeZone: unknown,
    ): Promise<TempleWriteResult> {
      return changeSetting(input, async (tx, templeId) => {
        if (
          (hemisphere !== "north" && hemisphere !== "south") ||
          (timeZone !== null &&
            (!isOfficerTimeZone(timeZone) || timeZone.trim() !== timeZone))
        )
          reject("INVALID_REQUEST");
        await tx
          .insert(templeSettings)
          .values({ templeId, hemisphere, timeZone })
          .onConflictDoUpdate({
            target: templeSettings.templeId,
            set: { hemisphere, timeZone },
          });
      });
    },

    async updateMembership(input: unknown): Promise<TempleWriteResult> {
      try {
        if (!input || typeof input !== "object" || Array.isArray(input))
          reject("INVALID_REQUEST");
        const request = input as Record<string, unknown>;
        if (
          !ownKeys(request, [
            "version",
            "expectedActorId",
            "templeId",
            "membershipId",
            "grade",
            "admin",
            "motto",
            "memberSince",
          ]) ||
          request.version !== 1 ||
          !validText(request.templeId, 200) ||
          !validText(request.membershipId, 200) ||
          typeof request.grade !== "number" ||
          !Number.isInteger(request.grade) ||
          request.grade < 0 ||
          request.grade > 6 ||
          typeof request.admin !== "boolean" ||
          !validText(request.motto, 10_000, true) ||
          !(
            request.memberSince === null ||
            (typeof request.memberSince === "string" &&
              /^\d{4}-\d{2}-\d{2}$/.test(request.memberSince))
          )
        )
          reject("INVALID_REQUEST");
        let memberSince: Date | null = null;
        if (typeof request.memberSince === "string") {
          memberSince = new Date(`${request.memberSince}T00:00:00.000Z`);
          if (
            !Number.isFinite(memberSince.getTime()) ||
            memberSince.toISOString().slice(0, 10) !== request.memberSince
          )
            reject("INVALID_REQUEST");
        }
        const actorId = await verifiedActor(
          getVerifiedActorId,
          request.expectedActorId,
        );
        return await database.transaction(async (tx) => {
          const templeId = await resolveTempleRouteId(
            tx,
            "temples",
            request.templeId as string,
          );
          const membershipId = await resolveTempleRouteId(
            tx,
            "templeMemberships",
            request.membershipId as string,
          );
          if (!templeId || !membershipId) reject("NOT_FOUND");
          const [temple] = await tx
            .select({ id: temples.id })
            .from(temples)
            .where(eq(temples.id, templeId))
            .for("no key update");
          if (!temple) reject("NOT_FOUND");
          await lockActorAndAuthorize(tx, actorId, templeId);
          const [target] = await tx
            .select({
              id: templeMemberships.id,
              admin: templeMemberships.admin,
            })
            .from(templeMemberships)
            .where(
              and(
                eq(templeMemberships.id, membershipId),
                eq(templeMemberships.templeId, templeId),
              ),
            )
            .for("update");
          if (!target) reject("NOT_FOUND");
          if (target.admin && request.admin === false) {
            const admins = await tx
              .select({ id: templeMemberships.id })
              .from(templeMemberships)
              .where(
                and(
                  eq(templeMemberships.templeId, templeId),
                  eq(templeMemberships.admin, true),
                ),
              )
              .orderBy(asc(templeMemberships.id))
              .for("update");
            if (admins.length <= 1) reject("LAST_ADMIN");
          }
          const updatedAt = now();
          if (
            !(updatedAt instanceof Date) ||
            !Number.isFinite(updatedAt.getTime())
          )
            reject("UNAVAILABLE");
          await tx
            .update(templeMemberships)
            .set({
              grade: request.grade as number,
              admin: request.admin as boolean,
              motto: request.motto === "" ? null : (request.motto as string),
              memberSince,
              updatedAt,
            })
            .where(
              and(
                eq(templeMemberships.id, membershipId),
                eq(templeMemberships.templeId, templeId),
              ),
            );
          return {
            ok: true as const,
            templeId,
            membershipId,
          };
        });
      } catch (error) {
        return writeFailure(error);
      }
    },
    /** An administrator (or global admin) removes a member; they may rejoin with a join code. */
    async removeMember(input: unknown): Promise<TempleWriteResult> {
      try {
        if (!input || typeof input !== "object" || Array.isArray(input))
          reject("INVALID_REQUEST");
        const request = input as Record<string, unknown>;
        if (
          !ownKeys(request, [
            "version",
            "expectedActorId",
            "templeId",
            "membershipId",
          ]) ||
          request.version !== 1 ||
          !validText(request.templeId, 200) ||
          !validText(request.membershipId, 200)
        )
          reject("INVALID_REQUEST");
        const actorId = await verifiedActor(
          getVerifiedActorId,
          request.expectedActorId,
        );
        return await database.transaction(
          async (tx) => {
            const templeId = await resolveTempleRouteId(
              tx,
              "temples",
              request.templeId as string,
            );
            const membershipId = await resolveTempleRouteId(
              tx,
              "templeMemberships",
              request.membershipId as string,
            );
            if (!templeId || !membershipId) reject("NOT_FOUND");
            const [temple] = await tx
              .select({ id: temples.id })
              .from(temples)
              .where(eq(temples.id, templeId))
              .for("no key update");
            if (!temple) reject("NOT_FOUND");
            await lockActorAndAuthorize(tx, actorId, templeId);
            const removed = await deleteMembership(tx, templeId, membershipId);
            return {
              ok: true as const,
              templeId,
              removedSelf: removed.userId === actorId,
            };
          },
          { isolationLevel: "read committed" },
        );
      } catch (error) {
        return writeFailure(error);
      }
    },

    /** A member leaves a temple of their own accord; only a join code lets them back. */
    async leave(input: unknown): Promise<TempleWriteResult> {
      try {
        if (!input || typeof input !== "object" || Array.isArray(input))
          reject("INVALID_REQUEST");
        const request = input as Record<string, unknown>;
        if (
          !ownKeys(request, ["version", "expectedActorId", "templeId"]) ||
          request.version !== 1 ||
          !validText(request.templeId, 200)
        )
          reject("INVALID_REQUEST");
        const actorId = await verifiedActor(
          getVerifiedActorId,
          request.expectedActorId,
        );
        return await database.transaction(
          async (tx) => {
            const templeId = await resolveTempleRouteId(
              tx,
              "temples",
              request.templeId as string,
            );
            if (!templeId) reject("NOT_FOUND");
            const [temple] = await tx
              .select({ id: temples.id })
              .from(temples)
              .where(eq(temples.id, templeId))
              .for("no key update");
            if (!temple) reject("NOT_FOUND");
            const [identity] = await tx
              .select({ id: user.id })
              .from(user)
              .where(eq(user.id, actorId))
              .for("key share");
            if (!identity) reject("NOT_AUTHENTICATED");
            const [own] = await tx
              .select({ id: templeMemberships.id })
              .from(templeMemberships)
              .where(
                and(
                  eq(templeMemberships.templeId, templeId),
                  eq(templeMemberships.userId, actorId),
                ),
              );
            if (!own) reject("NOT_FOUND");
            await deleteMembership(tx, templeId, own.id);
            return { ok: true as const, templeId, removedSelf: true };
          },
          { isolationLevel: "read committed" },
        );
      } catch (error) {
        return writeFailure(error);
      }
    },
  };
}

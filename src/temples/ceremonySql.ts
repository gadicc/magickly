import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import {
  templeMembershipPeriods,
  templeMemberships,
  temples,
} from "../db/schema/memberships";
import {
  templeCeremonies,
  templeCeremonyConsents,
  templeCeremonyEnteredLineage,
  templeCeremonyLineage,
  templeCeremonyPayloads,
  templeCeremonyRevisions,
} from "../db/schema/templeCeremonies";
import {
  templeOfficerHistories,
  templeSettings,
} from "../db/schema/templeOfficers";
import { templeParticipantSettings } from "../db/schema/templeParticipantSettings";
import type { RitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { RITUAL_V2_LIMITS } from "../doc/semanticV2";
import { createUuidV7 } from "../lib/ids";
import {
  type CeremonyContextResponse,
  ceremonyContextResponseScope,
  parseCeremonyContextRequest,
} from "../offline/ceremonyContextContract";
import {
  CEREMONY_DISCOVERY_PAGE_SIZE,
  parseCeremonyDiscoveryEntry,
  parseCeremonyDiscoveryRequest,
} from "../offline/ceremonyDiscoveryContract";
import {
  parseCeremonyTempleRequest,
  readCeremonyTempleResponse,
} from "../offline/ceremonyTempleContract";
import { OFFLINE_AUTHORIZATION_WINDOW_MS } from "../offline/lease";
import {
  TEMPLE_CONTEXT_PICKER_MAX_BYTES,
  TEMPLE_CONTEXT_PICKER_MAX_ENTRIES,
} from "../offline/templeContextContract";
import {
  CEREMONY_MAX_REVISION,
  type CeremonyDraftBinding,
  parseCeremonyDraftBindings,
  parseClearCeremonyLabel,
  parseCreateCeremony,
  parseListCeremonies,
  parseOpenCeremonyDraft,
  parseOpenCeremonyHead,
  parsePrepareCeremonyCreate,
  parsePublishCeremony,
  parseReadCeremony,
  parseRedactEnteredParticipant,
  parseSaveCeremonyDraft,
  parseWithdrawCeremony,
} from "./ceremonyCommands";
import {
  type CeremonyEnteredForms,
  canAdvanceCeremonyHead,
  equalCeremonyEnteredForms,
  parseCeremonyEnteredForms,
} from "./ceremonyEnteredForms";
import { readScheduledCeremonyOfficeCopies } from "./ceremonyOfficeCopiesSql";
import {
  type CeremonyPin,
  createCeremonyPayload,
  createCeremonyTombstone,
  serializeCeremonyPayload,
  serializeCeremonyTombstone,
} from "./ceremonyPayload";
import { readCeremonyEnteredDraftPreviews } from "./ceremonyPrivacy";
import {
  ceremonyCreateRequestHash,
  ceremonyPublishRequestHash,
} from "./ceremonyRequestIdentity";
import { resolveCeremonyRoles } from "./ceremonyResolution";
import type { OfficerSqlDatabase } from "./officerRead";
import { officerDatabaseClock } from "./officerSqlRows";
import {
  isParticipantSettingsId,
  parseStoredParticipantSettings,
} from "./participantSettings";
import { isBindableRitualMappingRole } from "./ritualOfficeMapping";
import {
  loadAuthorizedTempleRitualContent,
  loadAuthorizedTempleRitualPolicy,
  loadSelectedTemplePrincipal,
  TempleRitualScopeFailure,
} from "./templeRitualScopeSql";

type Transaction = Parameters<
  Parameters<OfficerSqlDatabase["transaction"]>[0]
>[0];
type Head = Omit<typeof templeCeremonies.$inferSelect, "enteredForms">;
// Explicit projection: adding a future private column must never widen metadata.
const headFields = {
  id: templeCeremonies.id,
  templeId: templeCeremonies.templeId,
  ritualId: templeCeremonies.ritualId,
  createRequestHash: templeCeremonies.createRequestHash,
  headVersion: templeCeremonies.headVersion,
  latestRevision: templeCeremonies.latestRevision,
  label: templeCeremonies.label,
  draftContentSha256: templeCeremonies.draftContentSha256,
  performanceInstantMs: templeCeremonies.performanceInstantMs,
  timeZone: templeCeremonies.timeZone,
  bindings: templeCeremonies.bindings,
};
// Compute previews inside SQL: neither raw pointers nor a private form value crosses this read boundary.
const privacyBindings = sql`case when jsonb_typeof(${templeCeremonies.bindings})='array' then ${templeCeremonies.bindings} else '[]'::jsonb end`;
const privacyRole = sql`jsonb_typeof(b.item->'role')='string' and (b.item->>'role') ~ '^[A-Za-z][A-Za-z0-9]*$'`;
const privacyCandidates = sql<unknown>`coalesce((select jsonb_agg(jsonb_build_object(
  'entryId',case when jsonb_typeof(b.item->'entryId')='string' and char_length(b.item->>'entryId')=36 then b.item->>'entryId' else null end,
  'rolePreview',case when ${privacyRole} then left(b.item->>'role',128) else null end,
  'roleTruncated',case when ${privacyRole} then octet_length(b.item->>'role')>128 else false end
  ) order by b.ordinal) from jsonb_array_elements(${privacyBindings}) with ordinality as b(item,ordinal)
  where b.ordinal<=64 and b.item->>'kind'='entered'),'[]'::jsonb)`;
const privacyUnmanaged = sql<boolean>`jsonb_typeof(${templeCeremonies.bindings}) is distinct from 'array'
  or jsonb_array_length(${privacyBindings})>64
  or exists(select 1 from jsonb_array_elements(${privacyBindings}) as b(item)
    where coalesce(b.item->>'kind','') not in ('fallback','member','office','entered'))`;
type Revision = typeof templeCeremonyRevisions.$inferSelect;
/** Editing metadata only: internal artifact identity and applicability hashes stay server-side. */
export type CeremonyEditingContext =
  | {
      readonly kind: "ready";
      readonly contentSha256: string;
      readonly roles: readonly {
        readonly role: string;
        readonly title: boolean;
        readonly grammar: boolean;
        readonly officeBindable: boolean;
      }[];
    }
  | {
      readonly kind: "unavailable";
      readonly code: "UNSUPPORTED_CONTENT" | "INVALID_CONTENT";
    };
export type CeremonyFailure =
  | "INVALID_REQUEST"
  | "NOT_AUTHENTICATED"
  | "ACCOUNT_CHANGED"
  | "NOT_FOUND"
  | "CONTENT_CHANGED"
  | "UNSUPPORTED_CONTENT"
  | "INVALID_CONTENT"
  | "STALE_BINDING"
  | "REVISION_CHANGED"
  | "REVISION_EXHAUSTED"
  | "OPERATION_CONFLICT"
  | "UNAVAILABLE";
export type CeremonyResult<T> =
  | ({ readonly ok: true } & T)
  | { readonly ok: false; readonly code: CeremonyFailure };
class CeremonyFailureError extends Error {
  constructor(readonly code: CeremonyFailure) {
    super(code);
  }
}
function fail(code: CeremonyFailure): never {
  throw new CeremonyFailureError(code);
}
const sha = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
function failure(error: unknown): { ok: false; code: CeremonyFailure } {
  if (error instanceof CeremonyFailureError)
    return { ok: false, code: error.code };
  if (error instanceof TempleRitualScopeFailure) {
    const codes: readonly string[] = [
      "NOT_AUTHENTICATED",
      "ACCOUNT_CHANGED",
      "NOT_FOUND",
      "CONTENT_CHANGED",
      "UNSUPPORTED_CONTENT",
      "INVALID_CONTENT",
    ];
    if (codes.includes(error.code))
      return { ok: false, code: error.code as CeremonyFailure };
  }
  const seen = new Set<unknown>();
  let current = error;
  for (
    let i = 0;
    i < 5 && current && typeof current === "object" && !seen.has(current);
    i++
  ) {
    seen.add(current);
    const row = current as Record<string, unknown>;
    if (row.code === "23505") {
      const constraint = row.constraint ?? row.constraint_name;
      if (
        constraint === "temple_ceremony_revisions_operation" ||
        constraint === "temple_ceremonies_pkey"
      )
        return { ok: false, code: "OPERATION_CONFLICT" };
    }
    current = row.cause;
  }
  return { ok: false, code: "UNAVAILABLE" };
}
async function head(
  tx: Transaction,
  ceremonyId: string,
  mode: "plain" | "write" | "snapshot" = "plain",
): Promise<Head> {
  const query = tx
    .select(headFields)
    .from(templeCeremonies)
    .where(eq(templeCeremonies.id, ceremonyId));
  const [row] =
    mode === "write"
      ? await query.for("no key update")
      : mode === "snapshot"
        ? await query.for("share")
        : await query;
  if (!row) fail("NOT_FOUND");
  return row;
}
/** Caller already holds fresh admin/ritual authority and a stable head lock. */
async function loadEnteredForms(
  tx: Transaction,
  h: Head,
): Promise<CeremonyEnteredForms> {
  const bindings = parseCeremonyDraftBindings(h.bindings);
  if (!bindings) fail("INVALID_CONTENT");
  const ids = new Set(
    bindings.flatMap((binding) =>
      binding.kind === "entered" ? [binding.entryId] : [],
    ),
  );
  const [row] = await tx
    .select({ forms: templeCeremonies.enteredForms })
    .from(templeCeremonies)
    .where(eq(templeCeremonies.id, h.id));
  if (!row) fail("NOT_FOUND");
  const forms = parseCeremonyEnteredForms(row.forms, ids);
  if (!forms) fail("INVALID_CONTENT");
  return forms;
}
async function authority(
  tx: Transaction,
  ceremonyId: string,
  actor: string,
  mode: "read" | "manage" | "write" | "privacy",
) {
  const [scope] = await tx
    .select({
      templeId: templeCeremonies.templeId,
      ritualId: templeCeremonies.ritualId,
    })
    .from(templeCeremonies)
    .where(eq(templeCeremonies.id, ceremonyId));
  if (!scope) fail("NOT_FOUND");
  const principal = await loadSelectedTemplePrincipal(
    tx,
    scope.templeId,
    actor,
    mode === "read"
      ? "context-read"
      : mode === "write"
        ? "mapping-write"
        : "mapping-read",
  );
  const parent =
    mode === "privacy"
      ? null
      : await loadAuthorizedTempleRitualPolicy(tx, scope, principal);
  return { ...scope, parent };
}
function pin(h: Head, r: Revision): CeremonyPin {
  return Object.freeze({
    templeId: h.templeId,
    ceremonyId: h.id,
    revision: r.revision,
    ritualId: h.ritualId,
    contentSha256: r.contentSha256,
    locale: "en",
  });
}
function matchPin(h: Head, r: Revision, expected: CeremonyPin) {
  const actual = pin(h, r);
  if (
    Object.keys(actual).some(
      (k) =>
        actual[k as keyof CeremonyPin] !== expected[k as keyof CeremonyPin],
    )
  )
    fail("NOT_FOUND");
}
async function revision(
  tx: Transaction,
  ceremonyId: string,
  n: number,
): Promise<Revision> {
  const [row] = await tx
    .select()
    .from(templeCeremonyRevisions)
    .where(
      and(
        eq(templeCeremonyRevisions.ceremonyId, ceremonyId),
        eq(templeCeremonyRevisions.revision, n),
      ),
    );
  if (!row) fail("NOT_FOUND");
  return row;
}
async function withdrawn(tx: Transaction, r: Revision) {
  const [row] = await tx
    .select({ withdrawn: isNull(templeCeremonyPayloads.source) })
    .from(templeCeremonyPayloads)
    .where(
      and(
        eq(templeCeremonyPayloads.ceremonyId, r.ceremonyId),
        eq(templeCeremonyPayloads.revision, r.revision),
      ),
    );
  if (!row) fail("INVALID_CONTENT");
  return row.withdrawn;
}
function draftSnapshot(h: Head) {
  const bindings = parseCeremonyDraftBindings(h.bindings);
  if (!bindings) fail("INVALID_CONTENT");
  return Object.freeze({
    ceremonyId: h.id,
    templeId: h.templeId,
    ritualId: h.ritualId,
    headVersion: h.headVersion,
    latestRevision: h.latestRevision,
    label: h.label,
    draft: Object.freeze({
      contentSha256: h.draftContentSha256,
      performanceInstantMs: h.performanceInstantMs,
      timeZone: h.timeZone,
      bindings,
    }),
  });
}
/** Shared metadata-only revision page; both management views retain identical SQL and bounds. */
function ceremonyRevisionPage(
  tx: Transaction,
  ceremonyId: string,
  afterRevision: number,
) {
  return tx
    .select({
      revision: templeCeremonyRevisions.revision,
      contentSha256: templeCeremonyRevisions.contentSha256,
      payloadSha256: templeCeremonyRevisions.payloadSha256,
      performanceInstantMs: templeCeremonyRevisions.performanceInstantMs,
      timeZone: templeCeremonyRevisions.timeZone,
      withdrawn: isNull(templeCeremonyPayloads.source),
      // Display previews are bounded, not role identifiers used by mutation.
      enteredCopies: sql<
        readonly {
          entryId: string;
          rolePreview: string;
          roleTruncated: boolean;
        }[]
      >`coalesce((
              select jsonb_agg(jsonb_build_object('entryId',e.entry_id,'rolePreview',left(e.role,128),
                'roleTruncated',octet_length(e.role)>128) order by e.role collate "C")
              from public.temple_ceremony_entered_lineage as e
              where e.ceremony_id=${templeCeremonyRevisions.ceremonyId} and e.revision=${templeCeremonyRevisions.revision}
            ),'[]'::jsonb)`,
    })
    .from(templeCeremonyRevisions)
    .innerJoin(
      templeCeremonyPayloads,
      and(
        eq(
          templeCeremonyPayloads.ceremonyId,
          templeCeremonyRevisions.ceremonyId,
        ),
        eq(templeCeremonyPayloads.revision, templeCeremonyRevisions.revision),
      ),
    )
    .where(
      and(
        eq(templeCeremonyRevisions.ceremonyId, ceremonyId),
        gt(templeCeremonyRevisions.revision, afterRevision),
      ),
    )
    .orderBy(asc(templeCeremonyRevisions.revision))
    .limit(100);
}

/** Validate the current artifact before taking a head lock; never disguise SQL or policy faults as editable fallback. */
async function editingContext(
  tx: Transaction,
  parent: Parameters<typeof loadAuthorizedTempleRitualContent>[1],
): Promise<CeremonyEditingContext> {
  let content: Awaited<ReturnType<typeof loadAuthorizedTempleRitualContent>>;
  try {
    content = await loadAuthorizedTempleRitualContent(tx, parent, {
      current: true,
    });
  } catch (error) {
    if (
      error instanceof TempleRitualScopeFailure &&
      (error.code === "UNSUPPORTED_CONTENT" || error.code === "INVALID_CONTENT")
    )
      return Object.freeze({ kind: "unavailable", code: error.code });
    throw error;
  }
  if (content.schema.roles.length > RITUAL_V2_LIMITS.participants)
    return Object.freeze({ kind: "unavailable", code: "UNSUPPORTED_CONTENT" });
  return Object.freeze({
    kind: "ready",
    contentSha256: content.contentSha256,
    roles: Object.freeze(
      content.schema.roles.map((need) =>
        Object.freeze({
          role: need.role,
          title: need.title,
          grammar: need.grammar,
          officeBindable: isBindableRitualMappingRole(need.role),
        }),
      ),
    ),
  });
}
function matchRoles(
  bindings: readonly CeremonyDraftBinding[],
  schema: RitualParticipantBindingSchema,
) {
  if (
    bindings.length !== schema.roles.length ||
    bindings.some((row, i) => row.role !== schema.roles[i].role)
  )
    fail("STALE_BINDING");
}
async function memberPointer(
  tx: Transaction,
  templeId: string,
  membershipId: string,
) {
  const [row] = await tx
    .select({ id: templeMemberships.id })
    .from(templeMemberships)
    .innerJoin(
      templeMembershipPeriods,
      and(
        eq(templeMembershipPeriods.membershipId, templeMemberships.id),
        eq(templeMembershipPeriods.userId, templeMemberships.userId),
        eq(templeMembershipPeriods.templeId, templeMemberships.templeId),
      ),
    )
    .where(
      and(
        eq(templeMemberships.id, membershipId),
        eq(templeMemberships.templeId, templeId),
        isNull(templeMembershipPeriods.leftAt),
      ),
    );
  if (!row) fail("STALE_BINDING");
}
async function resolve(
  tx: Transaction,
  h: Head,
  schema: RitualParticipantBindingSchema,
  counterRevision: number,
  enteredForms: CeremonyEnteredForms,
) {
  const bindings = parseCeremonyDraftBindings(h.bindings);
  if (!bindings) fail("INVALID_CONTENT");
  matchRoles(bindings, schema);
  const offices = new Set(
    bindings.flatMap((choice) =>
      choice.kind === "office" ? [choice.office] : [],
    ),
  );
  if (
    offices.size &&
    (!Number.isSafeInteger(counterRevision) || counterRevision < 0)
  )
    fail("INVALID_CONTENT");
  const officeCopies = offices.size
    ? await readScheduledCeremonyOfficeCopies(
        tx,
        h.templeId,
        h.performanceInstantMs,
        offices,
      )
    : null;
  if (offices.size && officeCopies === null) fail("INVALID_CONTENT");
  const sources: unknown[] = [];
  for (const choice of bindings) {
    if (choice.kind === "fallback") {
      sources.push({
        role: choice.role,
        entered: { kind: "fallback" },
        member: null,
      });
      continue;
    }
    if (choice.kind === "office") {
      if (!officeCopies?.has(choice.office)) fail("INVALID_CONTENT");
      sources.push({
        role: choice.role,
        entered: null,
        member: officeCopies.get(choice.office) ?? null,
      });
      continue;
    }
    if (choice.kind === "entered") {
      const form = enteredForms[choice.entryId];
      if (!form) fail("INVALID_CONTENT");
      sources.push({
        role: choice.role,
        member: null,
        entered:
          form.title === null && form.pronouns === null
            ? { kind: "fallback" }
            : { kind: "value", ...form },
      });
      continue;
    }
    await memberPointer(tx, h.templeId, choice.membershipId);
    // Never load unpermitted wording and then discard it in JavaScript.
    const [row] = await tx
      .select({
        schemaVersion: templeParticipantSettings.schemaVersion,
        title: templeParticipantSettings.title,
        pronouns: templeParticipantSettings.pronouns,
        revision: templeParticipantSettings.revision,
      })
      .from(templeParticipantSettings)
      .innerJoin(
        templeCeremonyConsents,
        and(
          eq(
            templeCeremonyConsents.membershipId,
            templeParticipantSettings.membershipId,
          ),
          eq(templeCeremonyConsents.templeId, h.templeId),
          eq(templeCeremonyConsents.allowed, true),
          eq(templeCeremonyConsents.noticeVersion, 1),
        ),
      )
      .where(
        and(
          eq(templeParticipantSettings.membershipId, choice.membershipId),
          eq(templeParticipantSettings.locale, "en"),
        ),
      );
    const stored = row ? parseStoredParticipantSettings(row) : null;
    if (row && !stored) fail("INVALID_CONTENT");
    sources.push({
      role: choice.role,
      entered: null,
      member: stored
        ? {
            membershipId: choice.membershipId,
            settingsRevision: stored.revision,
            settings: { title: stored.title, pronouns: stored.pronouns },
          }
        : null,
    });
  }
  const resolved = resolveCeremonyRoles(schema, sources);
  if (!resolved) fail("INVALID_CONTENT");
  const byRole = new Map(bindings.map((binding) => [binding.role, binding]));
  const enteredLineage = resolved.lineage.flatMap((row) => {
    if (row.source.kind !== "entered") return [];
    const binding = byRole.get(row.role);
    if (!binding || binding.kind !== "entered") fail("INVALID_CONTENT");
    return [{ role: row.role, entryId: binding.entryId }];
  });
  return { ...resolved, enteredLineage };
}
/**
 * Occasion forms use a separate private draft
 * column; immutable publications own their copies until retirement. Metadata and
 * receipts never contain forms, and only a protected full-draft read returns them.
 * All entry points re-authorize using the verified server actor and current grants.
 */
/** Preserve the original read path; only issuance adds a clock and a later fresh enrollment snapshot. */
async function readPinnedCeremony(
  tx: Transaction,
  request: { readonly pin: CeremonyPin },
  actor: string,
  expectedPayloadSha256?: string,
) {
  await authority(tx, request.pin.ceremonyId, actor, "read");
  const h = await head(tx, request.pin.ceremonyId),
    rev = await revision(tx, h.id, request.pin.revision);
  matchPin(h, rev, request.pin);
  if (
    expectedPayloadSha256 !== undefined &&
    rev.payloadSha256 !== expectedPayloadSha256
  )
    fail("NOT_FOUND");
  const [p] = await tx
    .select({ source: templeCeremonyPayloads.source })
    .from(templeCeremonyPayloads)
    .where(
      and(
        eq(templeCeremonyPayloads.ceremonyId, h.id),
        eq(templeCeremonyPayloads.revision, rev.revision),
      ),
    )
    .for("share");
  if (!p) fail("NOT_FOUND");
  let checkedAtMs: number | null = null;
  if (expectedPayloadSha256 !== undefined) {
    checkedAtMs = await officerDatabaseClock(tx, h.templeId);
    // This MUST be a later statement: a combined SELECT's snapshot predates its clock.
    // It also needs no UPDATE privilege or period lock during owner maintenance.
    const [enrolled] = await tx
      .select({ id: templeMemberships.id })
      .from(templeMemberships)
      .innerJoin(
        templeMembershipPeriods,
        and(
          eq(templeMembershipPeriods.membershipId, templeMemberships.id),
          eq(templeMembershipPeriods.userId, templeMemberships.userId),
          eq(templeMembershipPeriods.templeId, templeMemberships.templeId),
        ),
      )
      .where(
        and(
          eq(templeMemberships.userId, actor),
          eq(templeMemberships.templeId, h.templeId),
          isNull(templeMembershipPeriods.leftAt),
        ),
      );
    if (!enrolled) fail("NOT_FOUND");
  }
  if (p.source !== null && sha(p.source) !== rev.payloadSha256)
    fail("INVALID_CONTENT");
  const tombstone =
    p.source === null
      ? createCeremonyTombstone({
          version: 1,
          kind: "withdrawn",
          pin: pin(h, rev),
          payloadSha256: rev.payloadSha256,
        })
      : null;
  if (p.source === null && !tombstone) fail("INVALID_CONTENT");
  return {
    copy: {
      pin: pin(h, rev),
      payloadSha256: rev.payloadSha256,
      source: p.source,
      tombstone,
    },
    checkedAtMs,
  };
}

export function createSqlCeremonyService(
  database: OfficerSqlDatabase,
  getVerifiedActorId: () => Promise<string | null>,
) {
  async function run<C extends { readonly expectedActorId: string }, T>(
    value: unknown,
    parse: (value: unknown) => C | null,
    work: (tx: Transaction, request: C, actor: string) => Promise<T>,
  ): Promise<CeremonyResult<T>> {
    try {
      const request = parse(value);
      if (!request) fail("INVALID_REQUEST");
      const actor = await getVerifiedActorId();
      if (!isParticipantSettingsId(actor)) fail("NOT_AUTHENTICATED");
      if (actor !== request.expectedActorId) fail("ACCOUNT_CHANGED");
      return await database.transaction(
        async (tx) => {
          const [isolation] = await tx
            .select({
              level: sql<string>`pg_catalog.current_setting('transaction_isolation')`,
            })
            .from(sql`(values (1)) as ceremony_isolation_probe(value)`);
          if (isolation?.level !== "read committed") fail("UNAVAILABLE");
          await tx.execute(
            sql`select pg_catalog.set_config('lock_timeout','5000',true)`,
          );
          return { ok: true as const, ...(await work(tx, request, actor)) };
        },
        { isolationLevel: "read committed" },
      );
    } catch (error) {
      return failure(error);
    }
  }
  return {
    prepareCreate: (value: unknown) =>
      run(value, parsePrepareCeremonyCreate, async (tx, r, actor) => {
        const principal = await loadSelectedTemplePrincipal(
          tx,
          r.templeId,
          actor,
          "mapping-read",
        );
        const parent = await loadAuthorizedTempleRitualPolicy(tx, r, principal);
        const current = await editingContext(tx, parent);
        const [settings] = await tx
          .select({ timeZone: templeSettings.timeZone })
          .from(templeSettings)
          .where(eq(templeSettings.templeId, r.templeId));
        return {
          defaultTimeZone: settings?.timeZone ?? "UTC",
          templeId: r.templeId,
          ritualId: r.ritualId,
          current:
            current.kind === "ready"
              ? Object.freeze({
                  kind: "ready" as const,
                  contentSha256: current.contentSha256,
                })
              : current,
        };
      }),
    /** Separate own-account directory, independent of current artifact and ritual policy. */
    listOwnTemples: (value: unknown) =>
      run(value, parseCeremonyTempleRequest, async (tx, r, actor) => {
        const rows = await tx
          .select({
            templeId: temples.id,
            name: sql<
              string | null
            >`case when octet_length(${temples.name}) <= ${TEMPLE_CONTEXT_PICKER_MAX_BYTES} then ${temples.name} else null end`,
          })
          .from(templeMemberships)
          .innerJoin(
            templeMembershipPeriods,
            and(
              eq(templeMembershipPeriods.membershipId, templeMemberships.id),
              eq(templeMembershipPeriods.userId, templeMemberships.userId),
              eq(templeMembershipPeriods.templeId, templeMemberships.templeId),
              isNull(templeMembershipPeriods.leftAt),
            ),
          )
          .innerJoin(temples, eq(temples.id, templeMemberships.templeId))
          .where(eq(templeMemberships.userId, actor))
          .orderBy(asc(temples.name), asc(temples.id))
          .limit(TEMPLE_CONTEXT_PICKER_MAX_ENTRIES + 1);
        // A null projection rejects an oversized name; never transfer/truncate its full TEXT.
        const reply = readCeremonyTempleResponse(
          {
            version: 1,
            requestId: r.requestId,
            ownerId: actor,
            kind: "available",
            temples: rows,
          },
          r,
        );
        if (!reply || reply.kind !== "available") fail("UNAVAILABLE");
        return { temples: reply.temples };
      }),
    /** Current member metadata only; authorizing this page never grants wording. */
    discoverPublished: (value: unknown) =>
      run(value, parseCeremonyDiscoveryRequest, async (tx, r, actor) => {
        const principal = await loadSelectedTemplePrincipal(
          tx,
          r.templeId,
          actor,
          "context-read",
        );
        // Retain the existing locked JS policy check; an older authorized bundle
        // can discover matching publications without loading today's artifact.
        await loadAuthorizedTempleRitualPolicy(tx, r, principal);
        const enrollment = tx
          .select({ authorized: sql<boolean>`true`.as("authorized") })
          .from(templeMemberships)
          .innerJoin(
            templeMembershipPeriods,
            and(
              eq(templeMembershipPeriods.membershipId, templeMemberships.id),
              eq(templeMembershipPeriods.userId, templeMemberships.userId),
              eq(templeMembershipPeriods.templeId, templeMemberships.templeId),
            ),
          )
          .where(
            and(
              eq(templeMemberships.userId, actor),
              eq(templeMemberships.templeId, r.templeId),
              isNull(templeMembershipPeriods.leftAt),
            ),
          )
          .limit(1)
          .as("ceremony_discovery_enrollment");
        const page = tx
          .select({
            ceremonyId: templeCeremonies.id,
            revision: templeCeremonyRevisions.revision,
            payloadSha256: templeCeremonyRevisions.payloadSha256,
            performanceInstantMs: templeCeremonyRevisions.performanceInstantMs,
            timeZone: templeCeremonyRevisions.timeZone,
            label: templeCeremonies.label,
          })
          .from(templeCeremonies)
          .innerJoin(
            templeCeremonyRevisions,
            and(
              eq(templeCeremonyRevisions.ceremonyId, templeCeremonies.id),
              eq(
                templeCeremonyRevisions.revision,
                templeCeremonies.latestRevision,
              ),
            ),
          )
          .innerJoin(
            templeCeremonyPayloads,
            and(
              eq(
                templeCeremonyPayloads.ceremonyId,
                templeCeremonyRevisions.ceremonyId,
              ),
              eq(
                templeCeremonyPayloads.revision,
                templeCeremonyRevisions.revision,
              ),
            ),
          )
          .where(
            and(
              eq(templeCeremonies.templeId, r.templeId),
              eq(templeCeremonies.ritualId, r.ritualId),
              gt(templeCeremonies.latestRevision, 0),
              eq(
                templeCeremonyRevisions.contentSha256,
                r.expectedContentSha256,
              ),
              isNotNull(templeCeremonyPayloads.source),
              r.before
                ? sql`(${templeCeremonyRevisions.performanceInstantMs},${templeCeremonies.id}) < (${r.before.performanceInstantMs}::bigint,${r.before.ceremonyId}::uuid)`
                : undefined,
            ),
          )
          .orderBy(
            desc(templeCeremonyRevisions.performanceInstantMs),
            desc(templeCeremonies.id),
          )
          .limit(CEREMONY_DISCOVERY_PAGE_SIZE + 1)
          .as("ceremony_discovery_page");
        // One statement observes enrollment and rows together. The header keeps
        // an authorized empty page distinguishable from a departed actor.
        const rows = await tx
          .select({
            authorized: enrollment.authorized,
            entry: {
              ceremonyId: page.ceremonyId,
              revision: page.revision,
              payloadSha256: page.payloadSha256,
              performanceInstantMs: page.performanceInstantMs,
              timeZone: page.timeZone,
              label: page.label,
            },
          })
          .from(enrollment)
          .leftJoinLateral(page, sql`true`)
          .orderBy(desc(page.performanceInstantMs), desc(page.ceremonyId));
        if (!rows.length) fail("NOT_FOUND");
        const entries = rows.flatMap((row) => {
          if (!row.entry) return [];
          const entry = parseCeremonyDiscoveryEntry(row.entry);
          if (!entry) fail("INVALID_CONTENT");
          return [entry];
        });
        const ceremonies = Object.freeze(
            entries.slice(0, CEREMONY_DISCOVERY_PAGE_SIZE),
          ),
          last = ceremonies.at(-1);
        const nextCursor =
          entries.length > CEREMONY_DISCOVERY_PAGE_SIZE && last
            ? Object.freeze({
                performanceInstantMs: last.performanceInstantMs,
                ceremonyId: last.ceremonyId,
              })
            : null;
        return { ceremonies, nextCursor };
      }),
    list: (value: unknown) =>
      run(value, parseListCeremonies, async (tx, r, actor) => {
        await loadSelectedTemplePrincipal(
          tx,
          r.templeId,
          actor,
          "mapping-read",
        );
        const rows = await tx
          .select({
            ceremonyId: templeCeremonies.id,
            ritualId: templeCeremonies.ritualId,
            label: templeCeremonies.label,
            performanceInstantMs: templeCeremonies.performanceInstantMs,
            timeZone: templeCeremonies.timeZone,
            headVersion: templeCeremonies.headVersion,
            latestRevision: templeCeremonies.latestRevision,
            latestRetained: sql<boolean>`exists(select 1 from public.temple_ceremony_payloads as p where p.ceremony_id=${templeCeremonies.id} and p.revision=${templeCeremonies.latestRevision} and p.source is not null)`,
            retainedCopies: sql<boolean>`exists(select 1 from public.temple_ceremony_payloads as p where p.ceremony_id=${templeCeremonies.id} and p.source is not null)`,
          })
          .from(templeCeremonies)
          .where(
            and(
              eq(templeCeremonies.templeId, r.templeId),
              r.before
                ? sql`(${templeCeremonies.performanceInstantMs},${templeCeremonies.id}) < (${r.before.performanceInstantMs}::bigint,${r.before.ceremonyId}::uuid)`
                : undefined,
            ),
          )
          .orderBy(
            desc(templeCeremonies.performanceInstantMs),
            desc(templeCeremonies.id),
          )
          .limit(51);
        const ceremonies = Object.freeze(
          rows.slice(0, 50).map((row) => Object.freeze(row)),
        );
        const last = ceremonies.at(-1);
        const nextCursor =
          rows.length > 50 && last
            ? Object.freeze({
                performanceInstantMs: last.performanceInstantMs,
                ceremonyId: last.ceremonyId,
              })
            : null;
        return { templeId: r.templeId, ceremonies, nextCursor };
      }),
    create: (value: unknown) =>
      run(value, parseCreateCeremony, async (tx, r, actor) => {
        const principal = await loadSelectedTemplePrincipal(
          tx,
          r.templeId,
          actor,
          "mapping-write",
        );
        const parent = await loadAuthorizedTempleRitualPolicy(tx, r, principal);
        const content = await loadAuthorizedTempleRitualContent(tx, parent, {
          pinned: r.expectedContentSha256,
        });
        const requestHash = ceremonyCreateRequestHash(r);
        const [existing] = await tx
          .select(headFields)
          .from(templeCeremonies)
          .where(eq(templeCeremonies.id, r.ceremonyId));
        if (existing) {
          if (
            existing.templeId !== r.templeId ||
            existing.ritualId !== r.ritualId ||
            existing.createRequestHash !== requestHash
          )
            fail("OPERATION_CONFLICT");
          return { snapshot: draftSnapshot(existing), replayed: true };
        }
        if (content.schema.roles.length > RITUAL_V2_LIMITS.participants)
          fail("UNSUPPORTED_CONTENT");
        await tx
          .insert(templeOfficerHistories)
          .values({ templeId: r.templeId })
          .onConflictDoNothing();
        const [created] = await tx
          .insert(templeCeremonies)
          .values({
            id: r.ceremonyId,
            templeId: r.templeId,
            ritualId: r.ritualId,
            createRequestHash: requestHash,
            headVersion: 1,
            latestRevision: 0,
            draftContentSha256: content.contentSha256,
            performanceInstantMs: r.performanceInstantMs,
            timeZone: r.timeZone,
            bindings: content.schema.roles.map(({ role }) => ({
              role,
              kind: "fallback",
            })),
          })
          .returning(headFields);
        return { snapshot: draftSnapshot(created), replayed: false };
      }),
    saveDraft: (value: unknown) =>
      run(value, parseSaveCeremonyDraft, async (tx, r, actor) => {
        const scope = await authority(tx, r.ceremonyId, actor, "write");
        if (!scope.parent) fail("NOT_FOUND");
        const content = await loadAuthorizedTempleRitualContent(
          tx,
          scope.parent,
          { pinned: r.expectedContentSha256 },
        );
        const h = await head(tx, r.ceremonyId, "write");
        matchRoles(r.bindings, content.schema);
        for (const choice of r.bindings)
          if (choice.kind === "member")
            await memberPointer(tx, h.templeId, choice.membershipId);
        if (r.expectedHeadVersion > h.headVersion) fail("REVISION_CHANGED");
        const current = parseCeremonyDraftBindings(h.bindings);
        const currentForms = await loadEnteredForms(tx, h);
        if (
          h.draftContentSha256 === content.contentSha256 &&
          h.performanceInstantMs === r.performanceInstantMs &&
          h.timeZone === r.timeZone &&
          h.label === r.label &&
          JSON.stringify(current) === JSON.stringify(r.bindings) &&
          equalCeremonyEnteredForms(currentForms, r.enteredForms)
        )
          return { snapshot: draftSnapshot(h), unchanged: true };
        if (r.expectedHeadVersion !== h.headVersion) fail("REVISION_CHANGED");
        if (
          !canAdvanceCeremonyHead(
            h.headVersion,
            Object.keys(r.enteredForms).length,
            r.label !== null,
          )
        )
          fail("REVISION_EXHAUSTED");
        const [saved] = await tx
          .update(templeCeremonies)
          .set({
            headVersion: h.headVersion + 1,
            draftContentSha256: content.contentSha256,
            performanceInstantMs: r.performanceInstantMs,
            timeZone: r.timeZone,
            bindings: r.bindings,
            enteredForms: r.enteredForms,
            label: r.label,
          })
          .where(
            and(
              eq(templeCeremonies.id, h.id),
              eq(templeCeremonies.headVersion, h.headVersion),
            ),
          )
          .returning(headFields);
        if (!saved) fail("REVISION_CHANGED");
        return { snapshot: draftSnapshot(saved), unchanged: false };
      }),
    publish: (value: unknown) =>
      run(value, parsePublishCeremony, async (tx, r, actor) => {
        const scope = await authority(tx, r.ceremonyId, actor, "manage");
        const h = await head(tx, r.ceremonyId, "write");
        const requestHash = ceremonyPublishRequestHash(r);
        const [receipt] = await tx
          .select()
          .from(templeCeremonyRevisions)
          .where(eq(templeCeremonyRevisions.operationId, r.operationId));
        if (receipt) {
          if (
            receipt.ceremonyId !== h.id ||
            receipt.requestHash !== requestHash
          )
            fail("OPERATION_CONFLICT");
          return {
            pin: pin(h, receipt),
            payloadSha256: receipt.payloadSha256,
            withdrawn: await withdrawn(tx, receipt),
            replayed: true,
          };
        }
        if (!scope.parent) fail("NOT_FOUND");
        const content = await loadAuthorizedTempleRitualContent(
          tx,
          scope.parent,
          { pinned: r.expectedContentSha256 },
        );
        if (h.draftContentSha256 !== content.contentSha256)
          fail("CONTENT_CHANGED");
        if (h.headVersion !== r.expectedHeadVersion) fail("REVISION_CHANGED");
        const enteredForms = await loadEnteredForms(tx, h);
        if (
          !canAdvanceCeremonyHead(
            h.headVersion,
            Object.keys(enteredForms).length,
            h.label !== null,
          ) ||
          h.latestRevision >= CEREMONY_MAX_REVISION
        )
          fail("REVISION_EXHAUSTED");
        const [counter] = await tx
          .select({
            id: templeOfficerHistories.templeId,
            revision: templeOfficerHistories.revision,
          })
          .from(templeOfficerHistories)
          .where(eq(templeOfficerHistories.templeId, h.templeId))
          .for("share");
        if (!counter) fail("INVALID_CONTENT");
        const resolved = await resolve(
            tx,
            h,
            content.schema,
            counter.revision,
            enteredForms,
          ),
          n = h.latestRevision + 1;
        const publishedPin: CeremonyPin = {
          templeId: h.templeId,
          ceremonyId: h.id,
          revision: n,
          ritualId: h.ritualId,
          contentSha256: content.contentSha256,
          locale: "en",
        };
        const payload = createCeremonyPayload(
          {
            version: 1,
            pin: publishedPin,
            performanceInstantMs: h.performanceInstantMs,
            timeZone: h.timeZone,
            nonce: randomBytes(32).toString("hex"),
            roles: resolved.roles,
          },
          content.schema,
        );
        if (!payload) fail("INVALID_CONTENT");
        const source = serializeCeremonyPayload(payload),
          payloadSha256 = sha(source);
        await tx.insert(templeCeremonyRevisions).values({
          ceremonyId: h.id,
          revision: n,
          operationId: r.operationId,
          requestHash,
          contentSha256: content.contentSha256,
          artifactId: content.artifactId,
          payloadSha256,
          performanceInstantMs: h.performanceInstantMs,
          timeZone: h.timeZone,
        });
        await tx
          .insert(templeCeremonyPayloads)
          .values({ ceremonyId: h.id, revision: n, source });
        const lineage = resolved.lineage.flatMap((row) =>
          row.source.kind === "member"
            ? [
                {
                  ceremonyId: h.id,
                  revision: n,
                  role: row.role,
                  membershipId: row.source.membershipId,
                  settingsRevision: row.source.settingsRevision,
                },
              ]
            : [],
        );
        if (lineage.length)
          await tx.insert(templeCeremonyLineage).values(lineage);
        if (resolved.enteredLineage.length)
          await tx.insert(templeCeremonyEnteredLineage).values(
            resolved.enteredLineage.map((row) => ({
              ceremonyId: h.id,
              revision: n,
              ...row,
            })),
          );
        const changed = await tx
          .update(templeCeremonies)
          .set({ headVersion: h.headVersion + 1, latestRevision: n })
          .where(
            and(
              eq(templeCeremonies.id, h.id),
              eq(templeCeremonies.headVersion, h.headVersion),
            ),
          )
          .returning({ id: templeCeremonies.id });
        if (changed.length !== 1) fail("REVISION_CHANGED");
        return {
          pin: publishedPin,
          payloadSha256,
          withdrawn: false,
          replayed: false,
        };
      }),
    draft: (value: unknown) =>
      run(value, parseOpenCeremonyDraft, async (tx, r, actor) => {
        const scope = await authority(tx, r.ceremonyId, actor, "manage");
        if (!scope.parent) fail("NOT_FOUND");
        const current = await editingContext(tx, scope.parent);
        const h = await head(tx, r.ceremonyId, "snapshot");
        const enteredForms = await loadEnteredForms(tx, h);
        return { snapshot: draftSnapshot(h), enteredForms, current };
      }),
    clearLabel: (value: unknown) =>
      run(value, parseClearCeremonyLabel, async (tx, r, actor) => {
        await authority(tx, r.ceremonyId, actor, "privacy");
        // Label erasure does not need potentially multi-MiB role pointers or private forms.
        const [h] = await tx
          .select({
            id: templeCeremonies.id,
            headVersion: templeCeremonies.headVersion,
          })
          .from(templeCeremonies)
          .where(eq(templeCeremonies.id, r.ceremonyId))
          .for("no key update");
        if (!h) fail("NOT_FOUND");
        const [changed] = await tx
          .update(templeCeremonies)
          .set({
            label: null,
            headVersion: sql`${templeCeremonies.headVersion}+1`,
          })
          .where(
            and(
              eq(templeCeremonies.id, h.id),
              isNotNull(templeCeremonies.label),
            ),
          )
          .returning({ headVersion: templeCeremonies.headVersion });
        return {
          ceremonyId: h.id,
          headVersion: changed?.headVersion ?? h.headVersion,
          cleared: !!changed,
        };
      }),
    redactEnteredParticipant: (value: unknown) =>
      run(value, parseRedactEnteredParticipant, async (tx, r, actor) => {
        await authority(tx, r.ceremonyId, actor, "privacy");
        const h = await head(tx, r.ceremonyId, "write");
        // Predicate prevents even a no-op row UPDATE at an exhausted counter.
        const [changed] = await tx
          .update(templeCeremonies)
          .set({
            headVersion: sql`${templeCeremonies.headVersion}+1`,
            enteredForms: sql`${templeCeremonies.enteredForms}-${r.entryId}::text`,
            bindings: sql`(select coalesce(jsonb_agg(case
            when item->>'kind'='entered' and item->>'entryId'=${r.entryId}
              then jsonb_build_object('role',item->>'role','kind','fallback')
              else item end order by ordinal),'[]'::jsonb)
            from jsonb_array_elements(${templeCeremonies.bindings}) with ordinality as entries(item,ordinal))`,
          })
          .where(
            and(
              eq(templeCeremonies.id, h.id),
              sql`${templeCeremonies.enteredForms} ? ${r.entryId}::text`,
            ),
          )
          .returning({ headVersion: templeCeremonies.headVersion });
        // Separate statement after the head lock sees publications committed during the wait.
        const linked = sql`exists(select 1 from public.temple_ceremony_entered_lineage as e
          where e.ceremony_id=${templeCeremonyPayloads.ceremonyId}
            and e.revision=${templeCeremonyPayloads.revision} and e.entry_id=${r.entryId}::uuid)`;
        const targets = await tx
          .select({ revision: templeCeremonyPayloads.revision })
          .from(templeCeremonyPayloads)
          .where(
            and(
              eq(templeCeremonyPayloads.ceremonyId, h.id),
              isNotNull(templeCeremonyPayloads.source),
              linked,
            ),
          )
          .orderBy(
            asc(templeCeremonyPayloads.ceremonyId),
            asc(templeCeremonyPayloads.revision),
          )
          .for("update");
        let retiredRevisions = 0;
        for (const target of targets) {
          const retired = await tx
            .update(templeCeremonyPayloads)
            .set({ source: null })
            .where(
              and(
                eq(templeCeremonyPayloads.ceremonyId, h.id),
                eq(templeCeremonyPayloads.revision, target.revision),
                isNotNull(templeCeremonyPayloads.source),
                linked,
              ),
            )
            .returning({ revision: templeCeremonyPayloads.revision });
          retiredRevisions += retired.length;
        }
        return {
          ceremonyId: h.id,
          entryId: r.entryId,
          headVersion: changed?.headVersion ?? h.headVersion,
          draftChanged: !!changed,
          retiredRevisions,
        };
      }),
    privacy: (value: unknown) =>
      run(value, parseOpenCeremonyHead, async (tx, r, actor) => {
        await authority(tx, r.ceremonyId, actor, "privacy");
        const [h] = await tx
          .select({
            id: templeCeremonies.id,
            templeId: templeCeremonies.templeId,
            ritualId: templeCeremonies.ritualId,
            headVersion: templeCeremonies.headVersion,
            latestRevision: templeCeremonies.latestRevision,
            label: templeCeremonies.label,
            performanceInstantMs: templeCeremonies.performanceInstantMs,
            timeZone: templeCeremonies.timeZone,
            candidates: privacyCandidates,
            unmanagedDraftChoices: privacyUnmanaged,
          })
          .from(templeCeremonies)
          .where(eq(templeCeremonies.id, r.ceremonyId))
          .for("share");
        if (!h) fail("NOT_FOUND");
        const entered = readCeremonyEnteredDraftPreviews(
          h.candidates,
          h.unmanagedDraftChoices,
        );
        if (!entered) fail("INVALID_CONTENT");
        const revisions = await ceremonyRevisionPage(tx, h.id, r.afterRevision);
        return {
          snapshot: Object.freeze({
            ceremonyId: h.id,
            templeId: h.templeId,
            ritualId: h.ritualId,
            headVersion: h.headVersion,
            latestRevision: h.latestRevision,
            label: h.label,
            performanceInstantMs: h.performanceInstantMs,
            timeZone: h.timeZone,
            enteredDraftEntries: entered.entries,
            unmanagedDraftChoices: entered.unmanagedDraftChoices,
          }),
          revisions,
        };
      }),
    head: (value: unknown) =>
      run(value, parseOpenCeremonyHead, async (tx, r, actor) => {
        await authority(tx, r.ceremonyId, actor, "privacy");
        const h = await head(tx, r.ceremonyId, "snapshot");
        const revisions = await ceremonyRevisionPage(tx, h.id, r.afterRevision);
        return { snapshot: draftSnapshot(h), revisions };
      }),
    withdraw: (value: unknown) =>
      run(value, parseWithdrawCeremony, async (tx, r, actor) => {
        await authority(tx, r.pin.ceremonyId, actor, "privacy");
        const h = await head(tx, r.pin.ceremonyId),
          rev = await revision(tx, h.id, r.pin.revision);
        matchPin(h, rev, r.pin);
        if (rev.payloadSha256 !== r.payloadSha256) fail("NOT_FOUND");
        const [p] = await tx
          .select({ withdrawn: isNull(templeCeremonyPayloads.source) })
          .from(templeCeremonyPayloads)
          .where(
            and(
              eq(templeCeremonyPayloads.ceremonyId, h.id),
              eq(templeCeremonyPayloads.revision, rev.revision),
            ),
          )
          .for("update");
        if (!p) fail("NOT_FOUND");
        if (!p.withdrawn)
          await tx
            .update(templeCeremonyPayloads)
            .set({ source: null })
            .where(
              and(
                eq(templeCeremonyPayloads.ceremonyId, h.id),
                eq(templeCeremonyPayloads.revision, rev.revision),
                isNotNull(templeCeremonyPayloads.source),
              ),
            );
        return {
          pin: pin(h, rev),
          payloadSha256: rev.payloadSha256,
          withdrawn: true as const,
        };
      }),
    read: (value: unknown) =>
      run(
        value,
        parseReadCeremony,
        async (tx, r, actor) => (await readPinnedCeremony(tx, r, actor)).copy,
      ),
    issueContext: (value: unknown) =>
      run(value, parseCeremonyContextRequest, async (tx, r, actor) => {
        const { copy, checkedAtMs } = await readPinnedCeremony(
          tx,
          r,
          actor,
          r.expectedPayloadSha256,
        );
        if (checkedAtMs === null) fail("UNAVAILABLE");
        const expiresAtMs = checkedAtMs + OFFLINE_AUTHORIZATION_WINDOW_MS;
        const scope = ceremonyContextResponseScope(r),
          leaseId = createUuidV7();
        const tombstoneJson = copy.tombstone
          ? serializeCeremonyTombstone(copy.tombstone)
          : null;
        const respondedAtMs = await officerDatabaseClock(tx, r.pin.templeId);
        if (
          !Number.isSafeInteger(expiresAtMs) ||
          !Number.isSafeInteger(checkedAtMs) ||
          !Number.isSafeInteger(respondedAtMs) ||
          Object.is(checkedAtMs, -0) ||
          Object.is(respondedAtMs, -0) ||
          checkedAtMs < 0 ||
          respondedAtMs < checkedAtMs ||
          respondedAtMs >= expiresAtMs
        )
          fail("UNAVAILABLE");
        const response: CeremonyContextResponse =
          copy.source === null
            ? {
                ...scope,
                kind: "withdrawn",
                tombstoneJson: tombstoneJson as string,
              }
            : {
                ...scope,
                kind: "available",
                source: copy.source,
                authorization: {
                  version: 1,
                  leaseId,
                  ownerId: scope.ownerId,
                  pin: scope.pin,
                  payloadSha256: scope.payloadSha256,
                  checkedAtMs,
                  expiresAtMs,
                  respondedAtMs,
                },
              };
        return { response };
      }),
  };
}

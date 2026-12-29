import {
  type RitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "../doc/ritualParticipantBindings";
import type { EnglishParticipantPronouns } from "../doc/ritualParticipantComponents";
import {
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { CANONICAL_OFFICE_MAPPING_VERSION } from "./canonicalOfficeMapping";
import {
  isParticipantSettingsId,
  type MemberParticipantSettings,
  parseMemberParticipantSettings,
} from "./participantSettings";
import {
  CONFIGURED_OFFICE_MAPPING_VERSION,
  canonicalRitualRoleOffices,
  isBindableRitualMappingRole,
  isRitualMappingOffice,
} from "./ritualOfficeMapping";

/** Internal request only; a later transport must add its independently validated grant/epoch envelope. */
export interface TempleParticipantDefaultRequest {
  readonly version: 1;
  readonly expectedActorId: string;
  readonly templeId: string;
  readonly ritualId: string;
  readonly locale: "en";
  readonly expectedContentSha256: string;
}
/** Only the required components of one current holder; no directory or assignment identity. */
export type TempleDefaultBinding =
  | { readonly kind: "none" }
  | { readonly kind: "unassigned" }
  | {
      readonly kind: "holder";
      readonly title?: string | null;
      readonly pronouns?: EnglishParticipantPronouns | null;
    };
export interface TempleDefaultRole {
  readonly role: string;
  readonly needs: { readonly title: boolean; readonly grammar: boolean };
  readonly binding: TempleDefaultBinding;
}
/** Safe to compose only after the separate content/context authorization boundaries. */
export interface TempleParticipantDefaultContext {
  readonly version: 1;
  readonly templeId: string;
  readonly ritualId: string;
  readonly locale: "en";
  readonly contentSha256: string;
  readonly mapping:
    | typeof CANONICAL_OFFICE_MAPPING_VERSION
    | typeof CONFIGURED_OFFICE_MAPPING_VERSION;
  readonly roles: readonly TempleDefaultRole[];
}
export type TempleParticipantDefaultFailure =
  | "INVALID_REQUEST"
  | "NOT_AUTHENTICATED"
  | "ACCOUNT_CHANGED"
  | "NOT_FOUND"
  | "CONTENT_CHANGED"
  | "UNSUPPORTED_CONTENT"
  | "INVALID_CONTENT"
  | "INVALID_HISTORY"
  | "INVALID_SETTINGS"
  | "MAPPING_STALE"
  | "INVALID_MAPPING"
  | "UNAVAILABLE";
/** Internal result; provenance is server-only until a separately reviewed wire/grant contract exists. */
export type TempleParticipantDefaultResult =
  | {
      readonly ok: true;
      readonly context: TempleParticipantDefaultContext;
      readonly freshness: {
        readonly observedAtMs: number;
        readonly nextTransitionMs: number | null;
      };
      readonly provenance: { readonly baselineTag: string };
    }
  | { readonly ok: false; readonly code: TempleParticipantDefaultFailure };

/** Owned exact scope with no caller-supplied roles, profiles, roster, clock or aliases. */
export function parseTempleParticipantDefaultRequest(
  value: unknown,
): TempleParticipantDefaultRequest | null {
  const row = readRitualWireRecord(value);
  if (
    !ritualWireKeys(row, [
      "version",
      "expectedActorId",
      "templeId",
      "ritualId",
      "locale",
      "expectedContentSha256",
    ]) ||
    row.version !== 1 ||
    row.locale !== "en" ||
    !isParticipantSettingsId(row.expectedActorId) ||
    !isParticipantSettingsId(row.templeId) ||
    !isParticipantSettingsId(row.ritualId) ||
    typeof row.expectedContentSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(row.expectedContentSha256)
  )
    return null;
  return Object.freeze({
    version: 1,
    expectedActorId: row.expectedActorId,
    templeId: row.templeId,
    ritualId: row.ritualId,
    locale: "en",
    expectedContentSha256: row.expectedContentSha256,
  });
}

/** Check exact office coverage without loading holders or granting schema ownership. */
export function ritualOfficeResolutionProblem(
  schema: RitualParticipantBindingSchema,
  resolvedOffices: ReadonlyMap<string, string | null>,
): "Invalid resolved role offices" | "Invalid resolved role office" | null {
  if (
    resolvedOffices.size !== schema.roles.length ||
    schema.roles.some(({ role }) => !resolvedOffices.has(role))
  )
    return "Invalid resolved role offices";
  for (const [role, office] of resolvedOffices)
    if (
      office !== null &&
      (!isBindableRitualMappingRole(role) || !isRitualMappingOffice(office))
    )
      return "Invalid resolved role office";
  return null;
}

/**
 * No authorization here: SQL must already validate current holder identities.
 * Consume only a module-owned schema and project no unused component or custom
 * office. Missing preference components stay explicit, never inferred or merged.
 */
export function projectTempleDefaultRoles(
  schema: RitualParticipantBindingSchema,
  holders: ReadonlyMap<string, MemberParticipantSettings>,
  resolvedOffices: ReadonlyMap<
    string,
    string | null
  > = canonicalRitualRoleOffices(schema),
): readonly TempleDefaultRole[] {
  serializeRitualParticipantBindingSchema(schema);
  const problem = ritualOfficeResolutionProblem(schema, resolvedOffices);
  if (problem) throw new TypeError(problem);
  return Object.freeze(
    schema.roles.map((requirement) => {
      const office = resolvedOffices.get(requirement.role) ?? null;
      let binding: TempleDefaultBinding;
      if (office === null) binding = Object.freeze({ kind: "none" });
      else {
        const holder = holders.get(office);
        if (!holder) binding = Object.freeze({ kind: "unassigned" });
        else {
          const settings = parseMemberParticipantSettings({
            title: holder.title,
            pronouns: holder.pronouns,
          });
          if (!settings) throw new TypeError("Invalid participant defaults");
          binding = Object.freeze({
            kind: "holder",
            ...(requirement.title ? { title: settings.title } : {}),
            ...(requirement.grammar ? { pronouns: settings.pronouns } : {}),
          });
        }
      }
      return Object.freeze({
        role: requirement.role,
        needs: Object.freeze({
          title: requirement.title,
          grammar: requirement.grammar,
        }),
        binding,
      });
    }),
  );
}

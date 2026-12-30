import "server-only";
import {
  type RitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "../doc/ritualParticipantBindings";
import {
  readRitualWireArray,
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import type { CeremonyBinding, CeremonyRole } from "./ceremonyPayload";
import {
  isParticipantSettingsId,
  type MemberParticipantSettings,
  parseMemberParticipantSettings,
} from "./participantSettings";

/** Redaction lineage only, not a claim about who performed the ceremony role. */
export type CeremonyValueSource =
  | { readonly kind: "entered" }
  | {
      readonly kind: "member";
      readonly membershipId: string;
      readonly settingsRevision: number;
    }
  | { readonly kind: "fallback" };
export interface CeremonyValueLineage {
  readonly role: string;
  readonly source: CeremonyValueSource;
}
/** Only roles may enter a client payload. Value lineage must remain on the server. */
export interface CeremonyResolution {
  readonly roles: readonly CeremonyRole[];
  readonly lineage: readonly CeremonyValueLineage[];
}
type Entered =
  | { kind: "fallback" }
  | ({ kind: "value" } & MemberParticipantSettings);
interface MemberCopy {
  readonly membershipId: string;
  readonly settingsRevision: number;
  readonly settings: MemberParticipantSettings;
}
interface SourceInput {
  readonly entered: Entered | null;
  readonly member: MemberCopy | null;
}
function entered(value: unknown): Entered | null {
  const row = readRitualWireRecord(value);
  if (ritualWireKeys(row, ["kind"]) && row.kind === "fallback")
    return { kind: "fallback" };
  if (
    !ritualWireKeys(row, ["kind", "title", "pronouns"]) ||
    row.kind !== "value"
  )
    return null;
  const settings = parseMemberParticipantSettings({
    title: row.title,
    pronouns: row.pronouns,
  });
  return settings && (settings.title !== null || settings.pronouns !== null)
    ? { kind: "value", ...settings }
    : null;
}
function member(value: unknown): MemberCopy | null {
  const row = readRitualWireRecord(value);
  if (
    !ritualWireKeys(row, ["membershipId", "settingsRevision", "settings"]) ||
    !isParticipantSettingsId(row.membershipId) ||
    typeof row.settingsRevision !== "number" ||
    !Number.isSafeInteger(row.settingsRevision) ||
    row.settingsRevision < 1 ||
    row.settingsRevision > 2_147_483_647
  )
    return null;
  const settings = parseMemberParticipantSettings(row.settings);
  return settings
    ? {
        membershipId: row.membershipId,
        settingsRevision: row.settingsRevision,
        settings,
      }
    : null;
}
/**
 * Select complete sources before projecting needed components. Caller passes
 * member=null unless a current member's real settings row is authorized for
 * copying; this helper neither checks consent/enrollment nor loads private data.
 * Every supplied non-null source is validated, including an overridden one.
 */
export function resolveCeremonyRoles(
  schema: RitualParticipantBindingSchema,
  value: unknown,
): CeremonyResolution | null {
  try {
    serializeRitualParticipantBindingSchema(schema);
    if (!Array.isArray(value) || value.length > schema.roles.length)
      return null;
    const input = readRitualWireArray(value, value.length);
    if (!input) return null;
    const required = new Set(schema.roles.map((row) => row.role)),
      sources = new Map<string, SourceInput>();
    for (const item of input) {
      const row = readRitualWireRecord(item);
      if (
        !ritualWireKeys(row, ["role", "entered", "member"]) ||
        typeof row.role !== "string" ||
        !required.has(row.role) ||
        sources.has(row.role)
      )
        return null;
      const direct = row.entered === null ? null : entered(row.entered),
        copy = row.member === null ? null : member(row.member);
      if (
        (row.entered !== null && direct === null) ||
        (row.member !== null && copy === null)
      )
        return null;
      sources.set(row.role, { entered: direct, member: copy });
    }
    const roles: CeremonyRole[] = [],
      lineage: CeremonyValueLineage[] = [];
    for (const need of schema.roles) {
      const input = sources.get(need.role),
        direct = input?.entered,
        copy = input?.member;
      const selected = direct
        ? direct.kind === "value"
          ? direct
          : null
        : (copy?.settings ?? null);
      const title = need.title ? (selected?.title ?? null) : null,
        pronouns = need.grammar ? (selected?.pronouns ?? null) : null;
      const hasValue = title !== null || pronouns !== null;
      const binding: CeremonyBinding = hasValue
        ? Object.freeze({
            kind: "value",
            ...(need.title ? { title } : {}),
            ...(need.grammar ? { pronouns } : {}),
          })
        : Object.freeze({ kind: "fallback" });
      const source: CeremonyValueSource = !hasValue
        ? { kind: "fallback" }
        : direct
          ? { kind: "entered" }
          : copy
            ? {
                kind: "member",
                membershipId: copy.membershipId,
                settingsRevision: copy.settingsRevision,
              }
            : { kind: "fallback" };
      roles.push(
        Object.freeze({
          role: need.role,
          needs: Object.freeze({ title: need.title, grammar: need.grammar }),
          binding,
        }),
      );
      lineage.push(
        Object.freeze({ role: need.role, source: Object.freeze(source) }),
      );
    }
    return Object.freeze({
      roles: Object.freeze(roles),
      lineage: Object.freeze(lineage),
    });
  } catch {
    return null;
  }
}

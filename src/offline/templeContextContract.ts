import { parseUniqueRitualJson } from "../doc/ritualJson";
import {
  type RitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "../doc/ritualParticipantBindings";
import {
  parseEnglishParticipantPronouns,
  parseEnglishParticipantTitle,
} from "../doc/ritualParticipantComponents";
import {
  parseTempleParticipantDefaultRequest,
  type TempleDefaultBinding,
  type TempleDefaultRole,
  type TempleParticipantDefaultRequest,
} from "../temples/participantDefaults";
import { isParticipantSettingsId } from "../temples/participantSettings";
import { isBindableRitualMappingRole } from "../temples/ritualOfficeMapping";
import { readRitualWireRecord, ritualWireKeys } from "./ritualReadContractV2";

/** Expected account and exact content only; the account epoch remains in local pending-request memory. */
export interface TempleContextRequest
  extends Omit<TempleParticipantDefaultRequest, "templeId"> {
  readonly templeId: string | null;
  readonly requestId: string;
}

/** Reuse the internal scope parser without adding aliases, caller values or an epoch echo. */
export function parseTempleContextRequest(
  value: unknown,
): TempleContextRequest | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, [
        "version",
        "requestId",
        "expectedActorId",
        "templeId",
        "ritualId",
        "locale",
        "expectedContentSha256",
      ]) ||
      !isParticipantSettingsId(row.requestId) ||
      (row.templeId !== null && !isParticipantSettingsId(row.templeId))
    )
      return null;
    const { requestId, ...scope } = row,
      request = parseTempleParticipantDefaultRequest({
        ...scope,
        // The legacy internal parser remains strict. This placeholder validates
        // only the other fields; null remains null in the new bootstrap request.
        templeId: scope.templeId === null ? scope.ritualId : scope.templeId,
      });
    return request
      ? Object.freeze({
          ...request,
          requestId,
          templeId: row.templeId as string | null,
        })
      : null;
  } catch {
    return null;
  }
}

/** Required forms only; scope and authority belong to the separate context response. */
export interface TempleContextProjection {
  readonly version: 1;
  readonly roles: readonly TempleDefaultRole[];
}
const utf8 = new TextEncoder();

/** Derive the maximum legal canonical projection bytes from the actual owned profile requirements. */
export function templeContextProjectionMaxBytes(
  schema: RitualParticipantBindingSchema,
): number {
  serializeRitualParticipantBindingSchema(schema);
  let textUnits = 0;
  const roles = schema.roles.map(({ role, title, grammar }) => {
    textUnits += (title ? 256 : 0) + (grammar ? 5 * 256 : 0);
    return {
      role,
      needs: { title, grammar },
      binding: {
        kind: "holder",
        ...(title ? { title: "" } : {}),
        ...(grammar
          ? {
              pronouns: {
                subject: "",
                object: "",
                possessiveDeterminer: "",
                possessivePronoun: "",
                reflexive: "",
                verbAgreement: "singular-verb",
              },
            }
          : {}),
      },
    };
  });
  // Legal visible forms have no controls or lone surrogates: three UTF8 bytes
  // per UTF16 unit bounds both non-ASCII text and JSON quote/backslash escaping.
  return (
    utf8.encode(JSON.stringify({ version: 1, roles })).byteLength +
    textUnits * 3
  );
}
function ownRoles(value: unknown, length: number): readonly unknown[] | null {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length !== length ||
    Reflect.ownKeys(value).length !== length + 1
  )
    return null;
  const roles: unknown[] = [];
  for (let i = 0; i < length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor?.enumerable || !("value" in descriptor)) return null;
    roles.push(descriptor.value);
  }
  return roles;
}
function projection(
  value: unknown,
  schema: RitualParticipantBindingSchema,
): TempleContextProjection | null {
  const row = readRitualWireRecord(value);
  if (!ritualWireKeys(row, ["version", "roles"]) || row.version !== 1)
    return null;
  const input = ownRoles(row.roles, schema.roles.length);
  if (!input) return null;
  const roles: TempleDefaultRole[] = [];
  for (let i = 0; i < input.length; i++) {
    const requirement = schema.roles[i],
      role = readRitualWireRecord(input[i]);
    if (
      !ritualWireKeys(role, ["role", "needs", "binding"]) ||
      role.role !== requirement.role
    )
      return null;
    const needs = readRitualWireRecord(role.needs),
      binding = readRitualWireRecord(role.binding);
    if (
      !ritualWireKeys(needs, ["title", "grammar"]) ||
      needs.title !== requirement.title ||
      needs.grammar !== requirement.grammar ||
      !binding
    )
      return null;
    let owned: TempleDefaultBinding;
    if (binding.kind === "none" || binding.kind === "unassigned") {
      if (
        !ritualWireKeys(binding, ["kind"]) ||
        (binding.kind === "unassigned" &&
          !isBindableRitualMappingRole(requirement.role))
      )
        return null;
      owned = Object.freeze({ kind: binding.kind });
    } else if (binding.kind === "holder") {
      if (
        !isBindableRitualMappingRole(requirement.role) ||
        !ritualWireKeys(binding, [
          "kind",
          ...(requirement.title ? ["title"] : []),
          ...(requirement.grammar ? ["pronouns"] : []),
        ])
      )
        return null;
      const title =
        !requirement.title || binding.title === null
          ? null
          : parseEnglishParticipantTitle(binding.title);
      const pronouns =
        !requirement.grammar || binding.pronouns === null
          ? null
          : parseEnglishParticipantPronouns(binding.pronouns);
      if (
        (requirement.title && binding.title !== null && title === null) ||
        (requirement.grammar && binding.pronouns !== null && pronouns === null)
      )
        return null;
      owned = Object.freeze({
        kind: "holder",
        ...(requirement.title ? { title } : {}),
        ...(requirement.grammar ? { pronouns } : {}),
      });
    } else return null;
    roles.push(
      Object.freeze({
        role: requirement.role,
        needs: Object.freeze({
          title: requirement.title,
          grammar: requirement.grammar,
        }),
        binding: owned,
      }),
    );
  }
  return Object.freeze({ version: 1, roles: Object.freeze(roles) });
}
/** Validate exact received JSON after its hash is verified; duplicate keys and partial grammar fail as a whole. */
export function parseTempleContextProjection(
  source: unknown,
  schema: RitualParticipantBindingSchema,
): TempleContextProjection | null {
  try {
    const limit = templeContextProjectionMaxBytes(schema);
    if (
      typeof source !== "string" ||
      source.length > limit ||
      utf8.encode(source).byteLength > limit
    )
      return null;
    return projection(parseUniqueRitualJson(source), schema);
  } catch {
    return null;
  }
}
/** Canonical server serialization owns only the minimal fields, never assignment provenance or directory values. */
export function serializeTempleContextProjection(
  roles: readonly TempleDefaultRole[],
  schema: RitualParticipantBindingSchema,
): string {
  try {
    serializeRitualParticipantBindingSchema(schema);
    const owned = projection({ version: 1, roles }, schema);
    if (!owned) throw new TypeError();
    const result = JSON.stringify(owned);
    if (
      utf8.encode(result).byteLength > templeContextProjectionMaxBytes(schema)
    )
      throw new TypeError();
    return result;
  } catch {
    throw new TypeError("Invalid temple context projection");
  }
}

/** A reading-session authorization, separate from all content/source permissions. */
export interface TempleContextAuthorization {
  readonly version: 1;
  readonly leaseId: string;
  readonly ownerId: string;
  readonly templeId: string;
  readonly ritualId: string;
  readonly locale: "en";
  readonly contentSha256: string;
  readonly contextIdentity: string;
  readonly withdrawalIdentity: string;
  readonly contextSha256: string;
  readonly checkedAtMs: number;
  readonly respondedAtMs: number;
  readonly expiresAtMs: number;
}
/** Bound metadata contains no participant, enrollment, office or counter identifiers. */
export interface TempleContextResponseScope {
  readonly version: 1;
  readonly requestId: string;
  readonly ownerId: string;
  readonly templeId: string | null;
  readonly ritualId: string;
  readonly locale: "en";
  readonly contentSha256: string;
}
export type TempleContextResponse = TempleContextResponseScope &
  (
    | {
        readonly kind: "available";
        readonly templeId: string;
        readonly contextJson: string;
        readonly authorization: TempleContextAuthorization;
      }
    | {
        readonly kind: "temple-selection-required";
        readonly templeId: null;
        readonly temples: readonly {
          readonly templeId: string;
          readonly name: string;
        }[];
      }
    | {
        readonly kind:
          | "authentication-required"
          | "denied"
          | "content-changed"
          | "unavailable";
      }
  );
/** Picker names are SQL text without a length constraint: bound the complete wire reply, never truncate. */
export const TEMPLE_CONTEXT_PICKER_MAX_BYTES = 64 * 1024;
export const TEMPLE_CONTEXT_PICKER_MAX_ENTRIES = 128;
/** The projection is itself JSON embedded as a string: escaping can double its encoded bytes. */
export function templeContextResponseMaxBytes(
  schema: RitualParticipantBindingSchema,
): number {
  return Math.max(
    TEMPLE_CONTEXT_PICKER_MAX_BYTES,
    templeContextProjectionMaxBytes(schema) * 2 + 4096,
  );
}

import type { RitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { serializeRitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { canonicalRole } from "../doc/ritualRoles";
import {
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import {
  CANONICAL_OFFICE_MAPPING_VERSION,
  canonicalOfficeForRole,
} from "./canonicalOfficeMapping";
import { isTempleOfficerKey } from "./officerKeys";

/** Mapping-only vocabulary; never narrow the existing office/history predicate. */
export const NON_BINDABLE_RITUAL_ROLES = Object.freeze([
  "all",
  "candidate",
  "aspirant",
  "member",
] as const);
export const CONFIGURED_OFFICE_MAPPING_VERSION = "configured-office-v1";
export const RITUAL_OFFICE_MAPPING_MAX_REVISION = 2_147_483_647;
export const RITUAL_OFFICE_MAPPING_MAX_BYTES = 8192;
const reserved = new Set<string>(NON_BINDABLE_RITUAL_ROLES);
const owned = new WeakSet<object>();
const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

/** Canonical deliberate deviations only; absent keys retain the closed default. */
export type RitualOfficeOverrides = Readonly<Record<string, string | null>>;
/** Current configuration only, not mapping history, participant data or an access grant. */
export interface StoredRitualOfficeMapping {
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly bindingSchemaSha256: string | null;
  readonly overrides: RitualOfficeOverrides;
}
/** Fresh internal role-to-office map; never return this office vocabulary on the context wire. */
export type RitualOfficeResolution =
  | {
      readonly ok: true;
      readonly mapping:
        | typeof CANONICAL_OFFICE_MAPPING_VERSION
        | typeof CONFIGURED_OFFICE_MAPPING_VERSION;
      readonly offices: ReadonlyMap<string, string | null>;
    }
  | { readonly ok: false; readonly code: "MAPPING_STALE" | "INVALID_MAPPING" };

/** Explicit participant exclusions are separate from labels and plural-looking custom keys. */
export function isBindableRitualMappingRole(role: string): boolean {
  return (
    /^[A-Za-z][A-Za-z0-9]*$/.test(role) &&
    canonicalRole(role) === role &&
    !reserved.has(role)
  );
}
/** A custom canonical office is valid before its first appointment, excluding participant-only keys. */
export function isRitualMappingOffice(office: unknown): office is string {
  return isTempleOfficerKey(office) && !reserved.has(office);
}

/** Own and normalize a bounded dictionary without invoking accessors or accepting aliases/no-ops. */
export function parseRitualOfficeOverrides(
  value: unknown,
): RitualOfficeOverrides | null {
  try {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    )
      return null;
    const keys = Reflect.ownKeys(value);
    if (keys.length > 64) return null;
    const entries: [string, string | null][] = [];
    for (const key of keys) {
      if (typeof key !== "string" || !isBindableRitualMappingRole(key))
        return null;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable || !("value" in descriptor)) return null;
      const target: unknown = descriptor.value;
      if (target !== null && !isRitualMappingOffice(target)) return null;
      if (target === canonicalOfficeForRole(key)) return null;
      entries.push([key, target]);
    }
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const result = Object.freeze(Object.fromEntries(entries));
    return new TextEncoder().encode(JSON.stringify(result)).byteLength <=
      RITUAL_OFFICE_MAPPING_MAX_BYTES
      ? result
      : null;
  } catch {
    return null;
  }
}

/** Unknown/future/corrupt rows must not be silently reset by an older implementation. */
export function parseStoredRitualOfficeMapping(
  value: unknown,
): StoredRitualOfficeMapping | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, [
        "schemaVersion",
        "revision",
        "bindingSchemaSha256",
        "overrides",
      ]) ||
      row.schemaVersion !== 1 ||
      typeof row.revision !== "number" ||
      !Number.isInteger(row.revision) ||
      row.revision < 1 ||
      row.revision > RITUAL_OFFICE_MAPPING_MAX_REVISION
    )
      return null;
    const overrides = parseRitualOfficeOverrides(row.overrides);
    if (!overrides) return null;
    if (
      Object.keys(overrides).length === 0
        ? row.bindingSchemaSha256 !== null
        : !hash(row.bindingSchemaSha256)
    )
      return null;
    const parsed: StoredRitualOfficeMapping = Object.freeze({
      schemaVersion: 1,
      revision: row.revision,
      bindingSchemaSha256: row.bindingSchemaSha256 as string | null,
      overrides,
    });
    owned.add(parsed);
    return parsed;
  } catch {
    return null;
  }
}

/** Effective semantic state equality supports multi-admin complete-state retry confirmation. */
export function equalRitualOfficeMappingState(
  current: StoredRitualOfficeMapping | null,
  overrides: RitualOfficeOverrides,
  currentSchemaSha256: string,
): boolean {
  const nonempty = Object.keys(overrides).length > 0;
  return (
    (current?.bindingSchemaSha256 ?? null) ===
      (nonempty ? currentSchemaSha256 : null) &&
    JSON.stringify(current?.overrides ?? {}) === JSON.stringify(overrides)
  );
}

/** Fresh canonical identity map; callers own it and must keep it internal. */
export function canonicalRitualRoleOffices(
  schema: RitualParticipantBindingSchema,
): Map<string, string | null> {
  serializeRitualParticipantBindingSchema(schema);
  return new Map(
    schema.roles.map(({ role }) => [role, canonicalOfficeForRole(role)]),
  );
}

/** One fresh map must drive holder loading, projection, freshness and private provenance together. */
export function resolveRitualOfficeMapping(
  schema: RitualParticipantBindingSchema,
  currentSchemaSha256: string,
  mapping: StoredRitualOfficeMapping | null,
): RitualOfficeResolution {
  serializeRitualParticipantBindingSchema(schema);
  if (!hash(currentSchemaSha256))
    throw new TypeError("Invalid office mapping applicability identity");
  if (mapping && !owned.has(mapping))
    return Object.freeze({ ok: false, code: "INVALID_MAPPING" });
  const configured =
    mapping !== null && Object.keys(mapping.overrides).length > 0;
  if (configured && mapping.bindingSchemaSha256 !== currentSchemaSha256)
    return Object.freeze({ ok: false, code: "MAPPING_STALE" });
  const roles = new Set(schema.roles.map(({ role }) => role));
  if (
    mapping &&
    Object.keys(mapping.overrides).some((role) => !roles.has(role))
  )
    return Object.freeze({ ok: false, code: "INVALID_MAPPING" });
  const offices = canonicalRitualRoleOffices(schema);
  if (mapping)
    for (const [role, office] of Object.entries(mapping.overrides))
      offices.set(role, office);
  return Object.freeze({
    ok: true,
    mapping: configured
      ? CONFIGURED_OFFICE_MAPPING_VERSION
      : CANONICAL_OFFICE_MAPPING_VERSION,
    offices,
  });
}

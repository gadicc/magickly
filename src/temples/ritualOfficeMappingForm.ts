import { canonicalRole } from "../doc/ritualRoles";
import {
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { canonicalOfficeForRole } from "./canonicalOfficeMapping";
import {
  isBindableRitualMappingRole,
  parseRitualOfficeOverrides,
  RITUAL_OFFICE_MAPPING_MAX_REVISION,
  type RitualOfficeOverrides,
} from "./ritualOfficeMapping";
import {
  parseSaveRitualOfficeMapping,
  type SaveRitualOfficeMapping,
} from "./ritualOfficeMappingCommands";
import type { OpenCurrentRitualOfficeMapping } from "./ritualOfficeMappingOpen";
import type { RitualOfficeMappingSnapshot } from "./ritualOfficeMappingSql";

const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
function ownedArray(value: unknown, maximum = 64): unknown[] | null {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length > maximum
  )
    return null;
  if (Reflect.ownKeys(value).length !== value.length + 1) return null;
  const result: unknown[] = [];
  for (let i = 0; i < value.length; i++) {
    const d = Object.getOwnPropertyDescriptor(value, String(i));
    if (!d?.enumerable || !("value" in d)) return null;
    result.push(d.value);
  }
  return result;
}
/** Own all private snapshot data before adoption; a response never changes scope or lowers the revision floor. */
export function parseBoundRitualOfficeMappingSnapshot(
  value: unknown,
  scope: OpenCurrentRitualOfficeMapping,
  minimumRevision: number,
): RitualOfficeMappingSnapshot | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, [
        "version",
        "templeId",
        "ritualId",
        "locale",
        "contentSha256",
        "bindingSchemaSha256",
        "storedBindingSchemaSha256",
        "revision",
        "status",
        "overrides",
        "removedRoles",
        "roles",
      ]) ||
      row.version !== 1 ||
      row.templeId !== scope.templeId ||
      row.ritualId !== scope.ritualId ||
      row.locale !== scope.locale ||
      !hash(row.contentSha256) ||
      !hash(row.bindingSchemaSha256) ||
      typeof row.revision !== "number" ||
      !Number.isInteger(row.revision) ||
      row.revision < Math.max(0, minimumRevision) ||
      row.revision > RITUAL_OFFICE_MAPPING_MAX_REVISION
    )
      return null;
    const overrides = parseRitualOfficeOverrides(row.overrides),
      rawRoles = ownedArray(row.roles, Number.POSITIVE_INFINITY),
      removed = ownedArray(row.removedRoles);
    if (!overrides || !rawRoles || !removed) return null;
    const roles: RitualOfficeMappingSnapshot["roles"][number][] = [];
    let previous = "";
    for (const raw of rawRoles) {
      const role = readRitualWireRecord(raw);
      if (
        !ritualWireKeys(role, ["role", "bindable", "defaultOffice"]) ||
        typeof role.role !== "string" ||
        !/^[A-Za-z][A-Za-z0-9]*$/.test(role.role) ||
        canonicalRole(role.role) !== role.role ||
        role.role <= previous ||
        role.bindable !== isBindableRitualMappingRole(role.role) ||
        role.defaultOffice !== canonicalOfficeForRole(role.role)
      )
        return null;
      roles.push(
        Object.freeze({
          role: role.role,
          bindable: role.bindable as boolean,
          defaultOffice: role.defaultOffice as string | null,
        }),
      );
      previous = role.role;
    }
    const nonempty = Object.keys(overrides).length > 0;
    if (
      nonempty &&
      (row.revision === 0 || !hash(row.storedBindingSchemaSha256))
    )
      return null;
    const status =
      !nonempty && row.storedBindingSchemaSha256 === null
        ? "default"
        : nonempty && row.storedBindingSchemaSha256 === row.bindingSchemaSha256
          ? "current"
          : nonempty && hash(row.storedBindingSchemaSha256)
            ? "stale"
            : null;
    if (!status || row.status !== status) return null;
    const keys = new Set(roles.map((r) => r.role)),
      expectedRemoved = Object.keys(overrides).filter((key) => !keys.has(key));
    if (
      removed.length !== expectedRemoved.length ||
      removed.some((key, i) => key !== expectedRemoved[i]) ||
      (status !== "stale" && removed.length !== 0)
    )
      return null;
    return Object.freeze({
      version: 1,
      templeId: scope.templeId,
      ritualId: scope.ritualId,
      locale: scope.locale,
      contentSha256: row.contentSha256,
      bindingSchemaSha256: row.bindingSchemaSha256,
      storedBindingSchemaSha256: row.storedBindingSchemaSha256 as string | null,
      revision: row.revision,
      status,
      overrides,
      roles: Object.freeze(roles),
      removedRoles: Object.freeze(expectedRemoved),
    });
  } catch {
    return null;
  }
}
/** Current-state opening has its own exact envelope; it cannot silently adopt a save response. */
export function parseRitualOfficeMappingOpenReply(
  value: unknown,
  scope: OpenCurrentRitualOfficeMapping,
  floor: number,
): RitualOfficeMappingSnapshot | null {
  try {
    const row = readRitualWireRecord(value);
    return ritualWireKeys(row, ["ok", "snapshot"]) && row.ok === true
      ? parseBoundRitualOfficeMappingSnapshot(row.snapshot, scope, floor)
      : null;
  } catch {
    return null;
  }
}
/** Matching whole state confirms current settings, never which administrator or attempt wrote them. */
export function parseRitualOfficeMappingSaveReply(
  value: unknown,
  scope: OpenCurrentRitualOfficeMapping,
  floor: number,
  request: SaveRitualOfficeMapping,
): RitualOfficeMappingSnapshot | null {
  try {
    const row = readRitualWireRecord(value);
    if (
      !ritualWireKeys(row, ["ok", "snapshot", "unchanged"]) ||
      row.ok !== true ||
      typeof row.unchanged !== "boolean"
    )
      return null;
    const snapshot = parseBoundRitualOfficeMappingSnapshot(
      row.snapshot,
      scope,
      Math.max(floor, request.expectedRevision),
    );
    if (
      !snapshot ||
      snapshot.status === "stale" ||
      snapshot.contentSha256 !== request.expectedContentSha256 ||
      snapshot.bindingSchemaSha256 !== request.bindingSchemaSha256 ||
      JSON.stringify(snapshot.overrides) !==
        JSON.stringify(request.overrides) ||
      (!row.unchanged && snapshot.revision !== request.expectedRevision + 1)
    )
      return null;
    return snapshot;
  } catch {
    return null;
  }
}
/** Local invalid custom keys remain visible and dirty until corrected or explicitly discarded. */
export type RitualOfficeMappingForm = Record<
  string,
  { choice: "standard" | "none" | "office" | "custom"; office: string }
>;
export function ritualOfficeMappingForm(
  snapshot: RitualOfficeMappingSnapshot,
): RitualOfficeMappingForm {
  return Object.fromEntries(
    snapshot.roles
      .filter((r) => r.bindable)
      .map(({ role }) => {
        const own = Object.hasOwn(snapshot.overrides, role),
          office = snapshot.overrides[role];
        return [
          role,
          {
            choice: !own
              ? "standard"
              : office === null
                ? "none"
                : canonicalOfficeForRole(office) === office
                  ? "office"
                  : "custom",
            office: office ?? "",
          },
        ];
      }),
  );
}
/** Normalize selecting a role's canonical office to Standard and reject partial/removed-role drafts. */
export function ritualOfficeOverridesFromForm(
  form: RitualOfficeMappingForm,
  snapshot: RitualOfficeMappingSnapshot,
): RitualOfficeOverrides | null {
  const roles = snapshot.roles.filter((r) => r.bindable);
  if (Object.keys(form).length !== roles.length) return null;
  const entries: [string, string | null][] = [];
  for (const { role, defaultOffice } of roles) {
    const field = Object.hasOwn(form, role) ? form[role] : null;
    if (
      !field ||
      !["standard", "none", "office", "custom"].includes(field.choice)
    )
      return null;
    if (field.choice === "standard") continue;
    const office = field.choice === "none" ? null : field.office;
    if (office === defaultOffice) continue;
    entries.push([role, office]);
  }
  return parseRitualOfficeOverrides(Object.fromEntries(entries));
}
/** Exact pinned state-setting request; stale acknowledgement is a separate explicit UI prerequisite. */
export function ritualOfficeMappingRequest(
  scope: OpenCurrentRitualOfficeMapping,
  snapshot: RitualOfficeMappingSnapshot,
  form: RitualOfficeMappingForm,
): SaveRitualOfficeMapping | null {
  const overrides = ritualOfficeOverridesFromForm(form, snapshot);
  return (
    overrides &&
    parseSaveRitualOfficeMapping({
      ...scope,
      expectedContentSha256: snapshot.contentSha256,
      bindingSchemaSha256: snapshot.bindingSchemaSha256,
      expectedRevision: snapshot.revision,
      overrides,
    })
  );
}

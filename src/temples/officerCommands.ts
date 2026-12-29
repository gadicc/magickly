import {
  hasVisibleRitualText,
  isWellFormedRitualText,
} from "../doc/ritualUnicode";
import { isUuidV7 } from "../lib/ids";
import { isTempleOfficerKey } from "./officerKeys";

/** Complete term values avoid patch-order ambiguity inside an atomic roster batch. */
export interface OfficerTermCommand {
  kind: "addTerm" | "correctTerm";
  id: string;
  label: string;
  timeZone: string;
  startsAt: string;
  endsAt: string | null;
}

/** NULL bounds explicitly inherit from the parent installation term. */
export type OfficerOperation =
  | OfficerTermCommand
  | {
      kind: "appoint";
      id: string;
      termId: string;
      membershipId: string;
      office: string;
      startsAt: string | null;
      endsAt: string | null;
    }
  | {
      kind: "correctAppointment";
      id: string;
      startsAt: string | null;
      endsAt: string | null;
    }
  | { kind: "withdrawAppointment"; id: string }
  | { kind: "voidTerm" | "voidAppointment"; id: string; reason: string };

/** Persist an unchanged request for retries; identity is verified separately by the server. */
export interface OfficerBatchRequest {
  version: 1;
  operationId: string;
  expectedActorId: string;
  /** Canonical temple UUID or an exact existing route alias, resolved before hashing. */
  templeId: string;
  expectedRevision: number;
  note: string | null;
  operations: readonly OfficerOperation[];
}

/** Transport-neutral parsing failure; never includes submitted private labels or notes. */
export class InvalidOfficerCommand extends TypeError {
  readonly code = "INVALID_REQUEST";
  constructor(message = "Invalid officer command request") {
    super(message);
  }
}

export const OFFICER_BATCH_MAX_BYTES = 64 * 1024;
const invalid = (): never => {
  throw new InvalidOfficerCommand();
};
const canonicalUuid = (value: unknown): value is string =>
  isUuidV7(value) && value === value.toLowerCase();

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return invalid();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return invalid();
  return value as Record<string, unknown>;
}
function keys(
  row: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
) {
  const allowed = new Set([...required, ...optional]);
  if (
    Reflect.ownKeys(row).some(
      (key) => typeof key !== "string" || !allowed.has(key),
    ) ||
    required.some((key) => !Object.hasOwn(row, key))
  )
    invalid();
}
function uuid(value: unknown): string {
  return canonicalUuid(value) ? value : invalid();
}
function text(value: unknown, max: number, multiline = false): string {
  if (
    typeof value !== "string" ||
    value.length > max ||
    value.includes("\0") ||
    !isWellFormedRitualText(value) ||
    !hasVisibleRitualText(value)
  )
    return invalid();
  const controls = multiline ? value.replace(/\r\n|\n/g, "") : value;
  if (
    /[\p{Cc}\u2028\u2029]/u.test(controls) ||
    /[\u202A-\u202E\u2066-\u2069]/u.test(value)
  )
    return invalid();
  return value;
}
function instant(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/.test(
      value,
    )
  )
    return invalid();
  const milliseconds = Date.parse(value);
  if (
    !Number.isFinite(milliseconds) ||
    new Date(milliseconds).toISOString() !== value
  )
    return invalid();
  return value;
}
const inheritedInstant = (value: unknown) =>
  value === null ? null : instant(value);
/** Named-zone syntax independent of the device's time-zone database; preserves accepted case. */
export function isOfficerTimeZoneSyntax(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 64 &&
    /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(value) &&
    !/^(?:UTC[+-]|GMT[+-](?!0$))/i.test(value)
  );
}
function zone(value: unknown): string {
  const name = text(value, 64);
  // Preserve accepted names/case for retry identity. Bare numeric offsets aren't named zones.
  if (!isOfficerTimeZoneSyntax(name)) return invalid();
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
  } catch {
    return invalid();
  }
  return name;
}
/** Shared exact named-zone policy for command parsing and civil-time forms. */
export function isOfficerTimeZone(value: unknown): value is string {
  try {
    zone(value);
    return true;
  } catch {
    return false;
  }
}

function office(value: unknown): string {
  return isTempleOfficerKey(value) ? value : invalid();
}
function operation(value: unknown): OfficerOperation {
  const row = record(value);
  switch (row.kind) {
    case "addTerm":
    case "correctTerm": {
      keys(row, ["kind", "id", "label", "timeZone", "startsAt", "endsAt"]);
      return {
        kind: row.kind,
        id: uuid(row.id),
        label: text(row.label, 120),
        timeZone: zone(row.timeZone),
        startsAt: instant(row.startsAt),
        endsAt: inheritedInstant(row.endsAt),
      };
    }
    case "appoint": {
      keys(row, [
        "kind",
        "id",
        "termId",
        "membershipId",
        "office",
        "startsAt",
        "endsAt",
      ]);
      return {
        kind: row.kind,
        id: uuid(row.id),
        termId: uuid(row.termId),
        membershipId: uuid(row.membershipId),
        office: office(row.office),
        startsAt: inheritedInstant(row.startsAt),
        endsAt: inheritedInstant(row.endsAt),
      };
    }
    case "correctAppointment": {
      keys(row, ["kind", "id", "startsAt", "endsAt"]);
      return {
        kind: row.kind,
        id: uuid(row.id),
        startsAt: inheritedInstant(row.startsAt),
        endsAt: inheritedInstant(row.endsAt),
      };
    }
    case "withdrawAppointment": {
      keys(row, ["kind", "id"]);
      return { kind: row.kind, id: uuid(row.id) };
    }
    case "voidTerm":
    case "voidAppointment": {
      keys(row, ["kind", "id", "reason"]);
      return {
        kind: row.kind,
        id: uuid(row.id),
        reason: text(row.reason, 500, true),
      };
    }
    default:
      return invalid();
  }
}

/**
 * Parse a bounded v1 batch into newly owned, consistently ordered data. This is
 * syntax only: the service still resolves/authenticates the temple, derives user
 * identity from enrollments and validates the complete final graph under locks.
 * No current time, cancellation/void timestamps, user IDs or lock facts are accepted.
 */
export function parseOfficerBatch(input: unknown): OfficerBatchRequest {
  const row = record(input);
  keys(
    row,
    [
      "version",
      "operationId",
      "expectedActorId",
      "templeId",
      "expectedRevision",
      "operations",
    ],
    ["note"],
  );
  if (
    row.version !== 1 ||
    typeof row.expectedRevision !== "number" ||
    !Number.isSafeInteger(row.expectedRevision) ||
    row.expectedRevision < 0 ||
    !Array.isArray(row.operations) ||
    row.operations.length < 1 ||
    row.operations.length > 50
  )
    return invalid();
  // Match existing exact route resolution, including legacy string aliases.
  const templeId = row.templeId;
  if (
    typeof templeId !== "string" ||
    !templeId.length ||
    templeId.length > 200 ||
    templeId.includes("\0") ||
    !isWellFormedRitualText(templeId)
  )
    return invalid();
  const operations: OfficerOperation[] = [],
    seen = new Set<string>();
  for (const value of row.operations) {
    const parsed = operation(value);
    const entity =
      parsed.kind === "addTerm" ||
      parsed.kind === "correctTerm" ||
      parsed.kind === "voidTerm"
        ? "term"
        : "appointment";
    const key = `${entity}:${parsed.id}`;
    if (seen.has(key))
      throw new InvalidOfficerCommand("Duplicate officer operation");
    seen.add(key);
    operations.push(parsed);
  }
  const result: OfficerBatchRequest = {
    version: 1,
    operationId: uuid(row.operationId),
    expectedActorId: uuid(row.expectedActorId),
    templeId,
    expectedRevision: row.expectedRevision + 0,
    note:
      Object.hasOwn(row, "note") && row.note !== null
        ? text(row.note, 500, true)
        : null,
    operations,
  };
  // This bounds parsed data; the transport must independently bound the raw body before decoding.
  if (
    new TextEncoder().encode(JSON.stringify(result)).byteLength >
    OFFICER_BATCH_MAX_BYTES
  )
    return invalid();
  return result;
}

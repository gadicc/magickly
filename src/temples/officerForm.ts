import { isUuidV7 } from "../lib/ids";
import {
  type OfficerCivilChoice,
  resolveOfficerCivilTime,
} from "./officerCivilTime";
import {
  isOfficerTimeZone,
  type OfficerBatchRequest,
  type OfficerOperation,
  parseOfficerBatch,
} from "./officerCommands";

/** Unedited bounds keep exact UTC bytes; only an edited civil field is resolved again. */
export type OfficerDateField =
  | { instant: string }
  | { civil: string; timeZone: string; chosenInstant?: string };

/** Draft dates plus explicit parent-zone metadata, discarded before canonical publication. */
export type OfficerFormOperation =
  | (Omit<
      Extract<OfficerOperation, { kind: "addTerm" | "correctTerm" }>,
      "startsAt" | "endsAt"
    > & {
      startsAt: OfficerDateField;
      endsAt: OfficerDateField | null;
    })
  | (Omit<
      Extract<OfficerOperation, { kind: "appoint" }>,
      "startsAt" | "endsAt"
    > & {
      timeZone: string;
      startsAt: OfficerDateField | null;
      endsAt: OfficerDateField | null;
    })
  | (Omit<
      Extract<OfficerOperation, { kind: "correctAppointment" }>,
      "startsAt" | "endsAt"
    > & {
      termId: string;
      timeZone: string;
      startsAt: OfficerDateField | null;
      endsAt: OfficerDateField | null;
    })
  | Extract<
      OfficerOperation,
      { kind: "withdrawAppointment" | "voidTerm" | "voidAppointment" }
    >;

/** One preparation attempt; a new attempt receives a new client-generated operation ID. */
export interface OfficerFormBatch
  extends Omit<OfficerBatchRequest, "operations"> {
  operations: readonly OfficerFormOperation[];
}

/** Safe field feedback contains no submitted labels, notes or member information. */
export type OfficerFormResult =
  | { ok: true; request: OfficerBatchRequest }
  | { ok: false; code: "INVALID_REQUEST" }
  | {
      ok: false;
      code: "INVALID_TIME";
      operationIndex: number;
      field: "startsAt" | "endsAt";
      reason: Exclude<
        ReturnType<typeof resolveOfficerCivilTime>,
        { ok: true }
      >["code"];
      choices?: readonly OfficerCivilChoice[];
    };

const placeholder = "2000-01-01T00:00:00.000Z";
class InvalidForm extends Error {}
function invalid(): never {
  throw new InvalidForm();
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalid();
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") invalid();
    const property = Object.getOwnPropertyDescriptor(value, key)!;
    if (!Object.hasOwn(property, "value") || !property.enumerable) invalid();
  }
  return value as Record<string, unknown>;
}
function dateField(value: unknown): OfficerDateField {
  const row = record(value);
  const keys = Object.keys(row);
  if (keys.length === 1 && keys[0] === "instant") {
    if (typeof row.instant !== "string" || row.instant.length !== 24) invalid();
    return { instant: row.instant };
  }
  if (
    keys.some((key) => !["civil", "timeZone", "chosenInstant"].includes(key)) ||
    typeof row.civil !== "string" ||
    row.civil.length > 32 ||
    typeof row.timeZone !== "string" ||
    row.timeZone.length > 64 ||
    (Object.hasOwn(row, "chosenInstant") &&
      (typeof row.chosenInstant !== "string" ||
        row.chosenInstant.length !== 24))
  )
    invalid();
  return {
    civil: row.civil,
    timeZone: row.timeZone,
    ...(Object.hasOwn(row, "chosenInstant")
      ? { chosenInstant: row.chosenInstant as string }
      : {}),
  };
}
const dateOperation = (kind: unknown) =>
  ["addTerm", "correctTerm", "appoint", "correctAppointment"].includes(
    kind as string,
  );
const appointmentOperation = (kind: unknown) =>
  kind === "appoint" || kind === "correctAppointment";

/**
 * Convert a bounded local-date draft into the existing owned command syntax.
 * Pure preparation grants no access and performs no current-history lookup.
 * Appointment drafts include termId and timeZone presentation metadata; the
 * writer still checks identity, complete history, grants and expected revision.
 */
export function prepareOfficerForm(input: unknown): OfficerFormResult {
  try {
    const row = record(input);
    if (
      !Array.isArray(row.operations) ||
      row.operations.length < 1 ||
      row.operations.length > 50
    )
      invalid();
    const source = row.operations.map(record);
    const dates = source.map((operation) => {
      if (!dateOperation(operation.kind)) return null;
      return {
        startsAt:
          operation.startsAt === null ? null : dateField(operation.startsAt),
        endsAt: operation.endsAt === null ? null : dateField(operation.endsAt),
      };
    });
    // Delegate every canonical key, ID, label, size and operation rule to the
    // existing parser before spending time on timezone resolution.
    const syntax = parseOfficerBatch({
      ...row,
      operations: source.map((operation, index) => {
        const result = { ...operation };
        if (appointmentOperation(operation.kind)) {
          if (
            !isOfficerTimeZone(operation.timeZone) ||
            !isUuidV7(operation.termId) ||
            operation.termId !== (operation.termId as string).toLowerCase()
          )
            invalid();
          delete result.timeZone;
          if (operation.kind === "correctAppointment") delete result.termId;
        }
        const bounds = dates[index];
        if (bounds)
          for (const field of ["startsAt", "endsAt"] as const) {
            const value = bounds[field];
            result[field] =
              value === null
                ? null
                : "instant" in value
                  ? value.instant
                  : placeholder;
          }
        return result;
      }),
    });
    const termZones = new Map(
      syntax.operations.flatMap((operation) =>
        operation.kind === "addTerm" || operation.kind === "correctTerm"
          ? [[operation.id, operation.timeZone] as const]
          : [],
      ),
    );
    for (let index = 0; index < syntax.operations.length; index++) {
      const operation = syntax.operations[index],
        bounds = dates[index];
      if (!bounds || !("startsAt" in operation)) continue;
      const original = source[index];
      const timeZone = original.timeZone;
      if (
        appointmentOperation(operation.kind) &&
        termZones.has(original.termId as string) &&
        termZones.get(original.termId as string) !== timeZone
      )
        invalid();
      for (const field of ["startsAt", "endsAt"] as const) {
        const value = bounds[field];
        if (value === null || "instant" in value) continue;
        if (value.timeZone !== timeZone) invalid();
        const resolved = resolveOfficerCivilTime(value);
        if (!resolved.ok)
          return {
            ok: false,
            code: "INVALID_TIME",
            operationIndex: index,
            field,
            reason: resolved.code,
            ...(resolved.code === "AMBIGUOUS_TIME"
              ? { choices: resolved.choices }
              : {}),
          };
        operation[field] = resolved.value.instant;
      }
    }
    return { ok: true, request: parseOfficerBatch(syntax) };
  } catch {
    return { ok: false, code: "INVALID_REQUEST" };
  }
}

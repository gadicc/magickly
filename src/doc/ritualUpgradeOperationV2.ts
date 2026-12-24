import { isUuidV7 } from "../lib/ids";
import { isWellFormedRitualText } from "./ritualUnicode";
import { prepareRitualUpgradeV2 } from "./ritualUpgradeV2";
import { parseSqlRitualWriteResult } from "./sqlEditorContract";
import type {
  SqlRitualWriteOutcome,
  SqlRitualWriteRequest,
} from "./sqlWriteContract";
import { serializeSqlWriteV4 } from "./sqlWriteTransportV4";

const format = "magickli-ritual-upgrade-operation";
export const RITUAL_UPGRADE_CONVERTER_V2 = "literal-v1-to-v2/1";
// Persisted record-v1 limits, independent of later editor/transport tuning.
const originalBytesV1 = 4 * 1024 * 1024;
const requestBytesV1 = 1024 * 1024;
// Record-v2 retains the v1 source limits and freezes its own title policy.
const titleUnitsV2 = 500;

/** Exact first-save request. Only record-v2 carries an explicit title repair. */
export type RitualUpgradeSaveRequestV2 = Readonly<
  Omit<Extract<SqlRitualWriteRequest, { kind: "save" }>, "version"> & {
    version: 4;
  }
>;

interface OperationBase {
  readonly format: typeof format;
  /** Viewing/saving account, independent of the ritual's creator. */
  readonly ownerId: string;
  readonly ritualId: string;
  readonly baseRevisionId: string;
  readonly baseVersion: number;
  /** Original saved TEXT, never regenerated from the candidate. */
  readonly originalSource: string;
  /** Diagnostic provenance; loading never reruns this converter. */
  readonly converterProfile: string;
  readonly createdAt: number;
}

type OperationPayload = OperationBase &
  (
    | {
        readonly version: 1;
        readonly request: RitualUpgradeSaveRequestV2 & {
          readonly title?: never;
        };
      }
    | {
        readonly version: 2;
        /** The only persisted candidate-source and chosen-title copies. */
        readonly request: RitualUpgradeSaveRequestV2 & {
          readonly title: string;
        };
      }
  );

/** Negative/unknown results retain pending; only an accepted response confirms. */
export type RitualUpgradeOperationV2 =
  | Readonly<OperationPayload & { state: "pending" }>
  | Readonly<
      OperationPayload & {
        state: "confirmed";
        /** This operation's accepted outcome, not the current server head. */
        outcome: Readonly<SqlRitualWriteOutcome>;
      }
    >;
export type PendingRitualUpgradeV2 = Extract<
  RitualUpgradeOperationV2,
  { state: "pending" }
>;
export type ConfirmedRitualUpgradeV2 = Extract<
  RitualUpgradeOperationV2,
  { state: "confirmed" }
>;

/** Primitive capture for one explicitly reviewed candidate and Save action. */
export interface RitualUpgradeOperationInputV2 {
  readonly ownerId: string;
  readonly ritualId: string;
  readonly baseRevisionId: string;
  readonly baseVersion: number;
  readonly originalSource: string;
  readonly candidateSource: string;
  readonly operationId: string;
  readonly createdAt: number;
  /** Presence captures an explicit repair; omission keeps source-only record-v1. */
  readonly replacementTitle?: string;
}

const baseFields = [
  "format",
  "version",
  "ownerId",
  "ritualId",
  "baseRevisionId",
  "baseVersion",
  "originalSource",
  "converterProfile",
  "createdAt",
  "request",
  "state",
];
const requestFields = [
  "version",
  "operationId",
  "expectedActorId",
  "kind",
  "ritualId",
  "expectedRevisionId",
  "expectedVersion",
  "source",
];
function data(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return (
    (prototype === Object.prototype || prototype === null) &&
    Reflect.ownKeys(value).every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      return (
        typeof key === "string" &&
        descriptor.enumerable &&
        Object.hasOwn(descriptor, "value")
      );
    })
  );
}
function fields(value: Record<string, unknown>, keys: readonly string[]) {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}
function id(value: unknown): value is string {
  return isUuidV7(value) && value === value.toLowerCase();
}
function integer(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    !Object.is(value, -0)
  );
}
function text(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !value.includes("\0") &&
    isWellFormedRitualText(value)
  );
}
function bounded(value: string, bytes: number): boolean {
  return (
    value.length <= bytes && new TextEncoder().encode(value).byteLength <= bytes
  );
}
function outcomeTimeV1(value: unknown): value is string {
  // SQL receipts use Date.toISOString(), including extended signed years.
  // Freeze that spelling for record-v1; never reuse a live wire-parser policy.
  if (
    typeof value !== "string" ||
    !/^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

/**
 * Capture supported recovery data, including currently unreadable request source.
 * Validate stable shape/bindings/budgets only: converter changes must not prevent
 * exact retry. This is data integrity, not proof of current access or fidelity.
 */
export function readRitualUpgradeOperationV2(
  value: unknown,
  ownerId: string,
  ritualId: string,
): RitualUpgradeOperationV2 | null {
  try {
    if (
      !data(value) ||
      (value.state !== "pending" && value.state !== "confirmed") ||
      !fields(
        value,
        value.state === "pending" ? baseFields : [...baseFields, "outcome"],
      ) ||
      value.format !== format ||
      (value.version !== 1 && value.version !== 2) ||
      !id(value.ownerId) ||
      value.ownerId !== ownerId ||
      !id(value.ritualId) ||
      value.ritualId !== ritualId ||
      !id(value.baseRevisionId) ||
      !integer(value.baseVersion) ||
      value.baseVersion === Number.MAX_SAFE_INTEGER ||
      !integer(value.createdAt) ||
      !text(value.originalSource) ||
      !bounded(value.originalSource, originalBytesV1) ||
      !text(value.converterProfile) ||
      value.converterProfile.length > 128 ||
      !data(value.request) ||
      !fields(
        value.request,
        value.version === 1 ? requestFields : [...requestFields, "title"],
      )
    )
      return null;
    const request = value.request;
    if (
      request.version !== 4 ||
      request.kind !== "save" ||
      !id(request.operationId) ||
      request.expectedActorId !== ownerId ||
      request.ritualId !== ritualId ||
      request.expectedRevisionId !== value.baseRevisionId ||
      !integer(request.expectedVersion) ||
      request.expectedVersion !== value.baseVersion ||
      !text(request.source) ||
      !bounded(request.source, requestBytesV1) ||
      (value.version === 2 &&
        (typeof request.title !== "string" ||
          request.title.length > titleUnitsV2 ||
          request.title.includes("\0") ||
          !isWellFormedRitualText(request.title)))
    )
      return null;
    const base: OperationBase & { readonly version: 1 | 2 } = {
      format,
      version: value.version,
      ownerId,
      ritualId,
      baseRevisionId: value.baseRevisionId,
      baseVersion: value.baseVersion,
      originalSource: value.originalSource,
      converterProfile: value.converterProfile,
      createdAt: value.createdAt,
    };
    const sourceRequest = {
      version: 4,
      operationId: request.operationId,
      expectedActorId: ownerId,
      kind: "save",
      ritualId,
      expectedRevisionId: value.baseRevisionId,
      expectedVersion: value.baseVersion,
      source: request.source,
    } as const;
    const record: OperationPayload =
      value.version === 1
        ? { ...base, version: 1, request: Object.freeze(sourceRequest) }
        : {
            ...base,
            version: 2,
            request: Object.freeze({
              ...sourceRequest,
              title: request.title as string,
            }),
          };
    if (value.state === "pending")
      return Object.freeze({ ...record, state: "pending" });
    if (
      !data(value.outcome) ||
      !fields(value.outcome, [
        "ritualId",
        "revisionId",
        "version",
        "updatedAt",
      ]) ||
      value.outcome.ritualId !== ritualId ||
      !id(value.outcome.revisionId) ||
      value.outcome.revisionId === base.baseRevisionId ||
      !integer(value.outcome.version) ||
      value.outcome.version !== base.baseVersion + 1 ||
      !outcomeTimeV1(value.outcome.updatedAt)
    )
      return null;
    return Object.freeze({
      ...record,
      state: "confirmed",
      outcome: Object.freeze({
        ritualId,
        revisionId: value.outcome.revisionId,
        version: value.outcome.version,
        updatedAt: value.outcome.updatedAt,
      }),
    });
  } catch {
    return null;
  }
}

/** Validate the CURRENT converter at insertion, never when loading/retrying. */
export function prepareRitualUpgradeOperationV2(
  input: RitualUpgradeOperationInputV2,
): PendingRitualUpgradeV2 | null {
  try {
    if (
      !data(input) ||
      !fields(input, [
        "ownerId",
        "ritualId",
        "baseRevisionId",
        "baseVersion",
        "originalSource",
        "candidateSource",
        "operationId",
        "createdAt",
        ...(Object.hasOwn(input, "replacementTitle")
          ? ["replacementTitle"]
          : []),
      ])
    )
      return null;
    const captured = readRitualUpgradeOperationV2(
      {
        format,
        version: Object.hasOwn(input, "replacementTitle") ? 2 : 1,
        state: "pending",
        ownerId: input.ownerId,
        ritualId: input.ritualId,
        baseRevisionId: input.baseRevisionId,
        baseVersion: input.baseVersion,
        originalSource: input.originalSource,
        converterProfile: RITUAL_UPGRADE_CONVERTER_V2,
        createdAt: input.createdAt,
        request: {
          version: 4,
          operationId: input.operationId,
          expectedActorId: input.ownerId,
          kind: "save",
          ritualId: input.ritualId,
          expectedRevisionId: input.baseRevisionId,
          expectedVersion: input.baseVersion,
          source: input.candidateSource,
          ...(Object.hasOwn(input, "replacementTitle")
            ? { title: input.replacementTitle }
            : {}),
        },
      },
      input.ownerId,
      input.ritualId,
    );
    if (!captured || captured.state !== "pending") return null;
    const prepared = prepareRitualUpgradeV2(captured.originalSource);
    return prepared.status === "prepared" &&
      prepared.documentJson === captured.request.source &&
      serializeSqlWriteV4(captured.request) !== null
      ? captured
      : null;
  } catch {
    return null;
  }
}

/** Capture accepted evidence; every negative/malformed response leaves pending. */
export function confirmRitualUpgradeOperationV2(
  expected: RitualUpgradeOperationV2,
  result: unknown,
): ConfirmedRitualUpgradeV2 | null {
  try {
    if (!data(expected) || !data(result) || result.ok !== true) return null;
    const current = readRitualUpgradeOperationV2(
      expected,
      expected.ownerId,
      expected.ritualId,
    );
    if (!current) return null;
    const accepted = parseSqlRitualWriteResult(current.request, result);
    if (!accepted?.ok) return null;
    const confirmed = readRitualUpgradeOperationV2(
      {
        ...current,
        state: "confirmed",
        outcome: {
          ritualId: accepted.ritualId,
          revisionId: accepted.revisionId,
          version: accepted.version,
          updatedAt: accepted.updatedAt,
        },
      },
      current.ownerId,
      current.ritualId,
    );
    if (
      confirmed?.state !== "confirmed" ||
      (current.state === "confirmed" &&
        JSON.stringify(current.outcome) !== JSON.stringify(confirmed.outcome))
    )
      return null;
    return confirmed;
  } catch {
    return null;
  }
}

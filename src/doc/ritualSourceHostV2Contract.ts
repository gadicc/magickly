import type { RitualPublicationRequestV1 } from "../offline/ritualPublicationContract";
import type {
  RitualDraftWriterFailure,
  RitualDraftWriterV2,
} from "./ritualDraftWriterV2";
import type { RitualSourceV2Client } from "./ritualSourceV2Client";
import type { confirmSemanticSaveV2 } from "./semanticDraftV2";
import type { SemanticDraftV2 } from "./semanticDraftV2Contract";
import type { SqlRitualWriteResult } from "./sqlWriteContract";

/** Loaded content and CAS metadata. Participant settings are a separate reading session. */
export type RitualSourceHostBaseV2 = Readonly<
  Pick<
    SemanticDraftV2,
    | "ownerId"
    | "ritualId"
    | "baseRevisionId"
    | "baseVersion"
    | "title"
    | "documentJson"
  >
>;

/** One immutable content capture; the coordinator adds its current base/pending atomically. */
export type RitualSourceHostCaptureV2 = Readonly<
  Pick<
    SemanticDraftV2,
    | "title"
    | "documentJson"
    | "sourceBuffer"
    | "sourceIdentities"
    | "sourceDirty"
  >
>;

export type RitualSourceHostPendingV2 = NonNullable<SemanticDraftV2["pending"]>;
export type RitualDraftConfirmationV2 = Awaited<
  ReturnType<typeof confirmSemanticSaveV2>
>;

/** Inject a memory or explicitly harness-namespaced store into test hosts. */
export interface RitualSourceHostStoreV2 {
  /** Included in the lock key so independent stores do not share write ownership. */
  readonly namespace: string;
  load(ownerId: string, ritualId: string): Promise<unknown>;
  save(draft: SemanticDraftV2): Promise<unknown>;
  /** Must retain/rebase the newest durable row even if the host cannot follow up.
   * The actual v2 adapter uses retainOnConfirm: () => true and rejectStaleSaves.
   */
  confirm(
    receipt: RitualPublicationRequestV1,
  ): Promise<RitualDraftConfirmationV2>;
  /** Complete an already accepted local receipt and read its draft in one
   * transaction. May drain after retirement; grants no source/UI authority. */
  confirmAndRead?(
    receipt: RitualPublicationRequestV1,
  ): Promise<{ status: RitualDraftConfirmationV2; raw: unknown }>;
  /** Delete only the exact reviewed supported row, in its read/write transaction. */
  clear(expected: SemanticDraftV2): Promise<boolean>;
}

/**
 * Success means this exact operation's source/title was accepted, including replay
 * after later writes. The SQL executor checks its receipt/request hash before CAS
 * and stores request.source verbatim. A transport that normalizes content cannot
 * satisfy this port without an explicit reconciliation result instead.
 */
export interface RitualSourceHostTransportV2 {
  save(
    request: RitualSourceHostPendingV2,
    signal: AbortSignal,
  ): Promise<SqlRitualWriteResult>;
}

/** The host owns one writer per committed account/load generation. */
export type RitualSourceHostWriterV2 = Pick<
  RitualDraftWriterV2,
  "ready" | "ended" | "active" | "failure" | "run" | "dispose"
>;

/** Client-owned adapters, never functions passed through an RSC boundary. */
export interface RitualSourceHostPortsV2 {
  readonly store: RitualSourceHostStoreV2;
  readonly transport: RitualSourceHostTransportV2;
  /** Checked projection in a separate worker. Honor abort on load disposal; never persist or fetch content. */
  print(documentJson: string, signal: AbortSignal): Promise<string>;
  createWriter(name: string): RitualSourceHostWriterV2;
  /** One parser owned by the host generation; editor leases may invalidate it. */
  createParser(): Pick<
    RitualSourceV2Client,
    "request" | "invalidate" | "dispose"
  >;
  /** Canonical UUIDv7 operation IDs; invoked only after a successful format-specific Save check. */
  operationId(): string;
  now(): number;
}

/** Initial acquisition/recovery gates are separate from the source parser's status. */
export type RitualSourceHostPhaseV2 =
  | "loading"
  | "read-only"
  | "editing"
  | "flushing"
  | "saving"
  | "pending"
  | "reconcile"
  | "recovery"
  | "local-error"
  | "disposed";

/** Safe, text-free ownership diagnostics for host UI. */
export interface RitualSourceHostOwnershipV2 {
  readonly active: boolean;
  readonly failure?: RitualDraftWriterFailure;
}

import type {
  RitualEditorSourceLeaseV2,
  RitualEditorVisualInputV2,
} from "./ritualEditorHostV2Session";
import type { RitualSourceIdentity } from "./ritualSourceIdentityContract";
import type { RitualSourceV2DestinationSurface } from "./ritualSourceV2Destination";
import type { RitualVisualV2RawCapture } from "./ritualVisualV2Capture";
import type { RitualSemanticDocumentV2 } from "./semanticV2";

/** Exact raw Source and its LF/UTF16 identity hints, including final teardown input. */
export interface RitualEditorReverseSourceRecoveryV2 {
  readonly source: string;
  readonly identities: readonly RitualSourceIdentity[];
}

/** Core owns the parser and capture generation before native Source enablement.
 * The same lease survives promotion; no worker swap or parser rebind occurs.
 */
export interface RitualEditorReverseSeedV2 {
  readonly document: RitualSemanticDocumentV2;
  readonly source: string;
  readonly lease: RitualEditorSourceLeaseV2;
  /** Pending preparation OR adopted Source lifetime, never a per-view proof. */
  current(): boolean;
  /** Adopted Source capture only; independent of parser-wrapper renewal. */
  sourceCurrent(): boolean;
}

/** Compare data from actual settled PM, never bridge-supplied print authority. */
export interface RitualEditorReverseScopeV2 {
  readonly signal: AbortSignal;
  /** Core attempt currency survives trusted physical PM retirement. */
  current(): boolean;
  /** One shot. Prints Core's own strict pinned document and owns one parser. */
  prepareSource(
    input: Omit<RitualEditorVisualInputV2, "title">,
  ): Promise<RitualEditorReverseSeedV2 | null>;
}

/** Physical outcome only. Core derives adoption/recovery from its own handshake. */
export type RitualEditorReverseFinishV2 =
  | "retained"
  | "unproven"
  | "enabled"
  | "enable-failed";

/** Same actual read-only Source destination proved against the strict seed.
 * Persistent Core ownership stores only surface, never this per-view proof.
 */
export interface PreparedRitualEditorReverseV2 {
  readonly kind: "prepared";
  readonly seed: RitualEditorReverseSeedV2;
  readonly document: RitualSemanticDocumentV2;
  readonly recovery: RitualEditorReverseSourceRecoveryV2;
  readonly surface: RitualSourceV2DestinationSurface;
  canActivate(): boolean;
  /** Synchronous: fence/recheck, remember Visual input, recheck Core, retire PM,
   * prove actual closure, re-read Main.recovery, call closed ONCE, then enable CM
   * only if Core adopted. A false retire retains PM; a throwing retire entered
   * destruction. closed before retire or twice is a protocol failure.
   * No await, React lifecycle flushSync, private native drainage or stale fallback.
   */
  finish(
    retire: () => boolean,
    closed: (raw: RitualVisualV2RawCapture | null) => boolean,
  ): RitualEditorReverseFinishV2;
  /** Data only after own trusted retirement; null never permits stale fallback. */
  visualRecovery(): RitualVisualV2RawCapture | null;
  /** Release the preparation. Core separately closes an abandoned surface. */
  dispose(): void;
}

/** Trusted committed UI adapter; Source preparation stays hidden/read-only.
 * Abort must settle preparation promptly; late results still own cleanup.
 */
export interface RitualEditorReversePortsV2 {
  prepare(
    scope: RitualEditorReverseScopeV2,
  ): Promise<
    | PreparedRitualEditorReverseV2
    | { readonly kind: "busy" | "invalid" | "unavailable" }
  >;
  /** Imperatively close the same leaving Main. UI removes its retired slot later. */
  destroyLeaving(): void;
}

/** Recreated Visual uses latest checked retired data; blocked retains both forms. */
export type RitualEditorReverseResultV2 =
  | "activated"
  | "retained"
  | "recreate-visual"
  | "blocked"
  | "busy"
  | "invalid"
  | "unavailable"
  | "inactive";

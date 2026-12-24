import type { RitualEditorVisualInputV2 } from "./ritualEditorHostV2Session";
import type { RitualPhysicalSnapshotV2 } from "./ritualPhysicalRecoveryV2";
import type { RitualSourceV2VisualPreparation } from "./ritualSourceV2VisualTransfer";

type Prepared = Extract<RitualSourceV2VisualPreparation, { kind: "prepared" }>;

/** The actual Main Source lease and its SAME read-only PM destination. The
 * bridge inspects the mounted editor, never a second semantic reconstruction.
 */
export interface PreparedRitualEditorTransferV2 extends Prepared {
  readonly surface: { dispose(): void };
  inspect(): Omit<RitualEditorVisualInputV2, "title">;
}

/** Core owns the attempt independently of the destination's physical lifetime.
 * Pass destinationCurrent/capture directly to the target mount; neither callback
 * retains the leaving Source Ready handle or becomes stale on successful adoption.
 */
export interface RitualEditorTransferScopeV2 {
  readonly signal: AbortSignal;
  current(): boolean;
  destinationCurrent(): boolean;
  retainPhysical(snapshot: RitualPhysicalSnapshotV2): boolean;
  capture(input: Omit<RitualEditorVisualInputV2, "title">): boolean;
}

/** A committed UI adapter. Preload lazy PM code with an abort-aware wait before
 * Source Ready.prepare; preparation and cleanup must settle promptly on abort.
 * A noncooperative adapter stays busy until its late cleanup finishes.
 */
export interface RitualEditorTransferPortsV2 {
  prepare(
    scope: RitualEditorTransferScopeV2,
  ): Promise<
    | PreparedRitualEditorTransferV2
    | Exclude<RitualSourceV2VisualPreparation, { kind: "prepared" }>
  >;
  /** Physically remember/destroy Source synchronously. React uses flushSync
   * outside a lifecycle; keep its generation's final capture owned throughout.
   */
  destroyLeaving(): void;
}

/** Retained preserves Source history; recreation requires a fresh Source mount.
 * Blocked requires trusted physical cleanup and replacement of the coordinator.
 */
export type RitualEditorTransferResultV2 =
  | "activated"
  | "retained"
  | "recreate-source"
  | "blocked"
  | "busy"
  | "invalid"
  | "unavailable"
  | "inactive";

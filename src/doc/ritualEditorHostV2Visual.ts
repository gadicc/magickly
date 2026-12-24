import type {
  PreparedRitualEditorVisualV2,
  RitualEditorVisualInputV2,
} from "./ritualEditorHostV2Session";
import {
  physicalDomTextFragmentV2,
  type RitualPhysicalSnapshotV2,
  visualPhysicalSnapshotV2,
} from "./ritualPhysicalRecoveryV2";
import type { RitualVisualRecovery } from "./ritualVisualRecoveryContract";
import { convertRitualVisualV2AddressSelection } from "./ritualVisualV2AddressSelection";
import { inspectRitualVisualV2Capture } from "./ritualVisualV2Capture";
import {
  createRitualVisualV2Fence,
  type RitualVisualV2FenceLease,
} from "./ritualVisualV2Fence";
import {
  observeRitualVisualV2Input,
  type RitualVisualV2DepartureSnapshot,
} from "./ritualVisualV2Input";
import {
  type PreparedRitualVisualV2,
  prepareRitualVisualV2,
  prepareRitualVisualV2Restore,
} from "./ritualVisualV2Mount";
import {
  checkRitualVisualV2Save,
  type RitualVisualV2SaveCheck,
} from "./ritualVisualV2Save";
import { ritualVisualV2TransactionKey } from "./ritualVisualV2Transactions";
import type { RitualSemanticDocumentV2 } from "./semanticV2";

type Input = Omit<RitualEditorVisualInputV2, "title">;
type Target = Extract<PreparedRitualVisualV2, { status: "ready" }>;

/** Load this module lazily before Source Ready.prepare. Persistent callbacks
 * contain only the destination scope, never a Source Ready handle.
 */
export interface RitualEditorVisualSurfaceOptionsV2 {
  readonly element: HTMLElement;
  readonly label: string;
  current(): boolean;
  /** Accepted memory input is not a claim of local durability. */
  capture(input: Input): boolean;
  onIssue?(issue: "snapshot" | "capture"): void;
  /** Physical-only teardown delivery; may outlive semantic callback authority. */
  onPhysical?(snapshot: RitualPhysicalSnapshotV2): void;
}

/** Inactive is normal for staged/retired targets; refused means an active
 * snapshot could not reach Core and requires visible recovery handling.
 */
export type RitualEditorVisualCaptureV2 = "inactive" | "captured" | "refused";

/** UI access to the same Main PM destination consumed by Core's physical lease.
 * Initial proof fields are restore-time facts, never live Save authority.
 */
export interface RitualEditorVisualSurfaceV2
  extends PreparedRitualEditorVisualV2 {
  readonly target: Target;
  current(): boolean;
  inspect(): Input;
  captureNow(): RitualEditorVisualCaptureV2;
  setWritable(value: boolean): void;
  /** Refresh translated furniture without replacing the PM state or history. */
  setLabel(value: string): void;
  /** Explicit selected-text conversion only; never scans loaded prose. */
  convertSelectedAddress(): "converted" | "not-ready" | "refused";
  checkSave(): Promise<RitualVisualV2SaveCheck>;
  /** Experimental independent input settlement; strict data alone is not a
   * native drain proof. No print/parse or persistence is performed here.
   */
  prepareDeparture(
    signal: AbortSignal,
  ): Promise<RitualVisualV2DepartureSnapshot | null>;
  /** Recheck after every caller await, including a delivered Promise gap. */
  departureCurrent(snapshot: RitualVisualV2DepartureSnapshot): boolean;
  /** Finish all awaits first. Keep final Core checks, retirement and Source
   * adoption in this same turn. On an unresolved-fence error there is no lease:
   * abort transfer, retain/export and close/recreate through the trusted host.
   * Never claim release or continue adoption after that refusal.
   */
  lockDeparture(
    snapshot: RitualVisualV2DepartureSnapshot,
    current: () => boolean,
  ): RitualVisualV2FenceLease | null;
  /** Ordinary layout cleanup captures before removal. Terminal privacy removal
   * may already have detached the DOM: then this retains a text fragment without
   * claiming blur/IME settlement. Owner.beforeDispose calls captureNow afterward.
   * Planned deletion still requires the asynchronous departure guard.
   */
  rememberBeforeDispose(): RitualEditorVisualCaptureV2;
}

/** Mount either checked Source semantics or exact durable visual recovery. The
 * parent is an empty imperative slot; Main removes only its owned child.
 */
export function prepareRitualEditorVisualSurfaceV2(
  input:
    | { readonly kind: "source"; readonly document: RitualSemanticDocumentV2 }
    | { readonly kind: "recovery"; readonly recovery: RitualVisualRecovery },
  options: RitualEditorVisualSurfaceOptionsV2,
): RitualEditorVisualSurfaceV2 | null {
  const fence = createRitualVisualV2Fence();
  let observer: ReturnType<typeof observeRitualVisualV2Input> | null = null;
  let target: Target | null = null;
  let disposed = false,
    activated = false;
  let teardownFragment: RitualPhysicalSnapshotV2["unsettled"] | undefined;
  let renderedPhysicalText: string | null = null;
  let remembering = false;
  const current = () =>
    !disposed && options.current() && !!target && !target.editor.isDestroyed;
  const report = (issue: "snapshot" | "capture") => {
    try {
      options.onIssue?.(issue);
    } catch {
      /* Diagnostics do not unwind input. */
    }
  };
  const inspect = (): Input => {
    if (!current())
      return Object.freeze({
        rawJson: null,
        recovery: null,
        durability: "unavailable",
        validation: "unavailable",
        documentJson: null,
      });
    const capture = inspectRitualVisualV2Capture(target!.editor.state);
    return Object.freeze({
      rawJson: capture.rawJson,
      recovery: capture.recovery,
      durability: capture.durability,
      validation: capture.validation,
      documentJson: capture.document ? JSON.stringify(capture.document) : null,
    });
  };
  const capturePhysical = (
    fragment?: RitualPhysicalSnapshotV2["unsettled"],
  ) => {
    if (!activated || disposed || !target || target.editor.isDestroyed) return;
    try {
      const view = target.editor.view;
      if (fragment !== undefined) teardownFragment = fragment;
      const unsettled =
        teardownFragment !== undefined
          ? teardownFragment
          : view.composing || view.dom.textContent !== renderedPhysicalText
            ? {
                reason: view.composing
                  ? ("composition" as const)
                  : ("capture-error" as const),
                domText: physicalDomTextFragmentV2(view.dom),
                partial: false,
              }
            : null;
      options.onPhysical?.(visualPhysicalSnapshotV2(view.state.doc, unsettled));
    } catch {
      report("capture");
    }
  };
  const captureNow = (): RitualEditorVisualCaptureV2 => {
    if (!activated || !current()) return "inactive";
    try {
      if (options.capture(inspect())) return "captured";
    } catch {
      /* Report the safe category below, never raw exception text. */
    }
    report("capture");
    return "refused";
  };
  const mountOptions = {
    element: options.element,
    label: options.label,
    current: options.current,
    inputFence: fence.plugin,
    onUpdate: () => {
      if (target) renderedPhysicalText = target.editor.view.dom.textContent;
      if (!remembering && target && !target.editor.view.composing)
        teardownFragment = undefined;
      captureNow();
    },
    onIssue: report,
  };
  const prepared =
    input.kind === "source"
      ? prepareRitualVisualV2(input.document, mountOptions)
      : prepareRitualVisualV2Restore(input.recovery, mountOptions);
  if (prepared.status !== "ready") return null;
  const activate = () => {
    const accepted = prepared.activate();
    if (accepted) activated = true;
    else if (!activated) dispose();
    return accepted;
  };
  const dispose = () => {
    if (disposed) return;
    capturePhysical();
    disposed = true;
    activated = false;
    observer?.dispose();
    prepared.dispose();
  };
  target = { ...prepared, activate, dispose };
  renderedPhysicalText = target.editor.view.dom.textContent;
  // Tiptap fires transaction after its view update, including decoration-only
  // metadata transactions which do not reach the semantic onUpdate callback.
  target.editor.on("transaction", () => {
    if (!disposed && target && !target.editor.isDestroyed)
      renderedPhysicalText = target.editor.view.dom.textContent;
  });
  try {
    // The actual Main is still read-only. Observation precedes its first input
    // enablement and belongs to this same physical editor, not an attempt.
    observer = observeRitualVisualV2Input(target.editor.view, current);
    target.editor.on("destroy", () => observer?.dispose());
  } catch {
    dispose();
    return null;
  }
  const departureCurrent = (snapshot: RitualVisualV2DepartureSnapshot) =>
    activated &&
    current() &&
    !!observer &&
    observer.guardForFence(fence).matches(snapshot);
  const initial = inspect();
  return {
    target,
    restoredAs: target.restoredAs,
    documentJson: initial.documentJson,
    current,
    inspect,
    captureNow,
    capturePhysical,
    canActivate: target.canActivate,
    activate,
    dispose,
    setWritable(value) {
      if (disposed || !target || target.editor.isDestroyed) return;
      if (!value) {
        captureNow();
        // Safe-direction freezing must work after scope loss too. It cannot
        // promise to commit an engine's still-uncommitted native composition.
        target.editor.setEditable(false, false);
      } else if (activated && current()) target.editor.setEditable(true, false);
    },
    setLabel(value) {
      if (!current()) return;
      mountOptions.label = value;
      // Main's attribute callback reads this same label on later updates. Only
      // presentation DOM changes now; PM state/history/composition stay owned.
      target!.editor.view.dom.setAttribute("aria-label", value);
    },
    convertSelectedAddress() {
      if (!activated || !current()) return "not-ready";
      const view = target!.editor.view;
      if (
        view.composing ||
        ritualVisualV2TransactionKey.getState(view.state)?.deferred
      )
        return "not-ready";
      return convertRitualVisualV2AddressSelection(view)
        ? "converted"
        : "refused";
    },
    async checkSave() {
      if (!activated || !current()) return { kind: "unavailable" };
      const proof = await checkRitualVisualV2Save(target!.editor.view, current);
      // Refresh current raw/status after every await, including composition
      // settlement without a transaction. Core still rechecks the proof token.
      const captured = captureNow();
      if (proof.kind === "valid" && captured !== "captured")
        return { kind: "busy" };
      return proof;
    },
    async prepareDeparture(signal) {
      if (!activated || !current() || !observer) return null;
      const snapshot = await observer.prepareToDestroy(signal);
      // Blur or metadata settlement may have changed input without a normal
      // transaction notification. Refresh Core before returning the proof.
      const captured = captureNow();
      return snapshot && captured === "captured" && departureCurrent(snapshot)
        ? snapshot
        : null;
    },
    departureCurrent,
    lockDeparture(snapshot, transferCurrent) {
      if (!activated || !current() || !observer) return null;
      return fence.lock(
        target!.editor.view,
        snapshot,
        () => current() && transferCurrent(),
        observer.guardForFence(fence),
      );
    },
    rememberBeforeDispose() {
      if (!activated || disposed || !target || target.editor.isDestroyed)
        return "inactive";
      const dom = target.editor.view.dom;
      const focused = dom.ownerDocument.activeElement;
      const Element = dom.ownerDocument.defaultView?.HTMLElement;
      const composing = target.editor.view.composing;
      const unsettled: RitualPhysicalSnapshotV2["unsettled"] =
        composing || dom.textContent !== renderedPhysicalText
          ? {
              reason: composing ? "composition" : "capture-error",
              domText: physicalDomTextFragmentV2(dom),
              partial: false,
            }
          : null;
      capturePhysical(unsettled);
      if (!current()) return "inactive";
      remembering = true;
      try {
        if (Element && focused instanceof Element && dom.contains(focused))
          focused.blur();
        capturePhysical(unsettled);
        return captureNow();
      } finally {
        remembering = false;
      }
    },
  };
}

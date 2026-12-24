import type {
  PreparedRitualEditorReverseV2,
  RitualEditorReverseScopeV2,
  RitualEditorReverseSeedV2,
} from "./ritualEditorHostV2ReverseTransfer";
import type { RitualEditorVisualSurfaceV2 } from "./ritualEditorHostV2Visual";
import {
  createRitualSourceV2Destination,
  type RitualSourceV2Destination,
} from "./ritualSourceV2Destination";
import type { RitualVisualV2RawCapture } from "./ritualVisualV2Capture";
import type { RitualVisualV2FenceLease } from "./ritualVisualV2Fence";

type Refusal = { kind: "busy" | "invalid" | "unavailable" };
/** Trusted staging UI mounts the adapter-owned controller without moving its slot. */
export interface RitualVisualV2SourceOptions {
  visual: RitualEditorVisualSurfaceV2;
  scope: RitualEditorReverseScopeV2;
  /** Mount this adapter-owned readonly controller in a persistent slot. Resolve
   * false or reject on refusal; allocation cleanup remains owned here. Construct
   * CM synchronously after prepareMount; late bind retires a terminal view.
   * Its retire port destroys CM and the editing session's parser wrapper. */
  mountDestination(
    destination: RitualSourceV2Destination,
    seed: RitualEditorReverseSeedV2,
    signal: AbortSignal,
  ): Promise<boolean>;
}

/** Abort terminates adapter-owned staging even if React's mount promise stalls.
 * A later mount sees a terminal destination and cannot create an input view. */
function waitForMount(
  options: RitualVisualV2SourceOptions,
  destination: RitualSourceV2Destination,
  seed: RitualEditorReverseSeedV2,
): Promise<boolean> {
  const { signal } = options.scope;
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    const remove = () => signal.removeEventListener("abort", abort);
    const abort = () => {
      remove();
      resolve(false);
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      Promise.resolve(options.mountDestination(destination, seed, signal)).then(
        (value) => {
          remove();
          resolve(value);
        },
        (error) => {
          remove();
          reject(error);
        },
      );
    } catch (error) {
      remove();
      reject(error);
    }
  });
}

/** Public PM settlement + actual readonly CM proof. No parser allocation here. */
export async function prepareRitualVisualV2SourceTransfer(
  options: RitualVisualV2SourceOptions,
): Promise<PreparedRitualEditorReverseV2 | Refusal> {
  const { visual, scope } = options;
  let destination: RitualSourceV2Destination | null = null,
    returned = false;
  try {
    const departure = await visual.prepareDeparture(scope.signal);
    if (!departure || !scope.current() || !visual.departureCurrent(departure))
      return { kind: "busy" };
    // observeRitualVisualV2Input returns a departure only for strict valid
    // semantics plus ready bounded raw from this exact witnessed PM state.
    const seed = await scope.prepareSource({
      validation: "valid",
      durability: "ready",
      documentJson: departure.documentJson,
      rawJson: departure.rawJson,
      recovery: departure.recovery,
    });
    if (!seed || !scope.current() || !visual.departureCurrent(departure))
      return { kind: "busy" };
    destination = createRitualSourceV2Destination({
      current: seed.current,
      sourceCurrent: seed.sourceCurrent,
    });
    if (!(await waitForMount(options, destination, seed)))
      return { kind: "unavailable" };
    const source = await destination.prepare(seed.document, scope.signal);
    if (source.kind !== "prepared") return source;
    if (!scope.current() || !visual.departureCurrent(departure))
      return { kind: "busy" };
    // Once returned, Core owns late-result cleanup of both this proof and the
    // actual source surface, including an abort during Promise delivery.
    let used = false,
      proofOpen = true,
      retireAttempted = false;
    const dispose = () => {
      if (!proofOpen) return;
      proofOpen = false;
      source.dispose();
    };
    const prepared: PreparedRitualEditorReverseV2 = {
      kind: "prepared",
      seed,
      document: source.document,
      recovery: source.recovery,
      surface: source.surface,
      canActivate: source.canActivate,
      visualRecovery: () => {
        if (!retireAttempted) return null;
        try {
          return visual.target.recovery();
        } catch {
          return null;
        }
      },
      dispose,
      finish(retire, closed) {
        if (used) return "unproven";
        if (!proofOpen) return "retained";
        used = true;
        let fence: RitualVisualV2FenceLease | null = null;
        let adopted = false;
        const retain = () => {
          if (!fence) return "retained" as const;
          const released = fence.release();
          fence = null;
          return released ? ("retained" as const) : ("unproven" as const);
        };
        try {
          if (
            scope.signal.aborted ||
            !scope.current() ||
            !visual.departureCurrent(departure) ||
            !source.canActivate()
          )
            return "retained";
          fence = visual.lockDeparture(departure, scope.current);
          if (!fence) return "retained";
          if (
            !visual.departureCurrent(departure) ||
            visual.rememberBeforeDispose() !== "captured" ||
            !visual.departureCurrent(departure) ||
            !scope.current() ||
            !source.canActivate()
          )
            return retain();
          // Core independently records destructive entry and rechecks its complete
          // pin/source eligibility. False means it did not call physical retirement.
          retireAttempted = true;
          if (!retire()) {
            retireAttempted = false;
            return retain();
          }
          // Never call fence release/DOM/controller methods on retired PM. Token
          // ownership ends with this physical lifetime. Only Main's data port remains.
          fence = null;
          let destroyed = false;
          try {
            destroyed = visual.target.editor.isDestroyed;
          } catch {
            /* No closure proof. */
          }
          if (!destroyed) return "unproven";
          let raw: RitualVisualV2RawCapture | null = null;
          try {
            raw = visual.target.recovery();
          } catch {
            /* Core gets explicit unavailable. */
          }
          if (!closed(raw)) return "unproven";
          adopted = true;
          return source.activate() ? "enabled" : "enable-failed";
        } catch {
          if (adopted) return "enable-failed";
          if (!retireAttempted) {
            // Safe live capture only BEFORE trusted retirement was invoked. An
            // unresolved editable fence requires readonly/export, never retention.
            try {
              visual.captureNow();
            } catch {
              /* Keep existing Core data. */
            }
            if (fence) {
              try {
                fence.release();
              } catch {
                /* No release claim. */
              }
            }
          }
          return "unproven";
        } finally {
          dispose();
        }
      },
    };
    returned = true;
    return prepared;
  } catch {
    return { kind: "unavailable" };
  } finally {
    if (!returned && destination) {
      // The controller owns its pending proof/abort token as well as the view.
      try {
        destination.surface.dispose();
      } catch {
        /* Terminal established before fallible native close. */
      }
    }
  }
}

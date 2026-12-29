import type { OfflineLifecycleCoordinator } from "../offline/lifecycle";
import type { RitualParticipantMemory } from "./ritualParticipantMemory";
import type { EnglishParticipantSettings } from "./ritualParticipants";

/** Client-only actions for one displayed private reading; never serialized or forwarded to a later view. */
export interface PrivateParticipantActions {
  /** Write owned settings before observing context expiry; false never authorizes a fallback. */
  readonly apply: (
    role: string,
    settings: EnglishParticipantSettings,
  ) => boolean;
  /** Remove this role's owned settings before observing context expiry. */
  readonly resetRole: (role: string) => boolean;
  /** Detach shared defaults and clear owned settings through the current content capability. */
  readonly resetAll: () => boolean;
  /** Layout-effect check before an output-limit transition mounts a body; no context observation or publication. */
  readonly verify: () => boolean;
}
interface PrivateActionHost {
  memory: Pick<
    RitualParticipantMemory,
    "apply" | "reset" | "checkContext" | "resetToDocumentDefaults"
  >;
  view: Pick<ReturnType<OfflineLifecycleCoordinator["register"]>, "begin">;
  coordinator: Pick<OfflineLifecycleCoordinator, "commit" | "finish">;
  /** Parent-owned display ticket and generation only; the coordinator supplies authority. */
  isCurrent(): boolean;
  /** Observe context after the write; true clears the old temple picker choices. */
  publish(clearChoices: boolean): void;
}

/** Guard synchronous participant mutations with the actual content capability and the displayed view's scope. */
export function createPrivateParticipantActions({
  memory,
  view,
  coordinator,
  isCurrent,
  publish,
}: PrivateActionHost): PrivateParticipantActions {
  function run(write: () => void, resetAll = false): boolean {
    if (!isCurrent()) return false;
    const operation = view.begin();
    if (!operation) return false;
    let accepted = false;
    try {
      const committed = coordinator.commit(operation, () => {
        if (!isCurrent()) return;
        // Own Apply/role Reset must write first: publication can be the first
        // observer that pauses even a just-applied value on context expiry.
        if (resetAll) memory.checkContext();
        write();
        accepted = true;
        publish(resetAll);
      });
      return committed && accepted;
    } finally {
      coordinator.finish(operation);
    }
  }
  return Object.freeze<PrivateParticipantActions>({
    apply: (role, settings) => run(() => memory.apply(role, settings)),
    resetRole: (role) => run(() => memory.reset(role)),
    resetAll: () => run(() => memory.resetToDocumentDefaults(), true),
    verify: () => {
      if (!isCurrent()) return false;
      const operation = view.begin();
      if (!operation) return false;
      try {
        return isCurrent();
      } finally {
        coordinator.finish(operation);
      }
    },
  });
}

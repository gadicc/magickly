import type { OfflineLifecycleCoordinator } from "../offline/lifecycle";
import type { RitualParticipantMemory } from "./ritualParticipantMemory";

interface TempleActionHost {
  memory: Pick<
    RitualParticipantMemory,
    | "checkContext"
    | "chooseTemple"
    | "adoptContextCandidate"
    | "detachContext"
    | "resetToDocumentDefaults"
    | "reapplySuspended"
    | "discardSuspended"
  >;
  view: Pick<ReturnType<OfflineLifecycleCoordinator["register"]>, "begin">;
  coordinator: Pick<OfflineLifecycleCoordinator, "commit" | "finish">;
  /** Captured display ticket, generation and non-null temple intent; never a grant. */
  isCurrent(): boolean;
  /** Observe the current context; true clears the displayed temple picker choices. */
  publish(clearChoices: boolean): void;
  /** Existing forced C1 check; starts synchronously through its own content boundary. */
  refresh(): void;
}

/** Frozen C1 handlers for one displayed source intent. True means the guarded callback ran, even for a valid no-op. */
export function createPrivateTempleContextActions({
  memory,
  view,
  coordinator,
  isCurrent,
  publish,
  refresh,
}: TempleActionHost) {
  function run(
    write: () => void,
    check = false,
    clearChoices = false,
  ): boolean {
    if (!isCurrent()) return false;
    const operation = view.begin();
    if (!operation) return false;
    let accepted = false;
    let committed = false;
    try {
      committed = coordinator.commit(operation, () => {
        if (!isCurrent()) return;
        // C1 controls preserve their existing pre-observation order. Owned
        // participant Apply/Reset has its separate write-first channel.
        memory.checkContext();
        write();
        accepted = true;
        publish(clearChoices);
      });
    } finally {
      coordinator.finish(operation);
    }
    if (committed && accepted && check && isCurrent()) refresh();
    return committed && accepted;
  }
  return Object.freeze({
    check: () => run(() => {}, true),
    choose: (templeId: string) =>
      run(() => memory.chooseTemple(templeId), true, true),
    adopt: () => run(() => memory.adoptContextCandidate()),
    detach: () => run(() => memory.detachContext(), false, true),
    resetAll: () => run(() => memory.resetToDocumentDefaults(), false, true),
    reapply: () => run(() => memory.reapplySuspended()),
    discard: () => run(() => memory.discardSuspended()),
  });
}

import {
  type CeremonyDiscoveryEntry,
  parseCeremonyDiscoveryEntry,
} from "../offline/ceremonyDiscoveryContract";
import type { OfflineLifecycleCoordinator } from "../offline/lifecycle";
import {
  readRitualWireRecord,
  ritualWireKeys,
} from "../offline/ritualReadContractV2";
import { type CeremonyPin, parseCeremonyPin } from "../temples/ceremonyPayload";
import type { RitualParticipantMemory } from "./ritualParticipantMemory";

/** Transient selected-publication metadata only; mutable labels never leave the chooser. */
export interface CeremonyReadingSelection {
  readonly pin: CeremonyPin;
  readonly payloadSha256: string;
  readonly performanceInstantMs: number;
  readonly timeZone: string;
}
interface SourceActionHost {
  readonly memory: RitualParticipantMemory;
  readonly binding: {
    readonly ritualId: string;
    readonly contentSha256: string;
  };
  readonly view: Pick<
    ReturnType<OfflineLifecycleCoordinator["register"]>,
    "begin"
  >;
  readonly coordinator: Pick<OfflineLifecycleCoordinator, "commit" | "finish">;
  /** Exact displayed ticket, generation and opaque source marker, checked again in commit. */
  isCurrent(): boolean;
  /** Actual source changes only: retire the captured reader and clear its next-load force flag. */
  beforeSwitch(): void;
  /** Inside the accepted commit; metadata is keyed to Memory's resulting marker, never stored. */
  selected(selection: CeremonyReadingSelection): void;
  /** Close transient browsing even for a same-selection no-op, without renewing context. */
  closeChooser(): void;
  publish(): void;
}
function selection(
  value: unknown,
  binding: SourceActionHost["binding"],
): CeremonyReadingSelection | null {
  try {
    const r = readRitualWireRecord(value);
    if (
      !ritualWireKeys(r, [
        "pin",
        "payloadSha256",
        "performanceInstantMs",
        "timeZone",
      ])
    )
      return null;
    const pin = parseCeremonyPin(r.pin);
    if (
      !pin ||
      pin.ritualId !== binding.ritualId ||
      pin.contentSha256 !== binding.contentSha256 ||
      pin.locale !== "en"
    )
      return null;
    const row: CeremonyDiscoveryEntry | null = parseCeremonyDiscoveryEntry({
      ceremonyId: pin.ceremonyId,
      revision: pin.revision,
      payloadSha256: r.payloadSha256,
      performanceInstantMs: r.performanceInstantMs,
      timeZone: r.timeZone,
      label: null,
    });
    return row
      ? Object.freeze({
          pin,
          payloadSha256: row.payloadSha256,
          performanceInstantMs: row.performanceInstantMs,
          timeZone: row.timeZone,
        })
      : null;
  } catch {
    return null;
  }
}
/** Presentation key within an already-owned opaque source marker; never use this as action authority. */
export function ceremonyReadingSelectionKey(
  value: Pick<CeremonyReadingSelection, "pin" | "payloadSha256">,
): string {
  const pin = value.pin;
  return JSON.stringify([
    pin.templeId,
    pin.ceremonyId,
    pin.revision,
    pin.ritualId,
    pin.contentSha256,
    pin.locale,
    value.payloadSha256,
  ]);
}
const sameSelection = (
  a:
    | { readonly pin: CeremonyPin; readonly payloadSha256: string }
    | null
    | undefined,
  b: CeremonyReadingSelection,
) =>
  a?.payloadSha256 === b.payloadSha256 &&
  ceremonyReadingSelectionKey(a) === ceremonyReadingSelectionKey(b);

/** Frozen source switches. True means the guarded callback ran, including a valid no-op; never an access grant. */
export function createPrivateParticipantSourceActions(host: SourceActionHost) {
  function run(write: () => void): boolean {
    if (!host.isCurrent()) return false;
    const operation = host.view.begin();
    if (!operation) return false;
    let accepted = false;
    try {
      return (
        host.coordinator.commit(operation, () => {
          if (!host.isCurrent()) return;
          write();
          accepted = true;
          host.closeChooser();
          host.publish();
        }) && accepted
      );
    } finally {
      host.coordinator.finish(operation);
    }
  }
  return Object.freeze({
    select(value: CeremonyReadingSelection): boolean {
      const checked = selection(value, host.binding);
      if (!checked) return false;
      return run(() => {
        const current = host.memory.readingPresentation().ceremony;
        if (!current) return;
        if (!sameSelection(current.selected, checked)) {
          host.beforeSwitch();
          host.memory.selectCeremony(checked.pin, checked.payloadSha256);
        }
        if (
          sameSelection(
            host.memory.readingPresentation().ceremony?.selected,
            checked,
          )
        )
          host.selected(checked);
      });
    },
    returnToTemple(): boolean {
      return run(() => {
        if (host.memory.readingContext().source !== "temple")
          host.beforeSwitch();
        host.memory.useTempleContext();
      });
    },
  });
}

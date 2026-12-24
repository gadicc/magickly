import type { EditorView } from "@tiptap/pm/view";
import type { RitualVisualRecovery } from "./ritualVisualRecoveryContract";
import { inspectRitualVisualV2Capture } from "./ritualVisualV2Capture";
import {
  flushRitualVisualV2Snapshot,
  readRitualVisualV2Snapshot,
  ritualVisualV2TransactionKey,
} from "./ritualVisualV2Transactions";

/** Dedicated visual proof, deliberately unrelated to CodeMirror SourceFlush. */
export type RitualVisualV2SaveCheck =
  | { readonly kind: "invalid" | "busy" | "unavailable" }
  | {
      readonly kind: "valid";
      readonly value: {
        readonly documentJson: string;
        readonly rawJson: string;
        readonly recovery: RitualVisualRecovery;
        /** Recheck after EVERY caller await, including a delivered Promise gap. */
        current(): boolean;
      };
    };

/** Actual live PM flush/strict capture. Does not print source, store or submit.
 * Captures no title: the coordinator owns the current title when it seals P.
 * This only uses the existing PM composition-settlement helper; it does not
 * establish cross-mode native input drainage or provide device IME evidence.
 */
export async function checkRitualVisualV2Save(
  view: EditorView,
  current: () => boolean,
): Promise<RitualVisualV2SaveCheck> {
  try {
    if (!current() || view.isDestroyed) return { kind: "unavailable" };
    const settled = await flushRitualVisualV2Snapshot(view);
    if (!current() || view.isDestroyed) return { kind: "unavailable" };
    if (settled.status !== "valid")
      return {
        kind:
          settled.status === "invalid"
            ? "invalid"
            : settled.status === "unavailable"
              ? "unavailable"
              : "busy",
      };
    const capture = inspectRitualVisualV2Capture(view.state);
    if (capture.validation !== "valid" || !capture.document)
      return {
        kind:
          capture.validation === "invalid"
            ? "invalid"
            : capture.validation === "unavailable"
              ? "unavailable"
              : "busy",
      };
    if (
      capture.durability !== "ready" ||
      !capture.recovery ||
      capture.rawJson === null
    )
      return { kind: capture.durability === "lag" ? "busy" : "unavailable" };
    const documentJson = JSON.stringify(capture.document);
    if (
      capture.document !== settled.document &&
      JSON.stringify(settled.document) !== documentJson
    )
      return { kind: "busy" };
    const doc = view.state.doc,
      controller = ritualVisualV2TransactionKey.get(view.state),
      document = capture.document;
    const matches = () => {
      try {
        if (
          !current() ||
          view.isDestroyed ||
          view.composing ||
          view.state.doc !== doc ||
          ritualVisualV2TransactionKey.get(view.state) !== controller
        )
          return false;
        const actual = readRitualVisualV2Snapshot(view.state);
        // Rejected paste/drop candidates may evict the controller's model cache
        // without changing this immutable actual doc. Preserve the token when
        // strict re-decoding proves the identical semantic value.
        return (
          actual.status === "valid" &&
          (actual.document === document ||
            JSON.stringify(actual.document) === documentJson)
        );
      } catch {
        return false;
      }
    };
    if (!matches()) return { kind: "busy" };
    return {
      kind: "valid",
      value: Object.freeze({
        documentJson,
        rawJson: capture.rawJson,
        recovery: capture.recovery,
        current: matches,
      }),
    };
  } catch {
    return { kind: "unavailable" };
  }
}

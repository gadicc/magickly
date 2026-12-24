import { Extension } from "@tiptap/core";
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { ReplaceStep } from "@tiptap/pm/transform";
import type { EditorView } from "@tiptap/pm/view";
import {
  RITUAL_PUG_V2_LABELS,
  ritualPugV2AddressAttrs,
  ritualPugV2Addresses,
} from "./ritualPugV2Addresses";
import {
  RITUAL_VISUAL_V2_ADDRESS_CONTEXT as maxPrefix,
  ritualVisualV2AddressContext,
} from "./ritualVisualV2AddressContext";
import {
  admitsRitualVisualV2Address,
  ritualVisualV2TransactionKey,
} from "./ritualVisualV2Transactions";

type TypingRun = { from: number; to: number } | null;
interface Typed {
  kind: "typed";
  from: number;
  to: number;
  text: string;
}
interface AddressState {
  run: TypingRun;
  /** Opaque acceptance marker; never retain a transaction or its old prose. */
  accepted: object | null;
}
const key = new PluginKey<AddressState>("ritualVisualAddressesV2");
const labels = Object.keys(RITUAL_PUG_V2_LABELS);
const ambiguous = new Set(
  labels.filter((label) =>
    labels.some((other) => other.startsWith(label + " ")),
  ),
);
function mapRun(run: NonNullable<TypingRun>, tr: Transaction): TypingRun {
  const from = tr.mapping.map(run.from, -1),
    to = tr.mapping.map(run.to, 1);
  return from < to ? { from, to } : null;
}

function advanceTypingRun(tr: Transaction, run: TypingRun): TypingRun {
  const typed = tr.getMeta(key) as Typed | undefined;
  if (tr.getMeta("composition") !== undefined) return null;
  if (typed?.kind === "typed")
    return {
      from: run && run.to === typed.from ? run.from : typed.from,
      to: typed.from + typed.text.length,
    };
  if (
    isHistoryTransaction(tr) ||
    tr.getMeta(ritualVisualV2TransactionKey) === "address"
  )
    return null;
  const root = tr.getMeta("appendedTransaction") as Transaction | undefined;
  if (
    run &&
    root?.getMeta(key) &&
    tr.getMeta(ritualVisualV2TransactionKey) === "repair"
  ) {
    const mapped = mapRun(run, tr);
    return mapped && mapped.to - mapped.from === run.to - run.from
      ? mapped
      : null;
  }
  // Deletion can move the caret; the next input must still meet run.to.
  if (
    run &&
    tr.docChanged &&
    tr.steps.every(
      (step) =>
        step instanceof ReplaceStep &&
        step.slice.size === 0 &&
        step.from >= run.from &&
        step.to <= run.to,
    )
  )
    return mapRun(run, tr);
  return tr.docChanged || tr.selectionSet ? null : run;
}

function typedAddress(view: EditorView, from: number, delimiter: string) {
  const before = view.state.doc.resolve(from).nodeBefore;
  if (!before?.isText) return null;
  const leafStart = from - before.nodeSize;
  const adjacent = ritualVisualV2AddressContext(view.state.doc, leafStart);
  if (!adjacent) return null;
  const leaf = before.text!,
    tail = leaf.slice(-maxPrefix);
  const prefix =
    tail.length === leaf.length
      ? adjacent.before
      : leaf.slice(0, -tail.length).slice(-maxPrefix);
  const context = prefix + tail;
  const match = ritualPugV2Addresses(context + delimiter).find(
    (match) =>
      match.from >= prefix.length &&
      match.to === context.length &&
      match.id === undefined,
  );
  return match ? { match, start: from - (context.length - match.from) } : null;
}

/** Direct view operation, not a chainable Tiptap command. A declined admission
 * dispatches nothing. Changed/refused ownership must never receive a stale paste.
 * Acceptance emits the address transaction and a separate empty history-close
 * transaction; listeners must not treat every transaction as a content change.
 */
export function applyRitualVisualV2AddressTransaction(
  view: EditorView,
  tr: Transaction,
): "converted" | "declined" | "changed" {
  if (!view.isDestroyed && !key.get(view.state)) return "declined";
  const before = view.state;
  const current = () =>
    !view.isDestroyed &&
    !!key.get(view.state) &&
    view.editable &&
    !view.composing &&
    !ritualVisualV2TransactionKey.getState(view.state)?.deferred;
  if (!current() || tr.before !== before.doc) return "changed";
  const admitted = admitsRitualVisualV2Address(view, tr);
  if (!current() || view.state !== before) return "changed";
  if (!admitted) return "declined";
  const nonce = {};
  tr.setMeta(key, { kind: "accepted", nonce }).setMeta(
    ritualVisualV2TransactionKey,
    "address",
  );
  view.dispatch(closeHistory(tr).scrollIntoView());
  if (!view.isDestroyed && key.getState(view.state)?.accepted === nonce) {
    view.dispatch(closeHistory(view.state.tr));
    return "converted";
  }
  return current() && view.state === before ? "declined" : "changed";
}

/** Fresh physical text input only: loaded literals, composition, paste and
 * programmatic normalization never initiate automatic address conversion.
 * Owns scalar text input after Tiptap's earlier input rules; later text-input
 * handlers must compose with this owner. Formatting installs keyboard handlers.
 * Composition-based keyboards need the pending explicit conversion UI.
 */
export function createRitualVisualV2AddressesExtension() {
  return Extension.create({
    name: "ritualVisualAddressesV2",
    addProseMirrorPlugins() {
      let live: EditorView | null = null;
      return [
        new Plugin<AddressState>({
          key,
          state: {
            init: () => ({ run: null, accepted: null }),
            apply(tr, previous) {
              const action = tr.getMeta(key) as
                | { kind: "accepted"; nonce: object }
                | Typed
                | undefined;
              if (action?.kind === "accepted")
                return { run: null, accepted: action.nonce };
              return {
                run: advanceTypingRun(tr, previous.run),
                accepted: previous.accepted,
              };
            },
          },
          props: {
            handleTextInput(view, from, to, text, deflt) {
              if (
                live !== view ||
                !view.editable ||
                view.composing ||
                from !== to ||
                text === "\n" ||
                [...text].length !== 1 ||
                ritualVisualV2TransactionKey.getState(view.state)?.deferred ||
                !view.state.schema.nodes.ritualInlineV2
              )
                return false;
              const found = typedAddress(view, from, text);
              const match = found?.match,
                start = found?.start ?? from;
              const run = key.getState(view.state)?.run;
              // A freshly typed delimiter cannot reinterpret preexisting literal prose.
              const convert =
                !!match &&
                !!run &&
                run.to === from &&
                run.from <= start &&
                !(text === " " && ambiguous.has(match.label));
              const typed = deflt();
              // A DOM commit can still carry composition metadata after the
              // browser's composing flag clears. It never owns a typing run.
              if (typed.getMeta("composition") !== undefined) {
                view.dispatch(typed);
                return true;
              }
              typed.setMeta(key, {
                kind: "typed",
                from,
                to,
                text,
              } satisfies Typed);
              view.dispatch(typed);
              // Only our typed transaction and the owned metadata-only repair may
              // retain this run. Bold input can require repair of stored mark IDs.
              const settled = key.getState(view.state)?.run;
              if (
                !convert ||
                live !== view ||
                !view.editable ||
                view.composing ||
                ritualVisualV2TransactionKey.getState(view.state)?.deferred ||
                !settled ||
                settled.from > start ||
                settled.to !== from + text.length
              )
                return true;
              if (view.state.doc.textBetween(from, from + text.length) !== text)
                return true;
              const currentMatch = typedAddress(view, from, text);
              if (
                !currentMatch ||
                currentMatch.start !== start ||
                currentMatch.match.label !== match!.label ||
                currentMatch.match.title !== match!.title
              )
                return true;
              const current = view.state.doc.resolve(from).nodeBefore!;
              const type = view.state.schema.nodes.ritualInlineV2;
              const marks = current.marks.filter(
                (mark) => mark.type.name !== "ritualSegmentV2",
              );
              if (!view.state.doc.resolve(start).parent.type.allowsMarks(marks))
                return true;
              const atom = type.create(
                {
                  id: null,
                  tag: "person",
                  attrs: ritualPugV2AddressAttrs(match!),
                  children: [],
                },
                null,
                marks,
              );
              // The metadata controller validates the complete proposed document,
              // owns ID allocation and silently rejects an invalid conversion.
              applyRitualVisualV2AddressTransaction(
                view,
                view.state.tr.replaceWith(start, from, atom),
              );
              return true;
            },
          },
          view(view) {
            live = view;
            return {
              destroy() {
                if (live === view) live = null;
              },
            };
          },
        }),
      ];
    },
  });
}

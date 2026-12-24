import { Extension, type JSONContent } from "@tiptap/core";
import type { Node, Slice } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  type PluginSpec,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { clearRitualVisualV2Slice } from "./ritualVisualV2ClipboardSlice";
import { ritualVisualV2ClipboardText } from "./ritualVisualV2ClipboardText";
import {
  prepareRitualVisualV2Metadata,
  type RitualVisualV2Metadata,
} from "./ritualVisualV2Metadata";
import { patchRitualVisualV2Metadata } from "./ritualVisualV2Patch";
import type { RitualSemanticDocumentV2 } from "./semanticV2";

/** Actual live-state Save status; only valid carries semantic authority. */
export type RitualVisualV2Snapshot =
  | { readonly status: "valid"; readonly document: RitualSemanticDocumentV2 }
  | { readonly status: "invalid" | "needs-repair" | "busy" | "unavailable" };
interface PluginState {
  readonly deferred: boolean;
  readonly skipHistory: boolean;
  readonly epoch: number;
}
interface ControllerSpec extends PluginSpec<PluginState> {
  inspectSnapshot(state: EditorState): RitualVisualV2Snapshot;
  admits(view: EditorView, tr: Transaction): boolean;
  flushNow(view: EditorView): void;
}
export const ritualVisualV2TransactionKey = new PluginKey<PluginState>(
  "ritualVisualMetadataV2",
);
interface Evaluation {
  readonly doc: Node;
  readonly prepared: RitualVisualV2Metadata | null;
  canonical?: RitualSemanticDocumentV2 | null;
}
/** Per-editor allocation, strict projection and fixed issue reporting hooks. */
export interface RitualVisualV2TransactionOptions {
  /** Strict, allocation-free projection of already prepared metadata. */
  decode(input: JSONContent): RitualSemanticDocumentV2;
  /** Defaults to secure node IDs; injection supports deterministic tests. */
  fresh?: () => string;
  onIssue?(
    issue: "invalid-paste" | "invalid-metadata" | "invalid-format",
  ): void;
}
// ProseMirror waits 20 ms for delayed composition commits on some platforms.
// Settle after that window; a still-composing view remains busy.
const compositionSettleMs = 25;
const controller = (state: EditorState) =>
  ritualVisualV2TransactionKey.get(state)?.spec as ControllerSpec | undefined;

/** Inspect actual normalized live state, never a repaired derived copy. The API belongs to the current plugin, not retained state fields. */
export function readRitualVisualV2Snapshot(
  state: EditorState,
): RitualVisualV2Snapshot {
  return controller(state)?.inspectSnapshot(state) ?? { status: "unavailable" };
}
/** Strict prospective admission for this current writable view. May allocate
 * cached candidate IDs, but never dispatches or grants adoption authority.
 * Dispatch the same transaction object so the actual filter can reuse its doc.
 */
export function admitsRitualVisualV2Address(
  view: EditorView,
  tr: Transaction,
): boolean {
  return controller(view.state)?.admits(view, tr) ?? false;
}

/**
 * Let pending native IME mutations settle before repairing. A new content edit
 * supersedes this request; callers must also recheck their actor/load/CAS after
 * awaiting. Composition stays busy, and unrelated valid reads dispatch nothing.
 */
export async function flushRitualVisualV2Snapshot(
  view: EditorView,
): Promise<RitualVisualV2Snapshot> {
  if (view.isDestroyed || !controller(view.state))
    return { status: "unavailable" };
  if (view.composing) return { status: "busy" };
  const before = readRitualVisualV2Snapshot(view.state);
  if (before.status !== "busy" && before.status !== "needs-repair")
    return before;
  const owner = ritualVisualV2TransactionKey.get(view.state),
    epoch = ritualVisualV2TransactionKey.getState(view.state)!.epoch;
  await new Promise<void>((resolve) =>
    setTimeout(resolve, compositionSettleMs),
  );
  if (
    view.isDestroyed ||
    ritualVisualV2TransactionKey.get(view.state) !== owner
  )
    return { status: "unavailable" };
  if (
    view.composing ||
    ritualVisualV2TransactionKey.getState(view.state)!.epoch !== epoch
  )
    return { status: "busy" };
  const current = readRitualVisualV2Snapshot(view.state);
  if (current.status === "busy" || current.status === "needs-repair")
    controller(view.state)!.flushNow(view);
  return readRitualVisualV2Snapshot(view.state);
}

/** Per-editor metadata/history/clipboard controller; never rewrites DOM during IME. */
export function createRitualVisualV2TransactionExtension(
  options: RitualVisualV2TransactionOptions,
) {
  return Extension.create({
    name: "ritualVisualTransactionsV2",
    priority: 1000,
    addProseMirrorPlugins() {
      let live: EditorView | undefined,
        timer: ReturnType<typeof setTimeout> | undefined,
        generation = 0,
        attempted: { doc: Node; flags: PluginState | undefined } | undefined,
        rejected = false;
      let current: Evaluation | undefined,
        pending: Evaluation | undefined,
        issueReported = false;
      let drop: { slice: Slice; keep: boolean } | null = null;
      const repairedRoots = new WeakSet<Transaction>();
      const composing = (tr?: Transaction) =>
        Boolean(live?.composing) || tr?.getMeta("composition") !== undefined;
      const report = (
        issue: "invalid-paste" | "invalid-metadata" | "invalid-format",
      ) => {
        try {
          options.onIssue?.(issue);
        } catch {}
      };
      const reportDoc = (_doc: Node) => {
        if (issueReported) return;
        issueReported = true;
        report("invalid-metadata");
      };
      const evaluate = (doc: Node, canonical = false): Evaluation => {
        let result =
          current?.doc === doc
            ? current
            : pending?.doc === doc
              ? pending
              : undefined;
        if (!result) {
          result = {
            doc,
            prepared: prepareRitualVisualV2Metadata(
              doc.toJSON(),
              options.fresh,
            ),
          };
          pending = current;
          current = result;
        }
        if (canonical && result.canonical === undefined) {
          try {
            result.canonical = result.prepared
              ? options.decode(result.prepared.content)
              : null;
          } catch {
            result.canonical = null;
          }
        }
        return result;
      };
      const inspect = (state: EditorState): RitualVisualV2Snapshot => {
        if (!live || live.isDestroyed || live.state !== state)
          return { status: "unavailable" };
        if (
          composing() ||
          ritualVisualV2TransactionKey.getState(state)?.deferred
        )
          return { status: "busy" };
        const result = evaluate(state.doc);
        if (!result.prepared) return { status: "invalid" };
        if (result.prepared.changed) return { status: "needs-repair" };
        const canonical = evaluate(state.doc, true).canonical;
        return canonical
          ? { status: "valid", document: canonical }
          : { status: "invalid" };
      };
      const sameAttempt = (state: EditorState) =>
        attempted?.doc === state.doc &&
        attempted.flags === ritualVisualV2TransactionKey.getState(state);
      const flushNow = (view: EditorView) => {
        if (live !== view || view.isDestroyed || view.composing) return;
        const state = view.state;
        attempted = {
          doc: state.doc,
          flags: ritualVisualV2TransactionKey.getState(state),
        };
        const tr = state.tr.setMeta(ritualVisualV2TransactionKey, "flush");
        if (ritualVisualV2TransactionKey.getState(state)?.skipHistory)
          tr.setMeta("addToHistory", false);
        try {
          view.dispatch(tr);
          const after = evaluate(view.state.doc).prepared;
          if (view.state === state || !after || after.changed)
            reportDoc(view.state.doc);
        } catch {
          reportDoc(state.doc);
        }
      };
      const flushSoon = () => {
        if (
          timer !== undefined ||
          !live ||
          live.isDestroyed ||
          sameAttempt(live.state)
        )
          return;
        const view = live,
          owner = generation;
        timer = setTimeout(() => {
          timer = undefined;
          if (
            generation !== owner ||
            live !== view ||
            view.isDestroyed ||
            view.composing ||
            sameAttempt(view.state) ||
            !ritualVisualV2TransactionKey.getState(view.state)?.deferred
          )
            return;
          flushNow(view);
        }, compositionSettleMs);
      };
      const reject = () => {
        if (!rejected) return false;
        rejected = false;
        report("invalid-paste");
        return true;
      };
      const admits = (view: EditorView, tr: Transaction) =>
        live === view &&
        !view.isDestroyed &&
        view.editable &&
        tr.before === view.state.doc &&
        !composing(tr) &&
        !ritualVisualV2TransactionKey.getState(view.state)?.deferred &&
        !!evaluate(tr.doc, true).canonical;
      const spec: ControllerSpec = {
        key: ritualVisualV2TransactionKey,
        admits,
        inspectSnapshot: inspect,
        flushNow,
        state: {
          init: () => ({ deferred: false, skipHistory: false, epoch: 0 }),
          apply(tr, value) {
            const kind = tr.getMeta(ritualVisualV2TransactionKey);
            if (kind === "repair") return { ...value, deferred: false };
            if (kind === "flush" && !composing(tr))
              return { ...value, deferred: false };
            if (tr.docChanged) {
              const root = tr.getMeta("appendedTransaction") as
                | Transaction
                | undefined;
              const skip =
                tr.getMeta("addToHistory") === false ||
                root?.getMeta("addToHistory") === false;
              return {
                deferred: value.deferred || composing(tr),
                skipHistory: value.deferred ? value.skipHistory && skip : skip,
                epoch: value.epoch + 1,
              };
            }
            return composing(tr)
              ? {
                  ...value,
                  deferred: true,
                  skipHistory: value.deferred ? value.skipHistory : true,
                }
              : value;
          },
        },
        filterTransaction(tr, state) {
          if (tr.getMeta(ritualVisualV2TransactionKey) === "address")
            return !!live && live.state === state && admits(live, tr);
          if (!tr.docChanged || composing(tr)) return true;
          const ui = tr.getMeta("uiEvent");
          if (
            ui !== "paste" &&
            ui !== "drop" &&
            tr.getMeta(ritualVisualV2TransactionKey) !== "format"
          )
            return true;
          const next = evaluate(tr.doc, true);
          if (
            !next.prepared ||
            (!next.canonical && evaluate(state.doc, true).canonical)
          ) {
            report(
              tr.getMeta(ritualVisualV2TransactionKey) === "format"
                ? "invalid-format"
                : "invalid-paste",
            );
            return false;
          }
          return true;
        },
        appendTransaction(transactions, _old, next) {
          if (
            composing() ||
            transactions.some(
              (tr) => tr.getMeta("composition") !== undefined,
            ) ||
            !transactions.some(
              (tr) =>
                tr.docChanged ||
                tr.getMeta(ritualVisualV2TransactionKey) === "flush",
            )
          )
            return null;
          const result = evaluate(next.doc);
          if (!result.prepared) {
            reportDoc(next.doc);
            return null;
          }
          if (!result.prepared.changed) {
            issueReported = false;
            return null;
          }
          // PM doesn't send our own appended transaction back to this hook.
          // Bound repair per originating root, including other append plugins
          // that might keep invalidating the just-repaired metadata.
          const first = transactions[0],
            root =
              (first.getMeta("appendedTransaction") as
                | Transaction
                | undefined) ?? first;
          if (repairedRoots.has(root)) {
            reportDoc(next.doc);
            return null;
          }
          const tr = patchRitualVisualV2Metadata(next, result.prepared.content);
          if (!tr) {
            reportDoc(next.doc);
            return null;
          }
          repairedRoots.add(root);
          return tr.setMeta(ritualVisualV2TransactionKey, "repair");
        },
        props: {
          transformPasted(slice, view) {
            const captured = drop;
            drop = null;
            rejected = false;
            if (captured?.keep && captured.slice === slice) return slice;
            const cleared = clearRitualVisualV2Slice(slice, view.state.schema);
            if (!cleared) {
              rejected = true;
              return slice;
            }
            return cleared;
          },
          handlePaste: () => reject(),
          handleDrop: () => reject(),
          clipboardTextSerializer: ritualVisualV2ClipboardText,
          handleDOMEvents: {
            compositionend() {
              flushSoon();
              return false;
            },
            drop(view, event) {
              let copy: boolean | null | undefined;
              view.someProp("dragCopies", (test) => {
                copy = copy || test(event);
              });
              const dragging = view.dragging,
                captured = dragging
                  ? {
                      slice: dragging.slice,
                      keep: copy !== true && !event.altKey && !event.ctrlKey,
                    }
                  : null;
              drop = captured;
              const owner = generation;
              queueMicrotask(() => {
                if (generation === owner && drop === captured) drop = null;
              });
              return false;
            },
          },
        },
        view(view) {
          const owner = ++generation;
          live = view;
          if (
            !view.composing &&
            ritualVisualV2TransactionKey.getState(view.state)?.deferred
          )
            flushSoon();
          return {
            update(view) {
              if (owner !== generation) return;
              live = view;
              if (
                !view.composing &&
                !ritualVisualV2TransactionKey.getState(view.state)?.deferred
              ) {
                const metadata = evaluate(view.state.doc).prepared;
                if (!metadata || metadata.changed) reportDoc(view.state.doc);
                else issueReported = false;
              }
              if (
                !view.composing &&
                ritualVisualV2TransactionKey.getState(view.state)?.deferred
              )
                flushSoon();
            },
            destroy() {
              if (owner !== generation || live !== view) return;
              ++generation;
              live = undefined;
              // Reconfigure destroys and recreates plugin views synchronously.
              // Retain content evaluations and attempt/issue dedupe across it.
              queueMicrotask(() => {
                if (view.isDestroyed && !live) {
                  attempted = undefined;
                  current = undefined;
                  pending = undefined;
                  issueReported = false;
                }
              });
              drop = null;
              if (timer !== undefined) {
                clearTimeout(timer);
                timer = undefined;
              }
            },
          };
        },
      };
      return [new Plugin<PluginState>(spec)];
    },
  });
}

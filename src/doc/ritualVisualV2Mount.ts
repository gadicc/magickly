import {
  Editor,
  type EditorOptions,
  Extension,
  type Extensions,
  getSchema,
  type JSONContent,
} from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { readRitualVisualRecoveryNode } from "./ritualVisualRecovery";
import {
  captureRitualVisualV2Raw,
  type RitualVisualV2RawCapture,
} from "./ritualVisualV2Capture";
import { stringifyVisualV2Json } from "./ritualVisualV2Json";
import {
  type RitualVisualV2Snapshot,
  readRitualVisualV2Snapshot,
  ritualVisualV2TransactionKey,
} from "./ritualVisualV2Transactions";
import type { RitualSemanticDocumentV2 } from "./semanticV2";
import {
  createRitualVisualV2EditorExtensions,
  semanticV2ToTiptap,
} from "./tiptapRitualV2";

/** The parent belongs to the host; only the newly owned child is ever removed. */
export interface RitualVisualV2MountOptions {
  element: HTMLElement;
  /** Accessible name, translated by the UI host. No prose defaults here. */
  label: string;
  /** Pure generation guard. Must not dispatch or throw. */
  current(): boolean;
  /** Transaction-applied document/status changes, even with emitUpdate:false.
   * Save/switch must read fresh live validation; composition and direct state
   * reconfiguration can change status without a transaction notification.
   */
  onUpdate?(): void;
  /** Fixed diagnostics; callback failures never unwind into native DOM input. */
  onIssue?(issue: "snapshot" | "capture"): void;
  /** Additive editable fence, installed at INITIAL construction in both load
   * paths. It must not change schema or replace independent editable guards.
   */
  inputFence?: Plugin;
  createEditor?(options: Partial<EditorOptions>): Editor;
}
/** A checked, read-only destination. Activation still needs the host's separate
 * same-turn leaving-surface fence; no input drainage or persistence is implied.
 */
export type PreparedRitualVisualV2 =
  | { status: "unsupported" }
  | {
      status: "ready";
      editor: Editor;
      /** Restore-time fact only. Never use as live Save/switch validation. */
      restoredAs: "valid" | "invalid";
      canActivate(): boolean;
      /** Failed first activation disposes the target. A repeated successful
       * activation attempt returns false without destroying the live editor.
       */
      activate(): boolean;
      /** Null until this Main's trusted dispose exits. Exposes only data derived
       * from its final applied PM doc, never semantic or physical-close authority.
       * The caller must separately prove actual closure. No uncommitted native
       * input/drainage guarantee. Direct Editor.destroy must finish through Main.
       * After the caller's own dispose returns, null is terminal refusal, like
       * rawJson=null: never fall back to live inspect or the old strict proof.
       * Re-read after proving closure: data from an earlier failed attempt may
       * be superseded. Remounting invalidates this fixed Main's recovery scope.
       */
      recovery(): RitualVisualV2RawCapture | null;
      dispose(): void;
    };
/** Shared physical load/activation boundary, not pending-input drainage. Proof
 * runs against the actual read-only editor; no initial edit echo is published.
 */
function mountCheckedVisual(
  content: JSONContent,
  extensions: Extensions,
  options: RitualVisualV2MountOptions,
  prove: (editor: Editor) => "valid" | "invalid" | null,
): PreparedRitualVisualV2 {
  const mount = options.element.ownerDocument.createElement("div");
  mount.hidden = true;
  mount.inert = true;
  const report = (issue: "snapshot" | "capture") => {
    try {
      options.onIssue?.(issue);
    } catch {
      /* Host diagnostics are isolated. */
    }
  };
  let editor: Editor | undefined,
    observedDoc: Editor["state"]["doc"] | undefined,
    observedStatus: RitualVisualV2Snapshot["status"] | undefined,
    contentError = false,
    activated = false,
    disposed = false;
  let physical: Editor["view"] | null = null;
  let retired: PMNode | null = null;
  let cached: { node: PMNode; value: RitualVisualV2RawCapture } | null = null;
  let closeDepth = 0,
    closed = false;
  const scope = new Plugin({
    key: new PluginKey("ritualVisualPhysicalScopeV2"),
    view(view) {
      // Detect replacement before an external destroy hides it behind Tiptap's
      // proxy. Reconfiguration of the same physical view is harmless.
      if (physical && view !== physical) {
        physical = null;
        retired = null;
        cached = null;
      }
      return {};
    },
  });
  const dispose = () => {
    if (closed) return;
    closeDepth++;
    disposed = true;
    activated = false;
    try {
      if (editor && !editor.isDestroyed) {
        // A caller must replace Main rather than remount its fixed view.
        if (physical && editor.view !== physical) physical = null;
        editor.destroy();
      }
    } catch {
      /* Removing only our child still leaves the fallback parent clean. */
    } finally {
      mount.remove();
      // Narrow data-only exception: installed PM keeps state as a public field
      // after destroy. Read that immutable doc once per close exit, never a
      // controller, plugin state, DOM or Tiptap's pre-destroy cached state.
      // Reentrant outer retirement writes last, including direct updateState.
      try {
        retired = physical?.state.doc ?? null;
      } catch {
        retired = null;
      }
      // An inner retirement must not freeze before the outer teardown finishes.
      // Once closed, unsupported direct writes to a destroyed PM view cannot
      // replace this final immutable result on a later dispose call.
      if (--closeDepth === 0) closed = editor?.isDestroyed ?? false;
    }
  };
  try {
    if (!options.current()) return { status: "unsupported" };
    options.element.append(mount);
    editor = (options.createEditor ?? ((input) => new Editor(input)))({
      element: mount,
      extensions: [
        ...extensions,
        Extension.create({
          name: "ritualVisualPhysicalScopeV2",
          addProseMirrorPlugins: () => [
            scope,
            ...(options.inputFence ? [options.inputFence] : []),
          ],
        }),
      ],
      content,
      editable: false,
      enableContentCheck: true,
      editorProps: {
        attributes: () => ({
          role: "textbox",
          "aria-label": options.label,
          "aria-multiline": "true",
          "aria-readonly": String(!(editor?.isEditable ?? false)),
        }),
      },
      onContentError: () => {
        contentError = true;
      },
      onTransaction: ({ editor: currentEditor }) => {
        if (disposed || !activated || !options.current()) return;
        const doc = currentEditor.state.doc;
        let status: RitualVisualV2Snapshot["status"] | undefined;
        try {
          status = readRitualVisualV2Snapshot(currentEditor.state).status;
        } catch {
          report("snapshot");
        }
        // A failed inspection stays unobserved so a later transaction retries.
        if (
          status !== undefined &&
          doc === observedDoc &&
          status === observedStatus
        )
          return;
        observedDoc = doc;
        observedStatus = status;
        try {
          options.onUpdate?.();
        } catch {
          report("capture");
        }
      },
    });
    const owned = editor;
    if (
      owned.isDestroyed ||
      !mount.contains(owned.view.dom) ||
      !owned.state.plugins.includes(scope) ||
      (options.inputFence && !owned.state.plugins.includes(options.inputFence))
    ) {
      dispose();
      return { status: "unsupported" };
    }
    physical = owned.view;
    const loaded = owned.state.doc,
      controller = ritualVisualV2TransactionKey.get(owned.state),
      restoredAs = prove(owned);
    if (contentError || !options.current() || !restoredAs) {
      dispose();
      return { status: "unsupported" };
    }
    observedDoc = loaded;
    observedStatus = restoredAs;
    const unchanged = () => {
      try {
        return (
          !disposed &&
          options.current() &&
          !owned.isDestroyed &&
          owned.view === physical &&
          !contentError &&
          owned.state.doc === loaded &&
          ritualVisualV2TransactionKey.get(owned.state) === controller &&
          readRitualVisualV2Snapshot(owned.state).status === restoredAs
        );
      } catch {
        return false;
      }
    };
    const canActivate = () => !activated && unchanged();
    return {
      status: "ready",
      editor: owned,
      restoredAs,
      canActivate,
      activate() {
        if (activated) return false;
        if (!unchanged()) {
          dispose();
          return false;
        }
        try {
          owned.setEditable(true, false);
          if (unchanged()) {
            mount.hidden = false;
            mount.inert = false;
            activated = true;
            return true;
          }
        } catch {
          /* The host retains its independent leaving snapshot for fallback. */
        }
        // A throwing/partly applied editability change cannot leave a ghost
        // editable pane. Failed activation is terminal for this prepared view.
        dispose();
        return false;
      },
      recovery() {
        if (!retired) return null;
        if (cached?.node !== retired)
          cached = { node: retired, value: captureRitualVisualV2Raw(retired) };
        return cached.value;
      },
      dispose,
    };
  } catch {
    dispose();
    return { status: "unsupported" };
  }
}

/** Both inputs have crossed strict semantic validation; JSON-only finite values are required. */
function sameModel(a: unknown, b: unknown) {
  const stable = (value: unknown) =>
    JSON.stringify(value, (_key, item) =>
      item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map((key) => [key, item[key]]),
          )
        : item,
    );
  return stable(a) === stable(b);
}
/** Prove a source semantic projection on actual read-only PM state. The leaving
 * surface needs its separate input settlement and synchronous physical fence.
 */
export function prepareRitualVisualV2(
  document: RitualSemanticDocumentV2,
  options: RitualVisualV2MountOptions,
): PreparedRitualVisualV2 {
  try {
    return mountCheckedVisual(
      semanticV2ToTiptap(document),
      createRitualVisualV2EditorExtensions(),
      options,
      (editor) => {
        const snapshot = readRitualVisualV2Snapshot(editor.state);
        return snapshot.status === "valid" &&
          sameModel(document, snapshot.document)
          ? "valid"
          : null;
      },
    );
  } catch {
    return { status: "unsupported" };
  }
}

/** Restore recovery's exact decoded JSON values/key order into read-only PM,
 * then verify actual loaded state. Whitespace/escape spelling is not authority.
 * A settled invalid title is editable recovery, never semantic Save authority.
 * No source parse, metadata repair, preview substitution or autosave occurs.
 */
export function prepareRitualVisualV2Restore(
  recovery: unknown,
  options: RitualVisualV2MountOptions,
): PreparedRitualVisualV2 {
  try {
    if (!options.current()) return { status: "unsupported" };
    const extensions = createRitualVisualV2EditorExtensions(),
      node = readRitualVisualRecoveryNode(recovery, getSchema(extensions));
    if (!node) return { status: "unsupported" };
    const content = node.toJSON(),
      expected = stringifyVisualV2Json(content);
    return mountCheckedVisual(content, extensions, options, (editor) => {
      const snapshot = readRitualVisualV2Snapshot(editor.state);
      return (snapshot.status === "valid" || snapshot.status === "invalid") &&
        stringifyVisualV2Json(editor.state.doc.toJSON()) === expected
        ? snapshot.status
        : null;
    });
  } catch {
    return { status: "unsupported" };
  }
}

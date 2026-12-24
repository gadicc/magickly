import { extensions as coreExtensions, Extension } from "@tiptap/core";
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { ritualVisualV2AddressContext } from "./ritualVisualV2AddressContext";
import { applyRitualVisualV2AddressTransaction } from "./ritualVisualV2Addresses";
import { convertRitualVisualV2AddressSlice } from "./ritualVisualV2AddressSlice";
import { ritualVisualV2TransactionKey } from "./ritualVisualV2Transactions";

const key = new PluginKey("ritualVisualAddressPasteV2");
interface PasteToken {
  event: ClipboardEvent;
  view: EditorView;
  state: EditorState;
  text: string;
  sawText: boolean;
}

/** Only synchronous plain-text-only DOM paste may introduce references.
 * HTML, semantic clipboard payloads, drops, programmatic pastes and delayed
 * capturePaste retain PM's existing behavior. No system clipboard is read.
 */
export function createRitualVisualV2AddressPasteExtension(
  onIssue?: (issue: "invalid-paste") => void,
) {
  return Extension.create({
    name: "ritualVisualAddressPasteV2",
    // Tiptap reverses equal-priority extensions. Keep the controller first.
    priority: 90,
    addProseMirrorPlugins() {
      let live: EditorView | null = null;
      let token: PasteToken | null = null;
      let originalObserver: unknown;
      let observerInitialized = false;
      const refuse = () => {
        try {
          onIssue?.("invalid-paste");
        } catch {
          /* Fixed diagnostics cannot unwind input. */
        }
      };
      const current = (view: EditorView) =>
        live === view &&
        !view.isDestroyed &&
        view.editable &&
        !view.composing &&
        !ritualVisualV2TransactionKey.getState(view.state)?.deferred;
      const ordinaryPipeline = (view: EditorView) => {
        if (view.someProp("clipboardTextParser", (handler) => handler))
          return false;
        const transforms: unknown[] = [];
        view.someProp("transformPastedText", (handler) => {
          transforms.push(handler);
          return false;
        });
        if (
          transforms.length !== 1 ||
          transforms[0] !== plugin.props.transformPastedText
        )
          return false;
        const handlers: unknown[] = [];
        view.someProp("handlePaste", (handler) => {
          handlers.push(handler);
          return false;
        });
        const controller = ritualVisualV2TransactionKey.get(view.state);
        const coreObserver = this.editor.extensionManager.extensions.includes(
          coreExtensions.Paste,
        );
        const slices: unknown[] = [];
        view.someProp("transformPasted", (handler) => {
          slices.push(handler);
          return false;
        });
        const domHandlers: unknown[] = [];
        view.someProp("handleDOMEvents", (handlers) => {
          if (handlers.paste) domHandlers.push(handlers.paste);
          return false;
        });
        // Installed Tiptap3.32 core emits `paste` before returning undefined.
        // Keep that observer and recheck the captured state after its listeners.
        return (
          !!controller &&
          coreObserver &&
          handlers.length === 3 &&
          handlers[0] === controller.props.handlePaste &&
          handlers[1] === originalObserver &&
          handlers[2] === plugin.props.handlePaste &&
          domHandlers.length === 1 &&
          domHandlers[0] === plugin.props.handleDOMEvents!.paste &&
          slices.length === 1 &&
          slices[0] === controller.props.transformPasted
        );
      };
      const plugin = new Plugin({
        key,
        props: {
          handleDOMEvents: {
            paste(view, event) {
              token = null;
              const data = event.clipboardData;
              if (!current(view) || !data || event.defaultPrevented)
                return false;
              try {
                const types = Array.from(data.types);
                if (
                  !types.length ||
                  types.some((type) => type !== "text/plain") ||
                  !data.files ||
                  data.files.length ||
                  !data.items ||
                  Array.from(data.items).some(
                    (item) => item.kind !== "string",
                  ) ||
                  data.getData("text/html")
                )
                  return false;
                const next: PasteToken = {
                  event,
                  view,
                  state: view.state,
                  text: data.getData("text/plain"),
                  sawText: false,
                };
                token = next;
                queueMicrotask(() => {
                  if (token === next) token = null;
                });
              } catch {
                token = null;
              }
              return false;
            },
          },
          transformPastedText(text, _plain, view) {
            // The argument is preferPlain/inCode, not proof of the text path.
            // Being called here plus the matching DOM event supplies that proof.
            if (
              token?.view === view &&
              token.state === view.state &&
              text === token.text
            )
              token.sawText = true;
            return text;
          },
          handlePaste(view, event, slice) {
            const captured = token;
            token = null;
            if (
              !captured ||
              captured.event !== event ||
              captured.view !== view ||
              event.defaultPrevented
            )
              return false;
            if (!current(view)) {
              refuse();
              return true;
            }
            if (!captured.sawText) return false;
            if (
              !ordinaryPipeline(view) ||
              view.state.selection.$from.parent.type.spec.code
            )
              return false;
            const left = ritualVisualV2AddressContext(
                captured.state.doc,
                captured.state.selection.from,
              ),
              right = ritualVisualV2AddressContext(
                captured.state.doc,
                captured.state.selection.to,
              );
            if (!left || !right) return false;
            const converted = convertRitualVisualV2AddressSlice(
              slice,
              view.state.schema,
              { before: left.before, after: right.after },
            );
            if (!converted) return false;
            // Unrelated literal paste remains PM's operation after a listener
            // changes state. Only an actual conversion candidate pins selection.
            if (captured.state !== view.state) {
              refuse();
              return true;
            }
            const tr = view.state.tr
              .replaceSelection(converted)
              .setMeta("paste", true)
              .setMeta("uiEvent", "paste");
            const result = applyRitualVisualV2AddressTransaction(view, tr);
            if (result === "changed") {
              refuse();
              return true;
            }
            return result === "converted";
          },
        },
        view(view) {
          live = view;
          // Capture the factory's tested core observer once. Reconfiguration
          // cannot substitute a different middle handler while preserving count.
          // Plugin.key is private; no key-name introspection is needed here.
          if (!observerInitialized) {
            observerInitialized = true;
            const handlers: unknown[] = [];
            view.someProp("handlePaste", (handler) => {
              handlers.push(handler);
              return false;
            });
            const controller = ritualVisualV2TransactionKey.get(view.state);
            if (
              handlers.length === 3 &&
              handlers[0] === controller?.props.handlePaste &&
              handlers[2] === plugin.props.handlePaste
            )
              originalObserver = handlers[1];
          }
          return {
            destroy() {
              if (live === view) {
                live = null;
                token = null;
              }
            },
          };
        },
      });
      return [plugin];
    },
  });
}

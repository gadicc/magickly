import type { EditorState } from "@tiptap/pm/state";
import { Plugin } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/** Actual immutable PM state, owned by one independent input observation. */
export interface RitualVisualV2InputSnapshot {
  readonly state: EditorState;
}
/** Repeated checks must retain an invalidating input epoch. */
export interface RitualVisualV2InputGuard {
  matches(snapshot: RitualVisualV2InputSnapshot): boolean;
}
/** False forbids claiming the surviving pane has released this lock. */
export interface RitualVisualV2FenceLease {
  release(): boolean;
}
/** A partially applied editable refresh could not be verifiably released. */
export class RitualVisualV2FenceError extends Error {
  constructor() {
    super("Visual fence could not be released");
    this.name = "RitualVisualV2FenceError";
  }
}
/** One actual PM lifetime's additive editable fence. Install its plugin at
 * Main construction. Settle independent input and finish every await BEFORE
 * locking; final checks, destruction and adoption must then share one turn.
 * Closure state and updateState(sameState) avoid transaction filters, history
 * and capture callbacks. Plugin-view update hooks still run; the independent
 * proof must catch any resulting input or state change. Never changes Tiptap's
 * independent editable option.
 * Actual v2 Main uses syntax DOM specs, with no native form-control node views.
 * This editable fence does not disable native controls added by a future node
 * view; that change needs an inert/control fence and new browser evidence.
 * It does not drain input or stop programmatic transactions. No native IME,
 * accessibility or WebKit evidence is implied by this experimental boundary.
 */
export function createRitualVisualV2Fence(): {
  readonly plugin: Plugin;
  isHeld(state: EditorState): boolean;
  lock(
    view: EditorView,
    snapshot: RitualVisualV2InputSnapshot,
    current: () => boolean,
    input: RitualVisualV2InputGuard,
  ): RitualVisualV2FenceLease | null;
} {
  let held: symbol | null = null;
  const plugin = new Plugin({
    props: { editable: () => held === null },
  });
  return {
    plugin,
    isHeld: (state) => held !== null && state.plugins.includes(plugin),
    lock(view, snapshot, current, input) {
      const token = Symbol("visual input fence");
      let needsRefresh = false;
      const exact = () =>
        input.matches(snapshot) &&
        current() &&
        !view.isDestroyed &&
        view.dom.isConnected &&
        !view.composing &&
        view.dragging === null &&
        view.state === snapshot.state &&
        view.state.plugins.includes(plugin);
      const refreshed = () => {
        const expected = !view.someProp(
          "editable",
          (editable) => editable(view.state) === false,
        );
        return (
          view.editable === expected &&
          view.dom.getAttribute("contenteditable") === String(expected)
        );
      };
      const release = (): boolean => {
        try {
          if (held === token) {
            held = null;
            needsRefresh = true;
          }
          // A stale release never changes another acquisition's guard.
          else if (held !== null) {
            needsRefresh = false;
            return true;
          }
          if (!needsRefresh) return true;
          if (view.isDestroyed) {
            if (view.dom.isConnected) return false;
            needsRefresh = false;
            return true;
          }
          try {
            view.updateState(view.state);
          } catch {
            return false;
          }
          if (view.isDestroyed) {
            if (view.dom.isConnected) return false;
            needsRefresh = false;
            return true;
          }
          if (!refreshed()) return false;
          needsRefresh = false;
          return true;
        } catch {
          return false;
        }
      };
      if (held !== null) return null;
      try {
        if (!exact() || !view.editable) return null;
      } catch {
        return null;
      }
      held = token;
      let accepted = false;
      try {
        view.updateState(view.state);
        accepted =
          exact() &&
          held === token &&
          !view.editable &&
          view.dom.getAttribute("contenteditable") === "false";
      } catch {
        /* Verify release even if refresh partly applied. */
      }
      if (accepted) return { release };
      if (!release()) throw new RitualVisualV2FenceError();
      return null;
    },
  };
}

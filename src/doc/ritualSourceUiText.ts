import { diagnosticCount } from "@codemirror/lint";
import { EditorState, type Extension } from "@codemirror/state";
import type { EditorView } from "@uiw/react-codemirror";

/** Presentation-only strings, already translated as complete UI messages. */
export interface RitualSourceUiText {
  readonly label: string;
  readonly blockId: string;
  readonly identity: string;
  readonly problems: string;
  readonly noProblems: string;
  readonly close: string;
}
/** Per-component presentation adapter. CM recreates all view plugins when its
 * phrases facet identity changes. Keep one facet and read committed UI strings
 * through accessors instead: these labels are neither source nor snapshot data.
 * update runs only after React commits and never dispatches an editor transaction.
 */
export function createRitualSourceUiText(initial: RitualSourceUiText): {
  readonly extension: Extension;
  readonly label: string;
  update(text: RitualSourceUiText, view: EditorView | null): void;
} {
  let current = Object.freeze({ ...initial });
  const phrases = {
    get "Show block ID $"() {
      return current.blockId;
    },
    get "Show identity $"() {
      return current.identity;
    },
    get Diagnostics() {
      return current.problems;
    },
    get "No diagnostics"() {
      return current.noProblems;
    },
    get close() {
      return current.close;
    },
  };
  return {
    extension: EditorState.phrases.of(phrases),
    get label() {
      return current.label;
    },
    update(text, view) {
      if (
        Object.keys(current).every(
          (key) =>
            current[key as keyof RitualSourceUiText] ===
            text[key as keyof RitualSourceUiText],
        )
      )
        return;
      const previous = current;
      current = Object.freeze({ ...text });
      if (!view || !view.dom.isConnected) return;
      view.contentDOM.setAttribute("aria-label", current.label);
      for (const button of view.dom.querySelectorAll<HTMLButtonElement>(
        "button[data-ritual-block-id],button[data-ritual-identity]",
      )) {
        button.title = view.state.phrase(
          button.dataset.ritualIdentity ? "Show identity $" : "Show block ID $",
          (button.dataset.ritualIdentity ?? button.dataset.ritualBlockId)!,
        );
        button.setAttribute("aria-label", button.title);
      }
      // These DOM labels belong to CM's open lint panel. Refresh only its UI
      // furniture; diagnostic messages are authored/parser text and stay intact.
      for (const list of view.dom.querySelectorAll<HTMLElement>(
        ".cm-panel-lint [role=listbox]",
      ))
        list.setAttribute("aria-label", current.problems);
      for (const close of view.dom.querySelectorAll<HTMLElement>(
        ".cm-panels button[name=close]",
      ))
        close.setAttribute("aria-label", current.close);
      const options = view.dom.querySelectorAll<HTMLElement>(
        ".cm-panel-lint [role=option]",
      );
      const empty =
        options.length === 1
          ? options[0].querySelector<HTMLElement>(".cm-diagnosticText")
          : null;
      if (
        diagnosticCount(view.state) === 0 &&
        empty &&
        (empty.textContent === previous.noProblems ||
          empty.textContent === "No diagnostics")
      )
        empty.textContent = current.noProblems;
    },
  };
}

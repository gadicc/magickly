import { forEachDiagnostic } from "@codemirror/lint";
import { StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
} from "@uiw/react-codemirror";
import type { RitualPugIdRange } from "./ritualPugIds";

const reveal = StateEffect.define<string>();
const visibility = StateEffect.define<boolean>();
const checked = StateEffect.define<{
  source: string;
  ranges: readonly RitualPugIdRange[];
}>();

class IdentityWidget extends WidgetType {
  constructor(
    readonly id: string,
    readonly literal: string,
  ) {
    super();
  }
  eq(other: IdentityWidget) {
    return this.id === other.id && this.literal === other.literal;
  }
  toDOM(view: EditorView) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = this.literal.startsWith("#")
      ? "#…"
      : this.literal.includes("u:id")
        ? "u:id=…"
        : "…";
    button.className = "ritual-folded-id";
    button.dataset.ritualIdentity = this.id;
    button.title = view.state.phrase("Show identity $", this.id);
    button.setAttribute("aria-label", button.title);
    button.onclick = () => view.dispatch({ effects: reveal.of(this.id) });
    return button;
  }
  ignoreEvent() {
    return true;
  }
}

/** Install only ranges produced by the syntax worker for this exact source. */
export function seedRitualSourceV2FoldRanges(
  source: string,
  ranges: readonly RitualPugIdRange[],
) {
  return checked.of({ source, ranges: ranges.map((range) => ({ ...range })) });
}

/** Toggle the retained fold view without parsing, replacing text or resetting history. */
export function setRitualSourceV2IdsFolded(folded: boolean) {
  return visibility.of(folded);
}

/**
 * Fold checked IDs without parsing on the main thread. While syntax is invalid
 * or a worker is pending, retain only mapped ranges whose exact bytes survive.
 */
export function ritualSourceV2Folding() {
  return StateField.define<{
    decorations: DecorationSet;
    expanded: ReadonlySet<string>;
    enabled: boolean;
  }>({
    create: () => ({
      decorations: Decoration.none,
      expanded: new Set(),
      enabled: true,
    }),
    update(value, transaction) {
      const expanded = new Set(value.expanded);
      let enabled = value.enabled;
      let revealed = false;
      for (const effect of transaction.effects)
        if (effect.is(visibility)) enabled = effect.value;
        else if (effect.is(reveal)) {
          expanded.add(effect.value);
          revealed = true;
        }
      if (transaction.selection && !transaction.docChanged) {
        const selection = transaction.state.selection.main;
        forEachDiagnostic(transaction.state, (_diagnostic, from, to) => {
          if (selection.from !== from || selection.to !== to) return;
          value.decorations.between(from, to, (start, end, decoration) => {
            if (from < start || from >= end) return;
            expanded.add((decoration.spec.widget as IdentityWidget).id);
            revealed = true;
          });
        });
      }
      for (const effect of transaction.effects)
        if (
          effect.is(checked) &&
          effect.value.source === transaction.newDoc.toString()
        ) {
          return {
            expanded,
            enabled,
            decorations: Decoration.set(
              effect.value.ranges
                .filter((range) => !expanded.has(range.id))
                .map((range) => {
                  const literal = transaction.newDoc.sliceString(
                    range.from,
                    range.to,
                  );
                  return Decoration.replace({
                    widget: new IdentityWidget(range.id, literal),
                  }).range(range.from, range.to);
                }),
              true,
            ),
          };
        }
      if (!transaction.docChanged && !revealed)
        return enabled === value.enabled ? value : { ...value, enabled };
      let filterFrom = revealed ? 0 : transaction.newDoc.length;
      let filterTo = revealed ? transaction.newDoc.length : 0;
      transaction.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
        filterFrom = Math.min(filterFrom, Math.max(0, fromB - 1));
        filterTo = Math.max(
          filterTo,
          Math.min(transaction.newDoc.length, toB + 1),
        );
      });
      return {
        expanded,
        enabled,
        decorations: value.decorations.map(transaction.changes).update({
          filterFrom,
          filterTo,
          filter: (from, to, decoration) => {
            const widget = decoration.spec.widget as IdentityWidget;
            return (
              !expanded.has(widget.id) &&
              transaction.newDoc.sliceString(from, to) === widget.literal
            );
          },
        }),
      };
    },
    provide: (self) => [
      EditorView.decorations.from(self, (value) =>
        value.enabled ? value.decorations : Decoration.none,
      ),
      EditorView.atomicRanges.of((view) => {
        const value = view.state.field(self);
        return value.enabled ? value.decorations : Decoration.none;
      }),
    ],
  });
}

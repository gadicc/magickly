"use client";

import { StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { pug } from "@codemirror/legacy-modes/mode/pug";
import {
  type Diagnostic,
  forEachDiagnostic,
  linter,
  lintGutter,
  lintKeymap,
  nextDiagnostic,
  openLintPanel,
  previousDiagnostic,
  setDiagnostics,
} from "@codemirror/lint";
import { Alert, Button } from "@mui/material";
import { useColorScheme } from "@mui/material/styles";
import {
  Annotation,
  basicSetup,
  Compartment,
  Decoration,
  type DecorationSet,
  EditorState,
  EditorView,
  type Extension,
  keymap,
  oneDarkHighlightStyle,
  StateEffect,
  StateField,
  WidgetType,
} from "@uiw/react-codemirror";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { RitualSourceWarning } from "./gdHallDiagnostics";
import {
  physicalDomTextFragmentV2,
  type RitualPhysicalSnapshotV2,
  sourcePhysicalSnapshotV2,
} from "./ritualPhysicalRecoveryV2";
import {
  ritualPugHeaderId,
  ritualPugIdRanges,
  ritualPugNodeIdsAtLine,
} from "./ritualPugIds";
import type { RitualSourceDialect } from "./ritualSource";
import type { RitualSourceDiagnostic } from "./ritualSourceDiagnostics";
import { captureRitualSourceIdentitySnapshot } from "./ritualSourceIdentities";
import type { RitualSourceIdentity } from "./ritualSourceIdentityContract";
import { createRitualSourceUiText } from "./ritualSourceUiText";
import { createRitualSourceV2Client } from "./ritualSourceV2Client";
import {
  createRitualSourceV2Destination,
  type RitualSourceV2Destination,
} from "./ritualSourceV2Destination";
import {
  createRitualSourceV2Editing,
  type RitualSourceV2Editing,
} from "./ritualSourceV2Editing";
import { createRitualSourceV2Fence } from "./ritualSourceV2Fence";
import type {
  RitualSourceV2Flush,
  RitualSourceV2SessionOptions,
} from "./ritualSourceV2Session";
import { attachRitualSourceV2VisualBoundary } from "./ritualSourceV2VisualBoundary";

/**
 * Pug's legacy mode marks each line's leading whitespace as `indent`,
 * which is no highlighting tag; mapping it to none leaves it unstyled, as
 * before, without CodeMirror's "Unknown highlighting tag indent" warning.
 */
const pugLanguage = StreamLanguage.define({
  ...pug,
  tokenTable: { indent: [] },
});

/**
 * The editor in the dark scheme (plan 076, step 5): Midnight's surfaces
 * and text, One Dark's syntax colours. Light adds nothing, so the editor
 * there is CodeMirror's light default, as before. The folded IDs' rules
 * name `.cm-editor` too, to outrank the light ones in the editor's theme.
 */
const darkEditor: Extension = [
  EditorView.theme(
    {
      "&": { color: "#e4e8ef" },
      ".cm-content": { caretColor: "#8ab4f8" },
      ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#8ab4f8" },
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
        { backgroundColor: "#2b3d5c" },
      ".cm-activeLine": { backgroundColor: "#8ab4f80d" },
      ".cm-activeLineGutter": { backgroundColor: "#1b2333" },
      ".cm-gutters": {
        backgroundColor: "#161d29",
        color: "#7d8799",
        borderRight: "1px solid rgba(170, 190, 220, 0.16)",
      },
      ".cm-panels": { backgroundColor: "#161d29", color: "#e4e8ef" },
      ".cm-panels.cm-panels-top": {
        borderBottom: "1px solid rgba(170, 190, 220, 0.16)",
      },
      ".cm-panels.cm-panels-bottom": {
        borderTop: "1px solid rgba(170, 190, 220, 0.16)",
      },
      ".cm-searchMatch": {
        backgroundColor: "#72a1ff59",
        outline: "1px solid #457dff",
      },
      ".cm-searchMatch.cm-searchMatch-selected": {
        backgroundColor: "#6199ff2f",
      },
      ".cm-selectionMatch": { backgroundColor: "#aafe661a" },
      "&.cm-focused .cm-matchingBracket, &.cm-focused .cm-nonmatchingBracket": {
        backgroundColor: "#bad0f847",
      },
      ".cm-tooltip": {
        border: "1px solid rgba(170, 190, 220, 0.16)",
        backgroundColor: "#1b2333",
        color: "#e4e8ef",
      },
      ".cm-tooltip .cm-tooltip-arrow:before": {
        borderTopColor: "transparent",
        borderBottomColor: "transparent",
      },
      ".cm-tooltip .cm-tooltip-arrow:after": {
        borderTopColor: "#1b2333",
        borderBottomColor: "#1b2333",
      },
      ".cm-tooltip-autocomplete": {
        "& > ul > li[aria-selected]": {
          backgroundColor: "#2b3d5c",
          color: "#e4e8ef",
        },
      },
      "&.cm-editor .ritual-folded-id": { color: "#a9b2c1" },
      "&.cm-editor .ritual-folded-id:hover, &.cm-editor .ritual-folded-id:focus-visible":
        { background: "#8ab4f81f", borderColor: "#8ab4f866" },
      "&.cm-editor .ritual-folded-id:focus-visible": {
        outlineColor: "#8ab4f8",
      },
    },
    { dark: true },
  ),
  syntaxHighlighting(oneDarkHighlightStyle),
];

const revealId = StateEffect.define<string>();
/** Marks the caret a host placed (`cursor`), which `onCursor` never echoes. */
const placedCaret = Annotation.define<boolean>();
function navigateDiagnostic(
  view: EditorView,
  command: (view: EditorView) => boolean,
) {
  if (command(view)) return true;
  const selection = view.state.selection.main;
  let alreadySelected = false;
  forEachDiagnostic(view.state, (_diagnostic, from, to) => {
    if (selection.from === from && selection.to === to) alreadySelected = true;
  });
  if (!alreadySelected) return false;
  // Native navigation is a no-op when the sole error is already selected.
  // Re-dispatch that selection so a newly folded ID becomes visible again.
  view.dispatch({ selection: view.state.selection, scrollIntoView: true });
  return true;
}
class IdWidget extends WidgetType {
  constructor(readonly id: string) {
    super();
  }
  eq(other: IdWidget) {
    return other.id === this.id;
  }
  toDOM(view: EditorView) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "#…";
    button.className = "ritual-folded-id";
    button.dataset.ritualBlockId = this.id;
    button.title = view.state.phrase("Show block ID $", this.id);
    button.setAttribute("aria-label", button.title);
    button.onclick = () => view.dispatch({ effects: revealId.of(this.id) });
    return button;
  }
  ignoreEvent() {
    return true;
  }
}

/**
 * The span a diagnostic underlines: its token (a tag, an attribute name,
 * an ID) when the column is known, else the line's content, or the start
 * of the document when there is no line.
 */
function diagnosticRange(
  doc: EditorState["doc"],
  at: { line?: number; column?: number },
) {
  if (at.line === undefined) return { from: 0, to: 0 };
  const line = doc.line(Math.max(1, Math.min(at.line, doc.lines)));
  if (at.column === undefined)
    return { from: line.from + line.text.search(/\S|$/), to: line.to };
  const from = line.from + Math.max(0, Math.min(at.column - 1, line.length));
  const rest = line.text.slice(from - line.from);
  return {
    from,
    to: Math.min(
      line.to,
      from +
        (rest.match(/^#?[A-Za-z0-9_-]+/)?.[0].length ??
          ((rest.codePointAt(0) ?? 0) > 0xffff ? 2 : 1)),
    ),
  };
}

/**
 * Runs `task` when the main thread is idle (within `timeout` ms at the
 * latest), or in a later task where `requestIdleCallback` is missing
 * (Safari). Returns its cancel function.
 */
function whenIdle(task: () => void, timeout: number): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(task, { timeout });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(task, 0);
  return () => window.clearTimeout(handle);
}

/**
 * Temple hall warnings for the exact bytes of `source` (plan 061, stage C).
 * The validator and the hall art load lazily, and only for source that
 * holds a hall, so other rituals' editors never fetch them. The warnings
 * parse the source themselves (as long as the editor's own parse, about
 * 80 ms for 75 KB), so they wait for a pause in typing and then for idle
 * time, behind the editor's own work. A result for older source, or one
 * that arrives after unmounting, is dropped.
 */
function useHallWarnings(
  source: string,
  enabled: boolean,
  headerless: boolean,
): { source: string; warnings: RitualSourceWarning[] } | null {
  const [found, setFound] = React.useState<{
    source: string;
    warnings: RitualSourceWarning[];
  } | null>(null);
  React.useEffect(() => {
    // Halls, and images of the retired temple drawings under /pics.
    if (!enabled || !/gdHall|\/pics\//.test(source)) {
      setFound(null);
      return;
    }
    let current = true;
    let cancelIdle = () => {};
    const timer = window.setTimeout(() => {
      import("./gdHallDiagnostics")
        .then(({ gdHallSourceWarnings }) => {
          if (!current) return;
          cancelIdle = whenIdle(() => {
            if (current)
              setFound({
                source,
                warnings: gdHallSourceWarnings(source, { headerless }),
              });
          }, 2000);
        })
        // A chunk that fails to load leaves the source without warnings.
        .catch(() => {});
    }, 300);
    return () => {
      current = false;
      window.clearTimeout(timer);
      cancelIdle();
    };
  }, [source, enabled, headerless]);
  return found;
}

/** Fold identity spans visually; the underlying document, selection copy and save bytes stay intact. */
export function ritualIdFolding() {
  const build = (
    source: string,
    expanded: Set<string>,
  ): DecorationSet | null => {
    const ranges = ritualPugIdRanges(source);
    if (!ranges) return null;
    return Decoration.set(
      ranges
        .filter((range) => !expanded.has(range.id))
        .map((range) =>
          Decoration.replace({ widget: new IdWidget(range.id) }).range(
            range.from,
            range.to,
          ),
        ),
      true,
    );
  };
  const field = StateField.define<{
    decorations: DecorationSet;
    expanded: Set<string>;
  }>({
    create(state) {
      return {
        decorations: build(state.doc.toString(), new Set()) ?? Decoration.none,
        expanded: new Set(),
      };
    },
    update(value, transaction) {
      const expanded = new Set(value.expanded);
      let reveal = false;
      for (const effect of transaction.effects)
        if (effect.is(revealId)) {
          expanded.add(effect.value);
          reveal = true;
        }
      // Diagnostic navigation includes F8, Problems clicks and panel arrows.
      // Reveal selected error text in the same transaction as its selection.
      if (transaction.selection && !transaction.docChanged) {
        const selection = transaction.state.selection.main;
        forEachDiagnostic(transaction.state, (_diagnostic, from, to) => {
          if (selection.from !== from || selection.to !== to) return;
          value.decorations.between(from, to, (start, end, decoration) => {
            if (from < start || from >= end) return;
            expanded.add((decoration.spec.widget as IdWidget).id);
            reveal = true;
          });
        });
      }
      if (!transaction.docChanged && !reveal) return value;
      return {
        expanded,
        decorations:
          build(transaction.state.doc.toString(), expanded) ??
          value.decorations.map(transaction.changes).update({
            filter: (from, to, decoration) => {
              const id = (decoration.spec.widget as IdWidget).id;
              return (
                !expanded.has(id) &&
                transaction.state.doc.sliceString(from, to) === `#${id}`
              );
            },
          }),
      };
    },
    provide: (self) => [
      EditorView.decorations.from(self, (value) => value.decorations),
      EditorView.atomicRanges.of((view) => view.state.field(self).decorations),
    ],
  });
  return field;
}

/**
 * The `scrollTop` that centres a line in the box that scrolls it, or null
 * when the line is already wholly in view. Everything in client pixels,
 * as measured; never below 0.
 */
export function centredScrollTop(
  line: { top: number; bottom: number },
  port: { top: number; bottom: number },
  scrollTop: number,
): number | null {
  if (line.top >= port.top && line.bottom <= port.bottom) return null;
  const room = port.bottom - port.top - (line.bottom - line.top);
  return Math.max(0, scrollTop + line.top - port.top - room / 2);
}

/** A caret the host asked for: 1-based, in the text `source`. */
export interface RitualSourceCursor {
  line: number;
  column: number;
  source: string;
}

/** Imperative Save boundary for this mounted v2 source generation. */
export interface RitualSourceV2Ready {
  flush(): Promise<RitualSourceV2Flush>;
  snapshot(): ReturnType<typeof captureRitualSourceIdentitySnapshot>;
  /** Fixed opt-in staging capability; Save/forward handoff remain inactive
   * until Core owns capture and this exact destination has been activated. */
  readonly sourceDestination?: Pick<RitualSourceV2Destination, "prepare">;
  /** Only present for the explicit generation-scoped handoff capability. */
  readonly visualHandoff?: Pick<
    ReturnType<typeof attachRitualSourceV2VisualBoundary>,
    "prepare"
  >;
}

// Claimed in layout, never render: StrictMode and speculative configuration
// may allocate editing owners which never bind an actual native view.
const destinationEditingOwners = new WeakMap<
  RitualSourceV2Destination,
  RitualSourceV2Editing
>();

type SourceDialectProps =
  | { dialect: RitualSourceDialect; onChange(value: string): void; v2?: never }
  | {
      dialect: "pug-v2";
      onChange?: never;
      v2: {
        /** Per-load nonce, never reused while mounted. Stable during editing; replace for every external load, projection or account/ritual switch. */
        generation: string;
        initialIdentities?: readonly RitualSourceIdentity[];
        /** Raw final teardown recovery, independent of normal capture/ready. */
        onPhysical?(snapshot: RitualPhysicalSnapshotV2): void;
        /** Fixed per generation. No production caller enables this capability. */
        allowVisualHandoff?: boolean;
        /** Fixed per generation; caller hides the whole pending slot including
         * tools. Core's source capture must be current BEFORE first enablement. */
        sourceDestination?:
          | { controller: RitualSourceV2Destination; sourceCurrent?: never }
          | { controller?: never; sourceCurrent(): boolean };
        options: RitualSourceV2SessionOptions;
        /** Null fires inside handoff retirement; it must not cancel that
         * expected transfer. Returning from Visual needs a new generation. */
        onReady?(ready: RitualSourceV2Ready | null): void;
      };
    };

interface SourceV2Configuration {
  generation: string;
  editing: RitualSourceV2Editing | null;
  visualFence?: ReturnType<typeof createRitualSourceV2Fence>;
  destination?: RitualSourceV2Destination;
  error?: unknown;
  current(): boolean;
  reportError(error: unknown): void;
  physical?(snapshot: RitualPhysicalSnapshotV2): void;
}

/** Shared Pug/Ritual Text source panel with optional, lossless identity folding. */
export default function RitualSourceEditor({
  value,
  dialect,
  onChange,
  v2,
  disabled,
  label: inputLabel = /*i18n*/ "Ritual semantic source",
  onCompositionChange,
  diagnostic,
  fill = false,
  header,
  reveal,
  follow,
  onCaretNode,
  headerless = false,
  cursor,
  onCursor,
}: {
  value: string;
  disabled: boolean;
  label?: string;
  onCompositionChange?(composing: boolean): void;
  diagnostic?: RitualSourceDiagnostic | null;
  /** Fill a sized flex parent instead of the inline form's bounded height. */
  fill?: boolean;
  /** Leading content for the tools row, such as the panel title. */
  header?: React.ReactNode;
  /** Select and scroll to a 1-based line whenever `key` changes. */
  reveal?: { line: number; key: number } | null;
  /** Scroll a node's header line into view, without selecting it, per `key`. */
  follow?: { id: string; key: number } | null;
  /** The nodes around the caret, innermost first, when they change while focused. */
  onCaretNode?(ids: string[]): void;
  /**
   * The source is ritual Pug without its header line (the `/gd/halls/editor`
   * page's hall); hall warnings count lines from its first.
   */
  headerless?: boolean;
  /**
   * Puts the caret here, without taking the focus, whenever a new object
   * is given (and again for a new editor view, as Strict Mode makes one),
   * if the text is still `source`. The editor's own box then scrolls to
   * centre the line if it is not wholly in view; the page never scrolls.
   * Give it with, or after, the `value` it names: one given before is
   * spent on the text then shown and skipped. The hall editor's drawing
   * places it on the tag it selects (plan 063).
   */
  cursor?: RitualSourceCursor | null;
  /**
   * The caret (1-based) whenever the author moves it, or types, while the
   * editor has the focus; never for `cursor` or a new `value`.
   */
  onCursor?(at: { line: number; column: number }): void;
} & SourceDialectProps) {
  const { t } = useUiLanguage();
  const label = t(inputLabel);
  const uiText = {
    label,
    blockId: t(/*i18n*/ "Show block ID {id}", { id: "$" }),
    identity: t(/*i18n*/ "Show identity {id}", { id: "$" }),
    problems: t(/*i18n*/ "Problems"),
    noProblems: t(/*i18n*/ "No problems"),
    close: t(/*i18n*/ "Close"),
  };
  const [ui] = React.useState(() => createRitualSourceUiText(uiText));
  const projectedValue = React.useMemo(
    () => (dialect === "pug-v2" ? value.replace(/\r\n?/g, "\n") : value),
    [dialect, value],
  );
  const diagnosticSource = React.useMemo(
    () =>
      dialect === "pug-v2"
        ? diagnostic?.source.replace(/\r\n?/g, "\n")
        : diagnostic?.source,
    [dialect, diagnostic?.source],
  );
  const [foldIds, setFoldIds] = React.useState(true);
  const [idFolding] = React.useState(ritualIdFolding);
  const host = React.useRef<HTMLDivElement>(null);
  const view = React.useRef<EditorView | null>(null);
  // Last engine-rendered viewport text, not a source/identity projection. A DOM
  // edit can precede CM's observer transaction and must survive immediate close.
  const renderedPhysicalText = React.useRef<{
    view: EditorView;
    text: string | null;
  } | null>(null);
  const latest = React.useRef({
    onChange,
    value,
    onCaretNode,
    onCursor,
    onCompositionChange,
    diagnosticSource,
  });
  const caretNode = React.useRef<string | null>(null);
  const composing = React.useRef(false);
  const [v2HasError, setV2HasError] = React.useState(false);
  const latestV2 = React.useRef(v2);
  const committedConfiguration = React.useRef<SourceV2Configuration | null>(
    null,
  );
  const generation = v2?.generation;
  const configure = (
    initial: typeof v2,
    source: string,
  ): SourceV2Configuration | null => {
    if (!initial) return null;
    const bound = initial.generation;
    let self: SourceV2Configuration;
    const current = () =>
      committedConfiguration.current === self ? latestV2.current : undefined;
    const reportError = (error: unknown) => {
      try {
        current()?.options.onError(error);
      } catch (failure) {
        console.error("Ritual source callback failed", failure);
      }
    };
    const invoke = (callback: () => void) => {
      try {
        callback();
      } catch (error) {
        reportError(error);
      }
    };
    const active = () => {
      try {
        return current()?.options.current() ?? false;
      } catch (error) {
        reportError(error);
        return false;
      }
    };
    try {
      const editing = createRitualSourceV2Editing(
        {
          current: active,
          adopt: (documentJson) =>
            current()?.options.adopt(documentJson) ?? null,
          onSnapshot: (snapshot, changed) =>
            invoke(() => current()?.options.onSnapshot(snapshot, changed)),
          onValidated: (checked) =>
            invoke(() => current()?.options.onValidated(checked)),
          onStatus: (status) =>
            invoke(() => current()?.options.onStatus(status)),
          onError: reportError,
          createClient: () => {
            const scope = current();
            if (!scope) throw new Error("Source generation is inactive");
            return (
              scope.options.createClient?.() ?? createRitualSourceV2Client()
            );
          },
        },
        { source, identities: initial.initialIdentities ?? [] },
      );
      self = {
        generation: bound,
        editing,
        current: active,
        reportError,
        physical: (snapshot) => current()?.onPhysical?.(snapshot),
        ...(initial.allowVisualHandoff
          ? { visualFence: createRitualSourceV2Fence() }
          : {}),
        ...(initial.sourceDestination
          ? {
              destination:
                initial.sourceDestination.controller ??
                createRitualSourceV2Destination({
                  current: active,
                  sourceCurrent: () =>
                    current()?.sourceDestination?.sourceCurrent?.() ?? false,
                }),
            }
          : {}),
      };
    } catch (error) {
      self = {
        generation: bound,
        editing: null,
        error,
        current: active,
        reportError,
      };
    }
    return self;
  };
  const [configured, setConfigured] = React.useState(() =>
    configure(v2, value),
  );
  let configuration = configured;
  if (configured?.generation !== generation) {
    configuration = configure(v2, value);
    setConfigured(configuration);
  }
  const editingV2 = configuration?.editing ?? undefined;
  const recoveryProblem = dialect === "pug-v2" && !editingV2;
  const previousDialect = React.useRef(dialect);
  const previousConfiguration = React.useRef(configuration);
  // The one place a component reads the colour scheme (plan 076,
  // decision 3): the editor mounts on the client, after hydration, and
  // its theme lives in CodeMirror's state, beyond CSS. `colorScheme` is
  // undefined until MUI resolves it, which reads as light.
  const dark = useColorScheme().colorScheme === "dark";
  const [scheme] = React.useState(() => new Compartment());
  const darkNow = React.useRef(dark);
  darkNow.current = dark;
  const extensions = React.useMemo(
    () => [
      ui.extension,
      linter(null),
      lintGutter(),
      keymap.of([
        ...lintKeymap.filter((binding) => binding.key !== "F8"),
        { key: "F8", run: (view) => navigateDiagnostic(view, nextDiagnostic) },
        {
          key: "Shift-F8",
          run: (view) => navigateDiagnostic(view, previousDiagnostic),
        },
      ]),
      basicSetup({ foldGutter: false }),
      // After basicSetup, whose light highlighting is only a fallback.
      // The scheme as it is now; the effect below keeps it current.
      scheme.of(darkNow.current ? darkEditor : []),
      EditorView.lineWrapping,
      EditorState.readOnly.of(disabled || recoveryProblem),
      EditorView.editable.of(!disabled && !recoveryProblem),
      EditorView.updateListener.of((update) => {
        // Decoration, folding and locale changes also redraw viewport text.
        renderedPhysicalText.current = {
          view: update.view,
          text: update.view.contentDOM.textContent,
        };
        if (update.docChanged) {
          if (dialect === "pug-v2") {
            const source = latest.current.diagnosticSource;
            setV2HasError(
              source !== undefined &&
                source.length === update.state.doc.length &&
                source === update.state.doc.toString(),
            );
          }
          latest.current.onChange?.(update.state.doc.toString());
        }
        if (!update.view.hasFocus) {
          caretNode.current = null;
          return;
        }
        if (!update.selectionSet && !update.focusChanged && !update.docChanged)
          return;
        const { doc } = update.state;
        // After `onChange`, so a host sees the typing before the caret in it.
        if (
          (update.selectionSet || update.docChanged) &&
          !update.transactions.some((tr) => tr.annotation(placedCaret))
        ) {
          const head = update.state.selection.main.head;
          const line = doc.lineAt(head);
          latest.current.onCursor?.({
            line: line.number,
            column: head - line.from + 1,
          });
        }
        const ids = ritualPugNodeIdsAtLine(
          (line) => doc.line(line).text,
          doc.lineAt(update.state.selection.main.head).number,
        );
        const key = ids.join(" ");
        if (key === caretNode.current) return;
        caretNode.current = key;
        latest.current.onCaretNode?.(ids);
      }),
      ...(dialect === "pug"
        ? [pugLanguage, ...(foldIds ? [idFolding] : [])]
        : editingV2
          ? [
              pugLanguage,
              editingV2.extension,
              ...(configuration?.destination
                ? [configuration.destination.extension]
                : []),
              ...(configuration?.visualFence
                ? [configuration.visualFence.extension]
                : []),
            ]
          : []),
      EditorView.domEventHandlers({
        compositionstart: () => {
          composing.current = true;
          latest.current.onCompositionChange?.(true);
          return false;
        },
        compositionend: () => {
          composing.current = false;
          latest.current.onCompositionChange?.(false);
          return false;
        },
      }),
      EditorView.contentAttributes.of((editor) => {
        // Hall warnings do not make the source invalid; only errors do.
        let invalid = false;
        forEachDiagnostic(editor.state, (found) => {
          if (found.severity === "error") invalid = true;
        });
        return {
          dir: "ltr",
          "aria-label": ui.label,
          "aria-multiline": "true",
          "aria-invalid": invalid ? "true" : "false",
          spellcheck: "false",
        };
      }),
      EditorView.theme({
        "&": {
          direction: "ltr",
          ...(fill
            ? { height: "100%" }
            : { minHeight: "25rem", maxHeight: "65vh" }),
          fontSize: "0.85rem",
          border: "1px solid #8886",
          borderRadius: "4px",
        },
        ".cm-scroller": { overflow: "auto" },
        ".ritual-folded-id": {
          font: "inherit",
          color: "#52657e",
          background: "transparent",
          border: "1px solid transparent",
          opacity: "0.5",
          borderRadius: "3px",
          padding: "0 0.15em",
          cursor: "pointer",
        },
        ".ritual-folded-id:hover, .ritual-folded-id:focus-visible": {
          opacity: "1",
          background: "#b8c5d41a",
          borderColor: "#8b9caf66",
        },
        ".ritual-folded-id:focus-visible": {
          outline: "2px solid #52657e",
          outlineOffset: "1px",
        },
      }),
    ],
    [
      dialect,
      foldIds,
      disabled,
      ui,
      idFolding,
      fill,
      scheme,
      editingV2,
      configuration,
      recoveryProblem,
    ],
  );
  const mountedConfiguration = React.useRef({
    extensions,
    editingV2,
    projectedValue,
    dialect,
    generation,
    configuration,
  });
  const visualBoundary = React.useRef<{
    view: EditorView;
    configuration: SourceV2Configuration;
    boundary: ReturnType<typeof attachRitualSourceV2VisualBoundary>;
  } | null>(null);
  const bindVisualBoundary = React.useCallback(
    (instance: EditorView, scope: SourceV2Configuration | null) => {
      const existing = visualBoundary.current;
      if (existing?.view === instance && existing.configuration === scope)
        return;
      existing?.boundary.dispose();
      visualBoundary.current = null;
      if (
        scope?.visualFence &&
        scope.editing &&
        (!scope.destination || scope.destination.phase === "active")
      )
        visualBoundary.current = {
          view: instance,
          configuration: scope,
          boundary: attachRitualSourceV2VisualBoundary({
            view: instance,
            editing: scope.editing,
            fence: scope.visualFence,
            sourceCurrent: () =>
              scope.current() &&
              (!scope.destination || scope.destination.surface.current()),
          }),
        };
    },
    [],
  );
  const suspendedState = React.useRef<{
    configuration: SourceV2Configuration | null;
    state: EditorState;
    top: number;
    left: number;
  } | null>(null);
  // A speculative/suspended render must never change callbacks or configuration
  // used by the still-visible committed editor.
  React.useLayoutEffect(() => {
    ui.update(uiText, view.current);
    latest.current = {
      onChange,
      value,
      onCaretNode,
      onCursor,
      onCompositionChange,
      diagnosticSource,
    };
    latestV2.current = v2;
    committedConfiguration.current = configuration;
    mountedConfiguration.current = {
      extensions,
      editingV2,
      projectedValue,
      dialect,
      generation,
      configuration,
    };
    if (
      dialect !== "pug-v2" ||
      suspendedState.current?.configuration !== configuration
    )
      suspendedState.current = null;
  });
  // Destination changes replace their actual physical lifetime. Ordinary
  // generation changes retain the existing setState path and DOM shape.
  const constructionScope = configuration?.destination ?? null;
  const destinationConfiguration = constructionScope ? configuration : null;
  React.useLayoutEffect(() => {
    if (!host.current) return;
    const current = mountedConfiguration.current;
    const destination = constructionScope;
    const editing = destinationConfiguration?.editing;
    if (destination && editing) {
      const claimed = destinationEditingOwners.get(destination);
      if (claimed && claimed !== editing) {
        suspendedState.current = null;
        current.configuration?.reportError(
          new Error("Source destination editing owner changed"),
        );
        return;
      }
      destinationEditingOwners.set(destination, editing);
    }
    if (destination && !destination.prepareMount(host.current)) {
      suspendedState.current = null;
      return;
    }
    if (!destination) {
      host.current.hidden = false;
      host.current.inert = false;
    }
    const retained =
      current.dialect === "pug-v2" &&
      suspendedState.current?.configuration === current.configuration &&
      !current.configuration?.visualFence?.isHeld(suspendedState.current.state)
        ? suspendedState.current
        : null;
    // A retained state can carry old editable facets. Reconfigure it
    // before construction (and native input attachment), not in a later layout
    // effect. Existing fields keep text, selection, identities and Undo history.
    const state = retained
      ? retained.state.update({
          effects: StateEffect.reconfigure.of(current.extensions),
          filter: false,
        }).state
      : EditorState.create({
          doc: current.editingV2?.recovery().source ?? latest.current.value,
          extensions: current.extensions,
        });
    // CM.destroy() can synchronously blur/commit one final transaction. Retain
    // its immutable result without reading a destroyed view afterward.
    const finalState = { current: state };
    const instance = new EditorView({
      parent: host.current,
      state,
      dispatchTransactions(transactions, live) {
        try {
          live.update(transactions);
        } finally {
          finalState.current = live.state;
          // CM's phrase/locale shortcut calls setState and skips updateListener.
          renderedPhysicalText.current = {
            view: live,
            text: live.contentDOM.textContent,
          };
        }
      },
    });
    previousDialect.current = current.dialect;
    previousConfiguration.current = current.configuration;
    if (retained) {
      instance.scrollDOM.scrollTop = retained.top;
      instance.scrollDOM.scrollLeft = retained.left;
    }
    view.current = instance;
    renderedPhysicalText.current = {
      view: instance,
      text: instance.contentDOM.textContent,
    };
    let retired = false;
    let unbindDestination: (() => void) | undefined;
    const retire = (retain: boolean) => {
      if (retired) return;
      retired = true;
      unbindDestination?.();
      const binding = visualBoundary.current;
      if (binding?.view === instance) {
        binding.boundary.dispose();
        visualBoundary.current = null;
      }
      const active = mountedConfiguration.current;
      try {
        active.editingV2?.remember(instance);
      } catch (error) {
        active.configuration?.reportError(error);
      }
      // setState replacements do not use dispatchTransactions. Start cleanup
      // from the actual current state, then retain any synchronous blur commit.
      finalState.current = instance.state;
      const scroll = {
        top: instance.scrollDOM.scrollTop,
        left: instance.scrollDOM.scrollLeft,
      };
      view.current = null;
      const hadComposition =
        composing.current || instance.composing || instance.compositionStarted;
      let unsettled: RitualPhysicalSnapshotV2["unsettled"] = null;
      const observed = renderedPhysicalText.current;
      let currentDomText: string | null = null,
        domCaptureFailed = false;
      try {
        currentDomText = instance.contentDOM.textContent;
      } catch {
        domCaptureFailed = true;
      }
      if (
        hadComposition ||
        domCaptureFailed ||
        observed?.view !== instance ||
        observed.text !== currentDomText
      ) {
        unsettled = {
          reason: hadComposition ? "composition" : "capture-error",
          domText: domCaptureFailed
            ? null
            : physicalDomTextFragmentV2(instance.contentDOM),
          partial: true,
        };
      }
      if (renderedPhysicalText.current?.view === instance)
        renderedPhysicalText.current = null;
      try {
        if (
          composing.current ||
          instance.composing ||
          instance.compositionStarted
        ) {
          composing.current = false;
          latest.current.onCompositionChange?.(false);
        }
      } catch (error) {
        if (active.configuration) active.configuration.reportError(error);
        else console.error("Ritual source composition callback failed", error);
      } finally {
        try {
          instance.destroy();
        } finally {
          // Recovery survives scope loss too. Read the retained immutable state,
          // never a destroyed view; this does not publish or grant authority.
          let remembered = false;
          try {
            active.editingV2?.remember({ state: finalState.current });
            remembered = !!active.editingV2;
          } catch (error) {
            active.configuration?.reportError(error);
          }
          if (active.dialect === "pug-v2") {
            let retained: Parameters<typeof sourcePhysicalSnapshotV2>[1] = null;
            if (remembered) {
              try {
                retained = active.editingV2!.recovery();
              } catch {
                active.configuration?.reportError(
                  new Error("Physical source identities unavailable"),
                );
              }
            }
            try {
              active.configuration?.physical?.(
                sourcePhysicalSnapshotV2(
                  finalState.current,
                  retained,
                  unsettled,
                ),
              );
            } catch {
              active.configuration?.reportError(
                new Error("Physical source recovery unavailable"),
              );
            }
          }
          // A failed physical handoff can leave its fence held. Recover raw
          // data into a fresh state; a suspended lock has no live lease owner.
          suspendedState.current =
            retain &&
            active.dialect === "pug-v2" &&
            (!active.configuration?.destination ||
              active.configuration.destination.phase === "active") &&
            !active.configuration?.visualFence?.isHeld(finalState.current)
              ? {
                  configuration: active.configuration,
                  state: finalState.current,
                  ...scroll,
                }
              : null;
          if (renderedPhysicalText.current?.view === instance)
            renderedPhysicalText.current = null;
        }
      }
    };
    if (destination && current.editingV2)
      unbindDestination = destination.bind({
        view: instance,
        editing: current.editingV2,
        mount: host.current,
        retire: () => retire(false),
        activated: () => bindVisualBoundary(instance, current.configuration),
        deactivated: () => {
          const binding = visualBoundary.current;
          if (binding?.view === instance) {
            binding.boundary.dispose();
            visualBoundary.current = null;
          }
        },
      });
    bindVisualBoundary(instance, current.configuration);
    return () => retire(true);
    // The view owns its selection and scroll for its entire mounted lifetime.
  }, [bindVisualBoundary, constructionScope, destinationConfiguration]);
  React.useLayoutEffect(() => {
    const instance = view.current;
    if (!instance) return;
    const changedDialect = previousDialect.current !== dialect;
    previousDialect.current = dialect;
    const changedConfiguration =
      previousConfiguration.current !== configuration;
    previousConfiguration.current = configuration;
    const old = instance.state.doc.toString();
    // V2 owns its live buffer: prop echoes or lagging host persistence cannot
    // overwrite input. An external replacement requires a new generation.
    if (
      changedDialect ||
      changedConfiguration ||
      (dialect !== "pug-v2" && old !== projectedValue)
    ) {
      const binding = visualBoundary.current;
      if (binding?.view === instance) {
        binding.boundary.dispose();
        visualBoundary.current = null;
      }
      // External projections (visual changes, discard, dialect switching) are
      // authoritative now. Reset source Undo so it cannot restore stale syntax.
      let from = 0;
      while (
        from < old.length &&
        from < projectedValue.length &&
        old[from] === projectedValue[from]
      )
        from++;
      let end = old.length;
      let newEnd = projectedValue.length;
      while (
        end > from &&
        newEnd > from &&
        old[end - 1] === projectedValue[newEnd - 1]
      ) {
        end--;
        newEnd--;
      }
      const transaction = instance.state.update({
        changes: { from, to: end, insert: projectedValue.slice(from, newEnd) },
      });
      const scrollTop = instance.scrollDOM.scrollTop;
      const scrollLeft = instance.scrollDOM.scrollLeft;
      instance.setState(
        EditorState.create({
          doc: projectedValue,
          selection: transaction.state.selection,
          extensions,
        }),
      );
      instance.scrollDOM.scrollTop = scrollTop;
      instance.scrollDOM.scrollLeft = scrollLeft;
      editingV2?.setFolded(instance, foldIds);
      bindVisualBoundary(instance, configuration);
      renderedPhysicalText.current = {
        view: instance,
        text: instance.contentDOM.textContent,
      };
    } else {
      instance.dispatch({ effects: StateEffect.reconfigure.of(extensions) });
    }
  }, [
    projectedValue,
    dialect,
    extensions,
    editingV2,
    configuration,
    foldIds,
    bindVisualBoundary,
  ]);
  React.useLayoutEffect(() => {
    if (view.current && editingV2) editingV2.setFolded(view.current, foldIds);
  }, [editingV2, foldIds]);
  React.useLayoutEffect(() => {
    const instance = view.current,
      ready = latestV2.current?.onReady;
    if (!instance || !editingV2 || !ready) return;
    let mounted = true;
    const lifetimeOwned = () =>
      mounted &&
      view.current === instance &&
      (configuration?.current() ?? false);
    const owned = () =>
      lifetimeOwned() &&
      (!configuration?.destination ||
        configuration.destination.phase === "active");
    const destination = configuration?.destination;
    const handle: RitualSourceV2Ready = {
      ...(destination
        ? {
            sourceDestination: {
              prepare: (...args: Parameters<typeof destination.prepare>) =>
                lifetimeOwned()
                  ? destination.prepare(...args)
                  : Promise.resolve({ kind: "busy" as const }),
            },
          }
        : {}),
      ...(configuration?.visualFence
        ? {
            visualHandoff: {
              prepare: (
                ...args: Parameters<
                  ReturnType<
                    typeof attachRitualSourceV2VisualBoundary
                  >["prepare"]
                >
              ) => {
                const binding = visualBoundary.current;
                return owned() &&
                  binding?.view === instance &&
                  binding.configuration === configuration
                  ? binding.boundary.prepare(...args)
                  : Promise.resolve({ kind: "busy" as const });
              },
            },
          }
        : {}),
      flush: () =>
        owned()
          ? editingV2.flush(instance)
          : Promise.resolve({ kind: "busy", reason: "inactive" }),
      snapshot: () => {
        if (!owned()) throw new Error("Source editor is no longer active");
        return captureRitualSourceIdentitySnapshot(instance.state);
      },
    };
    try {
      ready(handle);
    } catch (error) {
      configuration?.reportError(error);
    }
    return () => {
      mounted = false;
      try {
        ready(null);
      } catch (error) {
        configuration?.reportError(error);
      }
    };
  }, [editingV2, configuration]);
  const reportedRecovery = React.useRef<SourceV2Configuration | null>(null);
  React.useLayoutEffect(() => {
    if (
      recoveryProblem &&
      configuration &&
      reportedRecovery.current !== configuration
    ) {
      reportedRecovery.current = configuration;
      configuration.reportError(configuration.error);
    }
  }, [recoveryProblem, configuration]);
  // The scheme, after any new state above: a switch reconfigures only the
  // compartment, and a state rebuilt from extensions made before a switch
  // gets the scheme back. Every render, since it is one comparison.
  React.useLayoutEffect(() => {
    const instance = view.current;
    if (!instance || (scheme.get(instance.state) === darkEditor) === dark)
      return;
    instance.dispatch({ effects: scheme.reconfigure(dark ? darkEditor : []) });
  });
  // After the value is applied, so a caret for the new text finds it.
  const placed = React.useRef<{
    view: EditorView | null;
    cursor: RitualSourceCursor | null;
  }>({ view: null, cursor: null });
  React.useLayoutEffect(() => {
    const instance = view.current;
    if (!instance || !cursor) return;
    if (placed.current.view === instance && placed.current.cursor === cursor)
      return;
    placed.current = { view: instance, cursor };
    const { doc } = instance.state;
    if (
      cursor.line < 1 ||
      cursor.line > doc.lines ||
      doc.toString() !==
        (dialect === "pug-v2"
          ? cursor.source.replace(/\r\n?/g, "\n")
          : cursor.source)
    )
      return;
    const line = doc.line(cursor.line);
    const pos =
      line.from + Math.min(Math.max(cursor.column - 1, 0), line.length);
    const main = instance.state.selection.main;
    if (!main.empty || main.head !== pos)
      instance.dispatch({
        selection: { anchor: pos },
        annotations: placedCaret.of(true),
      });
    // Measured, not read now: a new value's line heights are estimates
    // until CodeMirror measures them. The line is scrolled to even when
    // the caret was already there.
    instance.requestMeasure({
      read: (editor) => {
        const block = editor.lineBlockAt(pos);
        const port = editor.scrollDOM.getBoundingClientRect();
        return {
          line: {
            top: editor.documentTop + block.top,
            bottom: editor.documentTop + block.bottom,
          },
          port: { top: port.top, bottom: port.bottom },
          scrollTop: editor.scrollDOM.scrollTop,
        };
      },
      write: ({ line, port, scrollTop }, editor) => {
        const top = centredScrollTop(line, port, scrollTop);
        if (top !== null) editor.scrollDOM.scrollTop = top;
      },
    });
  }, [cursor, dialect]);
  const hallWarnings = useHallWarnings(
    value,
    dialect === "pug" && diagnostic?.source !== value,
    headerless,
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: projections and reconfiguration can replace the CodeMirror state; reapply its diagnostics afterward.
  React.useLayoutEffect(() => {
    const instance = view.current;
    if (!instance) return;
    const { doc } = instance.state;
    const text = doc.toString();
    const active = diagnosticSource === text ? diagnostic : null;
    if (dialect === "pug-v2") setV2HasError(Boolean(active));
    const diagnostics: Diagnostic[] = [];
    if (active)
      diagnostics.push({
        ...diagnosticRange(doc, active),
        severity: "error",
        message: active.message,
        source:
          active.column === undefined ? undefined : `Column ${active.column}`,
      });
    if (hallWarnings?.source === text)
      for (const warning of hallWarnings.warnings)
        diagnostics.push({
          ...diagnosticRange(doc, warning),
          severity: "warning",
          message: warning.message,
          source: "Temple hall",
        });
    instance.dispatch(setDiagnostics(instance.state, diagnostics));
  }, [
    diagnostic,
    diagnosticSource,
    hallWarnings,
    value,
    extensions,
    dialect,
    v2HasError,
  ]);
  // A remounted panel must not replay a reveal it already applied.
  const revealed = React.useRef(reveal?.key);
  React.useEffect(() => {
    const instance = view.current;
    if (!instance || !reveal || reveal.key === revealed.current) return;
    revealed.current = reveal.key;
    const line = instance.state.doc.line(
      Math.max(1, Math.min(reveal.line, instance.state.doc.lines)),
    );
    instance.dispatch({
      selection: { anchor: line.from, head: line.to },
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    instance.focus();
  }, [reveal]);
  // Like reveal: a remounted panel must not replay an earlier follow.
  const followed = React.useRef(follow?.key);
  React.useEffect(() => {
    const instance = view.current;
    if (!instance || !follow || follow.key === followed.current) return;
    followed.current = follow.key;
    if (instance.hasFocus) return;
    const { doc } = instance.state;
    for (let n = 1; n <= doc.lines; n++) {
      const line = doc.line(n);
      if (ritualPugHeaderId(line.text) !== follow.id) continue;
      const block = instance.lineBlockAt(line.from);
      const top = instance.scrollDOM.scrollTop;
      const visible =
        block.top >= top &&
        block.bottom <= top + instance.scrollDOM.clientHeight;
      if (!visible)
        instance.dispatch({
          effects: EditorView.scrollIntoView(line.from, { y: "center" }),
        });
      return;
    }
  }, [follow]);
  const hasError =
    dialect === "pug-v2" ? v2HasError : diagnosticSource === projectedValue;
  const hasWarnings =
    hallWarnings?.source === value && hallWarnings.warnings.length > 0;
  const hasDiagnostic = hasError || hasWarnings;
  const tools = (dialect === "pug" ||
    dialect === "pug-v2" ||
    hasDiagnostic) && (
    <div
      role="group"
      aria-label={t(/*i18n*/ "Source editor tools")}
      style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem" }}
    >
      {(dialect === "pug" || dialect === "pug-v2") && (
        <Button
          size="small"
          type="button"
          aria-pressed={!foldIds}
          disabled={recoveryProblem}
          onClick={() => setFoldIds((current) => !current)}
        >
          {t(foldIds ? /*i18n*/ "Show IDs" : /*i18n*/ "Fold IDs")}
        </Button>
      )}
      {hasDiagnostic && (
        <>
          <Button
            size="small"
            type="button"
            title={t(
              hasError
                ? /*i18n*/ "F8; Shift+F8 for the previous error"
                : /*i18n*/ "F8; Shift+F8 for the previous warning",
            )}
            onClick={() => {
              if (view.current) {
                navigateDiagnostic(view.current, nextDiagnostic);
                view.current.focus();
              }
            }}
          >
            {t(hasError ? /*i18n*/ "Go to error" : /*i18n*/ "Go to warning")}
          </Button>
          <Button
            size="small"
            type="button"
            title="Ctrl+Shift+M (Cmd+Shift+M on Mac)"
            onClick={() => {
              if (view.current) openLintPanel(view.current);
            }}
          >
            {t(/*i18n*/ "Problems")}
          </Button>
        </>
      )}
    </div>
  );
  return (
    <>
      {recoveryProblem && (
        <Alert severity="error">
          {t(
            /*i18n*/ "Source recovery information is unsupported. The source is read-only and can be copied.",
          )}
        </Alert>
      )}
      {header ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.25rem 0.5rem",
          }}
        >
          {header}
          {tools}
        </div>
      ) : (
        tools
      )}
      <div ref={host} style={fill ? { flex: 1, minHeight: 0 } : undefined} />
    </>
  );
}

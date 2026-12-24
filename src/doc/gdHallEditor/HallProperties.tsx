"use client";

import Add from "@mui/icons-material/Add";
import ExpandLess from "@mui/icons-material/ExpandLess";
import ExpandMore from "@mui/icons-material/ExpandMore";
import Remove from "@mui/icons-material/Remove";
import {
  Button,
  FormControlLabel,
  IconButton,
  MenuItem,
  Switch,
  TextField,
} from "@mui/material";
import type {
  HallArtRegistry,
  HallAttrSpec,
  HallNode,
} from "magick-components/gd/hall";
import {
  BOARD_KINDS,
  HALL_ROLES,
  hallColor,
  hallPoint,
  hallSpellingAlias,
  hallTagSpec,
  LIGHT_KINDS,
  PLACEABLE_ATTRIBUTES,
} from "magick-components/gd/hall/editor";
import { GRADE_LAMEN_OFFICERS } from "magick-components/gd/lamenGrades";
import {
  type KeyboardEvent,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import EditorFeedback, { type UiMessage } from "@/i18n/EditorFeedback";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import { registerPendingEdit } from "../pendingEdits";
import type { JsonValue } from "../semantic";
import styles from "./gdHallEditor.module.css";
import { hallEditorName, hallLabel } from "./HallLabels";
import { type HallSelectable, type HallView, hallNodeName } from "./hallEdits";
import { round2 } from "./hallGeometry";
import { standOptions, standValue } from "./hallHosts";
import type { HallElement } from "./hallModel";
import { hallItemKinds, itemKindLabel } from "./hallPalette";
import { HallPopupRootContext } from "./hallPopup";
import { reorderable, rowHasPositions, rowPlace } from "./hallRows";

/**
 * Item attributes that only some kinds draw: shown for those kinds, or
 * when the node already has them. (The lamp's and the lantern's `light`
 * is their art's own attribute, so other items never have it.)
 */
const SOME_KINDS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["form", new Set(["cross"])],
  ["dir", new Set(["triangle", "pentagram"])],
  ["fill", new Set(["cross", "triangle", "pentagram"])],
  ["stroke", new Set(["cross", "triangle", "pentagram", "lightning"])],
]);

/**
 * Whether the panel offers a field for a node: an item's attributes for
 * the kinds that draw them, an officer's `grade` for the officers who
 * wear another lamen in a grade, a board's `w` and `h` unless it shows a
 * diagram (which keeps the diagram's proportions and ignores them), and
 * any attribute the node already has, so it can be emptied.
 */
export function hallFieldShown(node: HallElement, name: string): boolean {
  if (Object.hasOwn(node.attrs, name)) return true;
  if (node.tag === "item") {
    const kinds = SOME_KINDS.get(name);
    return (
      kinds === undefined ||
      (typeof node.attrs.kind === "string" && kinds.has(node.attrs.kind))
    );
  }
  // A grade changes only the lamens of the officers who wear another in it.
  if ((node.tag === "officer" || node.tag === "lamen") && name === "grade")
    return (
      typeof node.attrs.role === "string" &&
      GRADE_LAMEN_OFFICERS.has(node.attrs.role)
    );
  if (node.tag === "board" && (name === "w" || name === "h"))
    return !(BOARD_KINDS as readonly unknown[]).includes(node.attrs.kind);
  return true;
}

/**
 * A field's label for a node. A light's `fill` is the colour of its glass
 * from before `light`: the panel shows it only where a hall still has one
 * (`hallFieldShown`), named so the author knows to move it.
 */
export function hallFieldLabel(node: HallElement, name: string): string {
  const light =
    node.tag === "item" &&
    typeof node.attrs.kind === "string" &&
    LIGHT_KINDS.has(node.attrs.kind);
  return light && name === "fill"
    ? /*i18n*/ "Fill (old light colour)"
    : fieldLabel(name);
}

/**
 * Whether an element in the panel is one of its fields, whose focus the
 * panel keeps by staying open (not the button that shows the hall's).
 */
const isField = (element: Element) =>
  !element.closest("[data-hall-fields-toggle]");

/**
 * A callback ref that notes, in `lost`, an element removed while it held
 * the focus. React detaches a ref before it removes the element, so the
 * focus can still be read there; the browser then drops it to the page.
 */
function useFocusWatch(lost: { current: boolean }) {
  const element = useRef<HTMLElement | null>(null);
  return useCallback(
    (node: HTMLElement | null) => {
      if (node) element.current = node;
      else {
        if (element.current && document.activeElement === element.current)
          lost.current = true;
        element.current = null;
      }
    },
    [lost],
  );
}

/** Fields shown first, in this order; the tag's own follow in spec order. */
const FIRST = ["x", "y", "at", "anchor", "scale", "label", "labelPos"];

/** Field names where the attribute's own name needs help. */
const FIELD_LABELS: ReadonlyMap<string, string> = new Map([
  ["x", /*i18n*/ "x (South)"],
  ["y", /*i18n*/ "y (West)"],
  ["at", /*i18n*/ "At (a point of its parent)"],
  ["dais", /*i18n*/ "Dais depth"],
  ["margin", /*i18n*/ "Margin, every side"],
  ["n", /*i18n*/ "Trump number"],
  ["w", /*i18n*/ "Width"],
  ["h", /*i18n*/ "Height"],
  ["pos", /*i18n*/ "Position"],
  ["labelPos", /*i18n*/ "Label position"],
  ["light", /*i18n*/ "Light colour"],
  ["reversed", /*i18n*/ "Reversed letters"],
  ["alt", /*i18n*/ "Second letters"],
  ["grade", /*i18n*/ "Lamen of the grade"],
  ["anchor", /*i18n*/ "Anchor"],
  ["scale", /*i18n*/ "Scale"],
  ["label", /*i18n*/ "Label"],
  ["wall", /*i18n*/ "Wall"],
  ["compass", /*i18n*/ "Compass"],
  ["padding", /*i18n*/ "Padding"],
  ["labelSize", /*i18n*/ "Label size"],
  ["marginNorth", /*i18n*/ "Margin north"],
  ["marginSouth", /*i18n*/ "Margin south"],
  ["marginEast", /*i18n*/ "Margin east"],
  ["marginWest", /*i18n*/ "Margin west"],
  ["spread", /*i18n*/ "Spread"],
  ["side", /*i18n*/ "Side"],
  ["text", /*i18n*/ "Text"],
  ["width", /*i18n*/ "Width"],
  ["role", /*i18n*/ "Role"],
  ["shape", /*i18n*/ "Shape"],
  ["kind", /*i18n*/ "Kind"],
  ["glow", /*i18n*/ "Glow"],
  ["letter", /*i18n*/ "Letter"],
  ["form", /*i18n*/ "Form"],
  ["dir", /*i18n*/ "Dir"],
  ["fill", /*i18n*/ "Fill"],
  ["stroke", /*i18n*/ "Stroke"],
  ["size", /*i18n*/ "Size"],
  ["caption", /*i18n*/ "Caption"],
  ["reverse", /*i18n*/ "Reverse"],
  ["rotation", /*i18n*/ "Rotation"],
  ["labelRotation", /*i18n*/ "Label rotation"],
  ["labelColor", /*i18n*/ "Label color"],
]);

/** The fields of a node, in order: spec attributes with the common first. */
export function hallFieldOrder(
  attributes: ReadonlyMap<string, HallAttrSpec>,
): [string, HallAttrSpec][] {
  const entries = [...attributes];
  const rank = (name: string) => {
    const index = FIRST.indexOf(name);
    return index < 0 ? FIRST.length : index;
  };
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => rank(a.entry[0]) - rank(b.entry[0]) || a.index - b.index)
    .map(({ entry }) => entry);
}

/** A node's attribute specs: its tag's, or a placeholder's placeable ones. */
export function hallNodeSpec(
  node: HallElement,
  art: HallArtRegistry,
): ReadonlyMap<string, HallAttrSpec> {
  const row = { type: node.tag, ...node.attrs } as HallNode;
  return hallTagSpec(node.tag, art, row)?.attributes ?? PLACEABLE_ATTRIBUTES;
}

/**
 * Checks a typed number against its spec: the value to write (rounded to
 * two decimals), `undefined` to remove the attribute, or an error.
 */
export function parseNumberField(
  text: string,
  spec: Extract<HallAttrSpec, { kind: "number" }>,
): { value: number | undefined } | { error: string } {
  const trimmed = text.trim();
  if (trimmed === "") return { value: undefined };
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(trimmed))
    return { error: /*i18n*/ "Not a number" };
  const value = round2(Number(trimmed));
  const { min, max } = spec;
  if ((min !== undefined && value < min) || (max !== undefined && value > max))
    return {
      error:
        min === undefined
          ? `At most ${max}`
          : max === undefined
            ? `At least ${min}`
            : `Between ${min} and ${max}`,
    };
  if (spec.integer && !Number.isInteger(value))
    return { error: /*i18n*/ "A whole number" };
  return { value };
}

interface FieldProps {
  name: string;
  /** What the field is called, when not its attribute's own name. */
  label?: string;
  spec: HallAttrSpec;
  value: JsonValue | undefined;
  /** Shown when the attribute is absent: where the node stands, or its default. */
  placeholder?: string;
  disabled: boolean;
  art: HallArtRegistry;
  /** Writes a value; false when the hall did not take it. */
  onCommit: (name: string, value: JsonValue | undefined) => boolean;
}

/** A field's label: `marginNorth` reads "Margin north", `labelSize` "Label size". */
export const fieldLabel = (name: string): string => {
  const known = FIELD_LABELS.get(name);
  if (known) return known;
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const commitOnEnter = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key === "Enter") (event.target as HTMLInputElement).blur();
};

/** A number or string typed and written when the field is left or Enter. */
function TypedField({
  name,
  label = fieldLabel(name),
  spec,
  value,
  placeholder,
  disabled,
  onCommit,
}: FieldProps) {
  const { t } = useUiLanguage();
  const shown = value === undefined || value === null ? "" : String(value);
  const [text, setText] = useState(shown);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // The node changed under the field (a drag, undo): show its value.
  useEffect(() => {
    setText(shown);
    setError(null);
  }, [shown]);
  /** Writes the typed value; true when the hall took a change. */
  const commit = (): boolean => {
    if (text === shown) return false;
    if (spec.kind === "number") {
      const parsed = parseNumberField(text, spec);
      if ("error" in parsed) {
        setError(parsed.error);
        return false;
      }
      return write(parsed.value);
    }
    return write(text === "" ? undefined : text);
  };
  /** A value the hall did not take goes back to the hall's, with a note. */
  const write = (next: JsonValue | undefined): boolean => {
    if (onCommit(name, next)) {
      setError(null);
      return true;
    }
    setText(shown);
    setError(/*i18n*/ "Not written");
    return false;
  };
  // A save writes what is still being typed (Ctrl+S does not leave the
  // field), unless the field is disabled.
  const flush = useRef(commit);
  flush.current = disabled ? () => false : commit;
  const dirty = useRef(false);
  dirty.current = text !== shown;
  useEffect(
    () =>
      registerPendingEdit(
        () => flush.current(),
        () => dirty.current,
      ),
    [],
  );
  // A lock (a save, a source sync) disables the field without a blur in
  // Chromium, and takes the focus away: the typed value is kept while
  // locked, then written, as leaving the field would have.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on unlocking only
  useEffect(() => {
    if (!disabled && document.activeElement !== input.current) commit();
  }, [disabled]);
  return (
    <TextField
      size="small"
      label={t(label)}
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      error={!!error}
      helperText={
        error ? <EditorFeedback message={numberFeedback(error)} /> : undefined
      }
      onChange={(event) => setText(event.target.value)}
      inputRef={input}
      onBlur={commit}
      onKeyDown={commitOnEnter}
      slotProps={{
        inputLabel: placeholder ? { shrink: true } : undefined,
        htmlInput: {
          inputMode: spec.kind === "number" ? "decimal" : undefined,
          maxLength: spec.kind === "string" ? spec.maxLength : undefined,
          "data-hall-field": name,
        },
      }}
    />
  );
}

/** A choice: an enum, an officer's role or an item's kind. */
function ChoiceField({
  name,
  label = fieldLabel(name),
  value,
  options,
  disabled,
  onCommit,
}: Omit<FieldProps, "spec" | "art"> & {
  options: readonly (readonly [string, string])[];
}) {
  const current = typeof value === "string" ? value : "";
  // A value the list does not know (an unknown role) stays choosable.
  const all =
    current === "" || options.some(([option]) => option === current)
      ? options
      : [...options, [current, current] as const];
  const { t } = useUiLanguage();
  const popupRoot = useContext(HallPopupRootContext);
  return (
    <TextField
      select
      size="small"
      label={t(label)}
      value={current}
      disabled={disabled}
      onChange={(event) =>
        onCommit(
          name,
          event.target.value === "" ? undefined : event.target.value,
        )
      }
      slotProps={{
        htmlInput: { "data-hall-field": name },
        select: { MenuProps: { slotProps: { root: popupRoot } } },
      }}
    >
      <MenuItem value="">
        <em>
          <UiText message={/*i18n*/ "Default"} />
        </em>
      </MenuItem>
      {all.map(([option, label]) => (
        <MenuItem key={option} value={option}>
          {hallLabel(label, t)}
        </MenuItem>
      ))}
    </TextField>
  );
}

/** A value as the vocabulary spells it: `center` for `centre`, `gray` for `grey`. */
function vocabularySpelling(value: FieldProps["value"]): FieldProps["value"] {
  if (typeof value !== "string" || !hallSpellingAlias(value)) return value;
  const point = hallPoint(value);
  return point !== value ? point : hallColor(value);
}

function Field(props: FieldProps) {
  const { t } = useUiLanguage();
  const { name, spec, value, disabled, onCommit, art } = props;
  const label = props.label ?? fieldLabel(name);
  if (name === "role")
    return <ChoiceField {...props} options={[...HALL_ROLES]} />;
  if (name === "kind" && spec.kind === "string")
    return (
      <ChoiceField
        {...props}
        options={hallItemKinds(art).map(
          (kind) => [kind, itemKindLabel(kind)] as const,
        )}
      />
    );
  if (spec.kind === "enum")
    return (
      <ChoiceField
        {...props}
        // A stored `centre` or `grey` shows as the vocabulary's spelling,
        // which the list offers; the hall keeps what it holds until a
        // value is chosen.
        value={vocabularySpelling(value)}
        // Offer the vocabulary's spellings, `center` and `gray`, not the
        // `centre` and `grey` a hall may also hold.
        options={spec.values
          .filter((option) => !hallSpellingAlias(option))
          .map(
            (option) =>
              [
                option,
                spec.labels?.[option]
                  ? `${option} · ${spec.labels[option]}`
                  : option,
              ] as const,
          )}
      />
    );
  if (spec.kind === "boolean") {
    const checked =
      value === true ||
      value === "true" ||
      (value === undefined && spec.default === true);
    return (
      <FormControlLabel
        control={
          <Switch
            size="small"
            checked={checked}
            disabled={disabled}
            // Switched to its default, the attribute goes, as an emptied
            // field's does.
            onChange={(event) =>
              onCommit(
                name,
                event.target.checked === (spec.default === true)
                  ? undefined
                  : event.target.checked,
              )
            }
            slotProps={{ input: { "data-hall-field": name } as object }}
          />
        }
        label={t(label)}
      />
    );
  }
  return <TypedField {...props} />;
}

/** Props of the properties panel. */
export interface HallPropertiesProps {
  view: HallView;
  selected: HallSelectable | undefined;
  art: HallArtRegistry;
  disabled: boolean;
  /** Each returns false when the hall did not take the value. */
  onSetAttr: (
    id: string,
    name: string,
    value: JsonValue | undefined,
  ) => boolean;
  onSetCaption: (text: string | undefined) => boolean;
  onScaleStep: (entry: HallSelectable, up: boolean) => void;
  onDuplicate: (entry: HallSelectable) => void;
  onDelete: (entry: HallSelectable) => void;
  /** Moves a row child one place earlier (-1) or later (1) in its row. */
  onStepInRow: (entry: HallSelectable, step: -1 | 1) => void;
  /** Takes every position along the row away ("Spread evenly again"). */
  onSpreadRow: (entry: HallSelectable) => void;
  /** Stands an object on the floor (`floor`) or on a host (its ID). */
  onStandOn: (entry: HallSelectable, value: string) => void;
  /**
   * Docked at the foot of the screen, as a strip with its fields in
   * columns that can be hidden to its title bar, rather than beside the
   * drawing.
   */
  docked?: boolean;
  /** Whether the docked panel shows only its title bar. */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /**
   * Takes the focus when the docked panel's Hide button, holding it, goes
   * as the panel moves beside the drawing and the panel has no field to
   * take it (the drawing, as the editor passes it).
   */
  onFocusElsewhere?: () => void;
}

/**
 * The properties of the selected object, or of the hall when nothing is
 * selected: fields generated from the hall vocabulary (`hallTagSpec`, the
 * art's own attributes included). Enums are selects, numbers and strings
 * are typed and written when the field is left or Enter is pressed (one
 * change each), booleans are switches. An empty field removes the
 * attribute, so the default applies.
 */
export function HallProperties({
  view,
  selected,
  art,
  disabled,
  onSetAttr,
  onSetCaption,
  onScaleStep,
  onDuplicate,
  onDelete,
  onStepInRow,
  onSpreadRow,
  onStandOn,
  docked = false,
  collapsed = false,
  onCollapsedChange,
  onFocusElsewhere,
}: HallPropertiesProps) {
  const { t } = useUiLanguage();

  const headingId = useId();
  const popupRoot = useContext(HallPopupRootContext);
  const bodyId = useId();
  const body = useRef<HTMLDivElement>(null);
  /** Whether a field in the panel holds the focus. */
  const [focusInside, setFocusInside] = useState(false);
  /**
   * Kept open in this editor although the viewer hides the dock: it docked
   * while a field held the focus, which hiding would have dropped.
   */
  const [heldOpen, setHeldOpen] = useState(false);
  /** Docked with nothing selected: the hall's other fields on request. */
  const [hallFieldsShown, setHallFieldsShown] = useState(false);
  const hidden = docked && collapsed && !heldOpen && !focusInside;
  const compact = docked && !selected && !hallFieldsShown && !focusInside;
  useEffect(() => {
    if (docked && collapsed && focusInside) setHeldOpen(true);
    // Beside the drawing it is never hidden; docked again, it follows the
    // viewer's choice.
    if (!docked) setHeldOpen(false);
  }, [docked, collapsed, focusInside]);
  // Blur alone cannot be trusted to say the focus left: Firefox fires none
  // for a focused field that is removed. Read it again after each render.
  useLayoutEffect(() => {
    const active = document.activeElement;
    const inside =
      !!active && !!body.current?.contains(active) && isField(active);
    if (inside !== focusInside) setFocusInside(inside);
  });
  /**
   * A button of the dock's that held the focus as the dock went (Hide, and
   * All hall settings): the focus is then given to a field.
   */
  const dockFocusLost = useRef(false);
  const toggleRef = useFocusWatch(dockFocusLost);
  const hallFieldsRef = useFocusWatch(dockFocusLost);
  useLayoutEffect(() => {
    if (!dockFocusLost.current) return;
    dockFocusLost.current = false;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const field = body.current?.querySelector<HTMLElement>(
      "input:not([disabled]):not([type=hidden]), button:not([disabled])",
    );
    if (field) field.focus({ preventScroll: true });
    else onFocusElsewhere?.();
  });
  const node = selected?.node ?? view.hall;
  const spec = hallNodeSpec(node, art);
  const fields = hallFieldOrder(spec).filter(([name]) =>
    hallFieldShown(node, name),
  );
  const unknown = Object.keys(node.attrs).filter((name) => !spec.has(name));
  const object = selected?.object;
  const placeholder = (name: string): string | undefined => {
    if (!object) return undefined;
    if (name === "x" || name === "y")
      return String(round2(object.position[name]));
    if (name === "scale") return String(round2(object.scale));
    return undefined;
  };
  const caption = view.hall.children?.find(
    (child): child is HallElement =>
      child.kind === "element" && child.tag === "caption",
  );
  const commit = (name: string, value: JsonValue | undefined) =>
    onSetAttr(node.id, name, value);
  const row = selected ? rowPlace(view, selected.id) : undefined;
  const inSpread = !!selected && reorderable(view, selected.id);
  const order = row?.spread.findIndex((entry) => entry.id === selected?.id);
  const stands = selected ? standOptions(view, selected.id) : [];
  const standing = selected ? standValue(view, selected.id) : undefined;
  return (
    <section
      className={styles.panel}
      aria-labelledby={headingId}
      data-hall-panel={docked ? "docked" : "beside"}
      data-collapsed={hidden || undefined}
    >
      <div className={styles.panelTitleBar}>
        <h3 id={headingId} className={styles.panelHeading}>
          {selected ? hallEditorName(node, t) : t(/*i18n*/ "Hall")}{" "}
          <span className={styles.panelTag}>
            · {selected ? node.tag : t(/*i18n*/ "nothing selected")}
          </span>
        </h3>
        {docked && (
          <Button
            size="small"
            className={styles.dockToggle}
            aria-expanded={!hidden}
            aria-controls={bodyId}
            endIcon={hidden ? <ExpandLess /> : <ExpandMore />}
            ref={toggleRef}
            onClick={() => {
              if (hidden) onCollapsedChange?.(false);
              else {
                setHeldOpen(false);
                onCollapsedChange?.(true);
              }
            }}
          >
            <UiText
              message={
                hidden ? /*i18n*/ "Show properties" : /*i18n*/ "Hide properties"
              }
            />
          </Button>
        )}
      </div>
      {/* Hidden rather than removed, so a field keeps what is typed in it. */}
      <div
        ref={body}
        id={bodyId}
        className={styles.panelBody}
        hidden={hidden}
        onFocus={(event) => setFocusInside(isField(event.target))}
        onBlur={(event) => {
          const next = event.relatedTarget as Element | null;
          if (!next || !event.currentTarget.contains(next) || !isField(next))
            setFocusInside(false);
        }}
      >
        {!selected && (
          <TypedField
            key={`caption-${view.hall.id}`}
            name="caption"
            spec={{ kind: "string", maxLength: 200 }}
            value={
              typeof caption?.attrs.text === "string"
                ? caption.attrs.text
                : undefined
            }
            disabled={disabled}
            art={art}
            onCommit={(_name, value) =>
              onSetCaption(typeof value === "string" ? value : undefined)
            }
          />
        )}
        {docked && !selected && (
          // Docked, the hall's own fields would cover the drawing as it
          // opens: the caption is shown, the rest a click away.
          <Button
            size="small"
            variant="text"
            className={styles.hallFieldsToggle}
            data-hall-fields-toggle
            ref={hallFieldsRef}
            aria-expanded={!compact}
            onClick={() => setHallFieldsShown(compact)}
          >
            {compact
              ? t(/*i18n*/ "All hall settings")
              : t(/*i18n*/ "Fewer hall settings")}
          </Button>
        )}
        {!compact &&
          fields.map(([name, fieldSpec], index) => {
            const field = (
              key: string,
              fieldName: string,
              spec: HallAttrSpec,
            ) => (
              <Field
                key={key}
                name={fieldName}
                label={hallFieldLabel(node, fieldName)}
                spec={spec}
                value={node.attrs[fieldName]}
                placeholder={placeholder(fieldName)}
                disabled={disabled}
                art={art}
                onCommit={commit}
              />
            );
            // x and y side by side, and y with them.
            const next = fields[index + 1];
            if (name === "y" && fields[index - 1]?.[0] === "x") return null;
            if (name === "x" && next?.[0] === "y")
              return (
                <div key={`${node.id}-xy`} className={styles.fieldPair}>
                  {field(`${node.id}-x`, "x", fieldSpec)}
                  {field(`${node.id}-y`, "y", next[1])}
                </div>
              );
            if (name !== "scale" || !selected)
              return field(`${node.id}-${name}`, name, fieldSpec);
            return (
              <div key={`${node.id}-scale`} className={styles.scaleRow}>
                {field(`${node.id}-${name}`, name, fieldSpec)}
                <IconButton
                  size="small"
                  aria-label={t(/*i18n*/ "Smaller")}
                  disabled={disabled}
                  onClick={() => onScaleStep(selected, false)}
                >
                  <Remove fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  aria-label={t(/*i18n*/ "Larger")}
                  disabled={disabled}
                  onClick={() => onScaleStep(selected, true)}
                >
                  <Add fontSize="small" />
                </IconButton>
              </div>
            );
          })}
        {selected && stands.length > 1 && (
          <TextField
            select
            size="small"
            label={t(/*i18n*/ "Stands on")}
            value={standing ?? ""}
            disabled={disabled}
            onChange={(event) => onStandOn(selected, event.target.value)}
            slotProps={{
              htmlInput: { "data-hall-field": "standsOn" },
              select: { MenuProps: { slotProps: { root: popupRoot } } },
            }}
          >
            {stands.map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.value === "floor"
                  ? t(/*i18n*/ "Floor")
                  : (() => {
                      const host = view.byId.get(option.value);
                      if (!host) return option.label;
                      const name = hallEditorName(host.node, t);
                      const suffix = option.label.slice(
                        hallNodeName(host.node).length,
                      );
                      return name + suffix;
                    })()}
              </MenuItem>
            ))}
          </TextField>
        )}
        {selected &&
          row &&
          (inSpread || rowHasPositions(view, selected.id)) && (
            <div
              className={styles.rowActions}
              role="group"
              aria-label={t(
                row.row.tag === "dais"
                  ? /*i18n*/ "Place in the dais"
                  : /*i18n*/ "Place in the banner row",
              )}
            >
              {inSpread && order !== undefined && (
                <>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={disabled || order <= 0}
                    onClick={() => onStepInRow(selected, -1)}
                  >
                    {row.along === "x"
                      ? t(/*i18n*/ "Move left")
                      : t(/*i18n*/ "Move up")}
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={disabled || order >= row.spread.length - 1}
                    onClick={() => onStepInRow(selected, 1)}
                  >
                    {row.along === "x"
                      ? t(/*i18n*/ "Move right")
                      : t(/*i18n*/ "Move down")}
                  </Button>
                </>
              )}
              {rowHasPositions(view, selected.id) && (
                <Button
                  size="small"
                  variant="outlined"
                  disabled={disabled}
                  onClick={() => onSpreadRow(selected)}
                >
                  <UiText message={/*i18n*/ "Spread evenly again"} />
                </Button>
              )}
            </div>
          )}
        {!compact && unknown.length > 0 && (
          <p className={styles.panelNote}>
            <UiText
              message={
                /*i18n*/ "Other attributes, edited in the source: {attributes}"
              }
              values={{ attributes: unknown.join(", ") }}
            />
          </p>
        )}
        {selected && (
          <div className={styles.panelActions}>
            <Button
              size="small"
              variant="outlined"
              disabled={disabled}
              onClick={() => onDuplicate(selected)}
            >
              <UiText message={/*i18n*/ "Duplicate"} />
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="error"
              disabled={disabled}
              onClick={() => onDelete(selected)}
            >
              <UiText message={/*i18n*/ "Delete"} />
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

/** Adapt the existing numeric validator feedback without changing its return contract. */
function numberFeedback(error: string): string | UiMessage {
  const match = /^(At most|At least) (.+)$/.exec(error);
  if (match && Number.isFinite(Number(match[2])))
    return {
      message:
        match[1] === "At most"
          ? /*i18n*/ "At most {bound}"
          : /*i18n*/ "At least {bound}",
      values: { bound: Number(match[2]) },
    };
  const between = /^Between (.+) and (.+)$/.exec(error);
  if (
    between &&
    between.slice(1).every((value) => Number.isFinite(Number(value)))
  )
    return {
      message: /*i18n*/ "Between {min} and {max}",
      values: { min: Number(between[1]), max: Number(between[2]) },
    };
  return error;
}

"use client";

import Add from "@mui/icons-material/Add";
import Check from "@mui/icons-material/Check";
import Redo from "@mui/icons-material/Redo";
import Undo from "@mui/icons-material/Undo";
import { Button, IconButton, Menu, MenuItem, Tooltip } from "@mui/material";
import {
  GdHall,
  type HallArtRegistry,
  type HallNode,
  type HallRect,
  validateHall,
} from "magick-components/gd/hall";
import { hallArtKey } from "magick-components/gd/hall/editor";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import EditorFeedback, { type UiMessage } from "@/i18n/EditorFeedback";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import { createRitualNodeId } from "../ritualNodeIds";
import type { JsonValue } from "../semantic";
import styles from "./gdHallEditor.module.css";
import { type HallTranslator, hallEditorName, hallLabel } from "./HallLabels";
import { HallProperties } from "./HallProperties";
import {
  deleteNode,
  dragScaleNode,
  duplicateNode,
  type HallSelectable,
  type HallView,
  hallView,
  moveNode,
  nudgeNode,
  rowDragPreview,
  scalable,
  selectableForPath,
  setNodeAttr,
  stepInRow,
  stepScaleNode,
} from "./hallEdits";
import {
  doorRect,
  drawnRect,
  hitRects,
  hitTest,
  objectRect,
  type Point,
  round2,
} from "./hallGeometry";
import {
  dropTarget,
  type HallDropTarget,
  reparentNode,
  standsOn,
} from "./hallHosts";
import {
  type HallElement,
  indexHall,
  insertHallNode,
  normalizeHall,
  removeHallNode,
  rowPathKey,
  updateHallAttrs,
} from "./hallModel";
import {
  type HallPaletteEntry,
  type HallPaletteGroup,
  hallPalette,
  hallPaletteSections,
  insertFromPalette,
} from "./hallPalette";
import {
  dockSticks,
  revealDelta,
  scrollingAncestor,
  useHallPanelDock,
  usePanelCollapsed,
  windowRoom,
} from "./hallPanelDock";
import { HallPopupRootContext, hallPopupRoot } from "./hallPopup";
import { reorderable, rowPlace, spreadRowEvenly } from "./hallRows";

/** SVG user units per square, as `GdHall` draws. */
const UNIT = 100;
/** A pointer must travel this far, in CSS pixels, before a press drags. */
const DRAG_THRESHOLD = 4;
/** Warnings listed under the drawing; the rest are counted. */
const MAX_WARNINGS = 20;

/** Props of the visual hall editor. */
export interface GdHallEditorProps {
  /**
   * The hall: the semantic `gdHall` element with its subtree and IDs, as
   * ritual source holds it.
   */
  hall: HallElement;
  /** The art the hall is drawn with (the app's `gdHallArt`). */
  art: HallArtRegistry;
  /**
   * Called once per completed gesture (a drag, a key press, a field
   * written, an object added) with the next hall, normalised as
   * `normalizeHall` writes it. The host stores it as one undo step and
   * gives it back as `hall`; until then the editor shows it as sent. A
   * host that does not take it (refused, or dropped on the way) must
   * return false: the editor then shows the host's hall and says so.
   */
  onChange: (next: HallElement) => boolean | void;
  /**
   * Leaves edit mode: Done, or Escape with nothing selected. Without it
   * (a page that is always editing) there is no Done button.
   */
  onDone?: () => void;
  /** The host's undo and redo (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y). */
  onUndo?: () => void;
  onRedo?: () => void;
  /**
   * Whether the toolbar shows Undo and Redo buttons for `onUndo` and
   * `onRedo` (a host with its own buttons keeps only the keys); true by
   * default.
   */
  historyButtons?: boolean;
  /** False while the host cannot take changes; the editor only shows. */
  editable?: boolean;
  /** Said under the drawing while `editable` is false. */
  lockedNote?: string;
  /**
   * Where the focus goes on arriving: the drawing (by default), or the
   * first of the hall's warnings, for an author who asked to see them.
   */
  initialFocus?: "drawing" | "warnings";
  /** IDs for new and copied nodes; the ritual editor's by default. */
  createId?: () => string;
  /**
   * The selected node and its compiled row path (`HallSelectable.rowPath`):
   * once on arriving, then whenever either changes, whatever changed it
   * (the author, an edit, an undo taking the node away). The hall editor
   * page moves its source caret by it (plan 063).
   */
  onSelectionChange?: (selection: HallSelection | null) => void;
  /**
   * A selection the host asks for, applied once per object: the node at
   * the row `path` in `hall`, or its nearest drawn ancestor; nothing for
   * null, `[]` (the hall) or a path the hall lacks. Ignored unless `hall`
   * is the hall the editor holds, and during a gesture. It takes no focus
   * and announces nothing; a node it selects out of view is scrolled into
   * the drawing's own scrolling box, or the page only with `pageInset`.
   * The hall editor page selects by its source caret (plan 063).
   */
  selectPath?: HallSelectionRequest | null;
}

/** A selection a host asks for (`selectPath`). */
export interface HallSelectionRequest {
  path: readonly number[] | null;
  hall: HallElement;
  /**
   * The page may scroll too, to show a node selected out of view when the
   * drawing has no scrolling box of its own, keeping this many pixels
   * clear at the window's top (an app bar). Without it only such a box
   * scrolls. The hall editor page gives it beside its sticky source
   * panel, where scrolling the page leaves the source in place.
   */
  pageInset?: number;
  /**
   * Scroll the node into view even when it is already the selection (a
   * caret that came back to it, the ritual editor's link, plan 064).
   * Without it, a request for the selected node does nothing.
   */
  revealSelected?: boolean;
}

/** A selection as `onSelectionChange` reports it. */
export interface HallSelection {
  id: string;
  path: readonly number[];
}

/**
 * A pointer gesture: which node it acts on and where it began, never the
 * hall itself. Each preview and the release apply the gesture to the hall
 * the editor holds at that moment, so a field written as the press began,
 * or a hall the host echoes back mid-drag, is built on, not reverted.
 */
type Gesture = {
  kind: "move" | "scale";
  id: string;
  pointerId: number;
  startClient: Point;
  /** Where the press began, in squares (a scale is measured from it). */
  start: Point;
  /** The drawing's view box when the press began, held for the gesture. */
  box: HallRect;
  /** CSS pixels per square at the start. */
  pixels: number;
  moved: boolean;
  snap: boolean;
  latest: Point;
};

const CORNERS = [
  ["nw", 0, 0],
  ["ne", 1, 0],
  ["sw", 0, 1],
  ["se", 1, 1],
] as const;

/** What the author is told when the host does not take a change. */
const REFUSED = /*i18n*/ "That change was not made; the hall is as it was.";

/** Pixels kept between a selection scrolled into view and its box's edges. */
const REVEAL_MARGIN = 12;
/**
 * The margin kept around a node selected from the source as it is
 * revealed, label included: the author did not pick it out on the
 * drawing, so it is shown with room to see it (plan 063).
 */
const ASKED_REVEAL_MARGIN = 16;

/** Cut, copy and paste, with Ctrl or Cmd. */
const CLIPBOARD_KEYS = new Set(["x", "c", "v"]);

/**
 * Clears the page's text selection when it lies outside `root`. A text
 * selection left in the ritual stays live under the hall editor's
 * drawing, which is focused but not editable: the browser sends cut,
 * copy and paste (from the keyboard or its menus) to the selection, so
 * Ctrl+X in the hall editor cut ritual text the author could not see.
 * Only the DOM selection goes: ProseMirror keeps its own, and puts it
 * back, without scrolling, when the ritual is focused again.
 */
function clearOutsideSelection(root: Element | null) {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0) return;
  if (root && selection.anchorNode && root.contains(selection.anchorNode))
    return;
  selection.removeAllRanges();
}

/** Keys that only modify others: they never end or disturb a gesture. */
const MODIFIER_KEYS = new Set(["Alt", "Control", "Meta", "Shift"]);

/** Whether two halls are the same source (an echo of one sent). */
const sameHall = (a: HallElement, b: HallElement) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/** The live region's sentence for a position. */
const at = (point: { x?: unknown; y?: unknown }) =>
  [
    point.x === undefined ? undefined : `x ${point.x}`,
    point.y === undefined ? undefined : `y ${point.y}`,
  ]
    .filter(Boolean)
    .join(", ");

/**
 * The visual hall editor (plan 061, decision 11): the hall drawn with
 * selection, moving, scaling, keyboard editing, a properties panel, a
 * palette and the hall's warnings. Host-agnostic: it holds no history
 * and no document, only the hall it is given, and hands every completed
 * gesture to `onChange` as the next hall.
 */
export function GdHallEditor({
  hall,
  art,
  onChange,
  onDone,
  onUndo,
  onRedo,
  historyButtons = true,
  editable = true,
  lockedNote = /*i18n*/ "The hall cannot be edited while the ritual is updating.",
  initialFocus = "drawing",
  createId = createRitualNodeId,
  onSelectionChange,
  selectPath,
}: GdHallEditorProps) {
  const { t } = useUiLanguage();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<HallElement | null>(null);
  const [announcement, setAnnouncement] = useState<string | UiMessage>("");
  /** Why the last change was not made, until the next one is. */
  const [notice, setNotice] = useState<string | null>(null);
  const [gestureKind, setGestureKind] = useState<Gesture["kind"] | null>(null);
  /** The node a running drag moves, for the host it would land on. */
  const [gestureNode, setGestureNode] = useState<string | null>(null);
  /** Where a row child being reordered will land, marked on the drawing. */
  const [slot, setSlot] = useState<HallRect | null>(null);
  /** The palette group whose menu is open, and its button. */
  const [paletteAnchor, setPaletteAnchor] = useState<HTMLElement | null>(null);
  /** Kept as the menu closes, so its entries stay while it fades. */
  const [paletteGroup, setPaletteGroup] = useState<HallPaletteGroup | null>(
    null,
  );
  /** The Add button the Tab key reaches (a roving tab stop). */
  const [addStop, setAddStop] = useState(0);
  const [pixelsPerSquare, setPixelsPerSquare] = useState(30);
  const [coarse, setCoarse] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  /**
   * The hall last handed to `onChange`, shown until the host gives back a
   * new `hall`: a host may draw it a frame later (a node view's React
   * renderer does), and the next key press must build on it, not on the
   * hall before it. Any new `hall` from the host replaces it (an undo may
   * give back the very hall it was built on).
   */
  const [sent, setSent] = useState<HallElement | null>(null);
  const [hallShown, setHallShown] = useState(hall);
  if (hallShown !== hall) {
    setHallShown(hall);
    setSent(null);
  }
  /** The hall the editor holds: the one it sent, or the host's. */
  const current = (hallShown === hall && sent) || hall;
  /**
   * `current`, also updated the moment a change is sent, so a second
   * change in the same event (a field written on blur as a drag begins)
   * builds on the first.
   */
  const currentRef = useRef(current);
  /** The last hall sent, until the host echoes it back as `hall`. */
  const echo = useRef<HallElement | null>(null);
  /** The view box held while a gesture runs (the drawing does not rescale). */
  const [heldBox, setHeldBox] = useState<HallRect | null>(null);
  /**
   * The palette's choice moves the focus to the drawing, not back to the
   * group's button.
   */
  const [paletteChosen, setPaletteChosen] = useState(false);
  const frame = useRef<number | null>(null);
  const helpId = useId();
  const paletteId = useId();
  /** Marks the editor's popups, portaled to the body, as this hall's. */
  const popupRoot = useMemo(() => hallPopupRoot(hall.id), [hall.id]);
  const selectionId = useId();
  /**
   * The panel beside the drawing, or docked at the foot of the box it
   * sticks in, whose height (`dockRoom`) caps the dock's.
   */
  const { place: panelPlace, room: dockRoom } = useHallPanelDock(root);
  /** Docked over the drawing, or (in a box too short for that) below it. */
  const dockStuck = panelPlace === "docked" && dockSticks(dockRoom);
  /** Whether the docked panel is hidden to its title bar (kept per viewer). */
  const [panelCollapsed, setPanelCollapsed] = usePanelCollapsed();
  /**
   * Set by a key, or a button in the panel, that selects, moves, scales or
   * adds, with the selection and hall it found: if the next render shows
   * another, the selection is scrolled into view, clear of a docked panel.
   * A key that changed nothing leaves nothing to reveal, and a pointer's
   * selection is where the pointer is, and is left alone.
   */
  const revealPending = useRef<{
    id: string | null;
    hall: HallElement;
    /** Only within the drawing's scrolling box, or the page with an inset. */
    contained?: boolean;
    /** The window's top kept clear when a contained reveal scrolls the page. */
    pageInset?: number;
  } | null>(null);
  /** Renders again for a reveal of the node already selected. */
  const [, setRevealAsked] = useState(0);
  const markReveal = () => {
    revealPending.current = { id: selectedId, hall: currentRef.current };
  };

  const committed = useMemo(() => hallView(current, art), [current, art]);
  const viewCache = useRef(committed);
  useLayoutEffect(() => {
    currentRef.current = current;
    viewCache.current = committed;
  });
  const previewView = useMemo(
    () => (preview ? hallView(preview, art) : null),
    [preview, art],
  );
  const view = previewView ?? committed;
  const sections = useMemo(() => hallPaletteSections(hallPalette(art)), [art]);
  const menuSection = sections.find(({ group }) => group === paletteGroup);
  const selected = selectedId ? view.byId.get(selectedId) : undefined;
  const warnings = useMemo(
    () => (committed.row ? validateHall(committed.row, { art }) : []),
    [committed.row, art],
  );

  // An undo, or the source, can take the selected node away.
  useEffect(() => {
    if (selectedId && !committed.byId.has(selectedId)) setSelectedId(null);
  }, [committed, selectedId]);

  // After the effect above, so a node the source names again with a new
  // ID (one typed without, read again) is selected, not cleared.
  const requested = useRef<HallSelectionRequest | null>(null);
  useEffect(() => {
    if (!selectPath || selectPath === requested.current) return;
    // Not yet the hall it names: the host gives the hall and the request
    // together, so it waits the render or two until they agree (a hall
    // the editor sent shows until the host gives it back).
    if (selectPath.hall !== committed.hall) return;
    requested.current = selectPath;
    // One made during a drag is dropped, never applied after it.
    if (gesture.current) return;
    const target = selectPath.path
      ? selectableForPath(committed, selectPath.path)
      : undefined;
    const id = target?.id ?? null;
    if (id === selectedId) {
      // Shown as if newly selected: from no selection, which the reveal
      // below takes for a change; one more render runs it.
      if (id && selectPath.revealSelected) {
        revealPending.current = {
          id: null,
          hall: committed.hall,
          contained: true,
          pageInset: selectPath.pageInset,
        };
        setRevealAsked((count) => count + 1);
      }
      return;
    }
    revealPending.current = {
      id: selectedId,
      hall: committed.hall,
      contained: true,
      pageInset: selectPath.pageInset,
    };
    setSelectedId(id);
  }, [selectPath, committed, selectedId]);

  /** The selection last reported; undefined until the first report. */
  const reported = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!onSelectionChange) return;
    const entry = selectedId ? committed.byId.get(selectedId) : undefined;
    const key = entry ? `${entry.id} ${rowPathKey(entry.rowPath)}` : "";
    if (key === reported.current) return;
    reported.current = key;
    onSelectionChange(entry ? { id: entry.id, path: entry.rowPath } : null);
  }, [committed, selectedId, onSelectionChange]);

  /** The view of the hall the editor holds now, laid out at most once. */
  const currentView = () => {
    if (viewCache.current.hall !== currentRef.current)
      viewCache.current = hallView(currentRef.current, art);
    return viewCache.current;
  };

  /** Ends a gesture without writing anything. */
  const cancelGesture = () => {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    setGestureKind(null);
    setGestureNode(null);
    setSlot(null);
    setHeldBox(null);
    setPreview(null);
    if (frame.current !== null) {
      if (frame.current >= 0) cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    if (surface.current?.hasPointerCapture?.(current.pointerId))
      surface.current.releasePointerCapture(current.pointerId);
  };

  // A new hall from the host, other than the echo of the one sent, ends a
  // gesture in progress: it was begun on a hall that is no longer there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new hall only
  useEffect(() => {
    const sentHall = echo.current;
    echo.current = null;
    if (sentHall && sameHall(sentHall, hall)) return;
    cancelGesture();
  }, [hall]);

  // So does the host locking: the gesture would be written later, on a
  // hall the host may by then have changed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a lock only
  useEffect(() => {
    if (!editable) cancelGesture();
  }, [editable]);

  // A touch screen gets larger handles; a tablet's keyboard or mouse can
  // come and go.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setCoarse(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  // Handles and hit areas are sized in pixels, whatever the drawing's size.
  useEffect(() => {
    const element = overlay.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const box = committed.resolved?.viewBox;
      const width = element.getBoundingClientRect().width;
      if (box && width > 0) setPixelsPerSquare(width / (box.x1 - box.x0));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [committed.resolved]);

  // Editing starts with the drawing focused, so keys work at once, if the
  // author is still waiting on this hall: the focus is nowhere (Edit hall,
  // which opened it, is gone) or in the editor. An author who moved on
  // while its code loaded keeps their place. The last pending frame goes
  // with the editor.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on arriving only
  useEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body || root.current?.contains(active)) {
      const warning =
        initialFocus === "warnings"
          ? root.current?.querySelector<HTMLElement>("[data-hall-warning]")
          : null;
      if (warning) {
        warning.focus({ preventScroll: true });
        warning.scrollIntoView?.({ block: "nearest" });
      } else surface.current?.focus({ preventScroll: true });
    }
    return () => {
      if (frame.current !== null && frame.current >= 0)
        cancelAnimationFrame(frame.current);
    };
  }, []);

  const focusSurface = useCallback(() => {
    surface.current?.focus({ preventScroll: true });
  }, []);

  /**
   * Hands a completed gesture's hall, built on `currentView()`, to the
   * host, once. False when it was not taken.
   */
  const commit = (
    next: HallElement,
    message: string | UiMessage,
    select?: string | null,
  ): boolean => {
    setPreview(null);
    setSlot(null);
    if (select !== undefined) setSelectedId(select);
    // A change that ends as the host locks is dropped, as if cancelled.
    if (!editable) return false;
    const base = currentRef.current;
    if (next === base) return true;
    const normal = normalizeHall(next, art);
    // A host that refuses the change says so; the hall stays as the host
    // has it, and the author is told.
    if (onChange(normal) === false) {
      setNotice(REFUSED);
      setAnnouncement(REFUSED);
      return false;
    }
    currentRef.current = normal;
    echo.current = normal;
    setSent(normal);
    setNotice(null);
    setAnnouncement(message);
    return true;
  };

  const select = useCallback(
    (entry: HallSelectable | undefined) => {
      setSelectedId(entry?.id ?? null);
      setAnnouncement(
        entry
          ? {
              message: /*i18n*/ "Selected {name}",
              values: { name: hallEditorName(entry.node, t) },
            }
          : "",
      );
    },
    [t],
  );

  const toSquares = (clientX: number, clientY: number): Point | null => {
    const box = heldBox ?? view.resolved?.viewBox;
    const element = overlay.current;
    if (!box || !element) return null;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: box.x0 + ((clientX - rect.left) / rect.width) * (box.x1 - box.x0),
      y: box.y0 + ((clientY - rect.top) / rect.height) * (box.y1 - box.y0),
    };
  };

  /**
   * The gesture applied, for the pointer at `latest`, to the hall the
   * editor holds now; null when its node is gone.
   */
  const gestureHall = (current: Gesture): HallElement | null => {
    const base = currentView();
    if (!base.byId.has(current.id)) return null;
    const delta = {
      x: (current.latest.x - current.startClient.x) / current.pixels,
      y: (current.latest.y - current.startClient.y) / current.pixels,
    };
    if (current.kind === "move")
      return moveNode(base, current.id, delta, current.snap);
    return dragScaleNode(base, current.id, current.start, {
      x: current.start.x + delta.x,
      y: current.start.y + delta.y,
    });
  };

  /**
   * What a gesture shows before release: the hall it would write, or for
   * a row child being reordered the row in its new order with the child
   * under the pointer, and where it lands. Null when its node is gone.
   */
  const gesturePreview = (
    current: Gesture,
  ): { hall: HallElement; slot?: HallRect } | null => {
    if (current.kind === "move" && current.snap) {
      const base = currentView();
      if (!base.byId.has(current.id)) return null;
      const row = rowDragPreview(
        base,
        current.id,
        {
          x: (current.latest.x - current.startClient.x) / current.pixels,
          y: (current.latest.y - current.startClient.y) / current.pixels,
        },
        art,
      );
      if (row) return { hall: row.preview, slot: row.slot };
    }
    const next = gestureHall(current);
    return next ? { hall: next } : null;
  };

  /**
   * A move's hall on release, and what it did: a row child reordered, an
   * object onto a host or off one to the floor (converted so it stays
   * where it is drawn), or moved where it stands.
   */
  const releaseHall = (
    current: Gesture,
    entry: HallSelectable,
    next: HallElement,
  ): { hall: HallElement; message: string | UiMessage } => {
    const name = hallEditorName(entry.node, t);
    if (current.kind === "scale")
      return { hall: next, message: scaled(entry, next, t) };
    const base = currentView();
    if (current.snap && reorderable(base, current.id)) {
      const place = rowPlace(hallView(next, art), current.id);
      const index =
        place?.spread.findIndex((child) => child.id === current.id) ?? -1;
      return {
        hall: next,
        message: place
          ? {
              message:
                /*i18n*/ "Moved {name} to place {place} of {total} in its row",
              values: { name, place: index + 1, total: place.spread.length },
            }
          : moved(entry, next, t),
      };
    }
    const nextView = hallView(next, art);
    const object = nextView.byId.get(current.id)?.object;
    const target: HallDropTarget | undefined =
      object &&
      dropTarget(nextView, current.id, { x: object.cx, y: object.cy });
    if (!target || standsOn(nextView, current.id, target))
      return { hall: next, message: moved(entry, next, t) };
    const host =
      target.kind === "host" ? nextView.byId.get(target.id) : undefined;
    return {
      hall: reparentNode(nextView, current.id, target, createId),
      message: host
        ? {
            message: /*i18n*/ "Moved {name} onto the {host}",
            values: { name, host: hallEditorName(host.node, t) },
          }
        : { message: /*i18n*/ "Moved {name} to the floor", values: { name } },
    };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    // A key that changed nothing left a reveal waiting: not for this.
    revealPending.current = null;
    // One gesture at a time: a second finger does not take over a drag.
    if (gesture.current) return;
    if (!editable || (event.pointerType === "mouse" && event.button !== 0))
      return;
    // A field left by this press writes its value now, before the gesture.
    focusSurface();
    const point = toSquares(event.clientX, event.clientY);
    const box = view.resolved?.viewBox;
    const rect = overlay.current?.getBoundingClientRect();
    if (!point || !box || !rect) return;
    const target = event.target as Element;
    const corner = target.closest?.("[data-corner]");
    let kind: Gesture["kind"] = "move";
    let entry: HallSelectable | undefined;
    if (corner && selected && scalable(selected)) {
      kind = "scale";
      entry = selected;
    } else {
      const hit = view.resolved ? hitTest(view.resolved, point) : null;
      const id = hit && view.index.byRowPath.get(rowPathKey(hit.path));
      entry = id ? view.byId.get(id) : undefined;
      if (entry?.id !== selectedId) select(entry);
    }
    if (!entry) return;
    // No text selection, no compatibility mouse events for ProseMirror.
    event.preventDefault();
    surface.current?.setPointerCapture?.(event.pointerId);
    gesture.current = {
      kind,
      id: entry.id,
      pointerId: event.pointerId,
      startClient: { x: event.clientX, y: event.clientY },
      start: point,
      box,
      pixels: rect.width / (box.x1 - box.x0),
      moved: false,
      snap: !event.altKey,
      latest: { x: event.clientX, y: event.clientY },
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    current.latest = { x: event.clientX, y: event.clientY };
    current.snap = !event.altKey;
    if (
      !current.moved &&
      Math.hypot(
        event.clientX - current.startClient.x,
        event.clientY - current.startClient.y,
      ) < DRAG_THRESHOLD
    )
      return;
    if (!current.moved) {
      current.moved = true;
      setGestureKind(current.kind);
      setGestureNode(current.id);
      setHeldBox(current.box);
    }
    // One layout per frame, however fast the pointer reports.
    if (frame.current !== null) return;
    // Pending until the frame runs, which may be at once.
    frame.current = -1;
    const id = requestAnimationFrame(() => {
      frame.current = null;
      if (gesture.current !== current) return;
      const next = gesturePreview(current);
      if (!next) {
        cancelGesture();
        return;
      }
      setPreview(next.hall);
      setSlot(next.slot ?? null);
    });
    if (frame.current === -1) frame.current = id;
  };

  const endGesture = (event: PointerEvent<HTMLDivElement>, cancel: boolean) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    cancelGesture();
    if (cancel || !current.moved || !editable) return;
    current.latest = { x: event.clientX, y: event.clientY };
    const next = gestureHall(current);
    const entry = currentView().byId.get(current.id);
    if (!next || !entry) return;
    const released = releaseHall(current, entry, next);
    commit(released.hall, released.message);
  };

  // Keys, buttons and fields edit the hall the editor holds now (see
  // `currentView`), by node ID.
  const nudge = (entry: HallSelectable, step: Point) => {
    const next = nudgeNode(currentView(), entry.id, step);
    commit(next, moved(entry, next, t));
  };

  /** One place earlier (-1) or later (1) in its row (Alt+arrows, the panel). */
  const reorderStep = (entry: HallSelectable, step: -1 | 1) => {
    const next = stepInRow(currentView(), entry.id, step);
    const place = rowPlace(hallView(next, art), entry.id);
    const index = place?.spread.findIndex((child) => child.id === entry.id);
    commit(next, {
      message: /*i18n*/ "Moved {name} to place {place} of {total} in its row",
      values: {
        name: hallEditorName(entry.node, t),
        place: (index ?? 0) + 1,
        total: place?.spread.length ?? 0,
      },
    });
  };

  /** "Spread evenly again": the row's positions along it taken away. */
  const spreadRow = (entry: HallSelectable) => {
    commit(
      spreadRowEvenly(currentView(), entry.id),
      /*i18n*/ "Spread the row evenly",
    );
  };

  /** The panel's "Stands on": the floor or a host, kept where it is drawn. */
  const standOn = (entry: HallSelectable, value: string) => {
    const base = currentView();
    const target: HallDropTarget =
      value === "floor" ? { kind: "floor" } : { kind: "host", id: value };
    const host = target.kind === "host" ? base.byId.get(target.id) : undefined;
    commit(
      reparentNode(base, entry.id, target, createId),
      host
        ? {
            message: /*i18n*/ "Moved {name} onto the {host}",
            values: {
              name: hallEditorName(entry.node, t),
              host: hallEditorName(host.node, t),
            },
          }
        : {
            message: /*i18n*/ "Moved {name} to the floor",
            values: { name: hallEditorName(entry.node, t) },
          },
    );
  };

  const scaleStep = (entry: HallSelectable, up: boolean) => {
    const next = stepScaleNode(currentView(), entry.id, up);
    commit(next, scaled(entry, next, t));
  };

  const remove = (entry: HallSelectable) => {
    commit(
      deleteNode(currentView(), entry.id),
      {
        message: /*i18n*/ "Deleted {name}",
        values: { name: hallEditorName(entry.node, t) },
      },
      null,
    );
    focusSurface();
  };

  const duplicate = (entry: HallSelectable) => {
    const copy = duplicateNode(currentView(), entry.id, createId);
    if (!copy) return;
    commit(
      copy.hall,
      {
        message: /*i18n*/ "Duplicated {name}",
        values: { name: hallEditorName(entry.node, t) },
      },
      copy.id,
    );
    focusSurface();
  };

  const add = (entry: HallPaletteEntry) => {
    setPaletteChosen(true);
    setPaletteAnchor(null);
    const base = currentView();
    if (!base.resolved) return;
    const inserted = insertFromPalette(
      base.hall,
      base.resolved,
      entry,
      selectedId ?? undefined,
      createId,
    );
    commit(
      inserted.hall,
      {
        message: /*i18n*/ "Added {name}",
        values: { name: hallLabel(entry.label, t) },
      },
      inserted.id,
    );
    focusSurface();
  };

  /** Left and right arrows, Home and End move between the Add buttons. */
  const onAddKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
        ":scope > button:not(:disabled)",
      ),
    ];
    const at = buttons.indexOf(event.target as HTMLButtonElement);
    if (at < 0) return;
    const last = buttons.length - 1;
    const to =
      event.key === "ArrowRight"
        ? at === last
          ? 0
          : at + 1
        : event.key === "ArrowLeft"
          ? at === 0
            ? last
            : at - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (to === null) return;
    event.preventDefault();
    buttons[to].focus();
  };

  const setAttr = (id: string, name: string, value: JsonValue | undefined) =>
    commit(
      setNodeAttr(currentView(), id, name, value),
      value === undefined
        ? { message: /*i18n*/ "Removed {name}", values: { name } }
        : {
            message: /*i18n*/ "Set {name} to {value}",
            values: { name, value: String(value) },
          },
    );

  const setCaption = (text: string | undefined): boolean => {
    const base = currentRef.current;
    const caption = base.children?.find(
      (child): child is HallElement =>
        child.kind === "element" && child.tag === "caption",
    );
    if (caption)
      return commit(
        text === undefined
          ? removeHallNode(base, caption.id)
          : updateHallAttrs(base, caption.id, { text }),
        text === undefined
          ? /*i18n*/ "Removed the caption"
          : /*i18n*/ "Set the caption",
      );
    if (text === undefined) return true;
    return commit(
      insertHallNode(base, base.id, {
        kind: "element",
        id: createId(),
        tag: "caption",
        attrs: { text },
        children: [],
      }),
      /*i18n*/ "Set the caption",
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key;
    const history = modifier && (key === "z" || key === "Z" || key === "y");
    // No clipboard for objects yet: cut, copy and paste do nothing here,
    // and never reach a selection elsewhere on the page.
    if (modifier && !event.altKey && CLIPBOARD_KEYS.has(key.toLowerCase())) {
      event.preventDefault();
      return;
    }
    if (gesture.current) {
      // Escape, undo, redo and Delete end a gesture without writing it;
      // other keys wait for the pointer to be released.
      const ends =
        key === "Escape" || key === "Delete" || key === "Backspace" || history;
      if (!ends || key === "Escape") {
        if (!MODIFIER_KEYS.has(key)) event.preventDefault();
        if (key === "Escape") cancelGesture();
        return;
      }
      cancelGesture();
    }
    if (history) {
      event.preventDefault();
      // The host's history is not this editor's to move while it is locked.
      if (!editable) return;
      if (key === "y" || event.shiftKey) onRedo?.();
      else onUndo?.();
      return;
    }
    if (key === "Escape") {
      if (selectedId) select(undefined);
      else if (onDone) onDone();
      else return;
      event.preventDefault();
      return;
    }
    if (key === "Tab" && !modifier && !event.altKey) {
      const list = view.selectables;
      const index = selected ? list.indexOf(selected) : -1;
      const next = event.shiftKey
        ? index > 0
          ? list[index - 1]
          : undefined
        : list[index + 1];
      // Past either end, Tab leaves the drawing for the toolbar or panel.
      if (!next || (event.shiftKey && index < 0)) return;
      event.preventDefault();
      markReveal();
      select(next);
      return;
    }
    if (!selected || !editable) return;
    const step = event.shiftKey ? 1 : 0.5;
    const moves: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    // Alt and an arrow along its row move a spread row child one place.
    const place =
      event.altKey && key in moves && !modifier
        ? rowPlace(currentView(), selected.id)
        : undefined;
    const rowStep =
      place && reorderable(currentView(), selected.id)
        ? place.along === "x"
          ? moves[key].x
          : moves[key].y
        : 0;
    if (rowStep !== 0) {
      event.preventDefault();
      markReveal();
      reorderStep(selected, rowStep < 0 ? -1 : 1);
    } else if (key in moves && !modifier) {
      event.preventDefault();
      markReveal();
      nudge(selected, moves[key]);
    } else if ((key === "+" || key === "=") && !modifier) {
      event.preventDefault();
      markReveal();
      scaleStep(selected, true);
    } else if ((key === "-" || key === "_") && !modifier) {
      event.preventDefault();
      markReveal();
      scaleStep(selected, false);
    } else if ((key === "Delete" || key === "Backspace") && !modifier) {
      event.preventDefault();
      remove(selected);
    } else if (modifier && (key === "d" || key === "D")) {
      event.preventDefault();
      markReveal();
      duplicate(selected);
    }
  };

  // The host a dragged object would land on, highlighted while it is over
  // one that takes it.
  const dropHost = useMemo(() => {
    if (gestureKind !== "move" || !gestureNode || !previewView) return null;
    const object = previewView.byId.get(gestureNode)?.object;
    const target =
      object &&
      dropTarget(previewView, gestureNode, { x: object.cx, y: object.cy });
    const host =
      target?.kind === "host" ? previewView.byId.get(target.id) : undefined;
    return host?.object ? objectRect(host.object) : null;
  }, [gestureKind, gestureNode, previewView]);

  // The drawing's view box, held still while a gesture runs: a drag past
  // the drawing's edge would otherwise rescale it under the pointer.
  const box = heldBox ?? view.resolved?.viewBox;
  const handleMark = (coarse ? 16 : 10) / pixelsPerSquare;
  const handleHit = (coarse ? 40 : 22) / pixelsPerSquare;
  const selectedRect = selected?.object
    ? objectRect(selected.object)
    : selected?.door && view.resolved
      ? doorRect(selected.door, view.resolved.outer)
      : undefined;

  // After a key, the selection is scrolled into the box that scrolls the
  // editor (the page, or the ritual editor's visual panel), clear of the
  // docked panel at its foot: a selection under the dock could not be
  // seen, and nothing else would scroll to it.
  useLayoutEffect(() => {
    const pending = revealPending.current;
    if (!pending) return;
    revealPending.current = null;
    if (pending.id === selectedId && pending.hall === current) return;
    const element = overlay.current;
    if (!selectedRect || !box || !element) return;
    const area = element.getBoundingClientRect();
    if (area.width <= 0) return;
    const scale = area.width / (box.x1 - box.x0);
    // A selection the host asked for is shown whole, its label too.
    const shown =
      pending.contained && selected?.object
        ? drawnRect(selected.object)
        : selectedRect;
    const margin = pending.contained ? ASKED_REVEAL_MARGIN : REVEAL_MARGIN;
    const scroller = scrollingAncestor(root.current);
    if (pending.contained && !scroller && pending.pageInset === undefined)
      return;
    const port = scroller
      ? scroller.getBoundingClientRect()
      : { top: pending.pageInset ?? 0, bottom: windowRoom() };
    const dock = dockStuck
      ? (root.current
          ?.querySelector("[data-hall-panel]")
          ?.getBoundingClientRect().height ?? 0)
      : 0;
    const delta = revealDelta(
      {
        top: area.top + (shown.y0 - box.y0) * scale,
        bottom: area.top + (shown.y1 - box.y0) * scale,
      },
      {
        top: port.top + margin,
        bottom: port.bottom - dock - margin,
      },
    );
    if (delta !== 0) (scroller ?? window).scrollBy({ top: delta });
  });

  // On a touch screen a finger-sized handle would cover a small object
  // and take its drags: such objects scale from the panel instead (plan
  // 050's rule for small handles).
  const roomForHandles =
    !!selectedRect &&
    (!coarse ||
      Math.min(
        selectedRect.x1 - selectedRect.x0,
        selectedRect.y1 - selectedRect.y0,
      ) >=
        1.5 * handleHit);
  const handles =
    editable && selectedRect && scalable(selected) && roomForHandles
      ? CORNERS.map(([corner, fx, fy]) => {
          // Just outside the corner, so a small object stays draggable.
          const cx =
            (fx ? selectedRect.x1 : selectedRect.x0) +
            (fx ? 1 : -1) * (handleMark / 2);
          const cy =
            (fy ? selectedRect.y1 : selectedRect.y0) +
            (fy ? 1 : -1) * (handleMark / 2);
          return {
            corner,
            mark: square(cx, cy, handleMark),
            hit: square(cx, cy, handleHit),
          };
        })
      : [];

  return (
    <div ref={root} className={styles.editor} data-gd-hall-controls>
      <div className={styles.toolbar}>
        {/* One button per palette group: a group of one adds it at once.
            One tab stop for all of them; the arrow keys move between. */}
        <div
          role="toolbar"
          aria-label={t(/*i18n*/ "Add to the hall")}
          className={styles.addButtons}
          onKeyDown={onAddKey}
        >
          {sections.map(({ group, button, entries }, index) => {
            const single = entries.length === 1 ? entries[0] : undefined;
            const open = !!paletteAnchor && paletteGroup === group;
            return (
              <Button
                key={group}
                id={`${paletteId}-${group}`}
                size="small"
                variant="outlined"
                startIcon={<Add fontSize="small" />}
                disabled={!editable || !view.resolved}
                // The visible name with the action: "Add officer".
                aria-label={t(/*i18n*/ "Add {kind}", {
                  kind: hallLabel(button, t).toLocaleLowerCase(),
                })}
                aria-haspopup={single ? undefined : "menu"}
                aria-expanded={single ? undefined : open}
                aria-controls={open ? `${paletteId}-menu` : undefined}
                tabIndex={index === addStop ? 0 : -1}
                onFocus={() => setAddStop(index)}
                onClick={(event) => {
                  if (single) return add(single);
                  setPaletteChosen(false);
                  setPaletteGroup(group);
                  setPaletteAnchor(event.currentTarget);
                }}
              >
                {hallLabel(button, t)}
              </Button>
            );
          })}
        </div>
        <Menu
          anchorEl={paletteAnchor}
          open={!!paletteAnchor}
          onClose={() => setPaletteAnchor(null)}
          disableRestoreFocus={paletteChosen}
          slotProps={{
            // Portaled to the body: marked as this hall's (hallPopup.ts).
            root: popupRoot,
            // The menu itself, named by its button.
            list: {
              id: `${paletteId}-menu`,
              "aria-labelledby": `${paletteId}-${paletteGroup}`,
            },
            paper: { sx: { maxHeight: "60vh" } },
            transition: {
              onExited: () => {
                if (paletteChosen) focusSurface();
              },
            },
          }}
        >
          {menuSection?.entries.map((entry) => (
            <MenuItem
              key={entry.key}
              dense
              className={styles.paletteItem}
              onClick={() => add(entry)}
            >
              {/* The name first, for the menu's type-ahead (an icon may
                  hold text, a tablet's letters); the icon shows first. */}
              {hallLabel(entry.label, t)}
              <PaletteIcon entry={entry} art={art} />
            </MenuItem>
          ))}
        </Menu>
        {onUndo && historyButtons && (
          <Tooltip title={t(/*i18n*/ "Undo")}>
            <span>
              <IconButton
                size="small"
                aria-label={t(/*i18n*/ "Undo")}
                disabled={!editable}
                onClick={onUndo}
              >
                <Undo fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
        {onRedo && historyButtons && (
          <Tooltip title={t(/*i18n*/ "Redo")}>
            <span>
              <IconButton
                size="small"
                aria-label={t(/*i18n*/ "Redo")}
                disabled={!editable}
                onClick={onRedo}
              >
                <Redo fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
        <span className={styles.spacer} />
        {onDone && (
          <Button
            size="small"
            variant="contained"
            startIcon={<Check fontSize="small" />}
            onClick={onDone}
          >
            <UiText message={/*i18n*/ "Done"} />
          </Button>
        )}
      </div>
      <div
        className={styles.body}
        data-panel={panelPlace}
        data-dock={
          panelPlace === "docked" ? (dockStuck ? "stuck" : "flow") : undefined
        }
        style={
          dockRoom
            ? ({ "--hall-dock-room": `${dockRoom}px` } as CSSProperties)
            : undefined
        }
      >
        <div className={styles.drawingColumn}>
          <div
            ref={surface}
            className={styles.surface}
            role="application"
            aria-roledescription={t(/*i18n*/ "hall editor")}
            // The name stays put; what is selected is described, read when
            // the drawing takes the focus, and announced by the live region
            // as it changes (a changing name was announced twice on Tab).
            aria-label={t(/*i18n*/ "Temple hall editor")}
            aria-describedby={`${selectionId} ${helpId}`}
            aria-disabled={!editable || undefined}
            tabIndex={0}
            data-gesture={gestureKind ?? undefined}
            onKeyDown={onKeyDown}
            onFocus={() => clearOutsideSelection(root.current)}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(event) => endGesture(event, false)}
            onPointerCancel={(event) => endGesture(event, true)}
          >
            {view.row && view.resolved && box && (
              <div
                className={styles.frame}
                style={{
                  aspectRatio: `${box.x1 - box.x0} / ${box.y1 - box.y0}`,
                }}
              >
                <GdHall
                  hall={view.row}
                  art={art}
                  className={styles.drawing}
                  style={placeWithin(view.resolved.viewBox, box)}
                />
              </div>
            )}
            {box && view.resolved && (
              <svg
                ref={overlay}
                className={styles.overlay}
                viewBox={[
                  box.x0 * UNIT,
                  box.y0 * UNIT,
                  (box.x1 - box.x0) * UNIT,
                  (box.y1 - box.y0) * UNIT,
                ].join(" ")}
                aria-hidden="true"
              >
                {dropHost && (
                  <g data-hall-drop>
                    <SquareRect rect={dropHost} className={styles.dropHost} />
                  </g>
                )}
                {slot && (
                  <g data-hall-slot>
                    <SquareRect rect={slot} className={styles.slot} />
                  </g>
                )}
                {selected && selectedRect && (
                  <>
                    {selected.object?.labels.map((label, index) => (
                      <SquareRect
                        // biome-ignore lint/suspicious/noArrayIndexKey: labels keep their order
                        key={index}
                        rect={label.bounds}
                        className={styles.labelHighlight}
                      />
                    ))}
                    <SquareRect
                      rect={selectedRect}
                      className={styles.selection}
                    />
                    {handles.map(({ corner, mark }) => (
                      <SquareRect
                        key={corner}
                        rect={mark}
                        className={styles.handleMark}
                      />
                    ))}
                  </>
                )}
              </svg>
            )}
            {box && editable && (
              // Pointer input lands on HTML boxes over the objects and
              // handles: Chromium honours `touch-action` on them, not on
              // SVG shapes, so a touch on an object drags it while a touch
              // on the empty floor still scrolls the page.
              <div className={styles.hitLayer} aria-hidden="true">
                {view.selectables.map((entry) =>
                  (entry.object
                    ? hitRects(entry.object)
                    : view.resolved && entry.door
                      ? [doorRect(entry.door, view.resolved.outer)]
                      : []
                  ).map((rect, index) => (
                    <HitBox
                      // biome-ignore lint/suspicious/noArrayIndexKey: an object's rects keep their order
                      key={`${entry.id}-${index}`}
                      rect={rect}
                      box={box}
                      className={styles.hit}
                    />
                  )),
                )}
                {handles.map(({ corner, hit }) => (
                  <HitBox
                    key={corner}
                    rect={hit}
                    box={box}
                    className={styles.handle}
                    corner={corner}
                  />
                ))}
              </div>
            )}
          </div>
          {notice && (
            <p className={styles.notice} data-hall-notice>
              <EditorFeedback message={notice} />
            </p>
          )}
          <p id={selectionId} className={styles.visuallyHidden}>
            {selected
              ? t(/*i18n*/ "{name} selected", {
                  name: hallEditorName(selected.node, t),
                })
              : t(/*i18n*/ "Nothing selected")}
          </p>
          <p id={helpId} className={styles.hint}>
            {!editable
              ? t(lockedNote)
              : coarse
                ? t(
                    /*i18n*/ "Tap to select, drag to move (along a row: to reorder; onto or off an altar, platform or throne: to stand there), drag a corner to scale; the panel edits the rest.",
                  )
                : t(
                    onDone
                      ? /*i18n*/ "Click to select, drag to move (Alt: no snapping), drag a corner to scale. Dragged along a row, an officer or banner changes places (Alt: places it freely); dropped on an altar, platform or throne it stands there, and dragged off, on the floor. Keys: Tab selects the next object, arrows nudge (Shift: a square; Alt: a place along its row), + and − scale, Delete removes, Ctrl+D duplicates, Escape deselects, then finishes."
                      : /*i18n*/ "Click to select, drag to move (Alt: no snapping), drag a corner to scale. Dragged along a row, an officer or banner changes places (Alt: places it freely); dropped on an altar, platform or throne it stands there, and dragged off, on the floor. Keys: Tab selects the next object, arrows nudge (Shift: a square; Alt: a place along its row), + and − scale, Delete removes, Ctrl+D duplicates, Escape deselects.",
                  )}
          </p>
          {warnings.length > 0 && (
            <Warnings
              view={committed}
              warnings={warnings}
              onSelect={(entry) => {
                markReveal();
                select(entry);
                focusSurface();
              }}
            />
          )}
        </div>
        <HallPopupRootContext value={popupRoot}>
          <HallProperties
            view={view}
            selected={selected}
            art={art}
            disabled={!editable}
            onSetAttr={setAttr}
            onSetCaption={setCaption}
            // What the panel's buttons move or add can land under the dock.
            onScaleStep={(entry, up) => {
              markReveal();
              scaleStep(entry, up);
            }}
            onDuplicate={(entry) => {
              markReveal();
              duplicate(entry);
            }}
            onDelete={remove}
            onStepInRow={(entry, step) => {
              markReveal();
              reorderStep(entry, step);
            }}
            onSpreadRow={(entry) => {
              markReveal();
              spreadRow(entry);
            }}
            onStandOn={(entry, value) => {
              markReveal();
              standOn(entry, value);
            }}
            docked={panelPlace === "docked"}
            collapsed={panelCollapsed}
            onCollapsedChange={setPanelCollapsed}
            onFocusElsewhere={focusSurface}
          />
        </HallPopupRootContext>
      </div>
      <div className={styles.visuallyHidden} aria-live="polite">
        <EditorFeedback message={announcement} />
      </div>
    </div>
  );
}

/** The attributes of `entry`'s node in `hall`, rounded for a sentence. */
function attrsIn(
  hall: HallElement,
  entry: HallSelectable,
): Record<string, JsonValue> {
  const node = indexHall(hall).byId.get(entry.id)?.node ?? entry.node;
  return Object.fromEntries(
    Object.entries(node.attrs).map(([name, value]) => [
      name,
      typeof value === "number" ? round2(value) : value,
    ]),
  );
}

/** The live region's sentence for a move: "Moved Hegemon to x 9.5, y 3". */
const moved = (
  entry: HallSelectable,
  hall: HallElement,
  t: HallTranslator,
) => ({
  message: /*i18n*/ "Moved {name} to {position}",
  values: {
    name: hallEditorName(entry.node, t),
    position: at(attrsIn(hall, entry)),
  },
});

/** The live region's sentence for a scale. */
const scaled = (
  entry: HallSelectable,
  hall: HallElement,
  t: HallTranslator,
) => ({
  message: /*i18n*/ "Scaled {name} to {scale}",
  values: {
    name: hallEditorName(entry.node, t),
    scale: String(attrsIn(hall, entry).scale),
  },
});

/**
 * Where a drawing of `drawn` stands in a frame showing `frame`, in
 * percent of the frame: the whole frame when they agree, beyond it where
 * a drag has taken an object past the held view box.
 */
const placeWithin = (drawn: HallRect, frame: HallRect): CSSProperties => {
  const width = frame.x1 - frame.x0;
  const height = frame.y1 - frame.y0;
  return {
    left: `${((drawn.x0 - frame.x0) / width) * 100}%`,
    top: `${((drawn.y0 - frame.y0) / height) * 100}%`,
    width: `${((drawn.x1 - drawn.x0) / width) * 100}%`,
    height: `${((drawn.y1 - drawn.y0) / height) * 100}%`,
  };
};

/** A square of `size` centred on a point, in squares. */
const square = (cx: number, cy: number, size: number): HallRect => ({
  x0: cx - size / 2,
  y0: cy - size / 2,
  x1: cx + size / 2,
  y1: cy + size / 2,
});

/** A rectangle in squares, drawn in the overlay's user units. */
function SquareRect({
  rect,
  className,
}: {
  rect: HallRect;
  className: string;
}) {
  return (
    <rect
      x={rect.x0 * UNIT}
      y={rect.y0 * UNIT}
      width={(rect.x1 - rect.x0) * UNIT}
      height={(rect.y1 - rect.y0) * UNIT}
      className={className}
    />
  );
}

/** A rectangle in squares as a box over the drawing, placed in percent. */
function HitBox({
  rect,
  box,
  className,
  corner,
}: {
  rect: HallRect;
  box: HallRect;
  className: string;
  corner?: string;
}) {
  const width = box.x1 - box.x0;
  const height = box.y1 - box.y0;
  const percent = (value: number) => `${value * 100}%`;
  return (
    <div
      className={className}
      data-corner={corner}
      style={{
        left: percent((rect.x0 - box.x0) / width),
        top: percent((rect.y0 - box.y0) / height),
        width: percent((rect.x1 - rect.x0) / width),
        height: percent((rect.y1 - rect.y0) / height),
      }}
    />
  );
}

/**
 * A palette entry's own drawing at icon size, drawn by the hall's art
 * registry as the hall draws it, beside its name (which alone names the
 * entry); an empty slot for an entry with no art (a door is drawn by its
 * wall).
 */
function PaletteIcon({
  entry,
  art,
}: {
  entry: HallPaletteEntry;
  art: HallArtRegistry;
}) {
  const id = useId().replace(/[^A-Za-z0-9_-]/g, "_");
  // A palette entry's attributes are scalars, as a hall row's are.
  const node = { type: entry.tag, ...entry.attrs } as HallNode;
  const drawn = art.get(hallArtKey(node));
  if (!drawn) return <span className={styles.paletteIcon} />;
  const { width, height } =
    typeof drawn.box === "function" ? drawn.box(node) : drawn.box;
  return (
    <svg
      className={styles.paletteIcon}
      viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
      aria-hidden="true"
      focusable="false"
    >
      <drawn.Component
        node={node}
        box={{ width, height }}
        defId={(name) => `${id}-${name}`}
      />
    </svg>
  );
}

/** The hall's warnings; choosing one selects the object it names. */
function Warnings({
  view,
  warnings,
  onSelect,
}: {
  view: HallView;
  warnings: ReturnType<typeof validateHall>;
  onSelect: (entry: HallSelectable | undefined) => void;
}) {
  const { t } = useUiLanguage();

  const shown = warnings.slice(0, MAX_WARNINGS);
  return (
    <section aria-label={t(/*i18n*/ "Hall warnings")}>
      <ul className={styles.warnings}>
        {shown.map((warning, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: warnings keep their order for one hall
          <li key={index}>
            <button
              type="button"
              className={styles.warning}
              data-hall-warning
              data-severity={warning.severity}
              onClick={() => onSelect(selectableForPath(view, warning.path))}
            >
              <span aria-hidden="true">
                {warning.severity === "error" ? "✕" : "⚠"}
              </span>
              <span>
                <EditorFeedback message={warning.message} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {warnings.length > shown.length && (
        <p className={styles.hint}>
          <UiText
            message={
              /*i18n*/ "{count, plural, one {# more warning, listed in the source view.} other {# more warnings, listed in the source view.}}"
            }
            values={{ count: warnings.length - shown.length }}
          />
        </p>
      )}
    </section>
  );
}

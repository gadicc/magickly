"use client";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";

/*
WHERE?
You are loading @emotion/react when it is already loaded. Running multiple
instances may cause problems. This can happen if multiple versions are used,
or if multiple builds of the same version are used.
*/

import {
  Add as AddIcon,
  ArrowDownward as ArrowDownwardIcon,
  ArrowUpward as ArrowUpwardIcon,
  List as ListIcon,
  Remove as RemoveIcon,
  ZoomIn as ZoomInIcon,
} from "@mui/icons-material";
import GridOnIcon from "@mui/icons-material/GridOn";
import {
  Box,
  FormControl,
  IconButton,
  InputLabel,
  Menu,
  MenuItem,
  Popover,
  Select,
  SpeedDial,
  SpeedDialAction,
  Stack,
  TextField,
} from "@mui/material";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import React from "react";
import { Render } from "@/doc/blocks";

import DocContext from "@/doc/context";
import { EnglishProse } from "@/doc/EnglishProse";
import { usePrivateDisplay } from "@/doc/privateDisplay";
import {
  currentSection,
  jumpDistance,
  type NextLine,
  nextLine,
} from "@/doc/readerPosition";
import { READER_FONT_SIZE, READER_TEXT_SIZE_RANGE } from "@/doc/readerTextSize";
import { focusHall, revealHall } from "@/doc/revealHall";
import { roles } from "@/doc/ritualBlocks/roles";
import {
  type RitualContentsEntry,
  type RitualRow,
  ritualContents,
  ritualHalls,
} from "@/doc/ritualHalls";
import { useReaderTextSize } from "@/doc/useReaderTextSize";
import { DocNode } from "@/schemas";
import shell from "../readerShell.module.css";
import {
  ContentsRail,
  HallsPanel,
  NextLinePanel,
  RailPanel,
  TextSizePanel,
} from "./ReaderRails";

// The halls' sheet and viewer load only for a ritual with halls (plan 069),
// so other rituals carry no dialog code for them. `loading` gives each its
// own Suspense boundary: without one, loading would suspend the ritual.
const nothing = () => null;
const HallSheet = dynamic(
  () => import("./HallViewer").then((module) => module.HallSheet),
  { loading: nothing },
);
const HallViewer = dynamic(
  () => import("./HallViewer").then((module) => module.HallViewer),
  { loading: nothing },
);

// Note: make sure not to export anything except the react component
// in this file, otherwise React Fast Refresh will need to do a
// Full Reload.

function _PraemonstratorWand({ size }) {
  return (
    <svg
      version="1.1"
      id="svg1981"
      width={size}
      height={size}
      viewBox="0 0 600 600"
    >
      <g
        id="g1987"
        transform="matrix(3.7795276,0,0,3.7795276,-78.450732,-145.97385)"
        style={{
          fillRule: "evenodd",
          stroke: "#000000",
          strokeWidth: 4,
          strokeLinecap: "butt",
          strokeLinejoin: "miter",
          strokeDasharray: "none",
          strokeOpacity: 1,
        }}
      >
        <path
          style={{ fill: "#a02c2c" }}
          d="M 21.289256,180.58781 V 57.347003 l 77.802218,60.829677 z"
          id="path377-7"
        />
        <path
          style={{ fill: "#ffcc00" }}
          d="M 37.974882,39.154747 H 161.21579 L 100.38606,116.957 Z"
          id="path377-7-5"
        />
        <path
          style={{ fill: "#1a1a1a" }}
          d="M 37.974363,197.09104 H 161.21522 l -60.82973,-77.80222 z"
          id="path377-7-5-3"
        />
        <path
          style={{ fill: "#5555ff" }}
          d="M 179.34721,55.753403 V 178.99426 l -77.80222,-60.82973 z"
          id="path377-7-5-3-5"
        />
      </g>
    </svg>
  );
}

function _Cross({ size, bg, fg }) {
  return (
    <svg width={size} height={size} viewBox="-5 -5 10 10">
      <circle cx="0" cy="0" r="5" fill={bg} />
      <circle cx="0" cy="-1" r="2" stroke={fg} strokeWidth="0.5" fill="none" />
      <g strokeWidth="1.8">
        <path d="M -3.4,-1 L 3.4,-1" stroke={fg} />
        <path d="M 0,-4 L 0,4" stroke={fg} />
      </g>
    </svg>
  );
}

function authoredText(value: React.ReactNode, contentLocale?: "en") {
  return contentLocale === "en" && value != null && value !== "" ? (
    <bdi lang="en" dir="ltr">
      {value}
    </bdi>
  ) : (
    value
  );
}

function ShowVar({ v, ctxVar, contentLocale }) {
  const { gate, denied } = usePrivateDisplay();
  const pathname = usePathname();
  const currentGate = React.useRef(gate);
  const timeout = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [value, setValue] = React.useState(ctxVar.value);
  const [open, setOpen] = React.useState(false);
  React.useLayoutEffect(() => {
    currentGate.current = gate;
  });
  // Descriptor/setter identities change on valid V2 composition renders.
  // The private owner remounts this field when its continuity is interrupted.
  // biome-ignore lint/correctness/useExhaustiveDependencies: semantic field/route replacement cancels pending input
  React.useLayoutEffect(
    () => () => {
      if (timeout.current !== null) clearTimeout(timeout.current);
      timeout.current = null;
    },
    [v.name, v.varType, pathname],
  );
  const set = React.useCallback(
    (value: string) => {
      setValue(value);
      if (timeout.current !== null) clearTimeout(timeout.current);
      const path = window.location.pathname;
      timeout.current = setTimeout(() => {
        timeout.current = null;
        if (window.location.pathname !== path) return;
        const display = currentGate.current;
        if (display && !display.allowed()) {
          display.close();
          return;
        }
        ctxVar.set(value);
      }, 1000);
    },
    [ctxVar],
  );

  if (denied) return null;
  return (
    <span key={v.name}>
      {v.varType === "select" && (
        <FormControl>
          <InputLabel id={"input-" + v.name + "-label"}>
            {authoredText(v.label, contentLocale)}
          </InputLabel>
          <Select
            labelId={"input-" + v.name + "-label"}
            label={authoredText(v.label, contentLocale)}
            value={value}
            open={open}
            onOpen={() => setOpen(true)}
            onClose={() => setOpen(false)}
            onChange={(e) => set(e.target.value)}
            sx={{ minWidth: 200 }}
          >
            {v.children.map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {authoredText(option.label, contentLocale)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      )}
      {v.varType === "text" && (
        <TextField
          label={authoredText(v.label, contentLocale)}
          slotProps={
            contentLocale === "en"
              ? { htmlInput: { lang: "en", dir: "auto" } }
              : undefined
          }
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      )}
      <br />
      <br />
    </span>
  );
}

function ShowVars({ vars, context, contentLocale }) {
  return vars
    .filter((v) => !v.hidden)
    .map((v) => (
      <ShowVar
        key={v.name}
        v={v}
        ctxVar={context.vars[v.name]}
        contentLocale={contentLocale}
      />
    ));
}

function ZoomMenu({
  anchorEl,
  setAnchorEl,
  onCloseExtra,
  fontSize,
  setFontSize,
}) {
  const { t: translateUi, locale } = useUiLanguage();

  return (
    <Popover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={(event) => {
        setAnchorEl(null);
        onCloseExtra(event);
      }}
      anchorOrigin={{
        vertical: "center",
        horizontal: locale === "he" ? "right" : "left",
      }}
      transformOrigin={{
        horizontal: locale === "he" ? "left" : "right",
        vertical: "center",
      }}
      slotProps={{
        paper: {
          elevation: 0,
          sx: {
            overflow: "visible",
            filter: "drop-shadow(0px 2px 8px rgba(0,0,0,0.32))",
            mr: 1.5,
            "& .MuiAvatar-root": {
              width: 32,
              height: 32,
              ml: -0.5,
              mr: 1,
            },
            "&:before": {
              content: '""',
              display: "block",
              position: "absolute",
              bottom: 10,
              right: -5,
              width: 10,
              height: 10,
              bgcolor: "background.paper",
              transform: "translateY(-50%) rotate(45deg)",
              zIndex: 0,
            },
          },
        },
      }}
    >
      <Stack direction="row" spacing={0} sx={{ alignItems: "center" }}>
        <IconButton
          aria-label={translateUi(/*i18n*/ "decrease font size")}
          disabled={fontSize <= READER_TEXT_SIZE_RANGE[0]}
          onClick={() => setFontSize(fontSize - 5)}
        >
          <RemoveIcon />
        </IconButton>
        <span>{fontSize}%</span>
        <IconButton
          aria-label={translateUi(/*i18n*/ "increase font size")}
          disabled={fontSize >= READER_TEXT_SIZE_RANGE[1]}
          onClick={() => setFontSize(fontSize + 5)}
        >
          <AddIcon />
        </IconButton>
      </Stack>
    </Popover>
  );
}

function TocMenu({
  anchorEl,
  setAnchorEl,
  entries,
  onTitle,
  onCloseExtra,
  contentLocale,
}: {
  anchorEl: (EventTarget & HTMLDivElement) | null;
  setAnchorEl: (anchorEl: null) => void;
  entries: RitualContentsEntry[];
  /** Goes to a title by its index among the titles. */
  onTitle: (index: number) => void;
  onCloseExtra: (event?: unknown) => void;
  contentLocale?: "en";
}) {
  const { locale } = useUiLanguage();
  // Each entry's index among the titles.
  let titles = 0;
  const titleIndex = entries.map((entry) =>
    entry.type === "title" ? titles++ : -1,
  );
  return (
    <Menu
      anchorEl={anchorEl}
      id="toc"
      open={!!anchorEl}
      onClose={(event) => {
        setAnchorEl(null);
        onCloseExtra(event);
      }}
      anchorOrigin={{
        vertical: "center",
        horizontal: locale === "he" ? "right" : "left",
      }}
      transformOrigin={{
        horizontal: locale === "he" ? "left" : "right",
        vertical: "center",
      }}
      slotProps={{
        paper: {
          elevation: 0,
          sx: {
            overflow: "visible",
            filter: "drop-shadow(0px 2px 8px rgba(0,0,0,0.32))",
            mb: 1.5,
            "& .MuiAvatar-root": {
              width: 32,
              height: 32,
              ml: -0.5,
              mr: 1,
            },
            "&:before": {
              content: '""',
              display: "block",
              position: "absolute",
              top: "50%",
              right: -5,
              width: 10,
              height: 10,
              bgcolor: "background.paper",
              transform: "translateY(-50%) rotate(45deg)",
              zIndex: 0,
            },
          },
        },
      }}
    >
      {entries.map((entry, i) =>
        entry.type === "title" ? (
          <MenuItem
            // biome-ignore lint/suspicious/noArrayIndexKey: titles may repeat; the list only changes with the ritual
            key={i}
            onClick={() => {
              onTitle(titleIndex[i]);
              setAnchorEl(null);
              onCloseExtra();
            }}
          >
            {authoredText(entry.text, contentLocale)}
          </MenuItem>
        ) : (
          // A hall, under the title it belongs to (plan 069, mock-up D).
          <MenuItem
            key={`hall-${entry.hall.ordinal}`}
            sx={{ pl: 4, color: "primary.main", gap: 1 }}
            onClick={() => {
              revealHall(entry.hall.ordinal, document, { replace: true });
              setAnchorEl(null);
              onCloseExtra();
            }}
          >
            <GridOnIcon fontSize="small" aria-hidden="true" />
            {authoredText(entry.hall.name, contentLocale)}
          </MenuItem>
        ),
      )}
    </Menu>
  );
}

/** The ritual's top-level titles, in order: the Contents' titles. */
function ritualTitles(body: HTMLElement): HTMLElement[] {
  return [
    ...body.querySelectorAll<HTMLElement>(
      ':scope > [data-ritual-frame="title"]',
    ),
  ];
}

const regexp =
  /Rendered (more|fewer) hooks than|change in the order of Hooks|#300|#310/;

// Based on https://stackoverflow.com/a/54549601/1839099
if (typeof window !== "undefined") {
  window.addEventListener("error", function (e) {
    if (e.message.match(regexp)) {
      // prevent React's listener from firing
      e.stopImmediatePropagation();
      // prevent the browser's console error message
      e.preventDefault();
      console.log("%c Suppresed more/fewer hooks error", "color: #ccc");
    }
  });
}

// Ok for whatever reason this stops the error but doesn't "catch" it (i.e. no logs)
class ErrorBoundary extends React.Component<{
  // biome-ignore lint/suspicious/noExplicitAny: another day
  fallback?: React.ReactElement<any>;
  // biome-ignore lint/suspicious/noExplicitAny: another day
  children: React.ReactElement<any>;
}> {
  state = { error: null as Error | null, info: null };

  constructor(props) {
    super(props);
  }

  static getDerivedStateFromError(error) {
    // console.log("error", error);

    if (error.message.match(regexp)) {
      return { error: null, info: null };
    }

    // Update state so the next render will show the fallback UI.
    return { error, info: null };
  }

  componentDidCatch(error, info) {
    // Example "componentStack":
    //   in ComponentThatThrows (created by App)
    //   in ErrorBoundary (created by App)
    //   in div (created by App)
    //   in App
    // console.error(2, error, info /*.componentStack */);
    // this.setState({ error, info });
    /*
    if (error.message.match(regexp)) {
      setTimeout(() => {
        console.log("setState");
        this.setState({ error: null, info: null });
      }, 500);
    }
    */
  }

  render() {
    // console.log(this.state);
    if (this.state.error) {
      // You can render any custom fallback UI
      return (
        this.props.fallback || (
          <div>
            {this.state.error.message}
            <br />
            {this.state.info}
          </div>
        )
      );
    }

    return this.props.children;
  }
}

interface DocRenderProps {
  doc: DocNode;
  /** App-only local participant controls, placed once with the other reader controls. */
  participantControls?: React.ReactNode;
  /** Explicit compiled prose locale; absence preserves the legacy body. */
  contentLocale?: "en";
  wrapWithErrorBoundary?: boolean;
  /**
   * The reader's hall navigation (plan 069): each drawn hall's `hall-N`
   * anchor, and the Halls actions built on it. On by default; the ritual
   * editor's preview turns it off, so the editor has no hall ids.
   */
  hallNavigation?: boolean;
  /**
   * The reader's page layout (plan 089, decision 2): the variables and the
   * ritual go in the areas of the `ReaderShell` this is drawn in, which
   * gives the surface and the reading column. On by default; the ritual
   * editor's preview turns it off and keeps its own self-contained box, as
   * its pane is not the page.
   */
  chrome?: boolean;
  /**
   * The element the ritual scrolls in, when it is not the window: the
   * legacy ritual editor's preview pane. The next-line count then measures
   * against the pane's visible bottom and the current section below its
   * top; the jump to the next line scrolls the pane alone, and Jump back returns it,
   * not the window, to where it was.
   */
  scrollPane?: React.RefObject<HTMLElement | null>;
}

/**
 * The part of the screen the ritual is read in, in the window's coordinates
 * as the tasks' boxes are: below the app bar, and in a scrolling pane, its
 * client area (which leaves out a border and a horizontal scrollbar), no
 * lower than the window's bottom edge, as the editor around the pane may
 * scroll it partly out of view.
 */
function readingArea(pane: HTMLElement | null | undefined) {
  const appBar =
    Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--app-bar"),
    ) || 56;
  if (!pane) return { top: appBar, bottom: window.innerHeight };
  const top = pane.getBoundingClientRect().top + pane.clientTop;
  return {
    top: Math.max(top, appBar),
    bottom: Math.min(top + pane.clientHeight, window.innerHeight),
  };
}

/** Reads the display variables from the page query. */
export default function DocRender(props: DocRenderProps) {
  const searchParams = useSearchParams();
  return <DocView {...props} searchParams={searchParams} />;
}

/**
 * The ritual with explicit display variables; `null` shows every default,
 * which is what the built-in ritual pages prerender.
 */
export function DocView({
  doc,
  wrapWithErrorBoundary,
  hallNavigation = true,
  contentLocale,
  participantControls,
  chrome = true,
  scrollPane,
  searchParams,
}: DocRenderProps & {
  searchParams: Pick<URLSearchParams, "get"> | null;
}) {
  const { t: translateUi } = useUiLanguage();
  const { denied } = usePrivateDisplay();
  // console.log({ doc });
  //const doc = { children: [{ type: "text", value: "hi" }] };
  //const [doc, setDoc] = React.useState(origDoc);

  // The halls as drawn; their ordinals are the figures' anchors (plan 069).
  const halls = React.useMemo(
    () => (hallNavigation ? ritualHalls(doc as RitualRow) : undefined),
    [doc, hallNavigation],
  );
  const contents = React.useMemo(
    () => ritualContents(doc as RitualRow, halls ?? []),
    [doc, halls],
  );
  // A `#hall-N` in the address when the ritual first appears (a link from
  // the temple halls' index, or a reload) names a figure the browser could
  // not find at load: every reader route draws the ritual after that, the
  // private one asynchronously. Honoured once, on the first render with
  // halls, so it never fights the reader's own scrolling afterwards. The
  // hash is then dropped: the private reader remounts this view whenever
  // its copy is hidden and shown again, and must not be pulled back.
  const hashHonoured = React.useRef(false);
  React.useEffect(() => {
    if (hashHonoured.current || !halls || halls.length === 0) return;
    hashHonoured.current = true;
    const match = /^#hall-([1-9]\d*)$/.exec(window.location.hash);
    if (!match) return;
    const ordinal = Number(match[1]);
    if (ordinal > halls.length || !revealHall(ordinal)) return;
    const { pathname, search } = window.location;
    window.history.replaceState(null, "", pathname + search);
  }, [halls]);
  const [hallSheetOpen, setHallSheetOpen] = React.useState(false);
  // The index, in `halls`, of the hall in the full-screen viewer.
  const [viewingHall, setViewingHall] = React.useState<number | null>(null);

  type VarDesc = {
    type: "declareVar";
    name: string;
    default: string;
    collapsable?: boolean;
    hidden?: boolean;
  };
  const vars = React.useMemo(
    () =>
      (doc.children?.filter((c) => c.type === "declareVar") || []) as VarDesc[],
    [doc.children],
  );

  const [sdOpen, setSdOpen] = React.useState(false);
  const [tocAnchorEl, setTocAnchorEl] = React.useState<
    (EventTarget & HTMLDivElement) | null
  >(null);
  const [zoomAnchorEl, setZoomAnchorEl] = React.useState<
    (EventTarget & HTMLDivElement) | null
  >(null);

  // Kept across reloads, the same in every ritual (plan 089, item 3).
  const [fontSize, setFontSize] = useReaderTextSize();

  const context = { vars: {}, roles };
  for (const varDesc of vars) {
    // const [value, set] = React.useState(varDesc.default);
    const value = searchParams?.get(varDesc.name) ?? varDesc.default;
    const set = (value) => {
      // These variables are local display state; a router navigation needs RSC
      // data and fails offline. Read the live URL so queued edits keep each other.
      const url = new URL(window.location.href);
      url.searchParams.set(varDesc.name, value);
      window.history.replaceState(null, "", url);
    };
    context.vars[varDesc.name] = { value, set };
  }
  // console.log("context", context);

  const [alwaysVars, collapsableVars] = React.useMemo(() => {
    // console.log(vars);
    const alwaysVars: VarDesc[] = [],
      collapsableVars: VarDesc[] = [];
    for (const variable of vars)
      if (variable.collapsable) collapsableVars.push(variable);
      else alwaysVars.push(variable);
    return [alwaysVars, collapsableVars];
  }, [vars]);

  // Where the reader is (plan 089, decision 2): the next line, `undefined`
  // until measured and `null` after the reader's last, and the current
  // section, by index among the titles.
  const [next, setNext] = React.useState<NextLine | null | undefined>(
    undefined,
  );
  const [section, setSection] = React.useState(-1);
  const nextTask = React.useRef<HTMLElement | null>(null);
  // The scroll position a jump left, while Jump Back can return to it.
  const [jumpedFrom, setJumpedFrom] = React.useState<number | null>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  // The hall "Go to it in the ritual" went to, focused once the dialogs
  // have closed: their own focus restoration runs first, in their effects.
  const focusAfterClose = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (focusAfterClose.current === null) return;
    if (viewingHall !== null || hallSheetOpen) return;
    focusHall(focusAfterClose.current);
    focusAfterClose.current = null;
  }, [viewingHall, hallSheetOpen]);

  const measure = React.useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    const area = readingArea(scrollPane?.current);
    // Every drawn task, a footnote's inside its host's frame excepted; one
    // in a closed summary has no box and is not a line to read yet.
    const tasks = [
      ...body.querySelectorAll<HTMLElement>('[data-ritual-frame="task"]'),
    ].filter(
      (frame) =>
        !frame.parentElement?.closest('[data-ritual-frame="task"]') &&
        frame.getClientRects().length > 0,
    );
    const found = nextLine(
      tasks.map((frame) => ({
        top: frame.getBoundingClientRect().top,
        mine: frame.dataset.audience === "self",
      })),
      area.bottom,
    );
    nextTask.current = found ? tasks[found.index] : null;
    setNext((previous) =>
      previous && found
        ? previous.index === found.index && previous.count === found.count
          ? previous
          : found
        : found,
    );
    // Just below the app bar, or the pane's top when that is lower.
    setSection(
      currentSection(
        ritualTitles(body).map((title) => title.getBoundingClientRect().top),
        area.top + 24,
      ),
    );
  }, [scrollPane]);

  // Measured once a frame at most, on scroll, resize, any `<details>` in the
  // reader opening or closing, More Variables too (`toggle` does not bubble,
  // so it is caught on the way down), and the ritual changing height, as
  // when a hall's drawing arrives. Scrolling is caught on the way down too,
  // as an element's scroll does not bubble: the editor's preview pane, or
  // the editor around it, moves the ritual without the window scrolling.
  React.useEffect(() => {
    const body = bodyRef.current;
    let frame = 0;
    const schedule = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          measure();
        });
    };
    // Only a scroll that moves the ritual: the page's, or an element's that
    // holds it, not the editor's source pane or another scroller beside it.
    const scrolled = (event: Event) => {
      const target = event.target;
      if (
        target === document ||
        (target instanceof Node && body && target.contains(body))
      )
        schedule();
    };
    window.addEventListener("scroll", schedule, { passive: true });
    document.addEventListener("scroll", scrolled, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", schedule);
    document.addEventListener("toggle", schedule, true);
    const resized =
      body && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(schedule)
        : null;
    if (body) resized?.observe(body);
    return () => {
      resized?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      document.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("toggle", schedule, true);
    };
  }, [measure]);

  const variables = (
    <div>
      {participantControls}
      <ShowVars
        vars={alwaysVars}
        context={context}
        contentLocale={contentLocale}
      />
      <details>
        <summary>
          <UiText>{/*i18n*/ "More Variables"}</UiText>
        </summary>
        <br />
        <ShowVars
          vars={collapsableVars}
          context={context}
          contentLocale={contentLocale}
        />
      </details>
    </div>
  );
  const body = (
    <DocContext.Provider value={context}>
      {wrapWithErrorBoundary ? (
        <ErrorBoundary>
          <Render doc={doc} onChange={undefined} halls={halls} />
        </ErrorBoundary>
      ) : (
        <Render doc={doc} onChange={undefined} halls={halls} />
      )}
    </DocContext.Provider>
  );
  const ritual =
    contentLocale === "en" ? (
      <EnglishProse className="docBody" bodyRef={bodyRef}>
        {body}
      </EnglishProse>
    ) : (
      <div ref={bodyRef} className="docBody" lang="" dir="ltr">
        {body}
      </div>
    );
  // The text-size control scales both areas alike, not the page's title.
  // The size the `<head>` script set before paint, or the one chosen since.
  const zoom = { fontSize: READER_FONT_SIZE };

  const myRole = (context.vars as Record<string, { value: string }>).myRole
    ?.value;
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when the ritual, the role or the text size moves its tasks
  React.useEffect(() => {
    measure();
  }, [doc, myRole, fontSize, measure]);

  if (denied) return null;

  // "Your next line" only for a reader who chooses a role (decision 2).
  const readingAs = vars.some((v) => v.name === "myRole" && !v.hidden);
  // The variables panel's label in the rail, while the role is among its
  // controls, not folded under More Variables (item 8).
  const roleFirst = vars.some(
    (v) => v.name === "myRole" && !v.hidden && !v.collapsable,
  );
  // Where the ritual is scrolled to, for Jump Back: its pane, or the page.
  const scrolledTo = () => scrollPane?.current?.scrollTop ?? window.pageYOffset;
  const jumpToNext = () => {
    const target = nextTask.current;
    if (!target) return;
    const pane = scrollPane?.current;
    setJumpedFrom(scrolledTo());
    const distance = jumpDistance(
      target.getBoundingClientRect(),
      readingArea(pane),
    );
    // In a pane, only the pane moves: `scrollIntoView` would also scroll
    // the editor around it, which Jump Back could not undo.
    if (pane) pane.scrollTop += distance;
    else window.scrollBy(0, distance);
  };
  const jumpBack = () => {
    const pane = scrollPane?.current;
    if (jumpedFrom !== null) {
      if (pane) pane.scrollTop = jumpedFrom;
      else window.scrollTo(0, jumpedFrom);
    }
    setJumpedFrom(null);
  };
  // A title by its index among the titles (their anchors may repeat):
  // scrolled to, and the address updated without a history entry.
  const goToTitle = (index: number) => {
    const body = bodyRef.current;
    const anchor = body
      ? ritualTitles(body)[index]?.querySelector<HTMLElement>("a[id]")
      : null;
    if (!anchor) return;
    anchor.scrollIntoView();
    const { pathname, search } = window.location;
    // A `null` state, as the variables write it: Next then syncs the
    // address it keeps, which a later router commit would otherwise reset.
    window.history.replaceState(null, "", `${pathname}${search}#${anchor.id}`);
  };

  return (
    <>
      {chrome ? (
        <>
          <ContentsRail
            entries={contents}
            section={section}
            onTitle={goToTitle}
          />
          {/* Each control once: at the top of the column, and from 1,200 px
              the inline-end rail, with the panels only it shows. */}
          <div className={shell.controls} data-reader-area="controls">
            <RailPanel
              railOnly={false}
              label={roleFirst ? /*i18n*/ "Reading as" : undefined}
            >
              <div style={zoom}>
                {variables}
                <br className={shell.columnOnly} />
              </div>
            </RailPanel>
            {readingAs && (
              <NextLinePanel
                next={next}
                jumpedBack={jumpedFrom !== null}
                onJump={jumpToNext}
                onBack={jumpBack}
              />
            )}
            {halls && halls.length > 0 && (
              <HallsPanel halls={halls} onOpen={setViewingHall} />
            )}
            <TextSizePanel fontSize={fontSize} setFontSize={setFontSize} />
          </div>
          <div
            className={shell.body}
            data-reader-area="body"
            style={zoom}
            role="region"
            aria-label={translateUi(/*i18n*/ "Ritual reading")}
          >
            {ritual}
          </div>
        </>
      ) : (
        <Box sx={{ bgcolor: "ritual.surface", p: 2, ...zoom }}>
          {variables}
          <br />
          {ritual}
        </Box>
      )}

      <SpeedDial
        // The count it shows, in digits as shown, said with what it
        // counts (label in name); without a role it counts nothing.
        ariaLabel={
          !readingAs || next === undefined
            ? translateUi(/*i18n*/ "Reader menu")
            : next === null
              ? translateUi(/*i18n*/ "Reader menu: no more lines")
              : translateUi(
                  /*i18n*/ "{count, plural, one {Reader menu: # line before yours} other {Reader menu: # lines before yours}}",
                  { count: next.count },
                )
        }
        // From 1,200 px the reader's rails do its work.
        className={chrome ? shell.speedDial : undefined}
        sx={{ position: "fixed", bottom: 16, right: 16 }}
        icon={next ? next.count : "–"}
        open={sdOpen}
        onOpen={(event, reason) => {
          // "mouseEnter", "focus"
          if (["toggle"].includes(reason)) setSdOpen(true);
        }}
        onClose={(event, reason) => {
          // "blur", "mouseLeave"
          if (["toggle", "escapeKeyDown"].includes(reason)) setSdOpen(false);
        }}
      >
        {jumpedFrom !== null ? (
          <SpeedDialAction
            icon=<ArrowUpwardIcon />
            slotProps={{
              tooltip: { title: translateUi(/*i18n*/ "Jump back") },
            }}
            onClick={jumpBack}
          />
        ) : (
          <SpeedDialAction
            icon=<ArrowDownwardIcon />
            slotProps={{
              tooltip: {
                title: translateUi(/*i18n*/ "Jump to your next line"),
              },
              // Nothing to jump to after the reader's last line.
              fab: { disabled: !next },
            }}
            onClick={jumpToNext}
          />
        )}
        {halls && halls.length > 0 && (
          <SpeedDialAction
            icon=<GridOnIcon />
            slotProps={{ tooltip: { title: translateUi(/*i18n*/ "Halls") } }}
            onClick={() => {
              if (halls.length === 1) setViewingHall(0);
              else setHallSheetOpen(true);
            }}
          />
        )}
        <SpeedDialAction
          icon=<ListIcon />
          slotProps={{ tooltip: { title: translateUi(/*i18n*/ "Contents") } }}
          onClick={(event) => {
            tocAnchorEl
              ? setTocAnchorEl(null)
              : setTocAnchorEl(event.currentTarget);
          }}
        />
        <SpeedDialAction
          icon=<ZoomInIcon />
          slotProps={{ tooltip: { title: translateUi(/*i18n*/ "Text size") } }}
          onClick={(event) => setZoomAnchorEl(event.currentTarget)}
        />
      </SpeedDial>

      <ZoomMenu
        anchorEl={zoomAnchorEl}
        setAnchorEl={setZoomAnchorEl}
        onCloseExtra={() => setSdOpen(false)}
        fontSize={fontSize}
        setFontSize={setFontSize}
      />
      <TocMenu
        anchorEl={tocAnchorEl}
        setAnchorEl={setTocAnchorEl}
        onCloseExtra={() => setSdOpen(false)}
        entries={contents}
        contentLocale={contentLocale}
        onTitle={goToTitle}
      />
      {halls && halls.length > 0 && (
        <>
          <HallSheet
            contentLocale={contentLocale}
            open={hallSheetOpen}
            halls={halls}
            onClose={() => {
              setHallSheetOpen(false);
              setSdOpen(false);
            }}
            onPick={setViewingHall}
          />
          <HallViewer
            contentLocale={contentLocale}
            halls={halls}
            index={viewingHall}
            onIndexChange={setViewingHall}
            onClose={() => {
              setViewingHall(null);
              // Back to the list it was opened from, if any.
              if (!hallSheetOpen) setSdOpen(false);
            }}
            onGoTo={(hall) => {
              // Armed as the jump to the next line arms it, before
              // scrolling; the dialog closing renders the button as Jump back.
              setJumpedFrom(scrolledTo());
              setViewingHall(null);
              setHallSheetOpen(false);
              setSdOpen(false);
              revealHall(hall.ordinal);
              focusAfterClose.current = hall.ordinal;
            }}
          />
        </>
      )}
    </>
  );
}

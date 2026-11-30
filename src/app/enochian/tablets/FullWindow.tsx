"use client";
/**
 * The 3D view's full window (plan 101): MUI's full-screen `Dialog`,
 * loaded the first time the reader opens it, not with the view (plan
 * 104), or a moment before, when Full screen is pressed or focused
 * (`preloadFullWindow`). Outside `three/`, so the dialog's chunk
 * holds no 3D module and stays out of the view's lazy JS. Its children
 * mount once it has come; the view moves its canvas into the window's
 * box when that box mounts. If the dialog's code cannot be loaded, the
 * window closes again, and the next open fetches it afresh.
 */
import type { DialogProps } from "@mui/material/Dialog";
import React from "react";
import { importDialog } from "./fullWindowDialog";

/** The dialog, once its code has come: every later open draws it at once. */
let loaded: Awaited<ReturnType<typeof importDialog>>["default"] | undefined;
const load = () =>
  importDialog().then((module) => {
    loaded = module.default;
    return module;
  });

/**
 * Starts fetching the dialog's code, before the reader opens the window:
 * the open's own import then takes the same request. After a failure,
 * webpack fetches the chunk anew on the next import.
 */
export const preloadFullWindow = () => {
  load().catch(() => {});
};

export interface FullWindowProps {
  open: boolean;
  onClose: () => void;
  /** The window's accessible name, on the dialog itself. */
  label: string;
  children: React.ReactNode;
}

export default function FullWindow({
  open,
  onClose,
  label,
  children,
}: FullWindowProps) {
  // Nothing is fetched until the window is first asked for. Each attempt
  // after a failure takes a fresh `lazy` and a fresh boundary, since
  // React keeps a lazy component's rejection.
  // A failed attempt is retried on the next open, once the window has
  // closed after it, not while the failure's close is still landing.
  const [attempt, setAttempt] = React.useState({
    count: 0,
    failed: false,
    closed: false,
  });
  const [asked, setAsked] = React.useState(open);
  if (open && !asked) setAsked(true);
  if (attempt.failed && !open && !attempt.closed)
    setAttempt({ ...attempt, closed: true });
  if (attempt.failed && open && attempt.closed)
    setAttempt({ count: attempt.count + 1, failed: false, closed: false });
  // The dialog itself if its code has come, else a lazy one, chosen when
  // the window is first asked for in each attempt: so a window whose code
  // was fetched before its first open draws at once, and asks for the
  // browser's full screen within the click (plan 106, design 10). Kept
  // for the attempt, so that the lazy one's arrival swaps nothing under an
  // open window.
  // biome-ignore lint/correctness/useExhaustiveDependencies: one per attempt
  const Dialog = React.useMemo(
    () => (asked ? (loaded ?? React.lazy(load)) : null),
    [attempt.count, asked],
  );
  const failed = React.useCallback(() => {
    setAttempt((was) => ({ ...was, failed: true }));
    onClose();
  }, [onClose]);
  if (!Dialog || attempt.failed) return null;
  const props: DialogProps = {
    fullScreen: true,
    open,
    onClose,
    transitionDuration: 0,
    // The name on the dialog itself, not on MUI's presentation root.
    slotProps: { paper: { "aria-label": label } },
    children,
  };
  return (
    <NotLoaded key={attempt.count} failed={failed}>
      <React.Suspense fallback={null}>
        <Dialog {...props} />
      </React.Suspense>
    </NotLoaded>
  );
}

/**
 * Tells the window, or the keys' dialog (`KeysWindow`), that its code
 * failed to load; the inline view stays.
 */
export class NotLoaded extends React.Component<
  { failed: () => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.failed();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

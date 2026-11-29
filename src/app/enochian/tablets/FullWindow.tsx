"use client";
/**
 * The 3D view's full window (plan 101): MUI's full-screen `Dialog`,
 * loaded the first time the reader opens it, not with the view (plan
 * 104). Outside `three/`, so the dialog's chunk holds no 3D module and
 * stays out of the view's lazy JS. Its children mount once it has come;
 * the view moves its canvas into the window's box when that box mounts.
 * If the dialog's code cannot be loaded, the window closes again.
 */
import type { DialogProps } from "@mui/material/Dialog";
import React from "react";

const Dialog = React.lazy(() => import("@mui/material/Dialog"));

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
  // Nothing is fetched until the window is first asked for.
  const [asked, setAsked] = React.useState(open);
  if (open && !asked) setAsked(true);
  if (!asked) return null;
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
    <NotLoaded onClose={onClose}>
      <React.Suspense fallback={null}>
        <Dialog {...props} />
      </React.Suspense>
    </NotLoaded>
  );
}

/** Closes the window if its code failed to load; the inline view stays. */
class NotLoaded extends React.Component<
  { onClose: () => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onClose();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

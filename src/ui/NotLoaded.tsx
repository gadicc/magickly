"use client";

import React from "react";

/**
 * Catches an error under it and gives it to `failed`, rendering nothing
 * instead: for code fetched on demand (the 3D view's full window and
 * keys' dialog, plans 104 and 110; the dictionary's entry popup, plan
 * 112), whose failure to load closes what asked for it. Keyed by its
 * owner's attempt, so that a fresh one renders its children again.
 */
export class NotLoaded extends React.Component<
  { failed: (error: unknown) => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.failed(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

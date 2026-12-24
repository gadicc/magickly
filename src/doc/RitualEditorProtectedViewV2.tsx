"use client";

import React from "react";
import { createPortal } from "react-dom";

const ProtectedContainer = React.createContext<HTMLElement | null>(null);
/** Modal suppliers inside this load must use this container rather than body.
 * Null outside a protected load preserves independent fixture presentation. */
export function useRitualEditorProtectedContainerV2(): HTMLElement | null {
  return React.useContext(ProtectedContainer);
}

/** One load's terminal DOM enclosure, not an authorization capability. The
 * verified wrapper must close its IO fences BEFORE calling retire(). Keep all
 * protected descendants, including modal portals, inside this owned enclosure.
 * Removing it preserves React's nodes for final physical capture and cleanup;
 * it does not erase held memory or cancel an accepted local/server write. */
export class RitualEditorProtectionV2 {
  private mount: HTMLElement | null = null;
  private enclosure: HTMLElement | null = null;
  private retired = false;
  private observer: MutationObserver | null = null;
  private readonly listeners = new Set<() => void>();
  private token: symbol | null = null;

  /** Pure allocation: constructing a speculative load performs no DOM or IO. */
  constructor() {}

  readonly getSnapshot = (): HTMLElement | null => this.enclosure;
  readonly getServerSnapshot = (): null => null;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  /** Connected DOM alone confers no authority. Use only as an additional fence. */
  get connected(): boolean {
    return !this.retired && !!this.enclosure?.isConnected;
  }
  private publish() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Presentation failure cannot undo terminal DOM removal.
      }
    }
  }

  /** Committed light-DOM mount only. Activity hide and StrictMode cleanup retain
   * the same enclosure; a genuinely detached load is terminal. Never reparent. */
  attach(mount: HTMLElement): () => void {
    if (this.retired) return () => {};
    if (!mount.isConnected || mount.getRootNode() !== mount.ownerDocument)
      throw new Error("Protected editor requires a connected light-DOM mount");
    if (this.mount && this.mount !== mount)
      throw new Error("Protected editor mount cannot be replaced");
    this.mount = mount;
    this.observer?.disconnect();
    this.observer = null;
    const token = Symbol("protected editor layout");
    this.token = token;
    if (!this.enclosure) {
      this.enclosure = mount.ownerDocument.createElement("div");
      mount.append(this.enclosure);
      this.publish();
    }
    return () => {
      if (this.token !== token || this.retired) return;
      this.token = null;
      this.observer = new MutationObserver(() => {
        if (!mount.isConnected) this.retire();
      });
      this.observer.observe(mount.ownerDocument, {
        childList: true,
        subtree: true,
      });
      if (!mount.isConnected) this.retire();
    };
  }

  /** Synchronously remove the imperative enclosure, including while Activity is
   * hidden. Never edit/remove React-owned children: React still owns their final
   * capture and unmount. This load cannot reattach after retirement. */
  retire(): void {
    if (this.retired) return;
    this.retired = true;
    this.token = null;
    this.observer?.disconnect();
    this.observer = null;
    const enclosure = this.enclosure;
    this.enclosure = null;
    enclosure?.remove();
    this.publish();
  }
}

/** Client-owned load boundary. No production route uses this until the verified
 * wrapper supplies its authority fences. Children must not portal protected data
 * outside the enclosure; use its DOM container for any modal descendants. */
export function RitualEditorProtectedViewV2({
  protection,
  children,
}: {
  readonly protection: RitualEditorProtectionV2;
  readonly children: React.ReactNode;
}) {
  const [pinned] = React.useState(() => protection);
  if (pinned !== protection)
    throw new Error("A new protection requires a fresh keyed component");
  const mount = React.useRef<HTMLDivElement>(null);
  const enclosure = React.useSyncExternalStore(
    protection.subscribe,
    protection.getSnapshot,
    protection.getServerSnapshot,
  );
  React.useLayoutEffect(() => protection.attach(mount.current!), [protection]);
  return (
    <>
      <div ref={mount} />
      {enclosure &&
        createPortal(
          <ProtectedContainer.Provider value={enclosure}>
            {children}
          </ProtectedContainer.Provider>,
          enclosure,
        )}
    </>
  );
}

"use client";

import React from "react";

/** A captured presentation's deny-only check and post-render close. */
export interface PrivateDisplayGate {
  allowed(): boolean;
  close(): void;
}
const PrivateDisplayContext = React.createContext<PrivateDisplayGate | null>(
  null,
);
export const PrivateDisplayProvider = PrivateDisplayContext.Provider;

/** Public/editor readers have no gate. Checking during render never changes authority. */
export function usePrivateDisplay(explicit?: PrivateDisplayGate | null) {
  "use no memo";
  const inherited = React.useContext(PrivateDisplayContext);
  const gate = explicit === undefined ? inherited : explicit;
  const denied = gate !== null && !gate.allowed();
  // A descendant can cross the deadline during render or its layout effect.
  // Recheck every commit; crossing cases close before paint, after DOM mutation.
  React.useLayoutEffect(() => {
    if (gate && !gate.allowed()) gate.close();
  });
  return { gate, denied };
}

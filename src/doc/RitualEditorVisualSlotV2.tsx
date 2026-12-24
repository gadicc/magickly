import React from "react";
import type { RitualEditorVisualSurfaceV2 } from "./ritualEditorHostV2Visual";

/** Empty imperative PM parent, retained across Activity/Suspense visibility.
 * Keep the element ref stable for one keyed owner. Its own layout cleanup captures
 * connected blur input before React removes DOM; Owner closes Core afterward.
 */
export function RitualEditorVisualSlotV2({
  elementRef,
  getSurface,
  onCaptureIssue,
}: {
  readonly elementRef: React.RefObject<HTMLDivElement | null>;
  readonly getSurface: () => RitualEditorVisualSurfaceV2 | null;
  readonly onCaptureIssue: () => void;
}) {
  const latest = React.useRef({ getSurface, onCaptureIssue });
  React.useLayoutEffect(() => {
    latest.current = { getSurface, onCaptureIssue };
  });
  React.useLayoutEffect(
    () => () => {
      const { getSurface, onCaptureIssue } = latest.current;
      let refused = false;
      try {
        refused = getSurface()?.rememberBeforeDispose() === "refused";
      } catch {
        refused = true;
      }
      if (refused) {
        try {
          onCaptureIssue();
        } catch {
          /* Cleanup must still finish. */
        }
      }
    },
    [],
  );
  return <div ref={elementRef} lang="en" dir="ltr" />;
}

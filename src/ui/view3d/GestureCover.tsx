import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { OrbitOptions } from "@/three/orbit";
import styles from "./view3d.module.css";
/** How long the cover stays after the last nudge, and its fade. */
export const COVER_MS = 1500;
const FADE_MS = 300;

export type CoverHandle = Required<Pick<OrbitOptions, "nudged" | "settled">>;

/**
 * A tint over the inline view, with one line on how to turn or zoom it,
 * when the page took a gesture past it (plan 103, as an embedded map
 * does). Hidden from screen readers, which take the gestures themselves,
 * and from the pointer, so that the scroll and the tap carry on under it.
 * Its own component, so that the wheel's stream of events does not draw
 * the view again.
 */
export function Cover({
  ref,
  mac,
  touchHint,
}: {
  touchHint?: string;
  ref: React.Ref<CoverHandle>;
  mac: boolean;
}) {
  const { t } = useUiLanguage();
  const [kind, setKind] = React.useState<"touch" | "wheel" | null>(null);
  const [fading, setFading] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  // Once it shows, a nudge only restarts its time: the same state set
  // again draws nothing.
  React.useImperativeHandle(
    ref,
    () => ({
      nudged(next) {
        setKind(next);
        setFading(false);
        clearTimeout(timer.current);
        // Faded, unless the reader asks for less motion (the CSS), then gone.
        timer.current = setTimeout(() => {
          setFading(true);
          timer.current = setTimeout(() => setKind(null), FADE_MS);
        }, COVER_MS);
      },
      settled() {
        clearTimeout(timer.current);
        setKind(null);
      },
    }),
    [],
  );
  React.useEffect(() => () => clearTimeout(timer.current), []);
  if (!kind) return null;
  return (
    <div
      className={styles.view3dCover}
      data-fading={fading || undefined}
      aria-hidden="true"
    >
      <span>
        {kind === "touch"
          ? (touchHint ?? t(/*i18n*/ "Use two fingers to turn the tablet."))
          : mac
            ? t(/*i18n*/ "Use ⌘ and the wheel to zoom.")
            : t(/*i18n*/ "Use Ctrl and the wheel to zoom.")}
      </span>
    </div>
  );
}

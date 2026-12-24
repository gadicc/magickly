import { estimateHallAspect, type HallNode } from "magick-components/gd/hall";
import dynamic from "next/dynamic";
import { Component, type CSSProperties, type ReactNode } from "react";
import UiText from "@/i18n/UiText";
import styles from "./frames.module.css";

/**
 * Holds the hall's place while it loads, at the shape the frame's
 * `--gd-hall-aspect` estimates, so the text below barely moves.
 */
function HallPlaceholder() {
  return <div className={styles.hallPlaceholder} aria-hidden="true" />;
}

/**
 * The renderer, the app's art and the hall fonts load only for rituals that
 * contain a hall (plan 061, decision 1). The server draws the hall in full:
 * in the same response, after the placeholder, when the drawing exceeds
 * React's progressive chunk size (it does), swapped in by React's inline
 * script. `next/dynamic` also links the chunk's CSS (the Enochian face) and
 * preloads its script, and hydration keeps the server's drawing.
 */
const GdHallDrawing = dynamic(() => import("./GdHallDrawing"), {
  loading: HallPlaceholder,
});

/**
 * A drawing whose chunk fails to load, or that throws, leaves the
 * placeholder and a short note rather than reaching the reader's
 * whole-document boundary: the rest of the ritual still reads. A new
 * `hall` tries again: the editor keeps one frame while its hall is edited.
 */
class HallBoundary extends Component<
  { hall: HallNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: { hall: HallNode }) {
    if (this.state.failed && previous.hall !== this.props.hall)
      this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <>
        <HallPlaceholder />
        <figcaption className={styles.hallFailure}>
          <UiText message={/*i18n*/ "The temple hall could not be drawn."} />
        </figcaption>
      </>
    );
  }
}

/**
 * A temple hall diagram, for the reader and the editor alike. `hall` is the
 * compiled `gdHall` row; its content is untrusted and the renderer draws
 * what it can of it. `id`, the reader's anchor (plan 069), is on the figure,
 * so it is there before the drawing's chunk loads.
 */
export function GdHallFrame({
  hall,
  id,
  contentLocale,
}: {
  hall: HallNode;
  id?: string;
  /** Explicit authored prose locale; legacy figures inherit their existing boundary. */
  contentLocale?: "en";
}) {
  // `next/dynamic` gives its placeholder no props: the shape goes by CSS.
  const style = {
    "--gd-hall-aspect": estimateHallAspect(hall).toFixed(4),
  } as CSSProperties;
  return (
    <figure
      id={id}
      lang={contentLocale}
      dir={contentLocale === "en" ? "ltr" : undefined}
      data-ritual-frame="gdHall"
      className={styles.hall}
      style={style}
    >
      <HallBoundary hall={hall}>
        <GdHallDrawing hall={hall} />
      </HallBoundary>
    </figure>
  );
}

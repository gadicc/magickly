"use client";
import { ToggleButton, ToggleButtonGroup } from "@mui/material";
import { useSearchParams } from "next/navigation";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import Link from "@/i18n/PublicLink";
import UiRichText from "@/i18n/UiRichText";
import tablets from "@/ui/view3d/view3d.module.css";
import { view3dBoxStyle } from "@/ui/view3d/view3dBox";
import { ELEMENT_WORDS } from "./nameWords";
import styles from "./pyramidsPage.module.css";
import {
  TABLET_PAGE_IDS,
  type TabletPageId,
  tabletAlt,
  tabletPath,
} from "./tabletPages";
import type { Unavailable } from "./three/Tablet3D";

/**
 * The pyramids page's parts beside its view (plan 104), for
 * `PyramidsView`, which holds their state.
 */

/** `?tablet=`, read in the browser only: the page is one prerendered file. */
export const fromQuery = (search: string): TabletPageId =>
  TABLET_PAGE_IDS.find(
    (id) => id === new URLSearchParams(search).get("tablet"),
  ) ?? "fire";

/**
 * Follows `?tablet=` (`fromQuery`): on load, and when the route's query
 * changes, as a link to the bare path does from `?tablet=water` with the
 * page kept mounted. Rendered in a `Suspense` of its own and drawing
 * nothing, so that reading the query keeps only itself out of the
 * prerendered page.
 */
export function QueryTablet({
  choose,
}: {
  choose: (tablet: TabletPageId) => void;
}) {
  const search = useSearchParams().toString();
  React.useEffect(() => choose(fromQuery(search)), [search, choose]);
  return null;
}

/** The reader asked the browser to save data: 3D waits for a button. */
const savingData = () =>
  Boolean(
    (navigator as { connection?: { saveData?: boolean } }).connection?.saveData,
  );

/**
 * Whether the view's code is wanted yet, a way to want it, and whether
 * the reader saves data: after the page's load, on idle, or, under
 * Save-Data, only when asked (by the poster's button).
 */
export function useWanted() {
  const [wanted, setWanted] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (savingData()) {
      setSaving(true);
      return;
    }
    // After the load, on idle (a moment later where the browser has no
    // idle callback, as Safari), so the poster is the largest paint and
    // three.js does not compete with it.
    let stop = () => {};
    const start = () => {
      const want = () => setWanted(true);
      if (window.requestIdleCallback) {
        const idle = window.requestIdleCallback(want, { timeout: 2000 });
        stop = () => window.cancelIdleCallback(idle);
      } else {
        const timer = window.setTimeout(want, 200);
        stop = () => window.clearTimeout(timer);
      }
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      window.removeEventListener("load", start);
      stop();
    };
  }, []);
  return [wanted, setWanted, saving] as const;
}

/** A still's file, as the server lists it. */
export interface PosterImage {
  path: string;
  width: number;
  height: number;
}

/** A tablet's stills: light, and dark for Fire. */
export interface Poster {
  light: PosterImage;
  dark?: PosterImage;
}

/**
 * The still over the view's box, until the view's first frame: a box of
 * the same size and colour, the picture contained in it, the dark still
 * where the system is dark (the site's default theme follows it).
 */
export function PosterPicture({
  tablet,
  poster,
}: {
  tablet: TabletPageId;
  poster: Poster;
}) {
  const { t } = useUiLanguage();
  const { light, dark } = poster;
  return (
    <picture
      className={`${tablets.view3d} ${styles.poster}`}
      style={view3dBoxStyle}
    >
      {dark && (
        <source
          media="(prefers-color-scheme: dark)"
          srcSet={dark.path}
          width={dark.width}
          height={dark.height}
        />
      )}
      {/* A plain image: the file is static and sized already. */}
      <img
        src={light.path}
        width={light.width}
        height={light.height}
        alt={tabletAlt(tablet, "3d", {}, t)}
        fetchPriority="high"
      />
    </picture>
  );
}

/** Earth, Air, Water, Fire and the Union, one chosen. */
export function TabletPicker({
  tablet,
  choose,
}: {
  tablet: TabletPageId;
  choose: (tablet: TabletPageId) => void;
}) {
  const { t } = useUiLanguage();
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      color="primary"
      value={tablet}
      // A click on the one chosen reports none: it stays chosen.
      onChange={(_event, next: TabletPageId | null) => next && choose(next)}
      aria-label={t(/*i18n*/ "Tablet")}
      className={styles.picker}
    >
      {TABLET_PAGE_IDS.map((id) => (
        <ToggleButton key={id} value={id}>
          {id === "union" ? t(/*i18n*/ "Union") : t(ELEMENT_WORDS[id] ?? id)}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/** Why the view is not shown, with the flat drawing on the tablet's page. */
export function NotShown({
  tablet,
  why,
}: {
  tablet: TabletPageId;
  why: Unavailable;
}) {
  return (
    <p className={styles.line} role="status">
      <UiRichText
        message={
          why === "webgl"
            ? /*i18n*/ "This browser cannot show the 3D view. <0>The tablet drawn flat as pyramids</0> is on its own page."
            : /*i18n*/ "The 3D view could not be loaded. <0>The tablet drawn flat as pyramids</0> is on its own page."
        }
        components={{ 0: <Link href={`${tabletPath(tablet)}#pyramids`} /> }}
      />
    </p>
  );
}

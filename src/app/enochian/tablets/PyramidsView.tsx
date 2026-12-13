"use client";
import { Button } from "@mui/material";
import type { TabletSquare } from "magick-components/enochian/Tablet";
import type { TabletView } from "magick-data/enochian/tablets";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import Link from "@/i18n/PublicLink";
import { View3DStandIn } from "@/ui/view3d/View3DControls";
import { tablet3DRatio } from "@/ui/view3d/view3dBox";
import { ELEMENT_WORDS } from "./nameWords";
import PyramidKey from "./PyramidKey";
import {
  NotShown,
  type Poster,
  PosterPicture,
  QueryTablet,
  TabletPicker,
  useWanted,
} from "./PyramidsParts";
import type { PyramidSides } from "./pyramidSidesData";
import styles from "./pyramidsPage.module.css";
import { PYRAMIDS_START } from "./pyramidsStart";
import type { squareLine } from "./squareLine";
import Tablet3DLoader from "./Tablet3DLoader";
import type { TabletPageId } from "./tabletPages";
import type { Unavailable } from "./three/Tablet3D";
import { tabletQuery } from "./urlState";

export interface PyramidsViewProps {
  /** The five tablets in the Golden Dawn's version, built on the server. */
  views: Readonly<Record<TabletPageId, TabletView>>;
  /**
   * Their pyramids' sides, worked out on the server (plan 108), so that
   * neither the page nor the 3D view loads the rules.
   */
  sides: Readonly<Record<TabletPageId, PyramidSides>>;
  /** Each tablet's stills, where captured. */
  posters: Readonly<Partial<Record<TabletPageId, Poster>>>;
}

/**
 * The pyramids page's view and its controls (plan 104): the tablet
 * picker, which writes `?tablet=` (Fire, the default, none); the still as
 * a poster over the box until the 3D view has drawn its first frame, the
 * view's code loaded after the page's load and on idle, or by a button
 * under Save-Data; a tapped square named, with a link into the tool's
 * Squares tab, and a link there for choosing one without a pointer. Two
 * children of the page's grid: the view, which sticks on a wide screen,
 * and the picker with the colours' key, in the column.
 */
export default function PyramidsView({
  views,
  sides,
  posters,
}: PyramidsViewProps) {
  const { t } = useUiLanguage();
  const [tablet, setTablet] = React.useState<TabletPageId>("fire");
  const [wanted, setWanted, saving] = useWanted();
  const [drawn, setDrawn] = React.useState(false);
  const [failed, setFailed] = React.useState<Unavailable>();
  const [chosen, setChosen] = React.useState<TabletSquare>();
  const [words, setWords] = React.useState<typeof squareLine>();

  // A square belongs to its tablet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new tablet
  React.useEffect(() => setChosen(undefined), [tablet]);
  const choose = (next: TabletPageId) => {
    setTablet(next);
    const url = new URL(window.location.href);
    if (next === "fire") url.searchParams.delete("tablet");
    else url.searchParams.set("tablet", next);
    // Our own state only: Next's patched history adds its own and syncs
    // its router, which would otherwise put the old URL back on a refresh
    // (as the dictionary's `urlState.ts` writes it).
    window.history.replaceState(null, "", url);
  };
  const select = React.useCallback((square: TabletSquare) => {
    // The words come with the first tap, not with the page; without them
    // the square is still chosen, and its link is under the view.
    import("./squareLine").then(
      (loaded) => setWords(() => loaded.squareLine),
      () => {},
    );
    setChosen((was) =>
      was?.row === square.row && was.column === square.column
        ? undefined
        : square,
    );
  }, []);
  const highlights = React.useMemo(
    () => ({
      squares: chosen ? [chosen] : [],
      selected: chosen,
      anySquare: true,
      onSelect: select,
    }),
    [chosen, select],
  );
  // The still stays, or comes back, in the view's place.
  const unavailable = React.useCallback(
    (why: Unavailable) => {
      setFailed(why);
      setWanted(false);
      setDrawn(false);
    },
    [setWanted],
  );
  const onDrawn = React.useCallback(() => setDrawn(true), []);

  const union = tablet === "union";
  const poster = posters[tablet];
  const line = chosen && words?.(views[tablet], chosen, t);
  const squares = (square?: TabletSquare) =>
    `/enochian/tablets${tabletQuery({ tablet, version: "gd", tab: "squares", square })}`;

  return (
    <>
      <div
        className={styles.stage}
        style={
          { "--tablet-ratio": tablet3DRatio(union) } as React.CSSProperties
        }
        data-drawn={drawn || undefined}
      >
        <div className={styles.box}>
          {wanted ? (
            <Tablet3DLoader
              view={views[tablet]}
              sides={sides[tablet]}
              {...PYRAMIDS_START}
              label={
                union
                  ? t(/*i18n*/ "The Tablet of Union as pyramids, in 3D")
                  : t(/*i18n*/ "The {tablet} tablet as pyramids, in 3D", {
                      tablet: t(ELEMENT_WORDS[tablet] ?? tablet),
                    })
              }
              unavailable={unavailable}
              highlights={highlights}
              onDrawn={onDrawn}
            />
          ) : (
            <View3DStandIn bare={Boolean(failed)} waiting={saving} />
          )}
          {/* A stand-in for the view until its first frame, then gone. */}
          {poster && !drawn && (
            <PosterPicture tablet={tablet} poster={poster} />
          )}
        </div>
        {saving && !wanted && !drawn && !failed && (
          <Button
            variant="outlined"
            className={styles.turn}
            onClick={() => setWanted(true)}
          >
            {t(/*i18n*/ "Turn it in 3D")}
          </Button>
        )}
        {failed && <NotShown tablet={tablet} why={failed} />}
        {/* There before a square is, so that a screen reader says it. */}
        <p className={`${styles.line} ${styles.chosen}`} aria-live="polite">
          {line && (
            <>
              <strong>{line.place}</strong> {line.region}.{" "}
              <Link href={squares(chosen)}>
                {t(
                  /*i18n*/ "See this square in the tablets tool's Squares tab",
                )}
              </Link>
            </>
          )}
        </p>
        <p className={styles.line}>
          <Link href={squares()}>
            {t(
              /*i18n*/ "Choose a square by its row and number in the tablets tool's Squares tab",
            )}
          </Link>
        </p>
      </div>
      {/* The tablet a link names, read again when the route's query changes. */}
      <React.Suspense fallback={null}>
        <QueryTablet choose={setTablet} />
      </React.Suspense>
      <div className={styles.controls}>
        <TabletPicker tablet={tablet} choose={choose} />
        <PyramidKey />
      </div>
    </>
  );
}

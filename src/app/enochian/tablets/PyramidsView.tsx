"use client";
import { Button } from "@mui/material";
import type { TabletSquare } from "magick-components/enochian/Tablet";
import type { TabletView } from "magick-data/enochian/tablets";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import Link from "@/i18n/PublicLink";
import { ELEMENT_WORDS } from "./nameWords";
import PyramidKey from "./PyramidKey";
import {
  fromQuery,
  NotShown,
  type Poster,
  PosterPicture,
  savingData,
  TabletPicker,
} from "./PyramidsParts";
import styles from "./pyramidsPage.module.css";
import type { squareLine } from "./squareLine";
import { PYRAMIDS_START } from "./stills/stills";
import Tablet3DLoader from "./Tablet3DLoader";
import type { TabletPageId } from "./tabletPages";
import tablets from "./tablets.module.css";
import type { Unavailable } from "./three/Tablet3D";
import { tabletQuery } from "./urlState";
import { tablet3DRatio, view3dBoxStyle } from "./view3dBox";

export interface PyramidsViewProps {
  /** The five tablets in the Golden Dawn's version, built on the server. */
  views: Readonly<Record<TabletPageId, TabletView>>;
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
export default function PyramidsView({ views, posters }: PyramidsViewProps) {
  const { t } = useUiLanguage();
  const [tablet, setTablet] = React.useState<TabletPageId>("fire");
  const [wanted, setWanted] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [drawn, setDrawn] = React.useState(false);
  const [failed, setFailed] = React.useState<Unavailable>();
  const [chosen, setChosen] = React.useState<TabletSquare>();
  const [words, setWords] = React.useState<typeof squareLine>();

  React.useEffect(() => {
    setTablet(fromQuery(window.location.search));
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

  const choose = (next: TabletPageId) => {
    setTablet(next);
    setChosen(undefined);
    const url = new URL(window.location.href);
    if (next === "fire") url.searchParams.delete("tablet");
    else url.searchParams.set("tablet", next);
    window.history.replaceState(window.history.state, "", url);
  };
  const select = React.useCallback((square: TabletSquare) => {
    // The words come with the first tap, not with the page.
    import("./squareLine").then((loaded) => setWords(() => loaded.squareLine));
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
  const unavailable = React.useCallback((why: Unavailable) => {
    setFailed(why);
    setWanted(false);
    setDrawn(false);
  }, []);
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
            <div className={tablets.view3d} style={view3dBoxStyle} />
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
      <div className={styles.controls}>
        <TabletPicker tablet={tablet} choose={choose} />
        <PyramidKey />
      </div>
    </>
  );
}

"use client";

import { Button } from "@mui/material";
import React from "react";
import { useGateway } from "@/app/vr/useGateway";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type Hall3D from "./_three/Hall3D";
import HallNotice from "./HallNotice";
import styles from "./preview.module.css";
import type { ScenePlan } from "./scenePlan";

export default function HallPreview({
  slug,
  plan,
  children,
}: {
  slug?: string;
  plan: ScenePlan | null;
  children?: React.ReactNode;
}) {
  const { t } = useUiLanguage();
  const [open, setOpen] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [View, setView] = React.useState<typeof Hall3D>();
  const gateway = useGateway(undefined, slug);
  React.useEffect(() => {
    if (!slug) return;
    const sync = () => {
      setOpen(new URLSearchParams(window.location.search).get("3d") === "1");
      setFailed(false);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [slug]);
  const change = React.useCallback(
    (next: boolean, replace = false) => {
      if (slug) {
        const url = new URL(window.location.href);
        if (next) url.searchParams.set("3d", "1");
        else url.searchParams.delete("3d");
        const state = { ...window.history.state };
        if (next)
          window.history.pushState(
            { ...state, hallPreview: url.pathname },
            "",
            url,
          );
        else if (
          !replace &&
          state.hallPreview === url.pathname &&
          !state.hallFull
        ) {
          window.history.back();
          return;
        } else {
          delete state.hallPreview;
          window.history.replaceState(state, "", url);
        }
      }
      setOpen(next);
      setFailed(false);
    },
    [slug],
  );
  const unavailable = React.useCallback(() => {
    change(false, true);
    setFailed(true);
  }, [change]);
  React.useEffect(() => {
    if (!open || View) return;
    let live = true;
    import(/* webpackChunkName: "hall3d" */ "./_three/Hall3D").then(
      (module) => live && setView(() => module.default),
      () => live && unavailable(),
    );
    return () => {
      live = false;
    };
  }, [View, open, unavailable]);
  if (!plan) return children;
  return (
    <div className={styles.preview}>
      <div className={styles.entry}>
        <Button
          variant={slug && !gateway.vr ? "contained" : "outlined"}
          aria-expanded={open}
          disabled={!!gateway.mode}
          onClick={() => change(!open)}
        >
          {open
            ? children
              ? t(/*i18n*/ "Floor plan")
              : t(/*i18n*/ "Close 3D view")
            : t(/*i18n*/ "Explore in 3D")}
        </Button>
        {slug &&
          (gateway.mode && gateway.mode !== "screen" ? (
            <Button
              variant="contained"
              onClick={() => gateway.active.current?.()}
            >
              {t(/*i18n*/ "Exit VR")}
            </Button>
          ) : gateway.vr ? (
            <Button
              variant="contained"
              onClick={(e) =>
                gateway.open("immersive-vr", e.currentTarget, {
                  plan,
                  ...gateway.preferences.current?.(),
                })
              }
            >
              {t(/*i18n*/ "Enter VR")}
            </Button>
          ) : (
            <Button
              variant="outlined"
              href="/vr/temples"
              aria-label={t(/*i18n*/ "Enter VR — headset instructions")}
            >
              {t(/*i18n*/ "Enter VR")}
            </Button>
          ))}
      </div>
      <div className={styles.headset} ref={gateway.box} />
      {gateway.error && <p role="alert">{gateway.error}</p>}
      {(slug || gateway.report) && <HallNotice report={gateway.report} />}
      {failed && (
        <p role="status">
          {t(
            /*i18n*/ "The 3D view could not load. Check your connection and WebGL 2 support.",
          )}
        </p>
      )}
      {open && !View && (
        <p role="status">{t(/*i18n*/ "Loading the 3D view…")}</p>
      )}
      {open && View ? (
        <View
          gateway={gateway}
          publicHall={!!slug}
          plan={plan}
          unavailable={unavailable}
        />
      ) : (
        children
      )}
    </div>
  );
}

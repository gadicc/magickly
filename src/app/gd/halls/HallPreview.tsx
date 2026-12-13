"use client";

import { Button } from "@mui/material";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type Hall3D from "./_three/Hall3D";
import styles from "./preview.module.css";
import type { ScenePlan } from "./scenePlan";

export default function HallPreview({
  plan,
  children,
}: {
  plan: ScenePlan | null;
  children?: React.ReactNode;
}) {
  const { t } = useUiLanguage();
  const [open, setOpen] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [View, setView] = React.useState<typeof Hall3D>();
  const unavailable = React.useCallback(() => {
    setOpen(false);
    setFailed(true);
  }, []);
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
      <Button
        variant="outlined"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setFailed(false);
        }}
      >
        {open
          ? children
            ? t(/*i18n*/ "Floor plan")
            : t(/*i18n*/ "Close 3D view")
          : t(/*i18n*/ "Explore in 3D")}
      </Button>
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
      {open && View ? <View plan={plan} unavailable={unavailable} /> : children}
    </div>
  );
}

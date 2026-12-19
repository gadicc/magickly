"use client";

import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { GD_HALLS, gdHallPagePath } from "@/render/contracts/gdHall";
import styles from "./gateway.module.css";
import { gatewayOptions, hallLabels, type ScreenAction } from "./options";
import type { gatewayPlans } from "./plans";
import { gatewayPoster } from "./poster";

type Mode = "screen" | "immersive-vr" | "immersive-ar";

export default function Launcher({
  plans,
  children,
}: {
  plans: ReturnType<typeof gatewayPlans>;
  children: ReactNode;
}) {
  const { t, locale } = useUiLanguage();
  const [vr, setVr] = useState(false);
  const [ar, setAr] = useState(false);
  const [mode, setMode] = useState<Mode>();
  const [actions, display] = useState<ScreenAction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const screenButton = useRef<HTMLButtonElement>(null);
  const active = useRef<((unmount?: boolean) => void) | null>(null);
  const labels = hallLabels(t);

  useEffect(() => {
    const xr = navigator.xr;
    if (xr) {
      void xr.isSessionSupported("immersive-vr").then(setVr, () => {});
      void xr.isSessionSupported("immersive-ar").then(setAr, () => {});
    }
    return () => active.current?.(true);
  }, []);

  async function open(next: Mode, button: HTMLButtonElement) {
    if (active.current) return;
    setMode(next);
    setLoading(true);
    setError("");
    let session: XRSession | null = null;
    let dispose: (() => void) | undefined;

    // Cancelling during either the import or the permission prompt must
    // release a late session, even if the user has already tried again.
    const cancel = (unmount = false) => {
      active.current = null;
      if (dispose) dispose();
      else if (session) void session.end().catch(() => {});
      if (unmount) return;
      display([]);
      setMode(undefined);
      setLoading(false);
      requestAnimationFrame(() => {
        if (!active.current)
          (button.isConnected ? button : screenButton.current)?.focus();
      });
    };
    active.current = cancel;
    const finish = (failed: boolean) => {
      if (active.current !== cancel) return;
      cancel();
      if (failed)
        setError(
          next === "screen"
            ? t(
                /*i18n*/ "The 3D view could not load. Check your connection and WebGL 2 support.",
              )
            : t(
                /*i18n*/ "Could not start VR. Check headset permissions and try again.",
              ),
        );
    };

    try {
      // Request on the click itself. Waiting for the lazy chunk first can
      // lose the user activation needed to start an immersive session.
      const requested =
        next === "screen"
          ? null
          : navigator
              .xr!.requestSession(next, { requiredFeatures: ["local-floor"] })
              .then((value) => {
                if (active.current !== cancel) {
                  void value.end().catch(() => {});
                  return null;
                }
                session = value;
                session.addEventListener("end", ended, { once: true });
                return value;
              });
      function ended() {
        session = null;
        finish(false);
      }
      const [{ launch }, currentSession] = await Promise.all([
        import(/* webpackChunkName: "vr-gateway" */ "./_three/gateway"),
        requested,
      ]);
      if (active.current !== cancel || !box.current) return;
      if (
        next === "immersive-ar" &&
        currentSession?.environmentBlendMode !== "alpha-blend"
      ) {
        cancel();
        setAr(false);
        setError(
          t(
            /*i18n*/ "This view cannot show your surroundings. Try the virtual background or explore on screen.",
          ),
        );
        return;
      }
      // The viewer owns the session from here, including its end event.
      currentSession?.removeEventListener("end", ended);
      dispose = launch(
        box.current,
        currentSession,
        finish,
        gatewayOptions(t, locale, plans, display),
      );
      if (active.current !== cancel) dispose();
      else setLoading(false);
    } catch {
      finish(true);
    }
  }

  return (
    <>
      <div className={styles.hero} data-open={!!mode}>
        <div className={styles.stage}>
          <Image
            className={styles.poster}
            src={gatewayPoster}
            width={1600}
            height={1000}
            sizes="(min-width: 1200px) 680px, (min-width: 900px) 56vw, 100vw"
            loading="eager"
            alt={t(/*i18n*/ "Golden Dawn temple halls in 3D")}
          />
          <div
            ref={box}
            className={styles.view}
            aria-label={t(/*i18n*/ "Temple halls in 3D")}
            role="group"
          />
        </div>
        <div className={styles.intro} hidden={!!mode}>
          {children}
          <div className={styles.buttons}>
            {vr && (
              <button
                type="button"
                onClick={(e) => open("immersive-vr", e.currentTarget)}
              >
                {t(/*i18n*/ "Open in VR")}
              </button>
            )}
            {ar && (
              <button
                type="button"
                onClick={(e) => open("immersive-ar", e.currentTarget)}
              >
                {t(/*i18n*/ "Open with passthrough")}
              </button>
            )}
            <button
              type="button"
              ref={screenButton}
              onClick={(e) => open("screen", e.currentTarget)}
            >
              {t(/*i18n*/ "Explore on screen")}
            </button>
          </div>
          <p className={styles.hint}>
            {ar
              ? t(
                  /*i18n*/ "Passthrough shows the portals in your surroundings. Entering a hall fills your view.",
                )
              : vr
                ? t(
                    /*i18n*/ "Point at a side portal to select it, then choose the centre portal to enter.",
                  )
                : t(
                    /*i18n*/ "For virtual reality, open this page in your headset’s WebXR browser.",
                  )}
          </p>
          {error && <p role="alert">{error}</p>}
        </div>
        {mode === "screen" && actions.length > 0 && (
          <div className={styles.actions}>
            {actions.map(({ label, run }) => (
              <button type="button" key={label} onClick={run}>
                {label}
              </button>
            ))}
          </div>
        )}
        {mode && (
          <div className={styles.controls}>
            <p role="status">
              {loading
                ? t(/*i18n*/ "Loading the 3D view…")
                : mode === "screen"
                  ? t(
                      /*i18n*/ "Select a side portal to browse or the centre to enter. Drag to look around and tap the floor to move. Use the arrow keys to browse, Enter to visit, M for the menu and Esc to return.",
                    )
                  : t(
                      /*i18n*/ "In VR, use the left stick to walk or strafe and the right stick to turn. Aim at the floor and press the trigger to teleport.",
                    )}
            </p>
            <button type="button" onClick={() => active.current?.()}>
              {t(/*i18n*/ "Close 3D view")}
            </button>
          </div>
        )}
      </div>
      <details className={styles.directory}>
        <summary>{t(/*i18n*/ "Headset controls")}</summary>
        <p>
          {t(
            /*i18n*/ "Choose a side portal to browse or the centre to enter. In a hall, move with the left stick, turn with the right or point at the floor and press the trigger to teleport.",
          )}
        </p>
        <p>
          {t(
            /*i18n*/ "On Quest, press the left Menu button inside a hall. Either grip also opens the menu or centres the portals. Without grips, look down for Menu. Select the cog on any tablet to change all tablets for this visit.",
          )}
        </p>
      </details>
      <details className={styles.directory}>
        <summary>{t(/*i18n*/ "Floor plans and hall editor")}</summary>
        {locale === "he" && (
          <p>{t(/*i18n*/ "The following pages are in English.")}</p>
        )}
        <ul>
          {GD_HALLS.map(({ slug }, i) => (
            <li key={slug}>
              <Link prefetch={false} href={gdHallPagePath(slug)}>
                {labels[i]}
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/gd/halls/editor" prefetch={false}>
          {t(/*i18n*/ "Hall Editor")}
        </Link>
        <p>
          {t(
            /*i18n*/ "You can visit custom layouts in VR when the editor supports all the objects and the starting position is clear.",
          )}
        </p>
      </details>
    </>
  );
}

"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { GD_HALLS, gdHallPagePath } from "@/render/contracts/gdHall";
import HallNotice from "../gd/halls/HallNotice";
import styles from "./gateway.module.css";
import { hallLabels } from "./options";
import type { gatewayPlans } from "./plans";
import { gatewayPoster } from "./poster";
import { useGateway } from "./useGateway";

export default function Launcher({
  plans,
  children,
}: {
  plans: ReturnType<typeof gatewayPlans>;
  children: ReactNode;
}) {
  const { t, locale } = useUiLanguage();
  const {
    report,
    vr,
    ar,
    mode,
    actions,
    loading,
    error,
    box,
    screenButton,
    active,
    open,
  } = useGateway(plans);
  const labels = hallLabels(t);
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
                    /*i18n*/ "For VR, open this page in a WebXR headset browser such as Meta Quest Browser on Quest 3. Allow VR access when prompted.",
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
                      /*i18n*/ "Choose a hall or tablet. Drag to look around and tap the floor to move. Use the arrow keys to browse, Enter to visit, M for the menu and Esc to return.",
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
      <HallNotice report={report} />
      <details className={styles.directory} id="headset">
        <summary>{t(/*i18n*/ "Headset controls")}</summary>
        <p>
          {t(
            /*i18n*/ "Choose a side portal to browse or the centre to enter. In a hall, move with the left stick, turn with the right or point at the floor and press the trigger to teleport.",
          )}
        </p>
        <p>
          {t(
            /*i18n*/ "In a hall, squeeze either grip for the menu, then choose Controls or Control debug. At the portals, squeeze to recentre. Without grips, look down for Menu. Your browser may reserve the left Menu button.",
          )}
        </p>
        <p>
          {t(
            /*i18n*/ "Use the buttons below a tablet to change all tablets for this visit. Select the Sign of the Enterer to walk among the pyramids. You can climb the slopes or teleport to a flat top.",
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

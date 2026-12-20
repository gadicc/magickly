"use client";
import { useEffect, useRef, useState } from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { gatewayOptions, type ScreenAction, type Start } from "./options";
import type { gatewayPlans } from "./plans";

type Mode = "screen" | "immersive-vr" | "immersive-ar";
export function useGateway(
  plans?: ReturnType<typeof gatewayPlans>,
  slug?: string,
) {
  const { t, locale } = useUiLanguage();
  const [vr, setVr] = useState(false);
  const [ar, setAr] = useState(false);
  const [mode, setMode] = useState<Mode>();
  const [actions, display] = useState<ScreenAction[]>([]);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState("");
  const [error, setError] = useState("");
  const dialogBox = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const screenButton = useRef<HTMLButtonElement>(null);
  const preferences = useRef<(() => Start) | undefined>(undefined);
  const active = useRef<((unmount?: boolean) => void) | null>(null);

  useEffect(() => {
    const xr = navigator.xr;
    if (xr) {
      void xr.isSessionSupported("immersive-vr").then(setVr, () => {});
      void xr.isSessionSupported("immersive-ar").then(setAr, () => {});
    }
    return () => active.current?.(true);
  }, []);

  async function open(next: Mode, button: HTMLElement, start: Start = {}) {
    if (active.current) return;
    setReport("");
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
      const target =
        next === "screen" && start.tablet && !plans
          ? dialogBox.current
          : box.current;
      if (active.current !== cancel) return;
      if (!target) return cancel();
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
        target,
        currentSession,
        finish,
        gatewayOptions(t, locale, plans ?? [], display, slug, setReport, start),
      );
      if (active.current !== cancel) dispose();
      else setLoading(false);
    } catch {
      finish(true);
    }
  }

  return {
    preferences,
    dialogBox,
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
  };
}

import { tabletSettings } from "@/app/gd/halls/tabletSettings";
import type { useUiLanguage } from "@/i18n/LocaleProvider";
import type { UiLocale } from "@/i18n/locales";
import { GD_HALLS } from "@/render/contracts/gdHall";
import type { gatewayPlans } from "./plans";

export type Start = {
  plan?: ReturnType<typeof gatewayPlans>[number];
  custom?: ReturnType<typeof gatewayPlans>[number];
  size?: number;
  study?: boolean;
  tablet?: string;
  latin?: boolean;
  raised?: boolean;
};
type Translate = ReturnType<typeof useUiLanguage>["t"];

/** Use the same names in the accessible directory and on the spatial plaques. */
export function hallLabels(t: Translate) {
  const names = {
    Neophyte: t(/*i18n*/ "Neophyte"),
    Zelator: t(/*i18n*/ "Zelator"),
    Theoricus: t(/*i18n*/ "Theoricus"),
    Practicus: t(/*i18n*/ "Practicus"),
    Philosophus: t(/*i18n*/ "Philosophus"),
    Portal: t(/*i18n*/ "Portal"),
  };
  return GD_HALLS.map(({ grade }, i) => {
    const part = i - GD_HALLS.findIndex((h) => h.grade === grade) + 1;
    return part > 1 || GD_HALLS[i + 1]?.grade === grade
      ? t(/*i18n*/ "{grade} · {part}", { grade: names[grade], part })
      : names[grade];
  });
}

export function tabletNames(t: Translate) {
  return {
    "tablet-earth": t(/*i18n*/ "Earth tablet"),
    "tablet-air": t(/*i18n*/ "Air tablet"),
    "tablet-fire": t(/*i18n*/ "Fire tablet"),
    "tablet-water": t(/*i18n*/ "Water tablet"),
    "tablet-union": t(/*i18n*/ "Tablet of Union"),
  } as Record<string, string>;
}

export type ScreenAction = { label: string; run(): void };

/** Keep translation work out of the render loop. */
export function gatewayOptions(
  t: Translate,
  locale: UiLocale,
  plans: ReturnType<typeof gatewayPlans>,
  display: (actions: ScreenAction[]) => void,
  slug?: string,
  report?: (text: string) => void,
  start: Start = {},
) {
  return {
    display,
    slug,
    report,
    start,
    names: tabletNames(t),
    custom: t(/*i18n*/ "Custom hall"),
    walk: t(/*i18n*/ "Walk among pyramids"),
    scry: {
      x: t(/*i18n*/ "Scry x · Water of Fire"),
      A: t(/*i18n*/ "Scry A · Air of Water"),
      C: t(/*i18n*/ "Scry C · Water of Air"),
      a: t(/*i18n*/ "Scry a · Earth of Earth"),
    },
    chamber: t(/*i18n*/ "Inside the pyramid"),
    above: {
      x: t(/*i18n*/ "Above the water"),
      A: t(/*i18n*/ "Above the falls"),
      C: t(/*i18n*/ "Above the clouds"),
      a: t(/*i18n*/ "In the crystal cavern"),
    },
    enableSound: t(/*i18n*/ "Enable sound"),
    mute: t(/*i18n*/ "Mute sound"),
    noSound: t(/*i18n*/ "Sound unavailable"),
    rise: t(/*i18n*/ "Rise through the apex"),
    descend: t(/*i18n*/ "Return inside"),
    returnTablet: t(/*i18n*/ "Return to tablet"),
    selectTablet: t(/*i18n*/ "Choose a tablet"),
    returnHall: t(/*i18n*/ "Return to hall"),
    tabletError: t(/*i18n*/ "Tablet unavailable"),
    controls: t(/*i18n*/ "Controls"),
    debug: t(/*i18n*/ "Controller diagnostics"),
    back: t(/*i18n*/ "Back"),
    reportIssue: t(/*i18n*/ "Exit to report"),
    portals: t(/*i18n*/ "At the portals"),
    inside: t(/*i18n*/ "In a hall"),
    guide: {
      left: t(/*i18n*/ "Left stick"),
      right: t(/*i18n*/ "Right stick"),
      select: t(/*i18n*/ "Trigger"),
      squeeze: t(/*i18n*/ "Grip"),
      teleport: t(/*i18n*/ "Select or teleport"),
      choose: t(/*i18n*/ "Choose a portal"),
      move: t(/*i18n*/ "Move and strafe"),
      turn: (degrees: number) => t(/*i18n*/ "Turn {degrees}°", { degrees }),
      toggle: t(/*i18n*/ "Toggle menu"),
      centre: t(/*i18n*/ "Recentre"),
      browse: t(/*i18n*/ "Browse halls"),
      test: t(/*i18n*/ "Live controller input"),
      visibility: t(/*i18n*/ "Session visibility"),
      last: t(/*i18n*/ "Recent presses"),
      buttons: t(/*i18n*/ "Buttons"),
      note: t(/*i18n*/ "Your browser may reserve the left Menu button."),
    },
    tablets: tabletSettings(t, locale),
    locale,
    plans,
    labels: hallLabels(t),
    halls: t(/*i18n*/ "Halls"),
    retry: t(/*i18n*/ "Retry halls"),
    loading: t(/*i18n*/ "Loading…"),
    unavailable: t(/*i18n*/ "Unable to open this hall"),
    enter: t(/*i18n*/ "Enter hall"),
    exit: t(/*i18n*/ "Exit"),
    previous: t(/*i18n*/ "Previous grade"),
    next: t(/*i18n*/ "Next grade"),
    menu: t(/*i18n*/ "Menu"),
    resume: t(/*i18n*/ "Resume"),
    study: t(/*i18n*/ "Study light"),
    ceremony: t(/*i18n*/ "Ceremonial light"),
    size: t(/*i18n*/ "Hall size"),
  };
}
/** Localized controls and the public scene data for a single visit. */
export type GatewayOptions = ReturnType<typeof gatewayOptions>;

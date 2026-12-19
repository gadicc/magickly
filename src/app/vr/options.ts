import { tabletSettings } from "@/app/gd/halls/tabletSettings";
import type { useUiLanguage } from "@/i18n/LocaleProvider";
import type { UiLocale } from "@/i18n/locales";
import { GD_HALLS } from "@/render/contracts/gdHall";
import type { gatewayPlans } from "./plans";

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

export type ScreenAction = { label: string; run(): void };

/** Keep translation work out of the render loop. */
export function gatewayOptions(
  t: Translate,
  locale: UiLocale,
  plans: ReturnType<typeof gatewayPlans>,
  display: (actions: ScreenAction[]) => void,
) {
  return {
    display,
    tablets: tabletSettings(t, locale),
    locale,
    plans,
    labels: hallLabels(t),
    halls: t(/*i18n*/ "Halls"),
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

import type { useUiLanguage } from "@/i18n/LocaleProvider";

/** One set per visit, shared by the boards even when switching halls. */
export function tabletSettings(
  t: ReturnType<typeof useUiLanguage>["t"],
  locale: string,
) {
  return {
    rtl: locale === "he",
    latin: false,
    raised: false,
    flat: t(/*i18n*/ "Flat tablets"),
    pyramids: t(/*i18n*/ "Show pyramids"),
    letters: t(/*i18n*/ "Latin letters"),
    enochian: t(/*i18n*/ "Enochian letters"),
  };
}
export type TabletSettings = ReturnType<typeof tabletSettings>;

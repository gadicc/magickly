// Written by scripts/enochian-tiles/render.mts (`pnpm enochian:tiles`).
import type { TileImages } from "@/ui/tileImages";
import dictionaryDarkMedium1x from "./img/dictionary-dark-medium@1x.webp";
import dictionaryDarkMedium2x from "./img/dictionary-dark-medium@2x.webp";
import dictionaryDarkNarrow1x from "./img/dictionary-dark-narrow@1x.webp";
import dictionaryDarkNarrow2x from "./img/dictionary-dark-narrow@2x.webp";
import dictionaryDarkWide1x from "./img/dictionary-dark-wide@1x.webp";
import dictionaryDarkWide2x from "./img/dictionary-dark-wide@2x.webp";
import dictionaryLightMedium1x from "./img/dictionary-light-medium@1x.webp";
import dictionaryLightMedium2x from "./img/dictionary-light-medium@2x.webp";
import dictionaryLightNarrow1x from "./img/dictionary-light-narrow@1x.webp";
import dictionaryLightNarrow2x from "./img/dictionary-light-narrow@2x.webp";
import dictionaryLightWide1x from "./img/dictionary-light-wide@1x.webp";
import dictionaryLightWide2x from "./img/dictionary-light-wide@2x.webp";
import keysDarkMedium1x from "./img/keys-dark-medium@1x.webp";
import keysDarkMedium2x from "./img/keys-dark-medium@2x.webp";
import keysDarkNarrow1x from "./img/keys-dark-narrow@1x.webp";
import keysDarkNarrow2x from "./img/keys-dark-narrow@2x.webp";
import keysDarkWide1x from "./img/keys-dark-wide@1x.webp";
import keysDarkWide2x from "./img/keys-dark-wide@2x.webp";
import keysLightMedium1x from "./img/keys-light-medium@1x.webp";
import keysLightMedium2x from "./img/keys-light-medium@2x.webp";
import keysLightNarrow1x from "./img/keys-light-narrow@1x.webp";
import keysLightNarrow2x from "./img/keys-light-narrow@2x.webp";
import keysLightWide1x from "./img/keys-light-wide@1x.webp";
import keysLightWide2x from "./img/keys-light-wide@2x.webp";
import learnDarkMedium1x from "./img/learn-dark-medium@1x.webp";
import learnDarkMedium2x from "./img/learn-dark-medium@2x.webp";
import learnDarkNarrow1x from "./img/learn-dark-narrow@1x.webp";
import learnDarkNarrow2x from "./img/learn-dark-narrow@2x.webp";
import learnDarkWide1x from "./img/learn-dark-wide@1x.webp";
import learnDarkWide2x from "./img/learn-dark-wide@2x.webp";
import learnLightMedium1x from "./img/learn-light-medium@1x.webp";
import learnLightMedium2x from "./img/learn-light-medium@2x.webp";
import learnLightNarrow1x from "./img/learn-light-narrow@1x.webp";
import learnLightNarrow2x from "./img/learn-light-narrow@2x.webp";
import learnLightWide1x from "./img/learn-light-wide@1x.webp";
import learnLightWide2x from "./img/learn-light-wide@2x.webp";
import orationDarkMedium1x from "./img/oration-dark-medium@1x.webp";
import orationDarkMedium2x from "./img/oration-dark-medium@2x.webp";
import orationDarkNarrow1x from "./img/oration-dark-narrow@1x.webp";
import orationDarkNarrow2x from "./img/oration-dark-narrow@2x.webp";
import orationDarkWide1x from "./img/oration-dark-wide@1x.webp";
import orationDarkWide2x from "./img/oration-dark-wide@2x.webp";
import orationLightMedium1x from "./img/oration-light-medium@1x.webp";
import orationLightMedium2x from "./img/oration-light-medium@2x.webp";
import orationLightNarrow1x from "./img/oration-light-narrow@1x.webp";
import orationLightNarrow2x from "./img/oration-light-narrow@2x.webp";
import orationLightWide1x from "./img/oration-light-wide@1x.webp";
import orationLightWide2x from "./img/oration-light-wide@2x.webp";
import tabletsLightMedium1x from "./img/tablets-light-medium@1x.webp";
import tabletsLightMedium2x from "./img/tablets-light-medium@2x.webp";
import tabletsLightNarrow1x from "./img/tablets-light-narrow@1x.webp";
import tabletsLightNarrow2x from "./img/tablets-light-narrow@2x.webp";
import tabletsLightWide1x from "./img/tablets-light-wide@1x.webp";
import tabletsLightWide2x from "./img/tablets-light-wide@2x.webp";
import translatorDarkMedium1x from "./img/translator-dark-medium@1x.webp";
import translatorDarkMedium2x from "./img/translator-dark-medium@2x.webp";
import translatorDarkNarrow1x from "./img/translator-dark-narrow@1x.webp";
import translatorDarkNarrow2x from "./img/translator-dark-narrow@2x.webp";
import translatorDarkWide1x from "./img/translator-dark-wide@1x.webp";
import translatorDarkWide2x from "./img/translator-dark-wide@2x.webp";
import translatorLightMedium1x from "./img/translator-light-medium@1x.webp";
import translatorLightMedium2x from "./img/translator-light-medium@2x.webp";
import translatorLightNarrow1x from "./img/translator-light-narrow@1x.webp";
import translatorLightNarrow2x from "./img/translator-light-narrow@2x.webp";
import translatorLightWide1x from "./img/translator-light-wide@1x.webp";
import translatorLightWide2x from "./img/translator-light-wide@2x.webp";

/** Each tile's images, by scheme, width (`TILE_IMAGE_WIDTHS`) and density. */
export const TILE_IMAGES = {
  oration: {
    light: {
      narrow: { x1: orationLightNarrow1x, x2: orationLightNarrow2x },
      medium: { x1: orationLightMedium1x, x2: orationLightMedium2x },
      wide: { x1: orationLightWide1x, x2: orationLightWide2x },
    },
    dark: {
      narrow: { x1: orationDarkNarrow1x, x2: orationDarkNarrow2x },
      medium: { x1: orationDarkMedium1x, x2: orationDarkMedium2x },
      wide: { x1: orationDarkWide1x, x2: orationDarkWide2x },
    },
  },
  keys: {
    light: {
      narrow: { x1: keysLightNarrow1x, x2: keysLightNarrow2x },
      medium: { x1: keysLightMedium1x, x2: keysLightMedium2x },
      wide: { x1: keysLightWide1x, x2: keysLightWide2x },
    },
    dark: {
      narrow: { x1: keysDarkNarrow1x, x2: keysDarkNarrow2x },
      medium: { x1: keysDarkMedium1x, x2: keysDarkMedium2x },
      wide: { x1: keysDarkWide1x, x2: keysDarkWide2x },
    },
  },
  learn: {
    light: {
      narrow: { x1: learnLightNarrow1x, x2: learnLightNarrow2x },
      medium: { x1: learnLightMedium1x, x2: learnLightMedium2x },
      wide: { x1: learnLightWide1x, x2: learnLightWide2x },
    },
    dark: {
      narrow: { x1: learnDarkNarrow1x, x2: learnDarkNarrow2x },
      medium: { x1: learnDarkMedium1x, x2: learnDarkMedium2x },
      wide: { x1: learnDarkWide1x, x2: learnDarkWide2x },
    },
  },
  dictionary: {
    light: {
      narrow: { x1: dictionaryLightNarrow1x, x2: dictionaryLightNarrow2x },
      medium: { x1: dictionaryLightMedium1x, x2: dictionaryLightMedium2x },
      wide: { x1: dictionaryLightWide1x, x2: dictionaryLightWide2x },
    },
    dark: {
      narrow: { x1: dictionaryDarkNarrow1x, x2: dictionaryDarkNarrow2x },
      medium: { x1: dictionaryDarkMedium1x, x2: dictionaryDarkMedium2x },
      wide: { x1: dictionaryDarkWide1x, x2: dictionaryDarkWide2x },
    },
  },
  translator: {
    light: {
      narrow: { x1: translatorLightNarrow1x, x2: translatorLightNarrow2x },
      medium: { x1: translatorLightMedium1x, x2: translatorLightMedium2x },
      wide: { x1: translatorLightWide1x, x2: translatorLightWide2x },
    },
    dark: {
      narrow: { x1: translatorDarkNarrow1x, x2: translatorDarkNarrow2x },
      medium: { x1: translatorDarkMedium1x, x2: translatorDarkMedium2x },
      wide: { x1: translatorDarkWide1x, x2: translatorDarkWide2x },
    },
  },
  tablets: {
    light: {
      narrow: { x1: tabletsLightNarrow1x, x2: tabletsLightNarrow2x },
      medium: { x1: tabletsLightMedium1x, x2: tabletsLightMedium2x },
      wide: { x1: tabletsLightWide1x, x2: tabletsLightWide2x },
    },
  },
} satisfies Record<string, TileImages>;

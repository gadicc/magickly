import { setupI18n } from "@lingui/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { Office } from "@/app/gd/officers/offices";
import {
  officeDescription,
  officerPath,
  officeTitle,
} from "@/app/gd/officers/stills";
import { messages as hebrew } from "@/locales/he/messages.js";
import { socialCardImage } from "@/seo/cards";
import { seoMetadata } from "@/seo/metadata";
import { LOCALIZED_SEO_ENABLED } from "./publications";

/** Literal extraction sources; a test keeps these aligned with existing English SEO copy. */
export const PUBLIC_METADATA_MESSAGES = {
  "/": {
    title: /*i18n*/ "Magick.ly: Open Source Magick Reference and Tools",
    description:
      /*i18n*/ "Free, open source reference and tools for Western esoteric study: Kabbalah, the Golden Dawn, Enochian magick, astrology, geomancy and flashcards.",
    absoluteTitle: true,
  },
  "/gd/rituals": {
    title: /*i18n*/ "Golden Dawn Rituals",
    description:
      /*i18n*/ "Golden Dawn grade rituals from Regardie, laid out for phones and tablets, plus the private temple rituals you can read when signed in.",
  },
  "/gd/officers": {
    title: /*i18n*/ "Golden Dawn Temple Officers in 3D",
    description:
      /*i18n*/ "Explore the eleven officers of the Golden Dawn Neophyte Hall in 3D. Compare their stations, duties, Egyptian godforms, robes, lamens and implements.",
  },
  "/books": {
    title: /*i18n*/ "Books",
    description:
      /*i18n*/ "Public-domain works of the Western esoteric tradition, read from their original scans and published in full with an editorial apparatus.",
  },
  "/vr/temples": {
    title: /*i18n*/ "Golden Dawn Temples in Virtual Reality",
    description:
      /*i18n*/ "Visit fourteen Golden Dawn temple layouts, from Neophyte to Portal, with a WebXR headset or explore the halls in 3D on screen.",
  },
  "/vr/enochian": {
    title: /*i18n*/ "Enochian Tablets and Scrying in VR",
    description:
      /*i18n*/ "Walk among the pyramids of five Enochian tablets and explore four scrying studies, from a crystal cavern to sunlit clouds, on screen or in a WebXR headset.",
  },
  "/vr": {
    title: /*i18n*/ "Golden Dawn Halls & Tablets in Virtual Reality",
    description:
      /*i18n*/ "Explore fourteen Golden Dawn temple halls and walk among the pyramids of the Enochian tablets with a WebXR headset or on screen in 3D.",
  },
  "/about": {
    title: /*i18n*/ "About",
    description:
      /*i18n*/ "About Magick.ly, an open source reference app for magickal study with MIT-licensed data and components. A reference, not an instruction app.",
  },
};

/** Reject unsupported editions before rendering metadata or looking up content. */
export function localizedPageMetadata(
  path: keyof typeof PUBLIC_METADATA_MESSAGES,
  locale: string,
): Metadata {
  if (locale !== "he") notFound();
  const i18n = setupI18n({ locale: "he", messages: { he: hebrew } });
  const source = PUBLIC_METADATA_MESSAGES[path];
  const page = {
    ...source,
    title: i18n._(source.title),
    description: i18n._(source.description),
  };
  return {
    ...seoMetadata(path === "/" ? "/he" : `/he${path}`, {
      ...page,
      image: socialCardImage(path, page.title),
    }),
    ...(!LOCALIZED_SEO_ENABLED
      ? { robots: { index: false, follow: true } }
      : {}),
    openGraph: {
      ...seoMetadata(path, {
        ...page,
        image: socialCardImage(path, page.title),
      }).openGraph,
      url: path === "/" ? "/he" : `/he${path}`,
      locale: "he",
      alternateLocale: ["en"],
    },
  };
}

export function localizedOfficerMetadata(o: Office): Metadata {
  const i18n = setupI18n({ locale: "he", messages: { he: hebrew } });
  const name = i18n._(o.name);
  const title = i18n._(officeTitle, { name });
  const path = officerPath(o.role);
  const metadata = seoMetadata("/he" + path, {
    title,
    description: i18n._(officeDescription, {
      name,
      godform: i18n._(o.godform),
    }),
    image: socialCardImage(path, title),
  });
  return {
    ...metadata,
    ...(!LOCALIZED_SEO_ENABLED
      ? { robots: { index: false, follow: true } }
      : {}),
    openGraph: { ...metadata.openGraph, locale: "he", alternateLocale: ["en"] },
  };
}

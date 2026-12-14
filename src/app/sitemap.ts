import type { MetadataRoute } from "next";
import { offices } from "@/app/gd/officers/offices";
import {
  groupPortrait,
  hallViews,
  officerPath,
  portrait,
} from "@/app/gd/officers/stills";
import { indexableLocalizedPaths, publicAlternates } from "@/i18n/publications";
import { GD_HALLS } from "@/render/contracts/gdHall";
import { allAngelSigilStyleFiles } from "@/seo/angelSigils";
import { componentPages } from "@/seo/components";
import { keyPages } from "@/seo/enochianKeys";
import { entityPages } from "@/seo/entities";
import { hallFiles, hallPath } from "@/seo/halls";
import { allKameaFiles } from "@/seo/kameas";
import { lenainPages } from "@/seo/lenain";
import { PUBLIC_PAGES } from "@/seo/pages";
import { allPlanetaryNameSigilFiles } from "@/seo/planetaryNames";
import { SITE_URL } from "@/seo/site";
import { allTabletFiles, stillSitemapImages } from "@/seo/tablets";

/**
 * Registry pages, then data rows, spelled exactly like their canonicals.
 * No change frequency or priority (search engines ignore both) and no build
 * time posing as a modification date.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  // Each angel's page with its sigil's files, the PNG first (plan 088, S4),
  // as the halls' below: the band's, then every other style's (plan 096,
  // decision 4). Next writes them unescaped, so the URLs carry no query.
  // Each kamea's page with its square's two files likewise, and each
  // planetary intelligence's and spirit's with its sigil's (plan 093, K4);
  // each tablet's with its four, the PNGs first (plan 100).
  const images = new Map<string, string[]>();
  for (const { file } of [
    ...allKameaFiles(),
    ...allTabletFiles(),
    ...allAngelSigilStyleFiles(),
    ...allPlanetaryNameSigilFiles(),
  ]) {
    const page = file.path.slice(0, file.path.lastIndexOf("/"));
    images.set(page, [...(images.get(page) ?? []), SITE_URL + file.path]);
  }
  // Each tablet's 3D still after its four, and Fire's under the pyramids
  // page as well (plan 104).
  for (const { page, path } of stillSitemapImages())
    images.set(page, [...(images.get(page) ?? []), SITE_URL + path]);
  images.set("/gd/officers", [SITE_URL + groupPortrait]);
  for (const o of offices)
    images.set(officerPath(o.role), [SITE_URL + portrait(o.role)]);
  return [
    ...[
      ...Object.keys(PUBLIC_PAGES),
      ...entityPages().map((page) => page.path),
      ...lenainPages().map((page) => page.path),
      ...keyPages().map((page) => page.path),
      ...componentPages().map((page) => page.path),
      ...offices.map((o) => officerPath(o.role)),
      ...indexableLocalizedPaths(),
    ].map((path) => ({
      url: path === "/" ? SITE_URL : SITE_URL + path,
      ...(images.has(path) && { images: images.get(path) }),
      ...(publicAlternates(path)
        ? {
            alternates: {
              languages: Object.fromEntries(
                Object.entries(publicAlternates(path)!).map(([locale, url]) => [
                  locale,
                  SITE_URL + (url === "/" ? "" : url),
                ]),
              ),
            },
          }
        : {}),
    })),
    // Each temple hall with its two indexable images, the PNG first (plan
    // 062). Next writes them unescaped, so the URLs carry no query.
    ...GD_HALLS.map((hall) => {
      const { png, svg } = hallFiles(hall);
      return {
        url: SITE_URL + hallPath(hall),
        images: [png, svg, ...(hall.slug === "neophyte" ? hallViews : [])].map(
          (file) => SITE_URL + file.path,
        ),
      };
    }),
  ];
}

import { expect, it } from "vitest";
import { offices } from "@/app/gd/officers/offices";
import { groupPortrait, hallViews, portrait } from "@/app/gd/officers/stills";
import sitemap from "@/app/sitemap";
import { publicEdition } from "@/i18n/publications";
import { localizedOfficerMetadata } from "@/i18n/publicMetadata";
import { socialCards } from "./cardList";
import {
  officeFor,
  officerMetadata,
  officerPage,
  officerParams,
} from "./officers";
import { SITE_URL } from "./site";

it("pairs every canonical officer page with its own card, portrait and Hebrew edition", () => {
  const paths = officerParams().map((p) => p.slug);
  expect(new Set(paths).size).toBe(11);
  expect(paths).toContain("past-hierophant");
  expect(officeFor("pastHierophant")).toBeUndefined();
  const cards = socialCards();
  const map = new Map(sitemap().map((row) => [row.url, row.images]));
  expect(map.get(SITE_URL + "/gd/officers")).toEqual([
    SITE_URL + groupPortrait,
  ]);
  expect(map.get(SITE_URL + "/gd/halls/neophyte")).toEqual(
    expect.arrayContaining(hallViews.map((v) => SITE_URL + v.path)),
  );
  for (const [i, slug] of paths.entries()) {
    const o = offices[i];
    expect(officeFor(slug)).toBe(o);
    const { path, description } = officerPage(o);
    expect(path).toBe("/gd/officers/" + slug);
    expect(description).toContain(o.godform);
    expect(description).not.toContain("{");
    const md = officerMetadata(o);
    expect(md.alternates?.canonical).toBe(path);
    expect(md.openGraph.images[0].url).toBe("/og" + path + ".png");
    expect(md.openGraph.images[1]).toMatchObject({
      url: portrait(o.role),
      alt: expect.stringContaining(o.name),
    });
    expect(
      cards.find((c) => "/" + c.segments.join("/") === path + ".png")?.art,
    ).toMatchObject({ kind: "file", file: "public" + portrait(o.role) });
    expect(map.get(SITE_URL + path)).toEqual([SITE_URL + portrait(o.role)]);
    expect(publicEdition(path, "he")).toBe("/he" + path);
    const he = localizedOfficerMetadata(o);
    expect(he.robots).toMatchObject({ index: false });
    expect(he.alternates?.canonical).toBe("/he" + path);
    expect(he.description).toMatch(/[א-ת]/);
    expect(map.has(SITE_URL + "/he" + path)).toBe(false);
  }
});

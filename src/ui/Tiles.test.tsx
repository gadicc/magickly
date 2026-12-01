// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import GradeTree from "magick-components/gd/GradeTree";
import type { StaticImageData } from "next/image";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gradeHref } from "@/app/kabbalah/treeLinks";
import Tiles from "./Tiles";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Tiles", () => {
  it("keeps a preview's own links out of the tile link", () => {
    // /gd's Grades tile previews the grade tree, whose sephirot link to
    // their grades. React reports nested links with console.error.
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(
      <Tiles
        tiles={[
          {
            Component: () => (
              <GradeTree height="120%" sephirahHref={gradeHref} />
            ),
            title: "Grades",
            to: "/gd/grades",
          },
          { img: "/pics/about.png", title: "About", to: "/about" },
        ]}
      />,
    );

    expect(error).not.toHaveBeenCalled();
    expect(container.querySelectorAll("a a")).toHaveLength(0);

    const previewLinks = container.querySelectorAll("svg a[*|href]");
    expect(previewLinks).toHaveLength(10);
    for (const link of previewLinks) {
      expect(link.closest("[inert]")).not.toBeNull();
    }

    const tile = screen.getByRole("link", { name: "Grades" });
    expect(tile.getAttribute("href")).toBe("/gd/grades");
    // The link covers the preview, so the whole tile stays clickable.
    expect(getComputedStyle(tile).position).toBe("absolute");
    expect(tile.closest("[inert]")).toBeNull();
    expect(tile.nextElementSibling?.hasAttribute("inert")).toBe(true);
    // The row fits as many tiles as the width allows, whatever that width is.
    const row = tile.parentElement?.parentElement;
    const style = row && getComputedStyle(row);
    expect(style?.display).toBe("grid");
    expect(style?.gridTemplateColumns).toContain("auto-fill");
    const about = screen.getByRole("link", { name: "About" });
    expect(about.nextElementSibling?.querySelector("img")).not.toBeNull();
  });

  it("leaves an informative preview readable, after its title", () => {
    render(
      <Tiles
        tiles={[
          {
            Component: () => <div>Waxing Crescent</div>,
            title: "Moon ☾",
            to: "/astrology/moon",
            informative: true,
          },
        ]}
      />,
    );

    const tile = screen.getByRole("link", { name: "Moon ☾" });
    const preview = tile.nextElementSibling;
    expect(preview?.textContent).toBe("Waxing Crescent");
    expect(preview?.hasAttribute("inert")).toBe(false);
  });

  it("shows pre-rendered images as a decorative background", () => {
    const image = (src: string) =>
      ({ src, width: 1, height: 1 }) as StaticImageData;
    const one = { x1: image("/a.webp"), x2: image("/a2.webp") };
    render(
      <Tiles
        tiles={[
          {
            images: { light: { narrow: one, medium: one, wide: one } },
            title: "Tablets",
            to: "/enochian/tablets",
          },
        ]}
      />,
    );

    const tile = screen.getByRole("link", { name: "Tablets" });
    const preview = tile.nextElementSibling;
    // Nothing to read or fetch twice: no element, the image is the background.
    expect(preview?.hasAttribute("inert")).toBe(true);
    expect(preview?.childElementCount).toBe(0);
    expect(getComputedStyle(preview as Element).backgroundSize).toBe("cover");
  });
});

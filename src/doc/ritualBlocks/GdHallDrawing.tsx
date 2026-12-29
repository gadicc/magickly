"use client";

import {
  GdHall,
  gdHallFontFaceCss,
  type HallNode,
} from "magick-components/gd/hall";
import { gdHallArt } from "@/app/gd/halls/art";
import { GD_HALL_FONT_BASE } from "@/app/gd/halls/fontBase";
import { usePrivateDisplay } from "@/doc/privateDisplay";

const fontFaces = gdHallFontFaceCss(GD_HALL_FONT_BASE);

/**
 * The hall drawn with the app's art: `GdHallFrame`'s lazily loaded chunk.
 * The labels' `@font-face` rules go in one hoisted `<style>` per page
 * (React dedupes it by `href`), not into each SVG.
 */
export default function GdHallDrawing({ hall }: { hall: HallNode }) {
  const { denied } = usePrivateDisplay();
  if (denied) return null;
  return (
    <>
      <style href="gd-hall-fonts" precedence="default">
        {fontFaces}
      </style>
      <GdHall hall={hall} art={gdHallArt} />
    </>
  );
}

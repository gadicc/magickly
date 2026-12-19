"use client";

import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import Tree, {
  type TreeColorScale,
  type TreePathAttribution,
} from "magick-components/kabbalah/TreeOfLife";
import Data from "magick-data";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import React from "react";
import { pathHref, sephirahHref } from "@/app/kabbalah/treeLinks";
import Ink from "@/drawings/Ink";
import ExportControls from "@/export/ExportControls";
import { TREE_FONT_BASE_URL } from "@/fonts/tree";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import Link from "@/ui/Link";
import SerpentNotes from "./SerpentNotes";
import styles from "./tree.module.css";
import {
  canShowSerpent,
  type TreeSettings,
  treeImageLink,
  treeSettings,
} from "./treeSettings";

type SetSetting = (key: string, value: string | boolean) => void;

// The prerendered fallback has no handler; nothing runs before hydration.
const ignoreSetting: SetSetting = () => {};

/**
 * The Tree, its controls and the Sephirah list for fixed settings. The page
 * also renders this with the defaults as its Suspense fallback, so the
 * prerendered HTML carries a complete Tree.
 */
export function TreeOfLifeView({
  settings: opts,
  onChange: set = ignoreSetting,
}: {
  settings: TreeSettings;
  onChange?: SetSetting;
}) {
  const { t } = useUiLanguage();
  const ref = React.useRef<SVGSVGElement>(null);
  const link = treeImageLink(opts);

  const fields = [
    "index",
    "angelicOrder.name.en",
    "angelicOrder.name.he",
    "angelicOrder.name.roman",
    "archangel.name.roman",
    "archangel.name.he",
    "bodyParts.*.name.en",
    "bodyPos",
    "chakra.name.en",
    "chakra.name.sa",
    "chakra.name.roman",
    "godName.name.en",
    "godName.name.he",
    "godName.name.roman",
    "gdGrade.id",
    "gdGrade.name",
    "name.en",
    "name.he",
    "name.roman",
    "planet.name.en.en",
    "planet.name.he.he",
    "planet.name.he.roman",
    "scents.*.name.en",
    "stones.*.name.en",
    "soul.name.en",
    "soul.name.he",
    "soul.name.roman",
  ];

  return (
    <>
      <Container maxWidth="sm">
        <Box sx={{ my: 4 }}>
          <div style={{ textAlign: "center" }}>
            Top text:{" "}
            <select
              name="topText"
              value={opts.topText}
              onChange={(e) => {
                e.preventDefault();
                set("topText", e.target.value);
              }}
            >
              {fields.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <br />
            Center text:{" "}
            <select
              name="field"
              value={opts.field}
              onChange={(e) => {
                e.preventDefault();
                set("field", e.target.value);
              }}
            >
              {fields.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <br />
            Bottom text:{" "}
            <select
              name="bottomText"
              value={opts.bottomText}
              onChange={(e) => {
                e.preventDefault();
                set("bottomText", e.target.value);
              }}
            >
              {fields.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <br />
            <br />
            <span>
              Color:{" "}
              <select
                name="colorScale"
                value={opts.colorScale}
                onChange={(e) => set("colorScale", e.target.value)}
              >
                <option value="king">King Scale (Projective)</option>
                <option value="queen">Queen Scale (Receptive)</option>
              </select>
            </span>
            <br />
            <span>
              Letter Attribution:{" "}
              <select
                name="letterAttr"
                value={opts.letterAttr}
                onChange={(e) => set("letterAttr", e.target.value)}
              >
                <option value="hebrew">Hebrew Tree</option>
                <option value="hermetic">Western Hermetic Tree</option>
              </select>
              &nbsp;
              <a
                target="_blank"
                rel="noreferrer"
                href="https://hermetic.com/jwmt/v1n3/32paths"
              >
                *
              </a>
            </span>
            <br />
            <label>
              Flip tree:{" "}
              <input
                type="checkbox"
                checked={opts.flip}
                onChange={(e) => set("flip", e.target.checked)}
              />
              &nbsp; (View from Behind / Body View)
            </label>
            <br />
            <label>
              Show Da&apos;at:{" "}
              <input
                type="checkbox"
                checked={opts.showDaat}
                disabled={opts.colorScale === "king"}
                onChange={(e) => set("showDaat", e.target.checked)}
              />
              {opts.colorScale === "king" && " (Queen scale only)"}
            </label>
            <div className={styles.layers}>
              <label>
                <input
                  type="checkbox"
                  name="serpent"
                  disabled={!canShowSerpent(opts)}
                  checked={opts.serpent}
                  onChange={(e) => set("serpent", e.target.checked)}
                />
                {t(/*i18n*/ "Serpent")}
              </label>
              <label>
                <input
                  type="checkbox"
                  name="sword"
                  checked={opts.sword}
                  onChange={(e) => set("sword", e.target.checked)}
                />
                {t(/*i18n*/ "Flaming Sword")}
              </label>
              <label>
                {t(/*i18n*/ "Serpent source")}
                <select
                  name="plate"
                  disabled={!opts.serpent}
                  value={opts.plate}
                  onChange={(e) => set("plate", e.target.value)}
                >
                  <option value="regardie">Regardie · 1937</option>
                  <option value="zigmund">Zigmund · 2024</option>
                </select>
              </label>
              {!canShowSerpent(opts) && (
                <small>
                  {t(
                    /*i18n*/ "To see the serpent, choose Western Hermetic Tree and hide Da’at.",
                  )}
                </small>
              )}
            </div>
          </div>

          <Ink drawing="tree">
            <Tree
              field={opts.field}
              topText={opts.topText}
              bottomText={opts.bottomText}
              // The query's text, unchecked, as the page has always passed
              // it; only the image link validates it.
              colorScale={opts.colorScale as TreeColorScale}
              letterAttr={opts.letterAttr as TreePathAttribution}
              serpent={opts.serpent ? opts.plate : undefined}
              sword={opts.sword}
              flip={opts.flip}
              showDaat={opts.showDaat}
              fontSize={opts.fontSize}
              sephirahHref={sephirahHref}
              pathHref={pathHref}
              fontBaseUrl={TREE_FONT_BASE_URL}
              ref={ref}
            />
          </Ink>

          <SerpentNotes />

          <ExportControls
            target={ref}
            filename="TreeOfLife-magickly-export"
            link={link}
            linkNote={t(/*i18n*/ "No image link for these settings.")}
          />
          <div style={{ textAlign: "center", fontSize: "90%" }}>
            Hebrew Font:{" "}
            <a href="https://magick.ly/fonts/NotoSansHebrew-Regular.ttf">
              NotoSansHebrew-Regular.ttf
            </a>
          </div>

          <br />

          <ol>
            {Object.values(Data.sephirah).map((sephirah) => (
              <li key={sephirah.id}>
                <Link href={"/kabbalah/sephirah/" + sephirah.id}>
                  {sephirah.name.roman}
                </Link>
              </li>
            ))}
          </ol>

          <div style={{ fontSize: "60%" }}>
            <Link href="/about#credits">Image credits</Link>
          </div>
        </Box>
      </Container>
    </>
  );
}

/** Reads the settings from the query and writes changes back to it. */
export default function TreeOfLife() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams?.toString() ?? "";

  function set(key: string, value: string | boolean) {
    const params = new URLSearchParams(query);
    params.set(key, String(value));
    router.replace(pathname + "?" + params.toString());
  }

  return (
    <TreeOfLifeView settings={treeSettings(searchParams)} onChange={set} />
  );
}

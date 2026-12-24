"use client";

import { ritualUpgradePreviewSourceStatusV2 } from "./ritualUpgradePreviewV2";

/** Initiate a complete raw UTF-8 download, without parsing, filtering or a BOM.
 * This proves initiation only. The delayed URL owner survives UI unmount.
 */
export function downloadRitualUpgradeSourceV2(
  source: string,
  kind: "original" | "candidate",
  parentVersion: number,
): void {
  if (
    ritualUpgradePreviewSourceStatusV2(source) !== "ready" ||
    !["original", "candidate"].includes(kind) ||
    !Number.isSafeInteger(parentVersion) ||
    parentVersion < 0 ||
    Object.is(parentVersion, -0)
  )
    throw new TypeError("Invalid local source download");
  const url = URL.createObjectURL(
    new Blob([source], { type: "application/json;charset=utf-8" }),
  );
  let link: HTMLAnchorElement | undefined;
  try {
    link = document.createElement("a");
    link.href = url;
    link.download =
      kind === "original"
        ? `ritual-v1-saved-${parentVersion}.json`
        : `ritual-v2-candidate-${parentVersion}.json`;
    document.body.append(link);
    link.click();
  } finally {
    try {
      link?.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  }
}

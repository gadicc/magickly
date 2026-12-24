import type { EditorState } from "@codemirror/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import {
  type RitualSourceIdentity,
  readRitualSourceIdentities,
} from "./ritualSourceIdentityContract";

/** Manual text only: retain direct DOM block/line boundaries without parsing
 * markup. Widget/fold text can appear and CM gaps can be blank lines. Nested PM
 * blocks collapse to one line; structure/formatting is not restored. */
export function physicalDomTextFragmentV2(element: HTMLElement): string | null {
  try {
    return Array.from(
      element.childNodes,
      (node) => node.textContent ?? "",
    ).join("\n");
  } catch {
    return null;
  }
}

/** Opaque manual-recovery strings; never semantic, rendering or Save authority. */
export interface RitualPhysicalSnapshotV2 {
  readonly text: string;
  readonly encoding: "pug-v2-source" | "pm-json" | "pm-text" | "plain";
  readonly identities: readonly RitualSourceIdentity[] | null;
  readonly lineEndings: "exact" | "normalized";
  readonly unsettled: null | Readonly<{
    reason: "composition" | "capture-error";
    domText: string | null;
    partial: boolean;
  }>;
  readonly omittedLeafNodes?: true;
}
/** Copy the explicit snapshot shape without retaining any editor/DOM objects.
 * Invalid hint metadata becomes unavailable; input strings are never truncated. */
export function ownRitualPhysicalSnapshotV2(
  value: RitualPhysicalSnapshotV2,
): RitualPhysicalSnapshotV2 {
  if (
    typeof value.text !== "string" ||
    !["pug-v2-source", "pm-json", "pm-text", "plain"].includes(
      value.encoding,
    ) ||
    !["exact", "normalized"].includes(value.lineEndings)
  )
    throw new TypeError("Invalid physical snapshot");
  const unsettled = value.unsettled;
  if (
    unsettled &&
    (!["composition", "capture-error"].includes(unsettled.reason) ||
      (unsettled.domText !== null && typeof unsettled.domText !== "string") ||
      typeof unsettled.partial !== "boolean")
  )
    throw new TypeError("Invalid physical fragment");
  return Object.freeze({
    text: value.text,
    encoding: value.encoding,
    identities:
      value.identities === null
        ? null
        : readRitualSourceIdentities(
            value.identities,
            value.text.replace(/\r\n?/g, "\n").length,
          ),
    lineEndings: value.lineEndings,
    unsettled: unsettled
      ? Object.freeze({
          reason: unsettled.reason,
          domText: unsettled.domText,
          partial: unsettled.partial,
        })
      : null,
    ...(value.omittedLeafNodes ? { omittedLeafNodes: true as const } : {}),
  });
}
/** Called after the final remember, using the immutable state CM retained across
 * synchronous blur/destroy. Retained raw CRLF is used only after successful proof. */
export function sourcePhysicalSnapshotV2(
  state: Pick<EditorState, "doc">,
  retained: {
    source: string;
    identities: readonly RitualSourceIdentity[];
  } | null,
  unsettled: RitualPhysicalSnapshotV2["unsettled"],
): RitualPhysicalSnapshotV2 {
  const normalized = state.doc.toString();
  const exact =
    retained && retained.source.replace(/\r\n?/g, "\n") === normalized;
  return ownRitualPhysicalSnapshotV2({
    text: exact ? retained.source : normalized,
    encoding: "pug-v2-source",
    identities: exact ? retained.identities : null,
    lineEndings: exact ? "exact" : "normalized",
    unsettled,
  });
}
/** Bypass the ritual codec: preserve the actual PM tree as JSON, even when that
 * tree has no valid semantic interpretation. Text fallback is explicitly partial. */
export function visualPhysicalSnapshotV2(
  doc: PMNode,
  unsettled: RitualPhysicalSnapshotV2["unsettled"],
): RitualPhysicalSnapshotV2 {
  try {
    return ownRitualPhysicalSnapshotV2({
      text: JSON.stringify(doc.toJSON()),
      encoding: "pm-json",
      identities: null,
      lineEndings: "exact",
      unsettled,
    });
  } catch {
    return ownRitualPhysicalSnapshotV2({
      text: doc.textBetween(0, doc.content.size, "\n", "\ufffc"),
      encoding: "pm-text",
      identities: null,
      lineEndings: "normalized",
      unsettled,
      omittedLeafNodes: true,
    });
  }
}

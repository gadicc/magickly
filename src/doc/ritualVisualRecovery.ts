import type { JSONContent } from "@tiptap/core";
import type { Node, Schema } from "@tiptap/pm/model";
import {
  type RitualVisualRecovery,
  readRitualVisualRecovery,
} from "./ritualVisualRecoveryContract";
import { parseVisualV2Json, stringifyVisualV2Json } from "./ritualVisualV2Json";
import { prepareRitualVisualV2Metadata } from "./ritualVisualV2Metadata";
import { ritualVisualV2Schema } from "./tiptapRitualV2";
/**
 * Decode to a private checked PM node, never semantic Save authority. No repair,
 * defaults, dropped attributes or vocabulary conversion may rewrite recovery.
 * Decode against both the pinned codec and the target editor schema; returned
 * node types belong to the target. Mount only with inert core DOM renderers;
 * restore itself must skip autosave.
 * Null means export-only: block writes until the user explicitly resolves it.
 */
export function readRitualVisualRecoveryNode(
  value: unknown,
  targetSchema: Schema,
): Node | null {
  const recovery = readRitualVisualRecovery(value);
  return recovery ? readOwnedNode(recovery, targetSchema) : null;
}
function readOwnedNode(
  recovery: RitualVisualRecovery,
  targetSchema: Schema,
): Node | null {
  try {
    const parsed = parseVisualV2Json(recovery.editorJson) as JSONContent;
    const source = stringifyVisualV2Json(parsed);
    const checked = ritualVisualV2Schema.nodeFromJSON(parsed);
    checked.check();
    if (
      checked.type !== ritualVisualV2Schema.topNodeType ||
      stringifyVisualV2Json(checked.toJSON()) !== source
    )
      return null;
    const node =
      targetSchema === ritualVisualV2Schema
        ? checked
        : targetSchema.nodeFromJSON(parsed);
    node.check();
    if (
      node.type !== targetSchema.topNodeType ||
      stringifyVisualV2Json(node.toJSON()) !== source
    )
      return null;
    const prepared = prepareRitualVisualV2Metadata(JSON.parse(source), () => {
      throw Error("Unsettled metadata");
    });
    if (!prepared || prepared.changed) return null;
    return node;
  } catch {
    return null;
  }
}
/** Capture only settled, restorable PM data. Null leaves the prior whole draft untouched. */
export function captureRitualVisualRecovery(
  node: Node,
): RitualVisualRecovery | null {
  try {
    const recovery = readRitualVisualRecovery({
      format: "magickli-ritual-visual-recovery",
      version: 1,
      editorJson: stringifyVisualV2Json(node.toJSON()),
    });
    return recovery && readOwnedNode(recovery, node.type.schema)
      ? recovery
      : null;
  } catch {
    return null;
  }
}

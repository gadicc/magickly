import type { Node } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import { captureRitualVisualRecovery } from "./ritualVisualRecovery";
import {
  RITUAL_VISUAL_RECOVERY_MAX_BYTES,
  type RitualVisualRecovery,
} from "./ritualVisualRecoveryContract";
import { stringifyVisualV2Json } from "./ritualVisualV2Json";
import {
  type RitualVisualV2Snapshot,
  readRitualVisualV2Snapshot,
} from "./ritualVisualV2Transactions";
import type { RitualSemanticDocumentV2 } from "./semanticV2";
import { ritualVisualV2Schema } from "./tiptapRitualV2";
/** Recovery readiness and semantic validity are separate axes. Never replace a
 * prior durable row on lag/capacity/unavailable. Raw node/JSON stays in memory for
 * export, but a ready capture is durable only AFTER its queued store commit.
 */
export interface RitualVisualV2Capture {
  readonly durability:
    | "ready"
    | "lag"
    | "capacity"
    | "unrestorable"
    | "unavailable";
  readonly validation: RitualVisualV2Snapshot["status"];
  readonly document: RitualSemanticDocumentV2 | null;
  readonly recovery: RitualVisualRecovery | null;
  readonly rawNode: Node;
  readonly rawJson: string | null;
}
/** Data only from an owned immutable Node. No controller, live view or semantic
 * validity is inspected. Raw text remains available when it exceeds row bounds
 * or cannot be restored; ready recovery still requires its queued store commit.
 */
export type RitualVisualV2RawCapture =
  | {
      readonly durability: "ready";
      readonly recovery: RitualVisualRecovery;
      readonly rawJson: string;
    }
  | {
      readonly durability: "capacity" | "unrestorable";
      readonly recovery: null;
      readonly rawJson: string;
    }
  | {
      readonly durability: "unavailable";
      readonly recovery: null;
      readonly rawJson: null;
    };
type RawJson =
  | { readonly kind: "available"; readonly value: string }
  | { readonly kind: "unavailable"; readonly value: null };
function serializeRawNode(node: Node): RawJson {
  try {
    return { kind: "available", value: stringifyVisualV2Json(node.toJSON()) };
  } catch {
    return { kind: "unavailable", value: null };
  }
}
function exceedsRecoveryBytes(value: string): boolean {
  return (
    value.length > RITUAL_VISUAL_RECOVERY_MAX_BYTES ||
    new TextEncoder().encode(value).byteLength >
      RITUAL_VISUAL_RECOVERY_MAX_BYTES
  );
}
/** Capture raw data independently of live authority, including after trusted
 * retirement. Never call a retired metadata controller or grant Save authority.
 */
export function captureRitualVisualV2Raw(
  rawNode: Node,
): RitualVisualV2RawCapture {
  const encoded = serializeRawNode(rawNode);
  if (encoded.kind === "unavailable")
    return Object.freeze({
      durability: "unavailable",
      recovery: null,
      rawJson: null,
    });
  const rawJson = encoded.value;
  try {
    if (exceedsRecoveryBytes(rawJson))
      return Object.freeze({ durability: "capacity", recovery: null, rawJson });
    const recovery = captureRitualVisualRecovery(rawNode);
    // Defensive only: owned immutable Nodes use the same serializer throughout.
    if (!recovery || recovery.editorJson !== rawJson)
      return Object.freeze({
        durability: "unrestorable",
        recovery: null,
        rawJson,
      });
    return Object.freeze({ durability: "ready", recovery, rawJson });
  } catch {
    // Defensive for future validator changes: retain already serialized bytes.
    return Object.freeze({
      durability: "unrestorable",
      recovery: null,
      rawJson,
    });
  }
}
/** Inspect independently of durability. Inspection/serialization failures return
 * unavailable with whatever exact raw JSON remains, superseding stale captures.
 * This does not grant semantic Save authority or write a draft.
 */
export function inspectRitualVisualV2Capture(
  state: EditorState,
): RitualVisualV2Capture {
  const rawNode = state.doc;
  let snapshot: RitualVisualV2Snapshot;
  try {
    snapshot = readRitualVisualV2Snapshot(state);
  } catch {
    snapshot = { status: "unavailable" };
  }
  const encoded = serializeRawNode(rawNode);
  if (encoded.kind === "unavailable") {
    return {
      durability: "unavailable",
      validation: snapshot.status,
      document: snapshot.status === "valid" ? snapshot.document : null,
      recovery: null,
      rawNode,
      rawJson: null,
    };
  }
  const rawJson = encoded.value;
  const common = {
    validation: snapshot.status,
    document: snapshot.status === "valid" ? snapshot.document : null,
    rawNode,
    rawJson,
  };
  if (exceedsRecoveryBytes(rawJson))
    return {
      ...common,
      durability: "capacity",
      recovery: null,
    };
  if (snapshot.status === "unavailable")
    return { ...common, durability: "unavailable", recovery: null };
  let recovery: RitualVisualRecovery | null;
  try {
    recovery = captureRitualVisualRecovery(rawNode);
  } catch {
    return { ...common, durability: "unavailable", recovery: null };
  }
  if (!recovery) {
    // Unknown schema fields cannot settle through metadata repair: distinguish
    // them from a supported tree whose IDs are still being prepared.
    let sameSchema = false;
    try {
      const pinned = ritualVisualV2Schema.nodeFromJSON(rawNode.toJSON());
      pinned.check();
      sameSchema = stringifyVisualV2Json(pinned.toJSON()) === rawJson;
    } catch {}
    return {
      ...common,
      durability:
        sameSchema &&
        (snapshot.status === "busy" || snapshot.status === "needs-repair")
          ? "lag"
          : "unrestorable",
      recovery: null,
    };
  }
  return {
    ...common,
    durability: "ready",
    document: snapshot.status === "valid" ? snapshot.document : null,
    recovery,
  };
}

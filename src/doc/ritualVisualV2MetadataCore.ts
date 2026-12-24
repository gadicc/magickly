import { createRitualNodeId, isRitualNodeId } from "./ritualNodeIds";
import { parseVisualV2Json } from "./ritualVisualV2Json";
import { RITUAL_V2_LIMITS } from "./semanticV2";

/** A primitive ID field in owned JSON. Assignments may mutate only this copy. */
export interface VisualV2IdentitySlot {
  readonly owner: Record<string, unknown>;
  readonly key: string;
}

export function isVisualV2Record(
  value: unknown,
): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Own bounded duplicate-key-free JSON before traversing either semantic or editor syntax. */
export function ownVisualV2Json(source: unknown): unknown {
  try {
    return parseVisualV2Json(source);
  } catch {
    return null;
  }
}

/**
 * Collect semantic/MF2 IDs from OWNED, JSON-bounded nodes. Hall names and legacy
 * raw data are opaque. Adds missing MF2 ID placeholders; this is not validation.
 * Caller must validate the whole resulting document after assigning identities.
 */
export function collectVisualV2NodeIds(
  nodes: unknown[],
): VisualV2IdentitySlot[] {
  const slots: VisualV2IdentitySlot[] = [];
  const pattern = (value: unknown) => {
    if (!Array.isArray(value)) return;
    for (const part of value) {
      if (
        !isVisualV2Record(part) ||
        part.type !== "markup" ||
        part.kind === "close"
      )
        continue;
      if (part.options === undefined) part.options = {};
      if (!isVisualV2Record(part.options)) continue;
      if (part.options["u:id"] === undefined || part.options["u:id"] === null)
        part.options["u:id"] = { type: "literal", value: null };
      const identity = part.options["u:id"];
      if (
        isVisualV2Record(identity) &&
        identity.type === "literal" &&
        Object.hasOwn(identity, "value")
      )
        slots.push({ owner: identity, key: "value" });
    }
  };
  let count = 0;
  const visit = (items: unknown[], hall: boolean, depth: number) => {
    for (const node of items) {
      if (
        ++count > RITUAL_V2_LIMITS.semanticNodes ||
        depth > RITUAL_V2_LIMITS.semanticDepth
      )
        throw Error("Visual semantic envelope exceeded");
      if (!isVisualV2Record(node)) continue;
      if (node.kind === "element" || node.kind === "legacy")
        slots.push({ owner: node, key: "id" });
      if (node.kind !== "element") continue;
      const inHall = hall || node.tag === "gdHall";
      if (
        !inHall &&
        node.tag === "message" &&
        isVisualV2Record(node.attrs) &&
        isVisualV2Record(node.attrs.message)
      ) {
        const model = node.attrs.message.model;
        if (isVisualV2Record(model)) {
          if (model.type === "message") pattern(model.pattern);
          else if (model.type === "select" && Array.isArray(model.variants))
            for (const variant of model.variants)
              if (isVisualV2Record(variant)) pattern(variant.value);
        }
      }
      if (Array.isArray(node.children)) visit(node.children, inHall, depth + 1);
    }
  };
  visit(nodes, false, 0);
  return slots;
}

/**
 * Assign only missing/null or duplicate slots, preserving first originals and
 * reserving ALL original IDs against generated collisions. Corrupt IDs fail.
 * Failure may leave this private copy partial; callers must discard it entirely.
 */
export function assignVisualV2Ids(
  slots: readonly VisualV2IdentitySlot[],
  fresh: () => string = createRitualNodeId,
  reservations: readonly VisualV2IdentitySlot[] = [],
): boolean {
  const reserved = new Set<string>(),
    seen = new Set<string>();
  for (const { owner, key } of [...slots, ...reservations])
    if (isRitualNodeId(owner[key])) reserved.add(owner[key]);
  for (const { owner, key } of slots) {
    const original = owner[key];
    if (isRitualNodeId(original) && !seen.has(original)) {
      seen.add(original);
      continue;
    }
    if (
      original !== undefined &&
      original !== null &&
      !isRitualNodeId(original)
    )
      return false;
    let replacement: string | undefined;
    for (let attempt = 0; attempt < 128; attempt++) {
      const id = fresh();
      if (isRitualNodeId(id) && !reserved.has(id)) {
        replacement = id;
        break;
      }
    }
    if (!replacement) return false;
    owner[key] = replacement;
    reserved.add(replacement);
    seen.add(replacement);
  }
  return true;
}

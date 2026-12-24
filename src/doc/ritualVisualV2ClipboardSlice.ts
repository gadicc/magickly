import { Fragment, type Schema, Slice } from "@tiptap/pm/model";
import { clearRitualVisualV2Metadata } from "./ritualVisualV2Metadata";

/** Null only copied semantic/mark/break IDs in a parsed owned Slice, retaining its openness. */
export function clearRitualVisualV2Slice(
  slice: Slice,
  schema: Schema,
): Slice | null {
  try {
    const cleared = clearRitualVisualV2Metadata({
      type: "doc",
      content: slice.content.toJSON() ?? [],
    });
    if (!cleared) return null;
    return new Slice(
      Fragment.fromJSON(schema, cleared.content.content ?? []),
      slice.openStart,
      slice.openEnd,
    );
  } catch {
    return null;
  }
}

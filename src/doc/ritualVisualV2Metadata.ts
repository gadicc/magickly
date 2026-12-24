import type { JSONContent } from "@tiptap/core";
import { createRitualNodeId, isRitualNodeId } from "./ritualNodeIds";
import { stringifyVisualV2Json } from "./ritualVisualV2Json";
import {
  assignVisualV2Ids,
  collectVisualV2NodeIds,
  isVisualV2Record,
  ownVisualV2Json,
  type VisualV2IdentitySlot,
} from "./ritualVisualV2MetadataCore";
import { RITUAL_V2_LIMITS } from "./semanticV2";

/** Owned editor syntax; caller must validate its COMPLETE semantic projection before adoption. */
export interface RitualVisualV2Metadata {
  readonly content: JSONContent;
  readonly changed: boolean;
}
interface MarkGroup {
  slot: VisualV2IdentitySlot;
  index: number;
  ancestors: readonly VisualV2IdentitySlot[];
}
const semanticTypes = new Set([
  "ritualBlockV2",
  "ritualTaskV2",
  "ritualSpanV2",
  "ritualInlineV2",
  "ritualAtomV2",
]);

/**
 * Normalize real Tiptap metadata without replacing its text or structure. One
 * continuous bold/italic extent under the same outer mark context aliases one
 * semantic ID across its text/atom pieces; gaps/blocks/context changes split it.
 * Semantic nodes, all MF2 variants
 * and source-only payloads share the SAME identity collector and allocator.
 * This does not validate roles, placement or arbitrary editor syntax. Never
 * apply/persist it without strict whole-candidate semantic2 validation afterward.
 */
export function prepareRitualVisualV2Metadata(
  input: JSONContent,
  fresh: () => string = createRitualNodeId,
): RitualVisualV2Metadata | null {
  return ownMetadata(input, fresh, "repair");
}

/** Null only parsed INSERTED-slice identities using the same walker as repair. */
export function clearRitualVisualV2Metadata(
  input: JSONContent,
): RitualVisualV2Metadata | null {
  return ownMetadata(
    input,
    () => {
      throw Error("Clearing cannot allocate");
    },
    "clear",
  );
}

function ownMetadata(
  input: JSONContent,
  fresh: () => string,
  mode: "repair" | "clear",
): RitualVisualV2Metadata | null {
  try {
    const before = stringifyVisualV2Json(input),
      content = ownVisualV2Json(before);
    if (!isVisualV2Record(content) || content.type !== "doc") return null;
    const slots: VisualV2IdentitySlot[] = [],
      aliases: {
        primary: VisualV2IdentitySlot;
        alias: VisualV2IdentitySlot;
      }[] = [],
      finish: (() => void)[] = [];
    const children = (items: unknown[], depth: number) => {
      if (depth > RITUAL_V2_LIMITS.jsonDepth)
        throw Error("Visual editor nesting exceeded");
      let previous = new Map<string, MarkGroup>();
      let previousParagraph = false;
      for (let index = 0; index < items.length; index++) {
        const node = items[index];
        if (!isVisualV2Record(node)) throw Error("Invalid editor node");
        const groups = new Map<string, MarkGroup>();
        const outer: VisualV2IdentitySlot[] = [];
        if (node.marks !== undefined) {
          if (!Array.isArray(node.marks)) throw Error("Invalid editor marks");
          let previousRank = -1;
          for (const mark of node.marks) {
            if (!isVisualV2Record(mark)) throw Error("Invalid editor mark");
            const rank = [
              "ritualSegmentV2",
              "ritualBoldV2",
              "ritualItalicV2",
            ].indexOf(String(mark.type));
            if (rank < 0 || rank <= previousRank)
              throw Error("Invalid editor mark order");
            previousRank = rank;
          }
          // fromInline nests the last mark outermost. Identity traversal must
          // therefore visit mark wrappers in reverse order, before the base.
          for (
            let markIndex = node.marks.length - 1;
            markIndex >= 0;
            markIndex--
          ) {
            const mark = node.marks[markIndex];
            if (!isVisualV2Record(mark)) throw Error("Invalid editor mark");
            if (mark.type === "ritualSegmentV2") continue;
            if (mark.type !== "ritualBoldV2" && mark.type !== "ritualItalicV2")
              throw Error("Unsupported editor mark");
            if (groups.has(mark.type)) throw Error("Repeated editor mark");
            if (
              node.type !== "text" &&
              node.type !== "ritualInlineV2" &&
              node.type !== "ritualSpanV2"
            )
              throw Error("Block marks are unsupported");
            if (mark.attrs === undefined || mark.attrs === null)
              mark.attrs = {};
            if (
              !isVisualV2Record(mark.attrs) ||
              Object.keys(mark.attrs).some((key) => key !== "id")
            )
              throw Error("Invalid mark attributes");
            const original = mark.attrs.id === undefined ? null : mark.attrs.id,
              slot = { owner: mark.attrs, key: "id" },
              prior = previous.get(mark.type);
            if (original !== null && !isRitualNodeId(original))
              throw Error("Corrupt mark identity");
            if (
              prior &&
              prior.index === index - 1 &&
              prior.ancestors.length === outer.length &&
              prior.ancestors.every((slot, index) => slot === outer[index])
            ) {
              if (
                prior.slot.owner[prior.slot.key] === null &&
                original !== null
              )
                prior.slot.owner[prior.slot.key] = original;
              aliases.push({ primary: prior.slot, alias: slot });
              groups.set(mark.type, { ...prior, index });
              outer.push(prior.slot);
            } else {
              // An extent may begin with new text. Prefer its first existing
              // original wherever it occurs, while retaining traversal order.
              const representative = { owner: { id: original }, key: "id" };
              slots.push(representative);
              aliases.push({ primary: representative, alias: slot });
              groups.set(mark.type, {
                slot: representative,
                index,
                ancestors: [...outer],
              });
              outer.push(representative);
            }
          }
        }
        previous = groups;
        if (node.type === "paragraph") {
          if (node.attrs == null && previousParagraph) node.attrs = {};
          const attrs = node.attrs ?? {};
          if (!isVisualV2Record(attrs))
            throw Error("Invalid paragraph attributes");
          const boundary = attrs.ritualBreakId;
          // An active boundary becomes a real semantic br. Retain inactive
          // identities across joins/moves/Undo, without creating one on mount.
          if (
            previousParagraph ||
            (boundary !== undefined && boundary !== null)
          )
            slots.push({ owner: attrs, key: "ritualBreakId" });
          previousParagraph = true;
        } else previousParagraph = false;
        if (semanticTypes.has(String(node.type))) {
          if (node.attrs === undefined) node.attrs = {};
          if (!isVisualV2Record(node.attrs))
            throw Error("Invalid editor attributes");
          const attrs = node.attrs;
          const prose =
            node.type === "ritualBlockV2" ||
            node.type === "ritualTaskV2" ||
            node.type === "ritualSpanV2";
          // Match the projector's read set. Unused payloads cannot reserve IDs
          // or retain invisible text in the actual editor state.
          if (prose) {
            delete attrs.children;
            delete attrs.raw;
          } else if (
            attrs.tag === "legacy" ||
            attrs.tag === "sourceOnly" ||
            attrs.tag === "sourceAnnotation" ||
            attrs.tag === "emptyText"
          ) {
            if (Object.hasOwn(attrs, "children")) attrs.children = null;
            if (
              (attrs.tag === "legacy" || attrs.tag === "sourceOnly") &&
              Object.hasOwn(attrs, "attrs")
            )
              attrs.attrs = {};
          } else if (Object.hasOwn(attrs, "raw")) {
            if (node.type === "ritualInlineV2") delete attrs.raw;
            else attrs.raw = null;
          }
          if (attrs.tag === "title" && isVisualV2Record(attrs.attrs))
            delete attrs.attrs.text;
          if (attrs.tag === "sourceAnnotation" || attrs.tag === "emptyText") {
            // Its atom ID is editor bookkeeping; semantic annotations have none.
          } else if (attrs.tag === "sourceOnly") {
            const inner = ownVisualV2Json(attrs.raw);
            if (
              !isVisualV2Record(inner) ||
              (inner.kind !== "element" && inner.kind !== "legacy")
            )
              throw Error("Invalid source-only payload");
            const innerSlots = collectVisualV2NodeIds([inner]);
            if (innerSlots[0]?.owner !== inner || innerSlots[0].key !== "id")
              throw Error("Missing source-only root");
            slots.push({ owner: attrs, key: "id" }, ...innerSlots.slice(1));
            finish.push(() => {
              inner.id = attrs.id;
              attrs.raw = stringifyVisualV2Json(inner);
            });
          } else {
            const semantic = {
              kind: attrs.tag === "legacy" ? "legacy" : "element",
              id: attrs.id,
              tag: attrs.tag,
              attrs: attrs.attrs ?? {},
              ...(!prose && Array.isArray(attrs.children)
                ? { children: attrs.children }
                : {}),
            };
            const innerSlots = collectVisualV2NodeIds([semantic]);
            slots.push({ owner: attrs, key: "id" }, ...innerSlots.slice(1));
          }
        }
        if (node.content !== undefined) {
          if (!Array.isArray(node.content))
            throw Error("Invalid editor content");
          children(node.content, depth + 1);
        }
      }
    };
    if (content.content !== undefined && !Array.isArray(content.content))
      return null;
    children(content.content ?? [], 0);
    if (mode === "clear") {
      for (const { owner, key } of slots) {
        if (
          owner[key] !== null &&
          owner[key] !== undefined &&
          !isRitualNodeId(owner[key])
        )
          return null;
        owner[key] = null;
      }
    } else if (
      !assignVisualV2Ids(
        slots,
        fresh,
        aliases.map(({ alias }) => alias),
      )
    )
      return null;
    for (const { primary, alias } of aliases)
      alias.owner[alias.key] = primary.owner[primary.key];
    for (const commit of finish) commit();
    const after = stringifyVisualV2Json(content);
    if (
      after.length > RITUAL_V2_LIMITS.sourceBytes ||
      new TextEncoder().encode(after).byteLength > RITUAL_V2_LIMITS.sourceBytes
    )
      return null;
    return Object.freeze({
      content: content as JSONContent,
      changed: before !== after,
    });
  } catch {
    return null;
  }
}

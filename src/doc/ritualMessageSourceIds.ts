import { parseCST } from "messageformat/cst";
import { RITUAL_MESSAGE_LIMITS } from "./ritualMessage";
import { isRitualNodeId } from "./ritualNodeIds";

/** Actual MF2 markup option spans, including a value-only fallback for wrapped option syntax. */
export interface RitualMessageSourceId {
  from: number;
  to: number;
  valueFrom: number;
  valueTo: number;
  id: string;
}

/** CST ownership keeps literal u:id text, expressions and unknown markup out of identity folding. */
export function ritualMessageSourceIds(
  source: string,
): readonly RitualMessageSourceId[] | null {
  if (
    source.length > RITUAL_MESSAGE_LIMITS.sourceBytes ||
    new TextEncoder().encode(source).byteLength >
      RITUAL_MESSAGE_LIMITS.sourceBytes
  )
    return null;
  const cst = parseCST(source);
  if (cst.errors.length) return null;
  const patterns =
    cst.type === "select"
      ? cst.variants.map((variant) => variant.value)
      : [cst.pattern];
  const spans: RitualMessageSourceId[] = [];
  for (const pattern of patterns)
    for (const part of pattern.body) {
      if (
        part.type !== "expression" ||
        !part.markup ||
        part.markup.open.value !== "#" ||
        !["person", "variable"].includes(
          part.markup.name.map((piece) => piece.value).join(""),
        )
      )
        continue;
      for (const option of part.markup.options) {
        if (
          option.name.map((piece) => piece.value).join("") !== "u:id" ||
          option.value.type !== "literal" ||
          !isRitualNodeId(option.value.value)
        )
          continue;
        spans.push({
          from: option.start,
          to: option.end,
          valueFrom: option.value.start + (option.value.quoted ? 1 : 0),
          valueTo: option.value.end - (option.value.quoted ? 1 : 0),
          id: option.value.value,
        });
      }
    }
  return spans;
}

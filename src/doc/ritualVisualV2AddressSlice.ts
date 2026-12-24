import { Fragment, type Node, type Schema, Slice } from "@tiptap/pm/model";
import {
  iterateRitualPugV2Addresses,
  ritualPugV2AddressAttrs,
  type ritualPugV2Addresses,
} from "./ritualPugV2Addresses";
import { RITUAL_VISUAL_V2_ADDRESS_CONTEXT } from "./ritualVisualV2AddressContext";
import { RITUAL_V2_LIMITS } from "./semanticV2";

const encoder = new TextEncoder();

/** Convert only the actual default plaintext parser's open paragraph/text shape.
 * Unknown/closed/custom/HTML slices return null for PM's original literal path.
 * This is prospective syntax, never semantic authority; admission must validate
 * the whole real replaceSelection transaction. Untouched nodes retain identity.
 */
export function convertRitualVisualV2AddressSlice(
  slice: Slice,
  schema: Schema,
  outside: { before: string; after: string },
): Slice | null {
  const person = schema.nodes.ritualInlineV2,
    paragraph = schema.nodes.paragraph;
  if (!person || !paragraph || slice.openStart !== 1 || slice.openEnd !== 1)
    return null;
  let changed = false,
    visits = 0,
    occurrences = 0,
    bytes = 0;
  const paragraphs: Node[] = [];
  const bound = RITUAL_VISUAL_V2_ADDRESS_CONTEXT;
  try {
    for (let p = 0; p < slice.content.childCount; p++) {
      const node = slice.content.child(p);
      if (++visits > RITUAL_V2_LIMITS.jsonNodes || node.type !== paragraph)
        return null;
      const leaves: Node[] = [];
      node.forEach((child) => {
        if (
          ++visits > RITUAL_V2_LIMITS.jsonNodes ||
          !child.isText ||
          child.type.schema !== schema ||
          child.marks.some(
            (mark) =>
              !["ritualSegmentV2", "ritualBoldV2", "ritualItalicV2"].includes(
                mark.type.name,
              ),
          )
        )
          throw Error("Unsupported plaintext shape");
        bytes += encoder.encode(child.text!).byteLength;
        if (bytes > RITUAL_V2_LIMITS.sourceBytes)
          throw Error("Plaintext limit");
        leaves.push(child);
      });
      const suffix: string[] = new Array(leaves.length + 1);
      suffix[leaves.length] =
        p === slice.content.childCount - 1 ? outside.after : "";
      for (let i = leaves.length - 1; i >= 0; i--)
        suffix[i] = (leaves[i].text! + suffix[i + 1]).slice(0, bound);
      let prefix = p === 0 ? outside.before : "",
        paragraphChanged = false;
      const children: Node[] = [];
      for (let i = 0; i < leaves.length; i++) {
        const leaf = leaves[i],
          text = leaf.text!,
          left = prefix.slice(-bound),
          right = suffix[i + 1];
        const context = left + text + right;
        const matches: ReturnType<typeof ritualPugV2Addresses> = [];
        for (const match of iterateRitualPugV2Addresses(context)) {
          if (
            match.id !== undefined ||
            match.from < left.length ||
            match.to > left.length + text.length
          )
            continue;
          if (++occurrences > RITUAL_V2_LIMITS.semanticNodes)
            throw Error("Address occurrence limit");
          matches.push(match);
        }
        if (!matches.length) children.push(leaf);
        else {
          const marks = leaf.marks.filter(
            (mark) => mark.type.name !== "ritualSegmentV2",
          );
          if (!paragraph.allowsMarks(marks)) throw Error("Unsupported marks");
          let cursor = 0;
          for (const match of matches) {
            const from = match.from - left.length,
              to = match.to - left.length;
            if (from > cursor)
              children.push(schema.text(text.slice(cursor, from), leaf.marks));
            children.push(
              person.create(
                {
                  id: null,
                  tag: "person",
                  attrs: ritualPugV2AddressAttrs(match),
                  children: [],
                },
                null,
                marks,
              ),
            );
            cursor = to;
          }
          if (cursor < text.length)
            children.push(schema.text(text.slice(cursor), leaf.marks));
          paragraphChanged = true;
          changed = true;
        }
        prefix = (left + text).slice(-bound);
      }
      const content = Fragment.fromArray(children);
      if (!paragraph.validContent(content)) return null;
      paragraphs.push(paragraphChanged ? node.copy(content) : node);
    }
    return changed
      ? new Slice(
          Fragment.fromArray(paragraphs),
          slice.openStart,
          slice.openEnd,
        )
      : null;
  } catch {
    return null;
  }
}

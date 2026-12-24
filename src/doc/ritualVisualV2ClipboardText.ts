import type { Fragment, Node, Slice } from "@tiptap/pm/model";
import {
  ritualVisualV2AtomFallback,
  ritualVisualV2InlineFallback,
} from "./ritualVisualV2Fallback";
import type { JsonValue } from "./semantic";
import { RITUAL_V2_LIMITS } from "./semanticV2";

/**
 * Authored plain-text fallback, matching wrappers kept in clipboard HTML.
 * Declines oversized/invalid input with an empty string; ProseMirror then uses
 * its default textBetween fallback. A copy handler must enforce suppression if
 * a future caller requires it. Supported editor content has its own bounds.
 */
export function ritualVisualV2ClipboardText(slice: Slice): string {
  // ProseMirror strips these single-child open wrappers before writing HTML.
  // Apply the same rule so a partial one-paragraph copy gets no extra caption.
  let { content, openStart, openEnd } = slice;
  while (
    openStart > 1 &&
    openEnd > 1 &&
    content.childCount === 1 &&
    content.firstChild!.childCount === 1
  ) {
    content = content.firstChild!.content;
    openStart--;
    openEnd--;
  }
  let count = 0;
  interface Words {
    text: string;
    rendering: boolean;
    block: boolean;
  }
  const join = (fragment: Fragment, depth: number): string => {
    let text = "",
      previous: Words | undefined;
    fragment.forEach((node) => {
      const current = words(node, depth);
      if (!current.rendering) return;
      if (previous && (previous.block || current.block)) text += "\n";
      text += current.text;
      previous = current;
    });
    return text;
  };
  const words = (node: Node, depth: number): Words => {
    if (
      ++count > RITUAL_V2_LIMITS.jsonNodes ||
      depth > RITUAL_V2_LIMITS.jsonDepth
    )
      throw Error("Clipboard envelope exceeded");
    if (node.isText)
      return { text: node.text ?? "", rendering: true, block: false };
    const tag = String(node.attrs.tag ?? ""),
      attrs = (node.attrs.attrs ?? {}) as Record<string, JsonValue>;
    if (node.type.name === "ritualInlineV2")
      return {
        text: ritualVisualV2InlineFallback(tag, attrs) ?? "",
        rendering: true,
        block: false,
      };
    if (node.type.name === "ritualAtomV2") {
      if (tag === "hr") return { text: "", rendering: true, block: true };
      const text = ritualVisualV2AtomFallback(tag, attrs, node.attrs.raw);
      return { text, rendering: text !== "", block: true };
    }
    const body = join(node.content, depth + 1);
    return {
      text:
        tag === "summary" &&
        typeof attrs.summary === "string" &&
        attrs.summary !== ""
          ? attrs.summary + (body ? "\n" + body : "")
          : body,
      rendering: true,
      block: node.isBlock,
    };
  };
  try {
    const value = join(content, 0);
    return value.length <= RITUAL_V2_LIMITS.sourceBytes &&
      new TextEncoder().encode(value).byteLength <= RITUAL_V2_LIMITS.sourceBytes
      ? value
      : "";
  } catch {
    return "";
  }
}

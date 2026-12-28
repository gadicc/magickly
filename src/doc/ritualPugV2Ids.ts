import parse from "pug-parser";
import { ritualMessageSourceIds } from "./ritualMessageSourceIds";
import { isRitualNodeId } from "./ritualNodeIds";
import { ritualPugShortcutIds } from "./ritualPug";
import type { RitualPugIdRange } from "./ritualPugIds";
import { lexRitualPug, ritualPugRawMessageBlocks } from "./ritualPugLex";
import { ritualPugTextCoordinates } from "./ritualPugTextCoordinates";
import { RITUAL_PUG_V2_HEADER, ritualPugV2Addresses } from "./ritualPugV2";
import { allowsParticipantProse } from "./semanticV2";

/** Fold only lexer/CST-owned app identities; incomplete syntax keeps the source view's mapped ranges. */
export function ritualPugV2IdRanges(source: string): RitualPugIdRange[] | null {
  if (source.split(/\r\n?|\n/, 1)[0] !== RITUAL_PUG_V2_HEADER) return null;
  try {
    const tokens = lexRitualPug(source, { rawMessages: true });
    // Buffered comments are unsupported ritual syntax; retain mapped ranges
    // rather than folding interpolation tokens inside their bodies.
    if (
      tokens.some((token) => token.type === "comment" && token.buffer !== false)
    )
      return null;
    const blocks = ritualPugRawMessageBlocks(tokens);
    const starts = [0];
    for (let index = 0; index < source.length; index++) {
      if (source[index] === "\r") {
        if (source[index + 1] === "\n") index++;
        starts.push(index + 1);
      } else if (source[index] === "\n") starts.push(index + 1);
    }
    const offset = (line: number, column: number) =>
      starts[line - 1] + column - 1;
    const texts = new Map<string, boolean>();
    const messages = new Set<number>();
    // Use parser-owned contexts rather than guessing whether a Text token is hall/literal data.
    const visit = (
      node,
      excluded = false,
      ancestors: readonly string[] = [],
      hall = false,
    ) => {
      const skip =
        excluded ||
        ["Comment", "BlockComment", "Filter"].includes(node.type) ||
        (node.type === "Tag" &&
          (["ritualText", "ritualLegacy"].includes(node.name) ||
            (node.name === "message" && node.textOnly)));
      const inHall = hall || (node.type === "Tag" && node.name === "gdHall");
      if (
        !excluded &&
        !inHall &&
        node.type === "Tag" &&
        node.name === "message" &&
        node.textOnly
      )
        messages.add(node.line);
      if (node.type === "Text" && !skip)
        texts.set(
          `${node.line}:${node.column}`,
          !inHall && allowsParticipantProse(ancestors),
        );
      for (const child of node.block?.nodes ?? node.nodes ?? [])
        visit(
          child,
          skip,
          node.type === "Tag"
            ? [
                ...ancestors,
                node.name === "say" || node.name === "do" ? "task" : node.name,
              ]
            : ancestors,
          inHall,
        );
    };
    visit(parse([...tokens]));
    const ranges: RitualPugIdRange[] = [];
    for (const token of tokens) {
      const start = offset(token.loc.start.line, token.loc.start.column);
      if (token.type === "id" && isRitualNodeId(token.val)) {
        if (
          source.slice(start, start + token.val.length + 1) === `#${token.val}`
        )
          ranges.push({
            from: start,
            to: start + token.val.length + 1,
            id: token.val,
          });
      } else if (
        token.type === "text" &&
        texts.has(`${token.loc.start.line}:${token.loc.start.column}`)
      ) {
        const ids = [
          ...ritualPugShortcutIds(token.val),
          ...(texts.get(`${token.loc.start.line}:${token.loc.start.column}`)
            ? ritualPugV2Addresses(token.val)
            : []
          ).flatMap((address) =>
            address.id === undefined
              ? []
              : [{ offset: address.idOffset!, id: address.id }],
          ),
        ];
        // A speaker line ending in a colon can produce a synthetic space.
        // Only map text back to source offsets when it contains IDs to fold.
        if (!ids.length) continue;
        const positions = ritualPugTextCoordinates(
          source,
          start,
          offset(token.loc.end.line, token.loc.end.column),
          token.val,
        );
        if (!positions) return null;
        for (const id of ids) {
          const from = positions(id.offset);
          if (from === null) return null;
          if (source.slice(from, from + id.id.length + 1) === `#${id.id}`)
            ranges.push({ from, to: from + id.id.length + 1, id: id.id });
        }
      }
    }
    for (const block of blocks) {
      if (!messages.has(block.headerLine)) continue;
      let payload = "";
      const segments: { from: number; to: number; source: number }[] = [];
      for (const token of block.tokens) {
        if (token.type === "text") {
          const from = payload.length;
          payload += token.val;
          segments.push({
            from,
            to: payload.length,
            source: offset(token.loc.start.line, token.loc.start.column),
          });
        } else if (token.type === "newline") payload += "\n";
      }
      const ids = ritualMessageSourceIds(payload);
      if (!ids) return null;
      const map = (from: number, to: number) => {
        const segment = segments.find(
          (part) => part.from <= from && to <= part.to,
        );
        return segment
          ? {
              from: segment.source + from - segment.from,
              to: segment.source + to - segment.from,
            }
          : null;
      };
      for (const id of ids) {
        const span = map(id.from, id.to) ?? map(id.valueFrom, id.valueTo);
        if (span && source.slice(span.from, span.to).includes(id.id))
          ranges.push({ ...span, id: id.id });
      }
    }
    return ranges.sort((a, b) => a.from - b.from);
  } catch {
    return null;
  }
}

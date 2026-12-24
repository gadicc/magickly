import {
  createRitualMessage,
  parseRitualMessageJson,
  printRitualMessage,
  type RitualMessageBinding,
} from "./ritualMessage";
import { createRitualNodeId } from "./ritualNodeIds";
import {
  parseRitualPugNodes,
  printRitualPugNodes,
  type RitualPugSyntaxOptions,
  ritualPugTextNodes,
  ritualPugTextOffset,
} from "./ritualPug";
import { lexRitualPug, ritualPugRawMessageBlocks } from "./ritualPugLex";
import { ritualPugTextCoordinates } from "./ritualPugTextCoordinates";
import {
  RITUAL_PUG_V2_LABELS,
  ritualPugV2AddressAttrs,
  ritualPugV2Addresses,
} from "./ritualPugV2Addresses";
import {
  RitualSourceError,
  type RitualSourceLocation,
} from "./ritualSourceDiagnostics";
import type { JsonValue, RitualSemanticNode } from "./semantic";
import {
  allowsParticipantProse,
  parseRitualSemanticV2Json,
  type RitualHallNodeV2,
  type RitualSemanticDocumentV2,
  type RitualSemanticNodeV2,
} from "./semanticV2";

export {
  RITUAL_PUG_V2_LABELS,
  ritualPugV2Addresses,
} from "./ritualPugV2Addresses";

export const RITUAL_PUG_V2_HEADER = "//- magickli-ritual-pug 2";
const offsets = new WeakMap<
  RitualSemanticNode,
  { offset: number; id?: number }
>();

function textNodes(
  text: string,
  ancestors: readonly string[] = [],
): RitualSemanticNode[] {
  if (!allowsParticipantProse(ancestors)) return ritualPugTextNodes(text);
  const found = ritualPugV2Addresses(text);
  if (!found.length) return ritualPugTextNodes(text);
  const result: RitualSemanticNode[] = [];
  const literal = (from: number, to: number) => {
    if (from === to) return;
    for (const node of ritualPugTextNodes(text.slice(from, to))) {
      const where = ritualPugTextOffset(node);
      offsets.set(node, {
        offset: from + (where?.offset ?? 0),
        ...(where?.id === undefined ? {} : { id: from + where.id }),
      });
      result.push(node);
    }
  };
  let cursor = 0;
  for (const match of found) {
    literal(cursor, match.from);
    const node: RitualSemanticNode = {
      kind: "element",
      id: match.id ?? createRitualNodeId(),
      tag: "person",
      attrs: ritualPugV2AddressAttrs(match),
      children: [],
    };
    offsets.set(node, {
      offset: match.from,
      ...(match.idOffset === undefined ? {} : { id: match.idOffset }),
    });
    result.push(node);
    cursor = match.to;
  }
  literal(cursor, text.length);
  return result;
}

function shortcut(node: RitualSemanticNode): string | null {
  if (
    node.kind !== "element" ||
    node.tag !== "person" ||
    !Array.isArray(node.children) ||
    node.children.length ||
    Object.keys(node.attrs).length !== 5
  )
    return null;
  const { role, form, label, authoredTitle, sourceLocale } = node.attrs;
  if (
    form !== "address" ||
    sourceLocale !== "en" ||
    typeof label !== "string" ||
    !Object.hasOwn(RITUAL_PUG_V2_LABELS, label) ||
    RITUAL_PUG_V2_LABELS[label as keyof typeof RITUAL_PUG_V2_LABELS] !== role ||
    (authoredTitle !== "Frater" && authoredTitle !== "Soror")
  )
    return null;
  return `${authoredTitle} ${label}#${node.id}`;
}

const syntax: RitualPugSyntaxOptions = {
  header: RITUAL_PUG_V2_HEADER,
  explicitBlankAnnotations: true,
  lex: (source) => lexRitualPug(source, { rawMessages: true }),
  literalLines(tokens) {
    const lines = new Set<number>();
    for (const block of ritualPugRawMessageBlocks(tokens))
      for (let line = block.dotLine + 1; line <= block.lastLine; line++)
        if (line !== block.firstTextLine) lines.add(line);
    return lines;
  },
  text: textNodes,
  textOffset: (node) => offsets.get(node),
  inlineTags: ["person"],
  shortcut,
  parseTag(tag) {
    if (tag.name !== "message" || !tag.textOnly) return undefined;
    if (
      tag.rawText !== undefined &&
      !/^(?:\{\{|\.)/.test(tag.rawText.trimStart())
    )
      throw new Error(
        "Use an explicit MF2 pattern {{...}} or declarations inside message blocks",
      );
    if (
      tag.selfClosing ||
      !tag.rawMessageOwned ||
      tag.rawText === undefined ||
      Object.keys(tag.attrs).some(
        (key) => !["bindings", "fallback"].includes(key),
      ) ||
      !Object.hasOwn(tag.attrs, "bindings") ||
      !Object.hasOwn(tag.attrs, "fallback")
    )
      throw new Error(
        "A message block requires literal bindings and a complete fallback",
      );
    const message = createRitualMessage(
      tag.rawText,
      tag.attrs.bindings as unknown as Record<string, RitualMessageBinding>,
      tag.attrs.fallback as string,
    );
    return {
      kind: "element",
      id: tag.id,
      tag: "message",
      attrs: { message: message as unknown as JsonValue },
    };
  },
  printTag(node, indent) {
    if (
      node.tag !== "message" ||
      node.children !== undefined ||
      Object.keys(node.attrs).join() !== "message"
    )
      return null;
    const message = parseRitualMessageJson(JSON.stringify(node.attrs.message));
    if (!message) throw new Error("Invalid message");
    let source = printRitualMessage(message);
    // Pug normalizes physical CR line endings; JSON attributes preserve literal CR bytes.
    if (source.includes("\r")) return null;
    // A wrapper anchors Pug indentation even when the literal starts with spaces/newlines.
    if (
      message.model.type === "message" &&
      !message.model.declarations.length &&
      !source.startsWith("{{")
    )
      source = `{{${source}}}`;
    return [
      `${indent}message#${node.id}(bindings=${JSON.stringify(message.bindings)}, fallback=${JSON.stringify(message.fallback)}).`,
      ...source.split("\n").map((line) => `${indent}  ${line}`),
    ];
  },
};

/** Print a validated immutable v2 document; preserve literal lookalikes and every node/markup ID. */
export function printRitualPugV2(document: RitualSemanticDocumentV2): string {
  const checked = parseRitualSemanticV2Json(JSON.stringify(document));
  if (!checked) throw new Error("Invalid version-2 ritual");
  // The shared syntax printer is read-only; its mutable v1 shape is a private projection.
  return printRitualPugNodes(
    JSON.parse(JSON.stringify(checked.nodes)) as RitualSemanticNode[],
    syntax,
  );
}

/** Parse the explicit v2 surface without changing any v1 source interpretation. */
export function parseRitualPugV2(source: string): RitualSemanticDocumentV2 {
  return parseRitualPugV2WithLocations(source).document;
}

/** Preserve source diagnostics while transferring locations to the immutable owned document. */
export function parseRitualPugV2WithLocations(source: string): {
  document: RitualSemanticDocumentV2;
  locations: WeakMap<object, RitualSourceLocation>;
} {
  const textCoordinates = new Map<
    number,
    { column: number; length: number; map: (offset: number) => number | null }[]
  >();
  const raw = parseRitualPugNodes(source, {
    ...syntax,
    lex(body) {
      const tokens = lexRitualPug(body, { rawMessages: true });
      const lines = body.replace(/\r\n?/g, "\n").split("\n");
      for (const token of tokens) {
        if (
          token.type !== "text" ||
          token.loc.start.line !== token.loc.end.line
        )
          continue;
        const { line, column } = token.loc.start;
        const map = ritualPugTextCoordinates(
          lines[line - 1],
          column - 1,
          token.loc.end.column - 1,
          token.val,
        );
        if (!map) continue;
        const list = textCoordinates.get(line + 1) ?? [];
        list.push({ column, length: token.val.length, map });
        textCoordinates.set(line + 1, list);
      }
      return tokens;
    },
  });
  const document = parseRitualSemanticV2Json(
    JSON.stringify({ format: "magickli-ritual", version: 2, nodes: raw.nodes }),
  );
  if (!document)
    throw new RitualSourceError(
      "Complete valid participant declarations and unique IDs are required for version 2",
      1,
      1,
    );
  const locations = new WeakMap<object, RitualSourceLocation>();
  const transfer = (
    before: readonly RitualSemanticNode[],
    after: readonly (RitualSemanticNodeV2 | RitualHallNodeV2)[],
  ) => {
    if (before.length !== after.length) return;
    before.forEach((node, index) => {
      const copy = after[index];
      if (
        !copy ||
        node.kind !== copy.kind ||
        ("id" in node && (!("id" in copy) || node.id !== copy.id)) ||
        (node.kind === "element" &&
          (copy.kind !== "element" || node.tag !== copy.tag))
      )
        return;
      const location = raw.locations.get(node);
      if (location) {
        const physical = (line: number, column: number) => {
          const token = textCoordinates
            .get(line)
            ?.find(
              (token) =>
                token.column <= column && column <= token.column + token.length,
            );
          return token
            ? (token.map(column - token.column) ?? column - 1) + 1
            : column;
        };
        locations.set(copy, {
          ...location,
          column:
            location.column === undefined
              ? undefined
              : physical(location.line, location.column),
          ...(location.id
            ? {
                id: {
                  ...location.id,
                  column: physical(location.id.line, location.id.column),
                },
              }
            : {}),
        });
      }
      if (node.kind === "element" && copy.kind === "element")
        transfer(node.children ?? [], copy.children ?? []);
    });
  };
  transfer(raw.nodes, document.nodes);
  return { document, locations };
}

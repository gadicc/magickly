import { parseCST } from "messageformat/cst";
import type { RitualEditorDocument } from "./ritualEditorFormat";
import {
  parseRitualMessageJson,
  type RitualMessageV1,
  ritualMessageInlines,
} from "./ritualMessage";
import { createRitualNodeId } from "./ritualNodeIds";
import { lexRitualPug, ritualPugRawMessageBlocks } from "./ritualPugLex";
import {
  parseRitualPugV2WithLocations,
  ritualPugV2Addresses,
} from "./ritualPugV2";
import {
  isBoundedRitualSourceV2,
  type RitualSourceIdentity,
  readRitualSourceIdentities,
} from "./ritualSourceIdentityContract";
import type { RitualSemanticNode } from "./semantic";
import type {
  RitualHallNodeV2,
  RitualSemanticDocumentV2,
  RitualSemanticNodeV2,
} from "./semanticV2";

/** Source-owned insertions; the host applies them together to the exact base buffer. */
export interface RitualIdentityInsertion {
  readonly from: number;
  readonly insert: string;
}

/** A validated identity projection, ready for one guarded editor history transaction. */
export interface RitualPugV2IdentityProjection {
  readonly baseSource: string;
  readonly source: string;
  readonly document: RitualSemanticDocumentV2;
  readonly changes: readonly RitualIdentityInsertion[];
  readonly baseIdentities: readonly RitualSourceIdentity[];
  readonly identities: readonly RitualSourceIdentity[];
}

const fail = (): never => {
  throw new TypeError("Unable to materialize ritual source identities safely");
};
const variableText = /\$\{[A-Za-z0-9_=]+/y;
const gradeText = /\d{1,2}=\d{1,2}/y;
const canonical = (value: unknown) =>
  JSON.stringify(value, (_key, entry) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.keys(entry)
            .sort()
            .map((key) => [key, entry[key]]),
        )
      : entry,
  );

/**
 * Allocate missing Pug/MF2 identities as insertion-only edits, preserving all
 * source trivia and checking the complete re-parsed model. Callers pin the
 * buffer revision, composition/pending state and history policy before applying.
 */
export function materializeRitualPugV2Ids(
  source: string,
  known: readonly RitualSourceIdentity[] = [],
): RitualPugV2IdentityProjection {
  if (!isBoundedRitualSourceV2(source)) return fail();
  const owned = readRitualSourceIdentities(known, source.length);
  if (!owned) return fail();
  const seeds = new Map(owned.map((entry) => [entry.at, entry.id]));
  const identities: { at: number; id: string }[] = [];
  const missing = new Set<number>();
  const messageIds = new Set<string>();
  const renames = new Map<string, string>();
  const selectIdentity = (at: number, generated: string, absent: boolean) => {
    if (absent) missing.add(at);
    identities.push({ at, id: generated });
    return generated;
  };
  const parsed = parseRitualPugV2WithLocations(source);
  const tokens = lexRitualPug(source, { rawMessages: true });
  const tags = new Map(
    tokens
      .filter((token) => token.type === "tag")
      .map((token) => [
        `${token.loc.start.line}:${token.loc.start.column}`,
        token,
      ]),
  );
  const blocks = new Map(
    ritualPugRawMessageBlocks(tokens).map((block) => [block.headerLine, block]),
  );
  const starts = [0];
  for (let index = 0; index < source.length; index++) {
    if (source[index] === "\r") {
      if (source[index + 1] === "\n") index++;
      starts.push(index + 1);
    } else if (source[index] === "\n") starts.push(index + 1);
  }
  const offset = (line: number, column: number) => {
    const start = starts[line - 1];
    if (start === undefined || column < 1) return fail();
    const result = start + column - 1;
    if (result > source.length) return fail();
    return result;
  };
  const changes: RitualIdentityInsertion[] = [];
  const insert = (from: number, value: string) =>
    changes.push({ from, insert: value });
  const visit = (
    nodes: readonly (RitualSemanticNodeV2 | RitualHallNodeV2)[],
    hall = false,
  ) => {
    for (const node of nodes) {
      if (!("id" in node)) continue;
      const location = parsed.locations.get(node);
      if (!location?.column) return fail();
      const start = offset(location.line, location.column);
      const tag = tags.get(`${location.line}:${location.column}`);
      let at: number;
      if (tag) {
        at = offset(tag.loc.end.line, tag.loc.end.column);
        const spelling = source.slice(start, at);
        if (
          spelling !== tag.val &&
          !(
            ["say", "do"].includes(tag.val) &&
            /^[A-Za-z][A-Za-z0-9,-]*$/.test(spelling)
          )
        )
          return fail();
      } else {
        // Prefix-only lookahead avoids rescanning the remaining document.
        const address = ritualPugV2Addresses(
          source.slice(start, start + 128),
        )[0];
        if (
          !hall &&
          node.kind === "element" &&
          node.tag === "person" &&
          address?.from === 0
        )
          at = start + address.title.length + 1 + address.label.length;
        else if (node.kind === "element" && node.tag === "var") {
          variableText.lastIndex = start;
          const variable = variableText.exec(source);
          if (!variable || variable[0] !== "${" + String(node.attrs.name))
            return fail();
          at = start + variable[0].length;
        } else if (node.kind === "element" && node.tag === "grade") {
          gradeText.lastIndex = start;
          const grade = gradeText.exec(source);
          if (!grade) return fail();
          at = start + grade[0].length;
        } else return fail();
      }
      const id = selectIdentity(at, node.id, location.id === undefined);
      if (location.id === undefined) insert(at, `#${id}`);
      const inHall = hall || (node.kind === "element" && node.tag === "gdHall");
      if (!inHall && node.kind === "element" && node.tag === "message") {
        const message = parseRitualMessageJson(
          JSON.stringify(node.attrs.message),
        );
        if (!message) return fail();
        const inlines = ritualMessageInlines(message);
        for (const inline of inlines) messageIds.add(inline.id);
        const block = blocks.get(location.line);
        if (block) {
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
          const cst = parseCST(payload);
          if (cst.errors.length) return fail();
          const patterns =
            cst.type === "select"
              ? cst.variants.map((variant) => variant.value)
              : [cst.pattern];
          let index = 0;
          for (const pattern of patterns)
            for (const part of pattern.body) {
              if (
                part.type !== "expression" ||
                !part.markup ||
                part.markup.open.value !== "#"
              )
                continue;
              const name = part.markup.name
                .map((piece) => piece.value)
                .join("");
              if (name !== "person" && name !== "variable") return fail();
              const inline = inlines[index++];
              if (!inline || inline.kind !== name) return fail();
              const identity = part.markup.options.find(
                (option) =>
                  option.name.map((piece) => piece.value).join("") === "u:id",
              );
              const point = part.markup.name.at(-1)!.end;
              const segment = segments.find(
                (segment) => segment.from <= point && point <= segment.to,
              );
              if (!segment) return fail();
              const at = segment.source + point - segment.from;
              const selected = selectIdentity(at, inline.id, !identity);
              if (identity) {
                if (
                  identity.value.type !== "literal" ||
                  identity.value.value !== inline.id
                )
                  return fail();
              } else insert(at, ` u:id=${selected}`);
            }
          if (index !== inlines.length) return fail();
        }
      }
      if (node.kind === "element" && node.children)
        visit(node.children, inHall);
    }
  };
  visit(parsed.document.nodes);
  // Explicit source IDs win over invisible history hints. Reserve all eligible
  // seeds before allocating fresh IDs, including against later source slots.
  const missingIds = new Set(
    identities
      .filter((entry) => missing.has(entry.at))
      .map((entry) => entry.id),
  );
  const explicit = new Set(
    [...identities.map((entry) => entry.id), ...messageIds].filter(
      (id) => !missingIds.has(id),
    ),
  );
  const reserved = new Set(explicit);
  for (const entry of identities) {
    const seed = seeds.get(entry.at);
    if (missing.has(entry.at) && seed && !explicit.has(seed))
      reserved.add(seed);
  }
  for (const entry of identities) {
    if (!missing.has(entry.at)) continue;
    const generated = entry.id,
      seed = seeds.get(entry.at);
    const seeded = seed !== undefined && !explicit.has(seed);
    let selected = seeded ? seed! : generated;
    if (!seeded && reserved.has(selected)) {
      let attempts = 0;
      do {
        if (++attempts > 128) return fail();
        selected = createRitualNodeId();
      } while (reserved.has(selected));
    }
    reserved.add(selected);
    if (selected !== generated) renames.set(generated, selected);
    entry.id = selected;
  }
  const selectedByPosition = new Map(
    identities.map((entry) => [entry.at, entry.id]),
  );
  for (let index = 0; index < changes.length; index++) {
    const change = changes[index];
    changes[index] = {
      from: change.from,
      insert:
        (change.insert.startsWith("#") ? "#" : " u:id=") +
        selectedByPosition.get(change.from)!,
    };
  }
  identities.sort((a, b) => a.at - b.at);
  changes.sort((a, b) => a.from - b.from);
  if (
    !readRitualSourceIdentities(identities, source.length) ||
    changes.some(
      (change, index) => index && changes[index - 1].from === change.from,
    )
  )
    return fail();
  const pieces: string[] = [];
  let cursor = 0;
  for (const change of changes) {
    pieces.push(source.slice(cursor, change.from), change.insert);
    cursor = change.from;
  }
  pieces.push(source.slice(cursor));
  const projected = pieces.join("");
  if (!isBoundedRitualSourceV2(projected)) return fail();
  const result = changes.length
    ? parseRitualPugV2WithLocations(projected).document
    : parsed.document;
  let expected: RitualSemanticDocumentV2 | RitualEditorDocument =
    parsed.document;
  if (renames.size) {
    const copy = JSON.parse(
      JSON.stringify(parsed.document),
    ) as RitualEditorDocument;
    const rename = (nodes: RitualSemanticNode[], hall = false) => {
      for (const node of nodes) {
        if (!("id" in node)) continue;
        node.id = renames.get(node.id) ?? node.id;
        if (node.kind !== "element") continue;
        const inHall = hall || node.tag === "gdHall";
        if (!inHall && node.tag === "message") {
          const message = node.attrs.message as unknown as RitualMessageV1;
          const patterns =
            message.model.type === "message"
              ? [message.model.pattern]
              : message.model.variants.map((variant) => variant.value);
          for (const pattern of patterns)
            for (const part of pattern) {
              if (
                typeof part === "string" ||
                part.type !== "markup" ||
                part.kind === "close"
              )
                continue;
              const id = part.options?.["u:id"];
              if (id?.type === "literal")
                id.value = renames.get(id.value) ?? id.value;
            }
        }
        if (node.children) rename(node.children, inHall);
      }
    };
    rename(copy.nodes);
    expected = copy;
  }
  if (canonical(result) !== canonical(expected)) return fail();
  identities.sort((a, b) => a.at - b.at);
  if (
    identities.some(
      (entry, index) => index && identities[index - 1].at === entry.at,
    )
  )
    return fail();
  let delta = 0,
    changeIndex = 0;
  const projectedIdentities = identities.map((entry) => {
    while (changeIndex < changes.length && changes[changeIndex].from < entry.at)
      delta += changes[changeIndex++].insert.length;
    return Object.freeze({ at: entry.at + delta, id: entry.id });
  });
  return Object.freeze({
    baseSource: source,
    source: projected,
    document: result,
    changes: Object.freeze(changes.map((change) => Object.freeze(change))),
    baseIdentities: Object.freeze(
      identities.map((entry) => Object.freeze(entry)),
    ),
    identities: Object.freeze(projectedIdentities),
  });
}

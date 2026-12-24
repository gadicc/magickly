import { parseUniqueRitualJson } from "./ritualJson";
import {
  parseRitualMessageJson,
  type RitualMessageV1,
  ritualMessageInlines,
  ritualMessageParticipantRoles,
  ritualMessageParts,
} from "./ritualMessage";
import { isRitualNodeId } from "./ritualNodeIds";
import {
  type EnglishParticipantSettings,
  type ParticipantDisplayPart,
  type ParticipantLayers,
  type ParticipantReference,
  parseEnglishParticipantSettings,
  parseParticipantReference,
  participantReferenceParts,
  prepareParticipantLayers,
  resolveEnglishParticipant,
} from "./ritualParticipants";
import { canonicalRole } from "./ritualRoles";
import { isWellFormedRitualText } from "./ritualUnicode";
import type { JsonValue } from "./semantic";
import {
  allowsParticipantProse,
  RITUAL_V2_LIMITS,
  type RitualReaderProfileV2,
} from "./semanticV2";

interface PreparedProfile {
  fallbacks: ReadonlyMap<string, EnglishParticipantSettings>;
  references: ReadonlyMap<string, ParticipantReference>;
  messages: ReadonlyMap<string, RitualMessageV1>;
  roles: ReadonlySet<string>;
}
const profiles = new WeakMap<RitualReaderProfileV2, PreparedProfile>();
const encoder = new TextEncoder();
const rolePattern = /^[A-Za-z][A-Za-z0-9]*$/;
class ReaderOutputLimit extends Error {}
function fail(): never {
  throw new TypeError("Invalid ritual reader profile 2");
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function exact(value: Record<string, unknown>, fields: readonly string[]) {
  return (
    Object.keys(value).length === fields.length &&
    fields.every((key) => Object.hasOwn(value, key))
  );
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * Own a bounded profile-2 payload and validate every interpreted participant
 * position/variant. Legacy data keeps its existing rendering vocabulary;
 * hall subtrees are owned by the hall renderer and never dispatched here.
 */
export function readRitualReaderV2(
  source: unknown,
): RitualReaderProfileV2 | null {
  if (
    typeof source !== "string" ||
    source.length > RITUAL_V2_LIMITS.sourceBytes ||
    !isWellFormedRitualText(source) ||
    encoder.encode(source).byteLength > RITUAL_V2_LIMITS.sourceBytes
  )
    return null;
  try {
    const input = parseUniqueRitualJson(source);
    let count = 0;
    const json = (value: unknown, depth: number) => {
      if (
        ++count > RITUAL_V2_LIMITS.jsonNodes ||
        depth > RITUAL_V2_LIMITS.jsonDepth
      )
        fail();
      if (typeof value === "string" && !isWellFormedRitualText(value)) fail();
      if (typeof value === "number" && !Number.isFinite(value)) fail();
      if (value && typeof value === "object")
        for (const [key, child] of Object.entries(value)) {
          if (key === "__proto__" || !isWellFormedRitualText(key)) fail();
          json(child, depth + 1);
        }
    };
    json(input, 0);
    if (
      !record(input) ||
      !exact(input, [
        "version",
        "locale",
        "participantFallbacks",
        "children",
      ]) ||
      input.version !== 2 ||
      input.locale !== "en" ||
      !record(input.participantFallbacks) ||
      !Array.isArray(input.children)
    )
      return null;
    const fallbacks = new Map<string, EnglishParticipantSettings>();
    for (const [role, value] of Object.entries(input.participantFallbacks)) {
      const settings = parseEnglishParticipantSettings(value);
      if (
        !rolePattern.test(role) ||
        canonicalRole(role) !== role ||
        !settings ||
        fallbacks.size >= RITUAL_V2_LIMITS.participants
      )
        return null;
      fallbacks.set(role, settings);
    }
    const references = new Map<string, ParticipantReference>();
    const messages = new Map<string, RitualMessageV1>();
    const roles = new Set<string>();
    const ids = new Set<string>();
    const identity = (value: unknown): string => {
      if (!isRitualNodeId(value) || ids.has(value)) return fail();
      ids.add(value);
      return value;
    };
    const reference = (value: unknown) => {
      const parsed = parseParticipantReference(value);
      if (!parsed) return fail();
      const role = canonicalRole(parsed.role),
        fallback = fallbacks.get(role);
      if (
        !fallback ||
        (parsed.form === "address" &&
          parsed.authoredTitle.toLocaleLowerCase("en") !==
            fallback.title.toLocaleLowerCase("en"))
      )
        return fail();
      roles.add(role);
      return parsed;
    };
    let nodes = 0;
    const visit = (node: unknown, ancestors: readonly string[]) => {
      if (
        ++nodes > RITUAL_V2_LIMITS.semanticNodes ||
        ancestors.length > RITUAL_V2_LIMITS.semanticDepth
      )
        fail();
      if (!record(node)) return;
      if (node.type === "gdHall") return;
      if (node.type === "declareParticipant") fail();
      if (node.type === "person" || node.type === "message") {
        if (!allowsParticipantProse(ancestors)) fail();
        const id = identity(node.referenceId);
        if (node.type === "person") {
          const { type: _type, referenceId: _id, ...attrs } = node;
          references.set(id, reference(attrs));
        } else {
          if (!exact(node, ["type", "referenceId", "message"])) fail();
          const message = parseRitualMessageJson(JSON.stringify(node.message));
          if (!message) return fail();
          for (const role of ritualMessageParticipantRoles(message)) {
            if (!fallbacks.has(role)) fail();
            roles.add(role);
          }
          for (const inline of ritualMessageInlines(message)) {
            identity(inline.id);
            if (inline.kind === "person") reference(inline.reference);
          }
          messages.set(id, message);
        }
        return;
      }
      if (Array.isArray(node.children))
        for (const child of node.children)
          visit(child, [
            ...ancestors,
            typeof node.type === "string" ? node.type : "",
          ]);
    };
    for (const node of input.children) visit(node, []);
    const profile = freeze(input as unknown as RitualReaderProfileV2);
    profiles.set(profile, { fallbacks, references, messages, roles });
    return profile;
  } catch {
    return null;
  }
}

/** Fresh legacy-vocabulary output and message diagnostics; no saved source or hash changes. */
export interface RitualReaderV2Output {
  document: { children: JsonValue[] };
  diagnostics: (
    | { referenceId: string; code: "message-error" }
    | { code: "output-limit" }
  )[];
}

/**
 * Materialize only a module-owned profile into fresh text/isolating spans.
 * Generated emphasis guides only explicit spoken tasks; all other contexts
 * resolve the same participant forms without adding bold. Authored emphasis
 * is preserved.
 * The legacy renderer may mutate these copies. Invalid context data fails
 * before materialization; each participant is resolved once for the whole view.
 */
export function materializeRitualReaderV2(
  profile: RitualReaderProfileV2,
  layers: ParticipantLayers = {},
): RitualReaderV2Output {
  const prepared = profiles.get(profile);
  if (!prepared) return fail();
  layers = prepareParticipantLayers(layers);
  const participants = new Map(
    [...prepared.roles].map((role) => [
      role,
      resolveEnglishParticipant(role, prepared.fallbacks.get(role)!, layers),
    ]),
  );
  const resolve = (role: string) =>
    participants.get(canonicalRole(role)) ?? fail();
  const diagnostics: RitualReaderV2Output["diagnostics"] = [];
  let outputBytes = 0,
    outputNodes = 0;
  const parts = (
    values: readonly ParticipantDisplayPart[],
    emphasize: boolean,
  ): JsonValue[] =>
    values.map((part) => {
      outputBytes += encoder.encode(part.text).byteLength;
      outputNodes += part.variable ? (emphasize ? 3 : 2) : 1;
      if (
        outputBytes > RITUAL_V2_LIMITS.sourceBytes ||
        outputNodes > RITUAL_V2_LIMITS.jsonNodes
      )
        throw new ReaderOutputLimit();
      const text = { type: "text", value: part.text };
      return part.variable
        ? {
            type: "span",
            dir: "auto",
            style: '{"unicodeBidi":"isolate"}',
            children: emphasize ? [{ type: "b", children: [text] }] : [text],
          }
        : text;
    });
  const children = structuredClone(profile.children) as JsonValue[];
  const visit = (nodes: JsonValue[], emphasize: boolean): JsonValue[] =>
    nodes.flatMap((node): JsonValue[] => {
      if (++outputNodes > RITUAL_V2_LIMITS.jsonNodes)
        throw new ReaderOutputLimit();
      if (!record(node)) return [node];
      if (node.type === "gdHall") return [node];
      if (node.type === "person") {
        const reference =
          prepared.references.get(node.referenceId as string) ?? fail();
        return parts(
          participantReferenceParts(reference, resolve(reference.role)),
          emphasize,
        );
      }
      if (node.type === "message") {
        const message =
          prepared.messages.get(node.referenceId as string) ?? fail();
        const result = ritualMessageParts(message, resolve);
        if (result.diagnostic)
          diagnostics.push({
            referenceId: node.referenceId as string,
            code: result.diagnostic,
          });
        return parts(result.parts, emphasize);
      }
      if (Array.isArray(node.children))
        // Notes are instructional asides, including inside spoken tasks. A
        // nested speech task starts its own spoken context; inline containers
        // inherit the surrounding context.
        node.children = visit(
          node.children as JsonValue[],
          node.type === "note"
            ? false
            : node.type === "task"
              ? !node.do
              : emphasize,
        );
      return [node as JsonValue];
    });
  try {
    return { document: { children: visit(children, false) }, diagnostics };
  } catch (error) {
    if (!(error instanceof ReaderOutputLimit)) throw error;
    return {
      document: {
        children: [
          {
            type: "text",
            value:
              "This ritual is too large to display with these participant settings.",
          },
        ],
      },
      diagnostics: [{ code: "output-limit" }],
    };
  }
}

import { parseUniqueRitualJson } from "./ritualJson";
import {
  parseRitualMessageJson,
  type RitualMessageV1,
  ritualMessageInlines,
  ritualMessageParticipantRoles,
} from "./ritualMessage";
import { isRitualNodeId } from "./ritualNodeIds";
import {
  type EnglishParticipantSettings,
  type ParticipantReference,
  parseEnglishParticipantSettings,
  parseParticipantReference,
} from "./ritualParticipants";
import { canonicalRole } from "./ritualRoles";
import { isWellFormedRitualText } from "./ritualUnicode";
import type { JsonValue, RitualSemanticNode } from "./semantic";
import {
  semanticV2BaseToJrt,
  validateRitualSemanticV2Base,
} from "./semanticV2Base";

/** Immutable JSON, distinct from the mutable v1 editor tree. */
export type RitualV2Json =
  | string
  | number
  | boolean
  | null
  | readonly RitualV2Json[]
  | { readonly [key: string]: RitualV2Json };
const baseTags = [
  "a",
  "b",
  "br",
  "declareVar",
  "footnote",
  "footnotes",
  "grade",
  "i",
  "img",
  "li",
  "note",
  "option",
  "summary",
  "task",
  "title",
  "todo",
  "ul",
  "ol",
  "var",
  "hr",
] as const;
type DeepReadonly<T> = T extends readonly (infer Item)[]
  ? readonly DeepReadonly<Item>[]
  : T extends object
    ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
    : T;
type AnnotationV2 = Readonly<
  Extract<RitualSemanticNode, { kind: "annotation" }>
>;
type AtomV2 = {
  readonly kind: "element";
  readonly id: string;
  readonly children?: readonly [];
};

/** Direct participant atom, distinct from legacy/base element attributes. */
export type RitualPersonNodeV2 = AtomV2 & {
  readonly tag: "person";
  readonly attrs: Readonly<ParticipantReference>;
};
/** Standard MF2 atom with no ordinary semantic children hidden in it. */
export type RitualMessageNodeV2 = AtomV2 & {
  readonly tag: "message";
  readonly attrs: { readonly message: DeepReadonly<RitualMessageV1> };
};
/** Author fallback data, not the selected temple or ceremony participant. */
export type RitualParticipantDeclarationV2 = AtomV2 & {
  readonly tag: "declareParticipant";
  readonly attrs: {
    readonly role: string;
    readonly locale: "en";
    readonly settings: EnglishParticipantSettings;
  };
};
/** Hall-owned names remain outside participant tag narrowing. */
export type RitualHallNodeV2 =
  | AnnotationV2
  | {
      readonly kind: "element";
      readonly id: string;
      readonly tag: string;
      readonly attrs: Readonly<
        Record<string, string | number | boolean | null>
      >;
      readonly children?: readonly RitualHallNodeV2[];
    };
/** Immutable nodes with explicit new atoms and a separate hall subtree. */
export type RitualSemanticNodeV2 =
  | Readonly<Extract<RitualSemanticNode, { kind: "text" }>>
  | AnnotationV2
  | { readonly kind: "legacy"; readonly id: string; readonly raw: RitualV2Json }
  | {
      readonly kind: "element";
      readonly id: string;
      readonly tag: (typeof baseTags)[number];
      readonly attrs: Readonly<Record<string, RitualV2Json>>;
      readonly children?: readonly RitualSemanticNodeV2[];
    }
  | {
      readonly kind: "element";
      readonly id: string;
      readonly tag: "gdHall";
      readonly attrs: Readonly<
        Record<string, string | number | boolean | null>
      >;
      readonly children?: readonly RitualHallNodeV2[];
    }
  | RitualPersonNodeV2
  | RitualMessageNodeV2
  | RitualParticipantDeclarationV2;

/** Version 2 adds participant declarations, references and standard structured messages. */
export interface RitualSemanticDocumentV2 {
  readonly format: "magickli-ritual";
  readonly version: 2;
  readonly nodes: readonly RitualSemanticNodeV2[];
}

/** Profile 2 keeps JRT children and separates non-rendering participant declarations. */
export interface RitualReaderProfileV2 {
  readonly version: 2;
  readonly locale: "en";
  readonly participantFallbacks: Readonly<
    Record<string, EnglishParticipantSettings>
  >;
  readonly children: readonly RitualV2Json[];
}

export const RITUAL_V2_LIMITS = Object.freeze({
  sourceBytes: 4 * 1024 * 1024,
  jsonDepth: 256,
  jsonNodes: 250_000,
  semanticNodes: 20_000,
  semanticDepth: 100,
  participants: 64,
});
const definitions = new WeakMap<
  RitualSemanticDocumentV2,
  RitualReaderProfileV2
>();
const encoder = new TextEncoder();
const proseParents = new Set([
  "a",
  "b",
  "i",
  "note",
  "summary",
  "task",
  "li",
  "todo",
  "footnote",
]);
const participantTags = new Set(["declareParticipant", "person", "message"]);
const roleName = /^[A-Za-z][A-Za-z0-9]*$/;
/** Source shortcuts follow the same complete ancestor rule as explicit participant atoms. */
export function allowsParticipantProse(ancestors: readonly string[]): boolean {
  return ancestors.every(
    (tag, index) =>
      proseParents.has(tag) ||
      (index < ancestors.length - 1 && (tag === "ul" || tag === "ol")),
  );
}
function fail(): never {
  throw new TypeError("Invalid version-2 ritual");
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function exact(value: Record<string, unknown>, names: readonly string[]) {
  return (
    Object.keys(value).length === names.length &&
    names.every((key) => Object.hasOwn(value, key))
  );
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** JSON.parse owns these values; bound the entire tree before recursive semantic/library work. */
function checkJsonTree(value: unknown) {
  let count = 0;
  const visit = (node: unknown, depth: number) => {
    if (
      ++count > RITUAL_V2_LIMITS.jsonNodes ||
      depth > RITUAL_V2_LIMITS.jsonDepth
    )
      fail();
    if (typeof node === "string" && !isWellFormedRitualText(node)) fail();
    if (typeof node === "number" && !Number.isFinite(node)) fail();
    if (node && typeof node === "object")
      for (const [key, child] of Object.entries(node)) {
        if (key === "__proto__" || !isWellFormedRitualText(key)) fail();
        visit(child, depth + 1);
      }
  };
  visit(value, 0);
}

/** Opaque v1 payloads cannot smuggle newly interpreted atoms past v2 validation. */
function checkLegacy(value: unknown) {
  if (!value || typeof value !== "object") return;
  if (record(value)) {
    if (value.type === "gdHall") return;
    if (typeof value.type === "string" && participantTags.has(value.type))
      fail();
  }
  for (const child of Object.values(value)) checkLegacy(child);
}

/**
 * Parse owned bounded JSON. New atoms are checked here, then lowered through the
 * version-owned base validator/compiler. Halls retain their own subtree vocabulary;
 * names like `person` inside a hall are hall data, never participant references.
 * All failures return null, without echoing private source or values.
 */
export function parseRitualSemanticV2Json(
  source: unknown,
): RitualSemanticDocumentV2 | null {
  if (
    typeof source !== "string" ||
    source.length > RITUAL_V2_LIMITS.sourceBytes ||
    !isWellFormedRitualText(source) ||
    encoder.encode(source).byteLength > RITUAL_V2_LIMITS.sourceBytes
  )
    return null;
  try {
    const input: unknown = parseUniqueRitualJson(source);
    checkJsonTree(input);
    if (
      !record(input) ||
      !exact(input, ["format", "version", "nodes"]) ||
      input.format !== "magickli-ritual" ||
      input.version !== 2 ||
      !Array.isArray(input.nodes)
    )
      return null;
    const ids = new Set<string>();
    const declarations = new Map<string, EnglishParticipantSettings>();
    const roles = new Set<string>();
    const references: ParticipantReference[] = [];
    let count = 0;
    const identity = (id: unknown) => {
      if (!isRitualNodeId(id) || ids.has(id)) fail();
      ids.add(id);
    };
    const visit = (
      node: unknown,
      depth: number,
      parent: string | null,
      hall: boolean,
      prose: boolean,
    ): RitualSemanticNode[] => {
      if (
        ++count > RITUAL_V2_LIMITS.semanticNodes ||
        depth > RITUAL_V2_LIMITS.semanticDepth ||
        !record(node)
      )
        return fail();
      if (node.kind !== "text" && node.kind !== "annotation") identity(node.id);
      if (node.kind !== "element") {
        if (node.kind === "legacy") checkLegacy(node.raw);
        return [node as unknown as RitualSemanticNode];
      }
      if (typeof node.tag !== "string") return fail();
      const inHall = hall || node.tag === "gdHall";
      if (!inHall && participantTags.has(node.tag)) {
        if (
          Object.keys(node).some(
            (key) => !["kind", "id", "tag", "attrs", "children"].includes(key),
          ) ||
          !record(node.attrs) ||
          (node.children !== undefined &&
            (!Array.isArray(node.children) || node.children.length > 0))
        )
          return fail();
        const attrs = node.attrs;
        if (node.tag === "declareParticipant") {
          if (
            parent !== null ||
            !exact(attrs, ["role", "locale", "settings"]) ||
            typeof attrs.role !== "string" ||
            !roleName.test(attrs.role) ||
            attrs.locale !== "en"
          )
            return fail();
          const role = canonicalRole(attrs.role);
          const settings = parseEnglishParticipantSettings(attrs.settings);
          if (
            !settings ||
            declarations.has(role) ||
            declarations.size >= RITUAL_V2_LIMITS.participants
          )
            return fail();
          declarations.set(role, settings);
          return [];
        }
        if (!prose || (parent !== null && !proseParents.has(parent)))
          return fail();
        if (node.tag === "person") {
          const reference = parseParticipantReference(attrs);
          if (!reference) return fail();
          references.push(reference);
          roles.add(canonicalRole(reference.role));
          return [
            {
              kind: "legacy",
              id: node.id as string,
              raw: {
                ...reference,
                type: "person",
                referenceId: node.id as string,
              },
            },
          ];
        }
        if (!exact(attrs, ["message"])) return fail();
        const message = parseRitualMessageJson(JSON.stringify(attrs.message));
        if (!message) return fail();
        for (const role of ritualMessageParticipantRoles(message))
          roles.add(role);
        for (const inline of ritualMessageInlines(message)) {
          identity(inline.id);
          if (inline.kind === "person") references.push(inline.reference);
        }
        return [
          {
            kind: "legacy",
            id: node.id as string,
            raw: {
              type: "message",
              referenceId: node.id as string,
              message: message as unknown as JsonValue,
            },
          },
        ];
      }
      if (node.children !== undefined && !Array.isArray(node.children))
        return fail();
      if (!inHall && !(baseTags as readonly string[]).includes(node.tag))
        return fail();
      return [
        {
          ...node,
          ...(node.children === undefined
            ? {}
            : {
                children: node.children.flatMap((child) =>
                  visit(
                    child,
                    depth + 1,
                    node.tag as string,
                    inHall,
                    prose &&
                      (proseParents.has(node.tag as string) ||
                        node.tag === "ul" ||
                        node.tag === "ol"),
                  ),
                ),
              }),
        } as unknown as RitualSemanticNode,
      ];
    };
    const projected = {
      format: "magickli-ritual" as const,
      version: 1 as const,
      nodes: input.nodes.flatMap((node) => visit(node, 0, null, false, true)),
    };
    if (validateRitualSemanticV2Base(projected).length) return null;
    for (const role of roles) if (!declarations.has(role)) return null;
    for (const reference of references)
      if (
        reference.form === "address" &&
        reference.authoredTitle.toLocaleLowerCase("en") !==
          declarations
            .get(canonicalRole(reference.role))!
            .title.toLocaleLowerCase("en")
      )
        return null;
    const compiled = semanticV2BaseToJrt(projected);
    if (
      !record(compiled) ||
      !exact(compiled, ["children"]) ||
      !Array.isArray(compiled.children)
    )
      return null;
    const profile: RitualReaderProfileV2 = freeze({
      version: 2,
      locale: "en",
      participantFallbacks: Object.fromEntries(declarations),
      children: compiled.children,
    });
    const document = freeze(input as unknown as RitualSemanticDocumentV2);
    definitions.set(document, profile);
    return document;
  } catch {
    return null;
  }
}

/** Only parsed, immutable documents may produce profile 2; no lossy v1 downgrade exists. */
export function semanticV2ToJrt(
  document: RitualSemanticDocumentV2,
): RitualReaderProfileV2 {
  return definitions.get(document) ?? fail();
}

import {
  MessageFormat,
  type Model,
  parseMessage,
  stringifyMessage,
  validate,
} from "messageformat";
import { parseUniqueRitualJson } from "./ritualJson";
import { createRitualNodeId, isRitualNodeId } from "./ritualNodeIds";
import {
  type ParticipantDisplayPart,
  type ParticipantReference,
  parseParticipantReference,
  participantReferenceParts,
  participantVerbAgreement,
  type ResolvedEnglishParticipant,
} from "./ritualParticipants";
import { canonicalRole } from "./ritualRoles";
import { hasVisibleRitualText, isWellFormedRitualText } from "./ritualUnicode";

/** Stable app subset/parts contract; npm version belongs separately in compiler fingerprints. */
export const RITUAL_MESSAGE_FORMAT = "unicode-mf2";
export const RITUAL_MESSAGE_VERSION = 1;
export const RITUAL_MESSAGE_LIMITS = Object.freeze({
  sourceBytes: 64 * 1024,
  storedBytes: 128 * 1024,
  fallbackBytes: 16 * 1024,
  outputBytes: 256 * 1024,
  nodes: 4096,
  depth: 20,
  bindings: 8,
  selectors: 4,
  variants: 64,
  markup: 256,
});

/** No arbitrary paths: inputs expose only an explicitly selected participant's English agreement. */
export interface RitualMessageBinding {
  readonly role: string;
  readonly locale: "en";
  readonly feature: "verbAgreement";
}

/** Stored authority is the standard JSON model; source is a derived editing projection. */
export interface RitualMessageV1 {
  readonly format: typeof RITUAL_MESSAGE_FORMAT;
  readonly version: typeof RITUAL_MESSAGE_VERSION;
  readonly locale: "en";
  readonly model: Model.Message;
  readonly bindings: Readonly<Record<string, RitualMessageBinding>>;
  readonly fallback: string;
}

/** Identity belongs to the semantic reference/span, not a DOM position. */
export interface RitualMessagePart extends ParticipantDisplayPart {
  readonly referenceId?: string;
}

/** Document-wide identity and fallback checks include markup in every variant. */
export type RitualMessageInline =
  | {
      readonly id: string;
      readonly kind: "person";
      readonly reference: ParticipantReference;
    }
  | { readonly id: string; readonly kind: "variable" };

const encoder = new TextEncoder();
const messages = new WeakMap<RitualMessageV1, readonly string[]>();
const identifier = /^[A-Za-z][A-Za-z0-9]*$/;
function fail(): never {
  throw new TypeError("Unsupported ritual message");
}
const bounded = (value: unknown, bytes: number): value is string =>
  typeof value === "string" &&
  value.length <= bytes &&
  isWellFormedRitualText(value) &&
  !value.includes("\0") &&
  encoder.encode(value).byteLength <= bytes;

function record(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return (
    (proto === Object.prototype || proto === null) &&
    Reflect.ownKeys(value).every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        typeof key === "string" &&
        descriptor?.enumerable === true &&
        Object.hasOwn(descriptor, "value")
      );
    })
  );
}

function keys(value: Record<string, unknown>, names: readonly string[]) {
  return (
    Object.keys(value).length === names.length &&
    names.every((name) => Object.hasOwn(value, name))
  );
}

function bindings(value: unknown): Record<string, RitualMessageBinding> {
  if (
    !record(value) ||
    Object.keys(value).length > RITUAL_MESSAGE_LIMITS.bindings
  )
    return fail();
  return Object.fromEntries(
    Object.entries(value).map(([name, binding]) => {
      if (
        !identifier.test(name) ||
        !record(binding) ||
        !keys(binding, ["role", "locale", "feature"]) ||
        typeof binding.role !== "string" ||
        !identifier.test(binding.role) ||
        binding.locale !== "en" ||
        binding.feature !== "verbAgreement"
      )
        return fail();
      return [
        name,
        { role: binding.role, locale: "en", feature: "verbAgreement" },
      ];
    }),
  );
}

/** Bound the parsed JSON tree before passing it to the standard printer/validator. */
function checkTree(value: unknown) {
  let nodes = 0;
  const visit = (node: unknown, depth: number) => {
    if (
      ++nodes > RITUAL_MESSAGE_LIMITS.nodes ||
      depth > RITUAL_MESSAGE_LIMITS.depth
    )
      fail();
    if (node && typeof node === "object")
      for (const child of Object.values(node)) visit(child, depth + 1);
  };
  visit(value, 0);
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, entry) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.keys(entry)
            .sort()
            .map((key) => [key, entry[key]]),
        )
      : entry,
  );
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function reference(markup: Model.Markup): ParticipantReference {
  const attrs = Object.fromEntries(
    Object.entries(markup.options ?? {})
      .filter(([key]) => key !== "u:id")
      .map(([key, value]) => {
        if (value.type !== "literal") return fail();
        return [key, value.value];
      }),
  );
  return parseParticipantReference(attrs) ?? fail();
}

/** Validate the deliberately small English subset after standard MF2 model validation. */
function checkSubset(message: RitualMessageV1): readonly string[] {
  const { model } = message;
  validate(model);
  const roles = new Set<string>();
  const declared = new Set<string>();
  if (model.declarations.length > RITUAL_MESSAGE_LIMITS.bindings) fail();
  for (const declaration of model.declarations) {
    const expression = declaration.value;
    if (
      declaration.type !== "input" ||
      !Object.hasOwn(message.bindings, declaration.name) ||
      expression.attributes !== undefined ||
      expression.arg?.type !== "variable" ||
      expression.arg.name !== declaration.name ||
      expression.functionRef?.name !== "string" ||
      expression.functionRef.options !== undefined
    )
      fail();
    declared.add(declaration.name);
    roles.add(canonicalRole(message.bindings[declaration.name].role));
  }
  if (declared.size !== Object.keys(message.bindings).length) fail();
  const patterns: Model.Pattern[] = [];
  if (model.type === "message") patterns.push(model.pattern);
  else {
    if (
      model.selectors.length < 1 ||
      model.selectors.length > RITUAL_MESSAGE_LIMITS.selectors ||
      model.variants.length > RITUAL_MESSAGE_LIMITS.variants ||
      model.selectors.some((selector) => !declared.has(selector.name)) ||
      model.variants.some((variant) =>
        variant.keys.some(
          (key) =>
            key.type !== "*" &&
            key.value !== "singular-verb" &&
            key.value !== "plural-verb",
        ),
      )
    )
      fail();
    patterns.push(...model.variants.map((variant) => variant.value));
  }
  const ids = new Set<string>();
  for (const pattern of patterns) {
    let variable = false;
    let spanContent = false;
    let patternContent = false;
    for (const part of pattern) {
      if (typeof part === "string") {
        const visible = hasVisibleRitualText(part);
        patternContent ||= visible;
        if (variable) spanContent ||= visible;
        continue;
      }
      if (part.type !== "markup" || part.attributes !== undefined) fail();
      const options = part.options ?? {};
      // The source parser can assign __proto__ instead of retaining it as an option.
      if (!record(options)) fail();
      if (Object.values(options).some((value) => value.type !== "literal"))
        fail();
      if (part.kind !== "close") {
        const id = options["u:id"];
        if (
          id?.type !== "literal" ||
          !isRitualNodeId(id.value) ||
          ids.has(id.value) ||
          ids.size >= RITUAL_MESSAGE_LIMITS.markup
        )
          fail();
        ids.add(id.value);
      }
      if (part.name === "person" && part.kind === "standalone" && !variable) {
        roles.add(canonicalRole(reference(part).role));
        patternContent = true;
      } else if (part.name === "variable" && part.kind !== "standalone") {
        if (
          (part.kind === "open" &&
            (variable || Object.keys(options).some((key) => key !== "u:id"))) ||
          (part.kind === "close" &&
            (!variable || !spanContent || Object.keys(options).length > 0))
        )
          fail();
        variable = part.kind === "open";
        spanContent = false;
      } else fail();
    }
    if (variable || !patternContent) fail();
  }
  return [...roles];
}

/**
 * Deserialize bounded JSON authority, validating both the standard model and
 * the app subset. Printer/parser equality rejects fields the library would
 * silently omit; it is not a second editable source authority. Failure is null.
 */
export function parseRitualMessageJson(json: unknown): RitualMessageV1 | null {
  if (!bounded(json, RITUAL_MESSAGE_LIMITS.storedBytes)) return null;
  try {
    const value: unknown = parseUniqueRitualJson(json);
    checkTree(value);
    if (
      !record(value) ||
      !keys(value, [
        "format",
        "version",
        "locale",
        "model",
        "bindings",
        "fallback",
      ]) ||
      value.format !== RITUAL_MESSAGE_FORMAT ||
      value.version !== RITUAL_MESSAGE_VERSION ||
      value.locale !== "en" ||
      !bounded(value.fallback, RITUAL_MESSAGE_LIMITS.fallbackBytes) ||
      !hasVisibleRitualText(value.fallback)
    )
      return null;
    const source = stringifyMessage(value.model as Model.Message);
    if (!bounded(source, RITUAL_MESSAGE_LIMITS.sourceBytes)) return null;
    const model = parseMessage(source);
    if (canonical(model) !== canonical(value.model)) return null;
    const message: RitualMessageV1 = {
      format: RITUAL_MESSAGE_FORMAT,
      version: RITUAL_MESSAGE_VERSION,
      locale: "en",
      model,
      bindings: bindings(value.bindings),
      fallback: value.fallback,
    };
    const roles = checkSubset(message);
    // Strip parser-only symbol/CST metadata before freezing the owned JSON tree.
    const owned: RitualMessageV1 = JSON.parse(JSON.stringify(message));
    freeze(owned);
    messages.set(owned, Object.freeze([...roles]));
    return owned;
  } catch {
    return null;
  }
}

/** Author a supported source projection, allocating each missing inline identity once. */
export function createRitualMessage(
  source: string,
  inputs: Readonly<Record<string, RitualMessageBinding>>,
  fallback: string,
): RitualMessageV1 {
  if (
    !bounded(source, RITUAL_MESSAGE_LIMITS.sourceBytes) ||
    !bounded(fallback, RITUAL_MESSAGE_LIMITS.fallbackBytes) ||
    !hasVisibleRitualText(fallback)
  )
    return fail();
  const model = parseMessage(source);
  const patterns =
    model.type === "message"
      ? [model.pattern]
      : model.variants.map((v) => v.value);
  for (const pattern of patterns)
    for (const part of pattern)
      if (
        typeof part !== "string" &&
        part.type === "markup" &&
        part.kind !== "close"
      ) {
        part.options ??= {};
        if (!Object.hasOwn(part.options, "u:id"))
          part.options["u:id"] = {
            type: "literal",
            value: createRitualNodeId(),
          };
      }
  const authored: RitualMessageV1 = {
    format: RITUAL_MESSAGE_FORMAT,
    version: RITUAL_MESSAGE_VERSION,
    locale: "en",
    model,
    bindings: bindings(inputs),
    fallback,
  };
  // Validate parser-produced option maps before JSON can erase prototype changes.
  checkSubset(authored);
  const result = parseRitualMessageJson(
    JSON.stringify({
      ...authored,
    }),
  );
  return result ?? fail();
}

/** Canonical source is derived from the validated JSON model, retaining every inline identity. */
export function printRitualMessage(message: RitualMessageV1): string {
  if (!messages.has(message)) return fail();
  return stringifyMessage(message.model);
}

/** Document validators use this list to require complete fallback declarations for all branches. */
export function ritualMessageParticipantRoles(
  message: RitualMessageV1,
): readonly string[] {
  return messages.get(message) ?? fail();
}

/** Enumerate validated inline identities without exposing parser/CST metadata. */
export function ritualMessageInlines(
  message: RitualMessageV1,
): readonly RitualMessageInline[] {
  if (!messages.has(message)) return fail();
  const patterns =
    message.model.type === "message"
      ? [message.model.pattern]
      : message.model.variants.map((variant) => variant.value);
  return Object.freeze(
    patterns.flatMap((pattern) =>
      pattern.flatMap((part): RitualMessageInline[] => {
        if (
          typeof part === "string" ||
          part.type !== "markup" ||
          part.kind === "close"
        )
          return [];
        const id = part.options?.["u:id"];
        if (id?.type !== "literal") return fail();
        return [
          Object.freeze(
            part.name === "person"
              ? {
                  id: id.value,
                  kind: "person" as const,
                  reference: Object.freeze(reference(part)),
                }
              : { id: id.value, kind: "variable" as const },
          ),
        ];
      }),
    ),
  );
}

/** Format with the standard runtime and the shared participant resolver; any error uses the whole fallback. */
export function ritualMessageParts(
  message: RitualMessageV1,
  resolve: (role: string) => ResolvedEnglishParticipant,
): { parts: readonly RitualMessagePart[]; diagnostic?: "message-error" } {
  const roles = messages.get(message) ?? fail();
  try {
    const people = new Map(roles.map((role) => [role, resolve(role)]));
    const person = (role: string) => people.get(canonicalRole(role)) ?? fail();
    const inputs = Object.fromEntries(
      Object.entries(message.bindings).map(([name, binding]) => [
        name,
        participantVerbAgreement(binding.role, person(binding.role)),
      ]),
    );
    const formatted = new MessageFormat("en", message.model).formatToParts(
      inputs,
      () => fail(),
    );
    const output: RitualMessagePart[] = [];
    let span: string | undefined;
    let bytes = 0;
    const append = (part: RitualMessagePart) => {
      if (!bounded(part.text, RITUAL_MESSAGE_LIMITS.outputBytes)) fail();
      bytes += encoder.encode(part.text).byteLength;
      if (bytes > RITUAL_MESSAGE_LIMITS.outputBytes) fail();
      output.push(part);
    };
    for (const part of formatted) {
      if (part.type === "text")
        append({
          text: part.value,
          variable: span !== undefined,
          ...(span ? { referenceId: span } : {}),
        });
      else if (part.type === "markup") {
        if (part.name === "variable")
          span = part.kind === "open" ? part.id : undefined;
        else if (part.name === "person") {
          const ref = parseParticipantReference(part.options) ?? fail();
          for (const value of participantReferenceParts(ref, person(ref.role)))
            append({ ...value, referenceId: part.id });
        } else fail();
      } else fail();
    }
    if (!output.some((part) => hasVisibleRitualText(part.text))) fail();
    return { parts: output };
  } catch {
    return {
      parts: [{ text: message.fallback, variable: false }],
      diagnostic: "message-error",
    };
  }
}

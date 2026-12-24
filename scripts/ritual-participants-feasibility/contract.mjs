/** Isolated feasibility adapter; not a production document format or renderer. */
import {
  MessageFormat,
  parseMessage,
  stringifyMessage,
  validate,
  visit,
} from "messageformat";
import { parseCST } from "messageformat/cst";
import vocabulary from "./vocabulary.json" with { type: "json" };

export const fallback = Object.freeze({
  title: "Frater",
  subject: "he",
  object: "him",
  possessiveDeterminer: "his",
  possessivePronoun: "his",
  reflexive: "himself",
  verbAgreement: "singular-verb",
});

export const presets = Object.freeze({
  he: fallback,
  she: Object.freeze({
    title: "Soror",
    subject: "she",
    object: "her",
    possessiveDeterminer: "her",
    possessivePronoun: "hers",
    reflexive: "herself",
    verbAgreement: "singular-verb",
  }),
  they: Object.freeze({
    title: "Frater",
    subject: "they",
    object: "them",
    possessiveDeterminer: "their",
    possessivePronoun: "theirs",
    reflexive: "themself",
    verbAgreement: "plural-verb",
  }),
});

const roles = new Set(Object.values(vocabulary.labels));
const forms = new Set(vocabulary.forms);
const idPattern =
  /^(?:[A-Za-z0-9]{16}|[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;

/** The title is independent; only pronoun forms and agreement fall back together. */
export function selectLanguageSet(candidate, declared = fallback) {
  const validTitle = (value) =>
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    value.trim() === value &&
    value.isWellFormed() &&
    !/[\r\n\0]/.test(value);
  const completePronouns = (value) =>
    value &&
    vocabulary.forms
      .filter((form) => form !== "address" && form !== "title")
      .every(
        (key) =>
          Object.hasOwn(value, key) &&
          typeof value[key] === "string" &&
          value[key].length > 0 &&
          value[key].length <= 256,
      ) &&
    ["singular-verb", "plural-verb"].includes(value.verbAgreement);
  if (!completePronouns(declared) || !validTitle(declared.title))
    throw new Error("Invalid fallback declaration");
  const chosen = completePronouns(candidate) ? candidate : declared;
  return Object.fromEntries([
    ["title", validTitle(candidate?.title) ? candidate.title : declared.title],
    ...[
      "subject",
      "object",
      "possessiveDeterminer",
      "possessivePronoun",
      "reflexive",
      "verbAgreement",
    ].map((key) => [key, chosen[key]]),
  ]);
}

export const candidateBindings = Object.freeze({
  candidateVerb: Object.freeze({
    role: "candidate",
    locale: "en",
    feature: "verbAgreement",
  }),
});

/** Explicit per-role envelope used by the sample sentence, not hidden renderer state. */
export const candidateEnvelope = (candidate, declared = fallback) => ({
  participants: { candidate },
  fallbacks: { candidate: declared },
  bindings: candidateBindings,
  fallback: "The candidate is ready.",
});

/** Check an intentionally narrow, literal-markup/string-selector authoring subset. */
export function checkedMessage(source, bindings = candidateBindings) {
  if (source.length > 65536) throw new Error("Message limit");
  const model = parseMessage(source);
  validate(model);
  const ids = new Set();
  let nodes = 0;
  if (model.declarations.length > 8 || (model.variants?.length ?? 0) > 64)
    throw new Error("Message limit");
  visit(model, {
    node() {
      if (++nodes > 4096) throw new Error("Message limit");
    },
    declaration(node) {
      if (node.type !== "input" || !Object.hasOwn(bindings, node.name))
        throw new Error("Undeclared binding");
    },
    value(node) {
      if (node.type === "variable" && !Object.hasOwn(bindings, node.name))
        throw new Error("Undeclared binding");
    },
    functionRef(node) {
      if (!vocabulary.functions.includes(node.name) || node.options)
        throw new Error("Unsupported function");
    },
    pattern(pattern) {
      const stack = [];
      for (const part of pattern) {
        if (part?.type !== "markup") continue;
        if (part.kind === "open") {
          if (stack.length)
            throw new Error("Nested variable spans unsupported");
          stack.push(part.name);
        } else if (part.kind === "close" && stack.pop() !== part.name)
          throw new Error("Unbalanced markup");
      }
      if (stack.length) throw new Error("Unbalanced markup");
    },
    markup(node) {
      const options = node.options ?? {};
      if (Object.values(options).some((value) => value.type !== "literal"))
        throw new Error("Dynamic markup option");
      const id = options["u:id"]?.value;
      if (node.kind !== "close") {
        if (!idPattern.test(id ?? "") || ids.has(id))
          throw new Error("Invalid identity");
        ids.add(id);
      }
      if (node.name === "person" && node.kind === "standalone") {
        if (
          Object.keys(options).some(
            (key) => !vocabulary.personOptions.includes(key),
          ) ||
          !roles.has(options.role?.value) ||
          !forms.has(options.form?.value) ||
          ![undefined, "sentence"].includes(options.capitalization?.value)
        )
          throw new Error("Invalid person reference");
        if (options.form.value === "address") {
          if (
            !Object.hasOwn(vocabulary.labels, options.label?.value) ||
            vocabulary.labels[options.label.value] !== options.role.value ||
            !vocabulary.titles.includes(options.authoredTitle?.value) ||
            options.sourceLocale?.value !== "en"
          )
            throw new Error("Invalid address reference");
        } else if (
          options.label ||
          options.authoredTitle ||
          options.sourceLocale
        )
          throw new Error("Address options on a pronoun");
      } else if (
        node.name === "variable" &&
        ["open", "close"].includes(node.kind)
      ) {
        if (
          Object.keys(options).some((key) => key !== "u:id") ||
          (node.kind === "close" && Object.keys(options).length)
        )
          throw new Error("Invalid variable span");
      } else throw new Error("Unsupported markup");
    },
  });
  return model;
}

/** Render to typed parts; return the full message fallback on any formatter error. */
export function render(source, envelope) {
  const {
    participants,
    fallbacks,
    bindings,
    fallback: messageFallback,
  } = envelope;
  if (typeof messageFallback !== "string" || !messageFallback)
    throw new Error("Invalid message fallback");
  const languages = Object.create(null);
  // Invalid author declarations are setup/programming errors, not ordinary message fallback.
  for (const [role, declared] of Object.entries(fallbacks))
    languages[role] = selectLanguageSet(
      Object.hasOwn(participants, role) ? participants[role] : undefined,
      declared,
    );
  const roleSet = (role) => {
    if (!Object.hasOwn(languages, role))
      throw new Error("Missing role declaration");
    return languages[role];
  };
  try {
    const inputs = Object.create(null);
    for (const [name, binding] of Object.entries(bindings)) {
      if (
        !/^[A-Za-z][A-Za-z0-9]*$/.test(name) ||
        binding.locale !== "en" ||
        binding.feature !== "verbAgreement"
      )
        throw new Error("Invalid input binding");
      inputs[name] = roleSet(binding.role).verbAgreement;
    }
    const model = checkedMessage(source, bindings);
    const parts = new MessageFormat("en", model).formatToParts(
      inputs,
      (error) => {
        throw error;
      },
    );
    const output = [];
    let variable = false;
    for (const part of parts) {
      if (part.type === "markup") {
        if (part.name === "person") {
          const language = roleSet(part.options.role);
          if (part.options.form === "address") {
            output.push(
              ...renderAddress(
                {
                  id: part.id,
                  label: part.options.label,
                  capitalization: part.options.capitalization,
                },
                language,
                fallbacks[part.options.role],
              ),
            );
            continue;
          }
          let text = language[part.options.form];
          text = capitalize(text, part.options.capitalization);
          output.push({ text, variable: true, id: part.id });
        } else variable = part.kind === "open";
      } else if (part.type === "text")
        output.push({ text: part.value, variable });
      else throw new Error("Unexpected formatted part");
    }
    return { parts: output };
  } catch {
    return {
      parts: [{ text: messageFallback, variable: false }],
      diagnostic: "message-error",
    };
  }
}

export function roundtrip(source) {
  const model = checkedMessage(source);
  const json = JSON.stringify(model);
  const restored = JSON.parse(json);
  validate(restored);
  return { json, source: stringifyMessage(restored) };
}

/** CST-owned spans allow identity folding without matching literal lookalikes. */
export function identitySpans(source) {
  const cst = parseCST(source);
  if (cst.errors.length) throw new Error("Invalid source");
  const spans = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.equals && node.name?.map((part) => part.value).join("") === "u:id")
      spans.push({
        from: node.value.start + (node.value.quoted ? 1 : 0),
        to: node.value.end - (node.value.quoted ? 1 : 0),
        id: node.value.value,
      });
    for (const value of Object.values(node))
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") walk(value);
  };
  walk(cst);
  return spans;
}

const labels = Object.keys(vocabulary.labels).sort(
  (a, b) => b.length - a.length,
);
const shortcut = new RegExp(
  `(?<![\\p{L}\\p{N}\\p{M}_'’])(?<title>Frater|Soror) (?<label>${labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:#(?<id>[A-Za-z0-9-]+))?(?![\\p{L}\\p{N}\\p{M}_'’#-])`,
  "gu",
);

/** Text-token-only probe: production adoption still needs the v2 codec/editor adapter. */
export function addresses(text, allocate) {
  const output = [];
  let cursor = 0;
  for (const match of text.matchAll(shortcut)) {
    const { title, label, id } = match.groups;
    if (id !== undefined && !idPattern.test(id)) continue;
    if (match.index > cursor) output.push(text.slice(cursor, match.index));
    output.push({
      id: id ?? allocate(),
      title,
      label,
      role: vocabulary.labels[label],
    });
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) output.push(text.slice(cursor));
  return output;
}

export const printAddresses = (parts) =>
  parts
    .map((part) =>
      typeof part === "string"
        ? part
        : `${part.title} ${part.label}#${part.id}`,
    )
    .join("");

/** Address output keeps the office label static while emphasizing the chosen title. */
export function renderAddress(address, candidate, declared = fallback) {
  const language = selectLanguageSet(candidate, declared);
  return [
    {
      text: capitalize(language.title, address.capitalization),
      variable: true,
      id: address.id,
    },
    { text: `${language.title ? " " : ""}${address.label}`, variable: false },
  ];
}

function capitalize(text, mode) {
  const first = [...text][0] ?? "";
  return mode === "sentence"
    ? first.toLocaleUpperCase("en") + text.slice(first.length)
    : text;
}

export const sentence = `.input {$candidateVerb :string}
.match $candidateVerb
singular-verb {{{#person role=candidate form=subject capitalization=sentence u:id=Subject000000001 /} {#variable u:id=Verb000000000001}is{/variable} ready.}}
plural-verb {{{#person role=candidate form=subject capitalization=sentence u:id=Subject000000002 /} {#variable u:id=Verb000000000002}are{/variable} ready.}}
* {{The candidate is ready.}}`;

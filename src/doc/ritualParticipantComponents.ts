import {
  createEnglishParticipantSettings,
  type EnglishParticipantSettings,
  parseEnglishParticipantSettings,
  participantPronounForms,
} from "./ritualParticipants";

/** A complete grammar choice without an implied personal title. */
export type EnglishParticipantPronouns = Omit<
  EnglishParticipantSettings,
  "title"
>;
const keys = new Set<string>([...participantPronounForms, "verbAgreement"]);
const validationGrammar = Object.freeze({
  subject: "they",
  object: "them",
  possessiveDeterminer: "their",
  possessivePronoun: "theirs",
  reflexive: "themself",
  verbAgreement: "plural-verb",
});

/** Reuse the frozen compiler's literal validation; the fixed grammar witness never escapes. */
export function parseEnglishParticipantTitle(value: unknown): string | null {
  return (
    parseEnglishParticipantSettings({ ...validationGrammar, title: value })
      ?.title ?? null
  );
}

/** Exactly six own data fields, validated by the unchanged complete-language parser. */
export function parseEnglishParticipantPronouns(
  value: unknown,
): EnglishParticipantPronouns | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  const ownKeys = Reflect.ownKeys(value);
  if (
    (proto !== Object.prototype && proto !== null) ||
    ownKeys.length !== keys.size ||
    ownKeys.some((key) => {
      if (typeof key !== "string" || !keys.has(key)) return true;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable !== true || !Object.hasOwn(descriptor, "value")
      );
    })
  )
    return null;
  // A neutral valid title satisfies the frozen whole-object API, not a user choice.
  const parsed = parseEnglishParticipantSettings({
    title: "Participant",
    ...value,
  });
  if (!parsed) return null;
  const { title: _title, ...grammar } = parsed;
  return Object.freeze(grammar);
}

/** Presets populate grammar only; the neutral validation title is always discarded. */
export function createEnglishParticipantPronouns(options: {
  preset: Parameters<typeof createEnglishParticipantSettings>[0]["preset"];
  reflexive?: string;
}): EnglishParticipantPronouns {
  const { title: _title, ...grammar } = createEnglishParticipantSettings({
    ...options,
    title: "Participant",
  });
  return Object.freeze(grammar);
}

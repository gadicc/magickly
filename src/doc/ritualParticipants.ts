import { canonicalRole } from "./ritualRoles";
import { hasVisibleRitualText, isWellFormedRitualText } from "./ritualUnicode";

export const participantPronounForms = [
  "subject",
  "object",
  "possessiveDeterminer",
  "possessivePronoun",
  "reflexive",
] as const;
export type ParticipantPronounForm = (typeof participantPronounForms)[number];
export type ParticipantForm = ParticipantPronounForm | "title" | "address";
export type EnglishVerbAgreement = "singular-verb" | "plural-verb";

/** First-release language data. Title is independent from the coupled pronoun/agreement bundle. */
export interface EnglishParticipantSettings {
  readonly title: string;
  readonly subject: string;
  readonly object: string;
  readonly possessiveDeterminer: string;
  readonly possessivePronoun: string;
  readonly reflexive: string;
  readonly verbAgreement: EnglishVerbAgreement;
}

/** Maps contain canonical role keys and already-selected participant language data, not account profiles. */
export interface ParticipantLayers {
  temple?: Readonly<Record<string, unknown>>;
  ritual?: Readonly<Record<string, unknown>>;
  ceremony?: Readonly<Record<string, unknown>>;
  local?: Readonly<Record<string, unknown>>;
}

/** Ephemeral resolver output; renderers accept only objects materialized by this module, not deserialized copies. */
export interface ResolvedEnglishParticipant {
  readonly role: string;
  readonly settings: EnglishParticipantSettings;
  readonly source: keyof ParticipantLayers | "document";
  readonly issues: readonly (
    | "unassigned"
    | "title-fallback"
    | "pronoun-fallback"
  )[];
}

/** Inline data; authoredTitle/sourceLocale preserve source spelling and never override the selected title. */
export type ParticipantReference = {
  role: string;
  capitalization?: "none" | "sentence";
} & (
  | { form: ParticipantPronounForm | "title" }
  | {
      form: "address";
      label: string;
      authoredTitle: string;
      sourceLocale: "en";
    }
);

/** Safe text parts. The rendering boundary supplies markup and bidi isolation, never parses this as HTML. */
export interface ParticipantDisplayPart {
  readonly text: string;
  readonly variable: boolean;
}

const settingKeys = new Set<string>([
  "title",
  ...participantPronounForms,
  "verbAgreement",
]);
const componentForms = new Set<string>(["title", ...participantPronounForms]);
const layerNames = ["local", "ceremony", "ritual", "temple"] as const;
const resolvedParticipants = new WeakSet<object>();
const preparedLayers = new WeakSet<object>();
const validRole = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z][A-Za-z0-9]*$/.test(value);

function dataRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return (
    (proto === Object.prototype || proto === null) &&
    Reflect.ownKeys(value).every(
      (key) =>
        typeof key === "string" &&
        Object.getOwnPropertyDescriptor(value, key)?.enumerable === true &&
        Object.hasOwn(
          Object.getOwnPropertyDescriptor(value, key) ?? {},
          "value",
        ),
    )
  );
}

function word(value: unknown): value is string {
  return (
    typeof value === "string" &&
    isWellFormedRitualText(value) &&
    value.length <= 256 &&
    value.length > 0 &&
    value.trim() === value &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) &&
    hasVisibleRitualText(value)
  );
}

function settingsRecord(value: unknown): value is Record<string, unknown> {
  return (
    dataRecord(value) && Object.keys(value).every((key) => settingKeys.has(key))
  );
}

function pronouns(
  value: unknown,
): Omit<EnglishParticipantSettings, "title"> | null {
  if (
    !settingsRecord(value) ||
    !participantPronounForms.every(
      (key) => Object.hasOwn(value, key) && word(value[key]),
    ) ||
    !Object.hasOwn(value, "verbAgreement") ||
    (value.verbAgreement !== "singular-verb" &&
      value.verbAgreement !== "plural-verb")
  )
    return null;
  const forms = Object.fromEntries(
    participantPronounForms.map((key) => [key, value[key]]),
  ) as Record<ParticipantPronounForm, string>;
  return { ...forms, verbAgreement: value.verbAgreement };
}

/** Strict author/persistence boundary: requires exactly one complete English language set. */
export function parseEnglishParticipantSettings(
  value: unknown,
): EnglishParticipantSettings | null {
  const grammar = pronouns(value);
  if (
    !grammar ||
    !settingsRecord(value) ||
    !Object.hasOwn(value, "title") ||
    !word(value.title)
  )
    return null;
  return Object.freeze({ title: value.title, ...grammar });
}

const pronounPresets = {
  he: {
    subject: "he",
    object: "him",
    possessiveDeterminer: "his",
    possessivePronoun: "his",
    reflexive: "himself",
    verbAgreement: "singular-verb",
  },
  she: {
    subject: "she",
    object: "her",
    possessiveDeterminer: "her",
    possessivePronoun: "hers",
    reflexive: "herself",
    verbAgreement: "singular-verb",
  },
  they: {
    subject: "they",
    object: "them",
    possessiveDeterminer: "their",
    possessivePronoun: "theirs",
    reflexive: "themself",
    verbAgreement: "plural-verb",
  },
} as const;

/** Title must be chosen explicitly; choosing a pronoun preset never invents an honorific. */
export function createEnglishParticipantSettings(options: {
  title: string;
  preset: keyof typeof pronounPresets;
  reflexive?: string;
}): EnglishParticipantSettings {
  if (!Object.hasOwn(pronounPresets, options.preset))
    throw new TypeError("Unknown pronoun preset");
  const result = parseEnglishParticipantSettings({
    ...pronounPresets[options.preset],
    title: options.title,
    ...(options.reflexive === undefined
      ? {}
      : { reflexive: options.reflexive }),
  });
  if (!result) throw new TypeError("Invalid participant settings");
  return result;
}

/** Validate and own one immutable layer snapshot, including when a view uses no roles. */
export function prepareParticipantLayers(
  layers: ParticipantLayers,
): ParticipantLayers {
  if (preparedLayers.has(layers)) return layers;
  if (
    !dataRecord(layers) ||
    Object.keys(layers).some(
      (key) => !layerNames.includes(key as keyof ParticipantLayers),
    )
  )
    throw new TypeError("Invalid participant layers");
  // A malformed lower layer cannot hide behind an otherwise valid higher override.
  for (const name of layerNames) {
    const layer = Object.hasOwn(layers, name) ? layers[name] : undefined;
    if (layer === undefined) continue;
    if (!dataRecord(layer)) throw new TypeError("Invalid participant layer");
    for (const [key, binding] of Object.entries(layer)) {
      if (!validRole(key) || canonicalRole(key) !== key)
        throw new TypeError("Invalid participant role");
      if (binding == null) continue;
      if (!settingsRecord(binding))
        throw new TypeError("Invalid participant binding");
      for (const [field, value] of Object.entries(binding)) {
        const missing =
          value == null ||
          (typeof value === "string" && /^\p{Zs}*$/u.test(value));
        if (missing) continue;
        if (
          field === "verbAgreement"
            ? value !== "singular-verb" && value !== "plural-verb"
            : !word(value)
        )
          throw new TypeError("Invalid participant binding");
      }
    }
  }
  const owned: ParticipantLayers = Object.freeze(
    Object.fromEntries(
      Object.entries(layers).map(([name, layer]) => [
        name,
        layer === undefined
          ? undefined
          : Object.freeze(
              Object.fromEntries(
                Object.entries(layer as Record<string, unknown>).map(
                  ([role, binding]) => [
                    role,
                    binding == null
                      ? binding
                      : Object.freeze({
                          ...(binding as Record<string, unknown>),
                        }),
                  ],
                ),
              ),
            ),
      ]),
    ),
  );
  preparedLayers.add(owned);
  return owned;
}

/** Resolve one role in a fixed precedence order, reporting any component fallback without mutating inputs. */
export function resolveEnglishParticipant(
  role: string,
  declared: EnglishParticipantSettings,
  layers: ParticipantLayers = {},
): ResolvedEnglishParticipant {
  const fallback = parseEnglishParticipantSettings(declared);
  if (!fallback)
    throw new TypeError("Invalid participant fallback declaration");
  if (!validRole(role)) throw new TypeError("Invalid participant role");
  layers = prepareParticipantLayers(layers);
  const key = canonicalRole(role);
  let source: ResolvedEnglishParticipant["source"] = "document";
  let selected: unknown;
  for (const name of layerNames) {
    const layer = Object.hasOwn(layers, name) ? layers[name] : undefined;
    if (layer === undefined) continue;
    if (!dataRecord(layer)) throw new TypeError("Invalid participant layer");
    if (Object.hasOwn(layer, key)) {
      source = name;
      selected = layer[key];
      break;
    }
  }
  const candidate = settingsRecord(selected) ? selected : null;
  const grammar = pronouns(candidate);
  const title =
    candidate && Object.hasOwn(candidate, "title") && word(candidate.title)
      ? candidate.title
      : null;
  const issues: ResolvedEnglishParticipant["issues"][number][] =
    source === "document" || selected == null
      ? ["unassigned"]
      : [
          ...(title === null ? ["title-fallback" as const] : []),
          ...(grammar === null ? ["pronoun-fallback" as const] : []),
        ];
  const result: ResolvedEnglishParticipant = Object.freeze({
    role: key,
    settings: Object.freeze({
      ...fallback,
      ...grammar,
      title: title ?? fallback.title,
    }),
    source,
    issues: Object.freeze(issues),
  });
  resolvedParticipants.add(result);
  return result;
}

/** Validate reference attributes independently from the document/role declaration lookup. */
export function parseParticipantReference(
  value: unknown,
): ParticipantReference | null {
  if (
    !dataRecord(value) ||
    !Object.hasOwn(value, "role") ||
    !validRole(value.role) ||
    !Object.hasOwn(value, "form")
  )
    return null;
  const capitalization = Object.hasOwn(value, "capitalization")
    ? value.capitalization
    : undefined;
  if (
    ![undefined, "none", "sentence"].includes(
      capitalization as string | undefined,
    )
  )
    return null;
  const common = {
    role: value.role,
    ...(capitalization === undefined
      ? {}
      : { capitalization: capitalization as "none" | "sentence" }),
  };
  const keys =
    value.form === "address"
      ? [
          "role",
          "form",
          "capitalization",
          "label",
          "authoredTitle",
          "sourceLocale",
        ]
      : ["role", "form", "capitalization"];
  if (Object.keys(value).some((key) => !keys.includes(key))) return null;
  if (value.form === "address") {
    if (
      !["label", "authoredTitle", "sourceLocale"].every((key) =>
        Object.hasOwn(value, key),
      ) ||
      !word(value.label) ||
      !word(value.authoredTitle) ||
      value.sourceLocale !== "en"
    )
      return null;
    return {
      ...common,
      form: "address",
      label: value.label,
      authoredTitle: value.authoredTitle,
      sourceLocale: "en",
    };
  }
  if (typeof value.form !== "string" || !componentForms.has(value.form))
    return null;
  return { ...common, form: value.form as ParticipantPronounForm | "title" };
}

/** Render an already validated reference as text with explicit variable provenance. */
export function participantReferenceParts(
  reference: ParticipantReference,
  participant: ResolvedEnglishParticipant,
): readonly ParticipantDisplayPart[] {
  if (!resolvedParticipants.has(participant))
    throw new TypeError("Participant must come from the resolver");
  const checked = parseParticipantReference(reference);
  if (!checked) throw new TypeError("Invalid participant reference");
  reference = checked;
  if (canonicalRole(reference.role) !== participant.role)
    throw new TypeError(
      "Participant reference role does not match its binding",
    );
  const settings = participant.settings;
  const value =
    reference.form === "address" ? settings.title : settings[reference.form];
  const first = [...value][0] ?? "";
  // English-only sentence-initial uppercasing; future locales need their own casing rules.
  const text =
    reference.capitalization === "sentence"
      ? first.toLocaleUpperCase("en") + value.slice(first.length)
      : value;
  return reference.form === "address"
    ? [
        { text, variable: true },
        { text: ` ${reference.label}`, variable: false },
      ]
    : [{ text, variable: true }];
}

/** Read a coupled selector feature from the same module-owned participant as its references. */
export function participantVerbAgreement(
  role: string,
  participant: ResolvedEnglishParticipant,
): EnglishVerbAgreement {
  if (
    !resolvedParticipants.has(participant) ||
    participant.role !== canonicalRole(role)
  )
    throw new TypeError("Participant selector role does not match its binding");
  return participant.settings.verbAgreement;
}

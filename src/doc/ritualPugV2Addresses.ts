import { isRitualNodeId } from "./ritualNodeIds";
import vocabulary from "./ritualPugV2Vocabulary.json";

/** Frozen source vocabulary; presentation labels and temple configuration are never parser inputs. */
export const RITUAL_PUG_V2_LABELS = Object.freeze({ ...vocabulary.labels });
const labels = Object.keys(RITUAL_PUG_V2_LABELS).sort(
  (a, b) => b.length - a.length,
);
const addresses = new RegExp(
  `(?<![\\p{L}\\p{N}\\p{M}_'’])(?<title>Frater|Soror) (?<label>${labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:#(?<id>[A-Za-z0-9-]+))?(?![\\p{L}\\p{N}\\p{M}_'’#-])`,
  "gu",
);
/** Exact text-token matches, shared by source parsing, visual input rules and identity folding. */
export function ritualPugV2Addresses(text: string) {
  return [...iterateRitualPugV2Addresses(text)];
}

/** Same frozen recognizer, consumed lazily by bounded clipboard conversion.
 * Stopping iteration does not scan or allocate the rest of a large paste.
 */
export function* iterateRitualPugV2Addresses(text: string) {
  for (const match of text.matchAll(addresses)) {
    const { title, label, id } = match.groups!;
    if (id !== undefined && !isRitualNodeId(id)) continue;
    yield {
      from: match.index,
      to: match.index + match[0].length,
      title,
      label,
      role: RITUAL_PUG_V2_LABELS[label as keyof typeof RITUAL_PUG_V2_LABELS],
      ...(id === undefined
        ? {}
        : { id, idOffset: match.index + match[0].indexOf("#") }),
    };
  }
}

/** Canonical source/visual address attributes; the metadata owner supplies IDs. */
export function ritualPugV2AddressAttrs(
  match: Pick<
    ReturnType<typeof ritualPugV2Addresses>[number],
    "role" | "label" | "title"
  >,
) {
  return {
    role: match.role,
    form: "address",
    label: match.label,
    authoredTitle: match.title,
    sourceLocale: "en",
  } as const;
}

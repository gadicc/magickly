import { parseRitualMessageJson, ritualMessageInlines } from "./ritualMessage";
import {
  type ParticipantReference,
  parseParticipantReference,
} from "./ritualParticipants";
import { readRitualReaderV2 } from "./ritualReaderV2";
import { canonicalRole } from "./ritualRoles";
import type { RitualV2Json } from "./semanticV2";

/** A role needs a title independently from the complete English grammar bundle. */
export interface RitualParticipantBindingRequirement {
  readonly role: string;
  readonly title: boolean;
  readonly grammar: boolean;
}

/** Required inputs only, with no authored fallback text, prose, identities or source nodes. */
export interface RitualParticipantBindingSchema {
  readonly version: 1;
  readonly locale: "en";
  readonly roles: readonly RitualParticipantBindingRequirement[];
}
const owned = new WeakSet<object>();
function record(
  value: RitualV2Json,
): value is { readonly [key: string]: RitualV2Json } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Derive requirements only after the unchanged reader validates the entire exact
 * output. Message branches and agreement inputs all count; hall-owned subtrees
 * and unused fallback declarations do not. This grants no content/context access.
 */
export function readRitualParticipantBindingSchema(
  contentJson: unknown,
): RitualParticipantBindingSchema | null {
  const profile = readRitualReaderV2(contentJson);
  if (!profile) return null;
  try {
    const requirements = new Map<
      string,
      { role: string; title: boolean; grammar: boolean }
    >();
    const requireRole = (role: string) => {
      const key = canonicalRole(role);
      let entry = requirements.get(key);
      if (!entry) {
        entry = { role: key, title: false, grammar: false };
        requirements.set(key, entry);
      }
      return entry;
    };
    const reference = (value: ParticipantReference) => {
      const entry = requireRole(value.role);
      if (value.form === "title" || value.form === "address")
        entry.title = true;
      else entry.grammar = true;
    };
    const visit = (nodes: readonly RitualV2Json[]) => {
      for (const node of nodes) {
        if (!record(node)) continue;
        if (node.type === "gdHall") continue;
        if (node.type === "person") {
          const { type: _type, referenceId: _id, ...attrs } = node;
          const parsed = parseParticipantReference(attrs);
          if (!parsed) throw new TypeError("Invalid participant reference");
          reference(parsed);
          continue;
        } else if (node.type === "message") {
          const message = parseRitualMessageJson(JSON.stringify(node.message));
          if (!message) throw new TypeError("Invalid participant message");
          if (message.model.type !== "message") {
            for (const selector of message.model.selectors) {
              const binding = message.bindings[selector.name];
              requireRole(binding.role).grammar = true;
            }
          }
          for (const inline of ritualMessageInlines(message))
            if (inline.kind === "person") reference(inline.reference);
          continue;
        }
        if (Array.isArray(node.children)) visit(node.children);
      }
    };
    visit(profile.children);
    const schema: RitualParticipantBindingSchema = Object.freeze({
      version: 1,
      locale: "en",
      roles: Object.freeze(
        [...requirements.values()]
          .sort((a, b) => (a.role < b.role ? -1 : a.role > b.role ? 1 : 0))
          .map((value) => Object.freeze(value)),
      ),
    });
    owned.add(schema);
    return schema;
  } catch {
    return null;
  }
}

/** Stable ASCII-role representation for a later hash; serialized objects must be re-derived from their output. */
export function serializeRitualParticipantBindingSchema(
  schema: RitualParticipantBindingSchema,
): string {
  if (!owned.has(schema))
    throw new TypeError("Unvalidated participant binding schema");
  return JSON.stringify(schema);
}

import type { TempleDefaultRole } from "../temples/participantDefaults";
import type { ParticipantLayers } from "./ritualParticipants";

/** Flatten only owned required components into the existing independent title/whole-grammar resolver layer. */
export function templeContextLayer(
  roles: readonly TempleDefaultRole[] | null,
): NonNullable<ParticipantLayers["temple"]> {
  const layer: Record<string, unknown> = Object.create(null);
  for (const role of roles ?? []) {
    if (role.binding.kind !== "holder") continue;
    const value = {
      ...(role.needs.title &&
      role.binding.title !== null &&
      role.binding.title !== undefined
        ? { title: role.binding.title }
        : {}),
      ...(role.needs.grammar && role.binding.pronouns
        ? role.binding.pronouns
        : {}),
    };
    if (Object.keys(value).length) layer[role.role] = Object.freeze(value);
  }
  return Object.freeze(layer);
}

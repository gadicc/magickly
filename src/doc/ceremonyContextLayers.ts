import { isAcceptedCeremonyContextResponse } from "../offline/ceremonyContextTransport";
import {
  type RitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "./ritualParticipantBindings";
import {
  type ParticipantLayers,
  prepareParticipantLayers,
} from "./ritualParticipants";

/** Whole-role ceremony projection only; consumers obtain current authority from memory.layer(now). */
export type CeremonyContextLayer = NonNullable<ParticipantLayers["ceremony"]>;

/** Project a real accepted payload against this reading's owned requirements; this is not a lease grant. */
export function ceremonyContextLayer(
  reply: unknown,
  schema: RitualParticipantBindingSchema,
): CeremonyContextLayer | null {
  try {
    if (!isAcceptedCeremonyContextResponse(reply) || reply.kind !== "available")
      return null;
    serializeRitualParticipantBindingSchema(schema);
    const roles = reply.payload.roles;
    if (roles.length !== schema.roles.length) return null;
    const layer: Record<string, unknown> = Object.create(null);
    for (let i = 0; i < roles.length; i++) {
      const role = roles[i],
        required = schema.roles[i];
      if (
        role.role !== required.role ||
        role.needs.title !== required.title ||
        role.needs.grammar !== required.grammar
      )
        return null;
      // A present empty binding stops lower ritual/current-temple fallthrough.
      layer[role.role] = Object.freeze(
        role.binding.kind === "fallback"
          ? {}
          : {
              ...(required.title && role.binding.title != null
                ? { title: role.binding.title }
                : {}),
              ...(required.grammar && role.binding.pronouns
                ? role.binding.pronouns
                : {}),
            },
      );
    }
    const frozen = Object.freeze(layer);
    // The payload and rendering boundaries have independent validators.
    prepareParticipantLayers({ ceremony: frozen });
    return frozen;
  } catch {
    return null;
  }
}

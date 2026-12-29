import {
  type RitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "./ritualParticipantBindings";

/** Separate identity domain: office meaning follows roles, not language forms or content bytes. */
export const OFFICE_MAPPING_APPLICABILITY_DOMAIN =
  "magickli/ritual-office-mapping/applicability/v1\n";

/**
 * Canonical role-key identity from an owned validated output schema. A new
 * pronoun/title reference for an existing role does not invalidate its office.
 * Hash the returned bytes under OFFICE_MAPPING_APPLICABILITY_DOMAIN on server.
 */
export function serializeRitualOfficeMappingApplicability(
  schema: RitualParticipantBindingSchema,
): string {
  serializeRitualParticipantBindingSchema(schema);
  return JSON.stringify({
    extractorVersion: schema.version,
    locale: schema.locale,
    roles: schema.roles.map(({ role }) => role),
  });
}

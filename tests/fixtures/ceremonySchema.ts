import { readRitualParticipantBindingSchema } from "../../src/doc/ritualParticipantBindings";
import { createEnglishParticipantSettings } from "../../src/doc/ritualParticipants";

/** Synthetic real-reader requirements, including non-office roles; never member/ritual records. */
export function ceremonyProfile(
  requirements = [{ role: "candidate", title: true, grammar: true }],
) {
  let sequence = 0;
  const children = requirements.flatMap(({ role, title, grammar }) => [
    ...(title
      ? [
          {
            type: "person",
            referenceId: `Ceremony${String(++sequence).padStart(8, "0")}`,
            role,
            form: "title",
          },
        ]
      : []),
    ...(grammar
      ? [
          {
            type: "person",
            referenceId: `Ceremony${String(++sequence).padStart(8, "0")}`,
            role,
            form: "subject",
          },
        ]
      : []),
  ]);
  const source = JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: Object.fromEntries(
      requirements.map(({ role }) => [
        role,
        createEnglishParticipantSettings({ title: "Frater", preset: "he" }),
      ]),
    ),
    children,
  });
  const schema = readRitualParticipantBindingSchema(source);
  if (!schema) throw new Error("Invalid synthetic ceremony schema");
  return { source, schema };
}

/** Existing schema-only callers retain the same real-reader fixture. */
export function ceremonySchema(
  requirements?: Parameters<typeof ceremonyProfile>[0],
) {
  return ceremonyProfile(requirements).schema;
}

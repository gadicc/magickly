import { describe, expect, it } from "vitest";
import { createRitualMessage } from "./ritualMessage";
import { createRitualNodeId } from "./ritualNodeIds";
import {
  readRitualParticipantBindingSchema,
  serializeRitualParticipantBindingSchema,
} from "./ritualParticipantBindings";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "./ritualReaderV2";

const fallback = () =>
  createEnglishParticipantSettings({ title: "Frater", preset: "he" });
const person = (role: string, form: string) => ({
  type: "person",
  referenceId: createRitualNodeId(),
  role,
  form,
});
const profile = (children: unknown[], roles = ["stolistes"]) =>
  JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: Object.fromEntries(
      roles.map((role) => [role, fallback()]),
    ),
    children,
  });

describe("required participant schema from actual validated reader output", () => {
  it.each([
    "title",
    "address",
    "subject",
    "object",
    "possessiveDeterminer",
    "possessivePronoun",
    "reflexive",
  ])("extracts only the required component for %s", (form) => {
    const ref =
      form === "address"
        ? {
            ...person("stolistes", form),
            label: "Stolistes",
            authoredTitle: "Frater",
            sourceLocale: "en",
          }
        : person("stolistes", form);
    expect(
      readRitualParticipantBindingSchema(
        profile([ref], ["stolistes", "unused"]),
      )?.roles,
    ).toEqual([
      {
        role: "stolistes",
        title: form === "title" || form === "address",
        grammar: form !== "title" && form !== "address",
      },
    ]);
  });
  it("unions components and aliases without a duplicate slot or unused declaration", () => {
    expect(
      readRitualParticipantBindingSchema(
        profile(
          [
            person("hiero", "title"),
            { type: "task", children: [person("hierophant", "subject")] },
          ],
          ["hierophant", "unused"],
        ),
      )?.roles,
    ).toEqual([{ role: "hierophant", title: true, grammar: true }]);
  });
  it("includes inputs and every message branch rather than only the selected variant", () => {
    const message = createRitualMessage(
      `.input {$verb :string}
.match $verb
singular-verb {{{#person role=stolistes form=title /} enters.}}
plural-verb {{{#person role=dadouchos form=subject /} enter.}}
* {{A participant enters.}}`,
      { verb: { role: "candidate", locale: "en", feature: "verbAgreement" } },
      "Synthetic fallback.",
    );
    const schema = readRitualParticipantBindingSchema(
      profile(
        [{ type: "message", referenceId: createRitualNodeId(), message }],
        ["candidate", "dadouchos", "stolistes", "unused"],
      ),
    );
    expect(schema?.roles).toEqual([
      { role: "candidate", title: false, grammar: true },
      { role: "dadouchos", title: false, grammar: true },
      { role: "stolistes", title: true, grammar: false },
    ]);
  });
  it("does not traverse hall-owned participant-looking data", () => {
    expect(
      readRitualParticipantBindingSchema(
        profile([
          { type: "gdHall", children: [person("notDeclared", "subject")] },
        ]),
      )?.roles,
    ).toEqual([]);
  });
  it("keeps canonical serialization independent of source order, IDs and fallback wording", () => {
    const a = readRitualParticipantBindingSchema(
      profile(
        [person("stolistes", "subject"), person("dadouchos", "title")],
        ["stolistes", "dadouchos"],
      ),
    )!;
    const b = readRitualParticipantBindingSchema(
      profile(
        [person("dadouchos", "title"), person("stolistes", "subject")],
        ["dadouchos", "stolistes"],
      ),
    )!;
    expect(serializeRitualParticipantBindingSchema(a)).toBe(
      serializeRitualParticipantBindingSchema(b),
    );
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.roles)).toBe(true);
    expect(Object.isFrozen(a.roles[0])).toBe(true);
    expect(JSON.stringify(a)).not.toContain("Frater");
    expect(() => serializeRitualParticipantBindingSchema({ ...a })).toThrow(
      TypeError,
    );
  });
  it.each([
    null,
    {},
    "[]",
    '{"version":2,"version":2}',
    profile([person("unknown", "title")]),
    profile([person("stolistes", "unknown")]),
  ])("refuses malformed or undeclared content %j", (value) => {
    expect(readRitualParticipantBindingSchema(value)).toBeNull();
  });
});

it("does not request personal grammar for a declared input no selector uses", () => {
  const message = createRitualMessage(
    ".input {$unused :string}\n{{A participant enters.}}",
    { unused: { role: "candidate", locale: "en", feature: "verbAgreement" } },
    "Synthetic fallback.",
  );
  expect(
    readRitualParticipantBindingSchema(
      profile(
        [{ type: "message", referenceId: createRitualNodeId(), message }],
        ["candidate"],
      ),
    )?.roles,
  ).toEqual([]);
});

// Differential witness: actual materialization must react to every extracted
// component, including references in a branch not selected by the first render.
it.each(["he", "they"] as const)(
  "matches renderer dependencies across %s agreement",
  (preset) => {
    const message = createRitualMessage(
      `.input {$verb :string}\n.match $verb\nsingular-verb {{{#person role=stolistes form=title /} enters.}}\nplural-verb {{{#person role=dadouchos form=subject /} enter.}}\n* {{Fallback.}}`,
      { verb: { role: "candidate", locale: "en", feature: "verbAgreement" } },
      "Synthetic fallback.",
    );
    const bytes = profile(
      [{ type: "message", referenceId: createRitualNodeId(), message }],
      ["candidate", "stolistes", "dadouchos"],
    );
    const schema = readRitualParticipantBindingSchema(bytes)!;
    const candidate = createEnglishParticipantSettings({
      title: "CandidateMarker",
      preset,
    });
    const stolistes = { ...fallback(), title: "TitleMarker" };
    const dadouchos = { ...fallback(), subject: "GrammarMarker" };
    const rendered = materializeRitualReaderV2(readRitualReaderV2(bytes)!, {
      local: { candidate, stolistes, dadouchos },
    });
    expect(rendered.diagnostics).toEqual([]);
    expect(JSON.stringify(rendered.document)).toContain(
      preset === "he" ? "TitleMarker" : "GrammarMarker",
    );
    expect(JSON.stringify(rendered.document)).not.toContain(
      preset === "he" ? "GrammarMarker" : "TitleMarker",
    );
    expect(schema.roles).toEqual([
      { role: "candidate", title: false, grammar: true },
      { role: "dadouchos", title: false, grammar: true },
      { role: "stolistes", title: true, grammar: false },
    ]);
  },
);

it("differentially accounts for every visible role/component sentinel and selector dependency", () => {
  const forms = [
    "subject",
    "object",
    "possessiveDeterminer",
    "possessivePronoun",
    "reflexive",
  ] as const;
  const roles = [
    "candidate",
    "stolistes",
    "dadouchos",
    "hegemon",
    "sentinel",
    "hallOnly",
  ];
  const marker = (role: string, field: string) => `${role}${field}Marker`;
  const local = Object.fromEntries(
    roles.map((role) => [
      role,
      {
        title: marker(role, "title"),
        ...Object.fromEntries(forms.map((form) => [form, marker(role, form)])),
        verbAgreement: "singular-verb",
      },
    ]),
  );
  const grammarMarkup = forms
    .map((form) => `{#person role=dadouchos form=${form} /}`)
    .join(" ");
  const message = createRitualMessage(
    `.input {$verb :string}\n.match $verb\nsingular-verb {{SingularWitness {#person role=stolistes form=title /}}}\nplural-verb {{PluralWitness ${grammarMarkup}}}\n* {{Fallback.}}`,
    { verb: { role: "candidate", locale: "en", feature: "verbAgreement" } },
    "Synthetic fallback.",
  );
  const bytes = profile(
    [
      {
        type: "task",
        children: [
          person("sentinel", "title"),
          {
            ...person("sentinel", "address"),
            label: "Sentinel",
            authoredTitle: "Frater",
            sourceLocale: "en",
          },
          ...forms.map((form) => person("hegemon", form)),
        ],
      },
      { type: "message", referenceId: createRitualNodeId(), message },
      {
        type: "gdHall",
        children: [
          person("hallOnly", "title"),
          ...forms.map((form) => person("hallOnly", form)),
        ],
      },
    ],
    roles,
  );
  const schema = readRitualParticipantBindingSchema(bytes)!;
  expect(schema).not.toBeNull();
  const output = (["singular-verb", "plural-verb"] as const).map(
    (verbAgreement) => {
      const rendered = materializeRitualReaderV2(readRitualReaderV2(bytes)!, {
        local: { ...local, candidate: { ...local.candidate, verbAgreement } },
      });
      expect(rendered.diagnostics).toEqual([]);
      return JSON.stringify(rendered.document);
    },
  );
  expect(output[0]).toContain("SingularWitness");
  expect(output[0]).not.toContain("PluralWitness");
  expect(output[1]).toContain("PluralWitness");
  expect(output[1]).not.toContain("SingularWitness");
  const all = output.join("\n"),
    actual = new Set<string>();
  for (const role of roles) {
    if (all.includes(marker(role, "title"))) actual.add(`${role}:title`);
    if (forms.some((form) => all.includes(marker(role, form))))
      actual.add(`${role}:grammar`);
  }
  // The selector's grammar is observed by its branch change, rather than by
  // displaying the bound pronouns. Its title and five forms must stay private.
  actual.add("candidate:grammar");
  for (const form of ["title", ...forms])
    expect(all).not.toContain(marker("candidate", form));
  const extracted = new Set(
    schema.roles.flatMap(({ role, title, grammar }) => [
      ...(title ? [`${role}:title`] : []),
      ...(grammar ? [`${role}:grammar`] : []),
    ]),
  );
  expect([...actual].sort()).toEqual([...extracted].sort());
  for (const role of ["dadouchos", "hegemon"])
    for (const form of forms) expect(all).toContain(marker(role, form));
  for (const role of ["stolistes", "sentinel"])
    for (const form of forms) expect(all).not.toContain(marker(role, form));
  for (const form of ["title", ...forms])
    expect(all).not.toContain(marker("hallOnly", form));
});

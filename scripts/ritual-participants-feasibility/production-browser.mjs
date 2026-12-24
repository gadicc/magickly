/** Synthetic browser parity checks against the actual production adapter. */
import {
  createRitualMessage,
  parseRitualMessageJson,
  printRitualMessage,
  ritualMessageParts,
} from "../../src/doc/ritualMessage.ts";
import {
  createEnglishParticipantSettings,
  resolveEnglishParticipant,
} from "../../src/doc/ritualParticipants.ts";

const he = createEnglishParticipantSettings({ title: "Frater", preset: "he" });
const she = createEnglishParticipantSettings({ title: "Soror", preset: "she" });
const they = createEnglishParticipantSettings({
  title: "Soror",
  preset: "they",
});
const bindings = {
  candidateVerb: { role: "candidate", locale: "en", feature: "verbAgreement" },
};
const source = `.input {$candidateVerb :string}
.match $candidateVerb
singular-verb {{{#person role=candidate form=subject capitalization=sentence /} {#variable}is{/variable} ready.}}
plural-verb {{{#person role=candidate form=subject capitalization=sentence /} {#variable}are{/variable} ready.}}
* {{The candidate is ready.}}`;
const fallback = "This message's whole fallback.";
const authored = createRitualMessage(source, bindings, fallback);
const message = parseRitualMessageJson(JSON.stringify(authored));
if (!message || printRitualMessage(message) !== printRitualMessage(authored))
  throw new Error("Production JSON/source identity parity failed");
const cases = [
  ...[
    ["he", he, "He is ready."],
    ["she", she, "She is ready."],
    ["they", they, "They are ready."],
    ["partial", { ...they, verbAgreement: undefined }, "He is ready."],
    ["missing-title", { ...they, title: undefined }, "They are ready."],
  ].map(([name, candidate, expected]) => ({
    name,
    message,
    expected,
    bold: 2,
    resolve: (role) =>
      resolveEnglishParticipant(role, he, { local: { candidate } }),
  })),
  {
    name: "address",
    message: createRitualMessage(
      "{#person role=stolistes form=address label=Stolistes authoredTitle=Frater sourceLocale=en /}",
      {},
      fallback,
    ),
    resolve: (role) =>
      resolveEnglishParticipant(role, he, {
        local: { stolistes: { ...she, reflexive: undefined } },
      }),
    expected: "Soror Stolistes",
    bold: 1,
  },
  {
    name: "different-roles",
    message: createRitualMessage(
      "{#person role=hierophant form=subject capitalization=sentence /} asks {#person role=candidate form=object /}.",
      {},
      fallback,
    ),
    resolve: (role) =>
      resolveEnglishParticipant(role, he, {
        local: { hierophant: she, candidate: they },
      }),
    expected: "She asks them.",
    bold: 2,
  },
  {
    name: "resolver-error",
    message,
    resolve: () => {
      throw new Error("Synthetic unavailable participant");
    },
    expected: fallback,
    bold: 0,
    diagnostic: "message-error",
  },
];
const results = [];
for (const item of cases) {
  const result = ritualMessageParts(item.message, item.resolve);
  const row = document.createElement("p");
  row.dataset.productionCase = item.name;
  for (const part of result.parts) {
    const element = document.createElement(part.variable ? "b" : "span");
    element.textContent = part.text;
    if (part.referenceId) element.dataset.referenceId = part.referenceId;
    row.append(element);
  }
  if (
    row.textContent !== item.expected ||
    row.querySelectorAll("b").length !== item.bold ||
    result.diagnostic !== item.diagnostic
  )
    throw new Error(`Production browser parity failed: ${item.name}`);
  document.body.append(row);
  results.push({ name: item.name, text: row.textContent });
}
const report = document.createElement("pre");
report.id = "production-results";
report.textContent = JSON.stringify({ passed: true, results }, null, 2);
document.body.append(report);
document.documentElement.dataset.productionProbe = "passed";

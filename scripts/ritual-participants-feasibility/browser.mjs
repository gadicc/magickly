import { candidateEnvelope, presets, render, sentence } from "./contract.mjs";

const cases = [
  ...[
    ["he", presets.he, "He is ready."],
    ["she", presets.she, "She is ready."],
    ["they", presets.they, "They are ready."],
    [
      "incomplete",
      { ...presets.they, verbAgreement: undefined },
      "He is ready.",
    ],
    ["missing-title", { ...presets.they, title: undefined }, "They are ready."],
  ].map(([name, settings, expected]) => ({
    name,
    source: sentence,
    envelope: candidateEnvelope(settings),
    expected,
    bold: 2,
  })),
  {
    name: "independent-title-address",
    expected: "Soror Stolistes",
    bold: 1,
    source:
      "{#person role=stolistes form=address label=Stolistes authoredTitle=Frater sourceLocale=en u:id=Address000000001 /}",
    envelope: {
      participants: { stolistes: { ...presets.she, reflexive: undefined } },
      fallbacks: { stolistes: presets.he },
      bindings: {},
      fallback: "Frater Stolistes",
    },
  },
  {
    name: "different-roles",
    expected: "She asks them.",
    bold: 2,
    source:
      "{#person role=hierophant form=subject capitalization=sentence u:id=AbCdEf0123456789 /} asks {#person role=candidate form=object u:id=BbCdEf0123456789 /}.",
    envelope: {
      participants: { hierophant: presets.she, candidate: presets.they },
      fallbacks: { hierophant: presets.he, candidate: presets.he },
      bindings: {},
      fallback: "The officer asks the candidate.",
    },
  },
  {
    name: "own-message-fallback",
    source: "{",
    expected: "This message's fallback.",
    bold: 0,
    envelope: {
      ...candidateEnvelope(presets.he),
      fallback: "This message's fallback.",
    },
    diagnostic: "message-error",
  },
];
const results = [];
for (const item of cases) {
  const row = document.createElement("p");
  row.dataset.case = item.name;
  const result = render(item.source, item.envelope);
  if (result.diagnostic !== item.diagnostic)
    throw new Error(`Unexpected diagnostic: ${item.name}`);
  for (const part of result.parts) {
    const element = document.createElement(part.variable ? "b" : "span");
    element.textContent = part.text;
    if (part.id) element.dataset.referenceId = part.id;
    row.append(element);
  }
  document.body.append(row);
  if (row.textContent !== item.expected)
    throw new Error(`Browser parity failed: ${item.name}`);
  if (row.querySelectorAll("b").length !== item.bold)
    throw new Error(`Variable emphasis failed: ${item.name}`);
  results.push({ name: item.name, text: row.textContent });
}
const report = document.createElement("pre");
report.id = "results";
report.textContent = JSON.stringify({ passed: true, results }, null, 2);
document.body.append(report);
document.documentElement.dataset.probe = "passed";

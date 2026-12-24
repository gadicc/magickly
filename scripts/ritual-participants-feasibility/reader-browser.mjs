/** Synthetic browser checks of the profile-2 runtime; no application activation. */
import { createRitualMessage } from "../../src/doc/ritualMessage.ts";
import { createEnglishParticipantSettings } from "../../src/doc/ritualParticipants.ts";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "../../src/doc/ritualReaderV2.ts";

const original = Object.getOwnPropertyDescriptor(
  String.prototype,
  "isWellFormed",
);
Object.defineProperty(String.prototype, "isWellFormed", {
  configurable: true,
  value() {
    throw new Error("Newer built-in must not be used");
  },
});
try {
  const he = createEnglishParticipantSettings({
    title: "Frater",
    preset: "he",
  });
  const she = createEnglishParticipantSettings({
    title: "Soror",
    preset: "she",
  });
  const they = createEnglishParticipantSettings({
    title: "Soror",
    preset: "they",
  });
  const message = createRitualMessage(
    `.input {$agreement :string}
.match $agreement
singular-verb {{{#person role=candidate form=subject capitalization=sentence /} {#variable}is{/variable} ready.}}
plural-verb {{{#person role=candidate form=subject capitalization=sentence /} {#variable}are{/variable} ready.}}
* {{The candidate is ready.}}`,
    {
      agreement: { role: "candidate", locale: "en", feature: "verbAgreement" },
    },
    "Complete fallback.",
  );
  const input = {
    version: 2,
    locale: "en",
    participantFallbacks: { candidate: he },
    children: [{ type: "message", referenceId: "Message000000001", message }],
  };
  const bytes = JSON.stringify(input),
    profile = readRitualReaderV2(bytes);
  if (!profile) throw new Error("Reader profile rejected");
  const results = [];
  const append = (row, node) => {
    if (node.type === "text")
      return row.append(document.createTextNode(node.value));
    if (!["b", "span"].includes(node.type))
      throw new Error("Unexpected materialized node");
    const child = document.createElement(node.type);
    if (node.dir) child.dir = node.dir;
    if (node.style)
      child.style.unicodeBidi = JSON.parse(node.style).unicodeBidi;
    for (const item of node.children ?? []) append(child, item);
    row.append(child);
  };
  for (const [name, candidate, expected] of [
    ["reader-he", he, "He is ready."],
    ["reader-she", she, "She is ready."],
    ["reader-they", they, "They are ready."],
    [
      "reader-incomplete-agreement",
      { ...they, verbAgreement: undefined },
      "He is ready.",
    ],
    [
      "reader-independent-title",
      { ...they, title: "Frater" },
      "They are ready.",
    ],
  ]) {
    const output = materializeRitualReaderV2(profile, { local: { candidate } }),
      row = document.createElement("p");
    row.dataset.readerCase = name;
    for (const node of output.document.children) append(row, node);
    if (
      row.textContent !== expected ||
      row.querySelectorAll("b").length !== 2 ||
      row.querySelectorAll('[dir="auto"]').length !== 2 ||
      JSON.stringify(profile) !== bytes
    )
      throw new Error(`Reader parity failed: ${name}`);
    document.body.append(row);
    results.push({ name, text: row.textContent });
  }
  const hall = {
    type: "gdHall",
    children: [{ type: "person", diagram: "candidate" }],
  };
  const hallProfile = readRitualReaderV2(
    JSON.stringify({ ...input, participantFallbacks: {}, children: [hall] }),
  );
  if (
    !hallProfile ||
    JSON.stringify(
      materializeRitualReaderV2(hallProfile).document.children[0],
    ) !== JSON.stringify(hall)
  )
    throw new Error("Hall dispatch escaped its namespace");
  results.push({ name: "reader-hall-stop" });
  if (
    readRitualReaderV2(
      JSON.stringify({
        ...input,
        participantFallbacks: {},
        children: [
          {
            type: "person",
            referenceId: "Person0000000001",
            role: "constructor",
            form: "subject",
          },
        ],
      }),
    )
  )
    throw new Error("Inherited fallback accepted");
  results.push({ name: "reader-own-fallback" });
  const address = readRitualReaderV2(
    JSON.stringify({
      ...input,
      children: [
        {
          type: "person",
          referenceId: "Person0000000001",
          role: "candidate",
          form: "address",
          label: "Candidate",
          authoredTitle: "Frater",
          sourceLocale: "en",
        },
      ],
    }),
  );
  const row = document.createElement("p");
  row.dataset.readerCase = "reader-escaped-address";
  for (const node of materializeRitualReaderV2(address, {
    local: { candidate: { title: "<script>unsafe</script>" } },
  }).document.children)
    append(row, node);
  if (
    row.textContent !== "<script>unsafe</script> Candidate" ||
    row.querySelector("script") ||
    row.querySelector("b").textContent.includes("Candidate")
  )
    throw new Error("Address was not safely materialized");
  document.body.append(row);
  results.push({ name: "reader-escaped-address", text: row.textContent });
  const empty = readRitualReaderV2(
    JSON.stringify({ ...input, participantFallbacks: {}, children: [] }),
  );
  let rejected = false;
  try {
    materializeRitualReaderV2(empty, { local: { candidate: { subject: 3 } } });
  } catch (error) {
    rejected = error instanceof TypeError;
  }
  if (!rejected) throw new Error("Empty view bypassed context validation");
  results.push({ name: "reader-empty-context-validation" });
  const large = readRitualReaderV2(
    JSON.stringify({
      ...input,
      children: Array.from({ length: 17_000 }, (_, index) => ({
        type: "person",
        referenceId: `Person${String(index).padStart(10, "0")}`,
        role: "candidate",
        form: "title",
      })),
    }),
  );
  const degraded = materializeRitualReaderV2(large, {
    local: { candidate: { title: "x".repeat(256) } },
  });
  if (
    degraded.diagnostics[0]?.code !== "output-limit" ||
    degraded.document.children.length !== 1 ||
    degraded.document.children[0].type !== "text"
  )
    throw new Error("Output limit did not degrade the whole view");
  results.push({ name: "reader-output-limit" });
  const report = document.createElement("pre");
  report.id = "reader-results";
  report.textContent = JSON.stringify({ passed: true, results }, null, 2);
  document.body.append(report);
  document.documentElement.dataset.readerProbe = "passed";
} finally {
  if (original)
    Object.defineProperty(String.prototype, "isWellFormed", original);
  else delete String.prototype.isWellFormed;
}

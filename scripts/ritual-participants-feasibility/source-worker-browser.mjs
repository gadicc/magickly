import { redo, redoDepth, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { basicSetup, EditorView } from "@uiw/react-codemirror";
import { createEnglishParticipantSettings } from "../../src/doc/ritualParticipants.ts";
import {
  captureRitualSourceIdentitySnapshot,
  ritualSourceIdentities,
  ritualSourceIdentityHistory,
} from "../../src/doc/ritualSourceIdentities.ts";
import { RitualSourceV2Client } from "../../src/doc/ritualSourceV2Client.ts";
import {
  ritualSourceV2Folding,
  seedRitualSourceV2FoldRanges,
} from "../../src/doc/ritualSourceV2Folding.ts";
import { applyRitualSourceV2Projection } from "../../src/doc/ritualSourceV2Projection.ts";

const output = document.createElement("pre");
output.id = "source-worker-result";
document.body.append(output);
const cases = [];
const assert = (ok, label) => {
  if (!ok) throw Error(label);
  cases.push(label);
};
const worker = new Worker("./source-worker.js", { type: "module" });
let workerError;
worker.addEventListener("error", (event) => {
  workerError = event.message;
});
const client = new RitualSourceV2Client(worker);
try {
  const settings = createEnglishParticipantSettings({
    title: "Frater",
    preset: "he",
  });
  const head = `//- magickli-ritual-pug 2\ndeclareParticipant#Declaration00001(role="stolistes",locale="en",settings=${JSON.stringify(settings)})/\n`;
  const invalid = await client.request(head + "note(incomplete=", []);
  assert(!invalid.ok, "incomplete source remains recoverable");
  const source = head + "note Ask Frater Stolistes for ${name} at 0=0 today.\n";
  const valid = await client.request(source, []);
  assert(
    valid.ok && valid.projection.baseSource === source,
    "same-origin worker parses Pug participant shortcuts",
  );
  assert(
    valid.ranges.length === 5,
    "worker returns only syntax-owned identity spans",
  );

  const host = document.createElement("div");
  host.setAttribute("aria-label", "Synthetic v2 source editor");
  document.body.append(host);
  const view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: source,
      extensions: [
        basicSetup({ foldGutter: false }),
        ritualSourceIdentityHistory,
        ritualSourceV2Folding(),
        EditorView.lineWrapping,
      ],
    }),
  });
  assert(
    applyRitualSourceV2Projection(
      view,
      valid.projection,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      true,
    ),
    "guarded minimal source insertions apply",
  );
  undo(view);
  assert(
    view.state.doc.toString() === source,
    "Undo removes written identity tokens",
  );
  const before = redoDepth(view.state);
  const unseeded = await client.request(view.state.doc.toString(), []);
  assert(
    unseeded.ok &&
      JSON.stringify(unseeded.projection.document) !==
        JSON.stringify(valid.projection.document),
    "negative control requires retained ownership hints",
  );
  const reparsed = await client.request(
    view.state.doc.toString(),
    ritualSourceIdentities(view.state),
  );
  assert(
    reparsed.ok &&
      JSON.stringify(reparsed.projection.document) ===
        JSON.stringify(valid.projection.document),
    "Undo retains semantic identities without visible ID text",
  );
  assert(
    applyRitualSourceV2Projection(
      view,
      reparsed.projection,
      captureRitualSourceIdentitySnapshot(view.state),
      () => true,
      false,
    ) &&
      redoDepth(view.state) === before &&
      before > 0 &&
      view.state.doc.toString() === source &&
      JSON.stringify(ritualSourceIdentities(view.state)) ===
        JSON.stringify(reparsed.projection.baseIdentities),
    "automatic parse after Undo preserves Redo",
  );
  redo(view);
  assert(
    view.state.doc.toString() === valid.projection.source,
    "Redo restores exact source bytes",
  );
  const blocked = view.state;
  assert(
    !applyRitualSourceV2Projection(
      view,
      valid.projection,
      captureRitualSourceIdentitySnapshot(blocked),
      () => false,
      true,
    ) && view.state === blocked,
    "wrong-generation projection never dispatches",
  );
  view.dispatch({
    effects: seedRitualSourceV2FoldRanges(
      valid.projection.source,
      valid.ranges,
    ),
  });
  assert(
    host.querySelectorAll(".ritual-folded-id").length === 5,
    "real EditorView folds worker-owned IDs with the installed basicSetup history",
  );

  const mf2 =
    head +
    [
      'message(bindings={"agreement":{"role":"stolistes","locale":"en","feature":"verbAgreement"}},fallback="Fallback").',
      "  .input {$agreement :string}",
      "  .match $agreement",
      "  singular-verb {{{#person role=stolistes form=subject /} {#variable}is{/variable} ready.}}",
      "  plural-verb {{{#person role=stolistes form=subject /} {#variable}are{/variable} ready.}}",
      "  * {{The officer is ready.}}",
      "",
    ].join("\n");
  const message = await client.request(mf2, []);
  assert(
    message.ok &&
      [...message.projection.source.matchAll(/u:id=/g)].length === 4,
    "worker materializes every MF2 variant",
  );

  let ticks = 0;
  const timer = setInterval(() => ticks++, 5);
  try {
    const bulky =
      head +
      Array.from(
        { length: 1500 },
        (_, i) => `note Line ${i} addresses Frater Stolistes.`,
      ).join("\n");
    const first = client.request(bulky, []).catch((error) => error.name);
    const second = client.request(source, []).catch((error) => error.name);
    const latest = client.request(mf2, []);
    assert(
      (await first) === "AbortError" && (await second) === "AbortError",
      "stale and queued snapshots are superseded",
    );
    assert((await latest).ok, "latest snapshot completes after stale work");
    assert(ticks > 0, "main thread continues while worker parses");
  } finally {
    clearInterval(timer);
  }
  output.textContent = JSON.stringify({ status: "passed", cases }, null, 2);
} catch (error) {
  output.textContent = JSON.stringify(
    { status: "failed", cases, error: String(error), workerError },
    null,
    2,
  );
} finally {
  client.dispose();
}

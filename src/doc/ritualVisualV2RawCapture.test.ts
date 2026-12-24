import { Schema } from "@tiptap/pm/model";
import { expect, it } from "vitest";
import { RITUAL_VISUAL_RECOVERY_MAX_BYTES } from "./ritualVisualRecoveryContract";
import { captureRitualVisualV2Raw } from "./ritualVisualV2Capture";
import { RITUAL_V2_LIMITS } from "./semanticV2";
import { ritualVisualV2Schema } from "./tiptapRitualV2";

const schema = ritualVisualV2Schema;
const textDoc = (value: string) =>
  schema.nodes.doc.create(
    null,
    schema.nodes.paragraph.create(null, schema.text(value)),
  );
it("returns frozen data only from an owned bare node without constructing an editor", () => {
  const node = textDoc("Synthetic words"),
    result = captureRitualVisualV2Raw(node);
  expect(result.durability).toBe("ready");
  expect(result.rawJson).toBe(result.recovery?.editorJson);
  expect(Object.isFrozen(result)).toBe(true);
  expect(result).not.toHaveProperty("rawNode");
  expect(result).not.toHaveProperty("document");
  expect(result).not.toHaveProperty("validation");
});
it("retains a cleared title as ready raw recovery without semantic authority", () => {
  const node = schema.nodes.doc.create(
    null,
    schema.nodes.ritualBlockV2.create(
      { id: "Head000000000001", tag: "title", attrs: {} },
      schema.nodes.paragraph.create(),
    ),
  );
  const result = captureRitualVisualV2Raw(node);
  expect(result.durability).toBe("ready");
  expect(result.recovery?.editorJson).toBe(result.rawJson);
});
it("retains exact overlimit raw text with no storable recovery envelope", () => {
  const value = "א".repeat(2_200_000),
    result = captureRitualVisualV2Raw(textDoc(value));
  expect(result.durability).toBe("capacity");
  expect(result.recovery).toBeNull();
  expect(JSON.parse(result.rawJson!).content[0].content[0].text).toBe(value);
});
it("retains an incomplete UTF16 scalar as exportable raw JSON, never ready recovery", () => {
  const value = "raw\ud800",
    result = captureRitualVisualV2Raw(textDoc(value));
  expect(result.durability).toBe("unrestorable");
  expect(result.recovery).toBeNull();
  expect(JSON.parse(result.rawJson!).content[0].content[0].text).toBe(value);
  expect(result.rawJson).toContain("\\ud800");
});
it("keeps duplicate identities raw and refuses their restoration without repair", () => {
  const atom = () =>
    schema.nodes.ritualAtomV2.create({
      id: "Rule000000000001",
      tag: "hr",
      attrs: {},
    });
  const node = schema.nodes.doc.create(null, [atom(), atom()]);
  const result = captureRitualVisualV2Raw(node);
  expect(result.durability).toBe("unrestorable");
  expect(result.recovery).toBeNull();
  expect(
    JSON.parse(result.rawJson!).content.map(
      (n: { attrs: { id: string } }) => n.attrs.id,
    ),
  ).toEqual(["Rule000000000001", "Rule000000000001"]);
});
it("retains schema additions as raw JSON without silently dropping them for recovery", () => {
  const extended = new Schema({
    nodes: schema.spec.nodes.update("doc", {
      ...schema.nodes.doc.spec,
      attrs: {
        ...schema.nodes.doc.spec.attrs,
        syntheticExtra: { default: null },
      },
    }),
    marks: schema.spec.marks,
  });
  const node = extended.nodes.doc.create(
    { syntheticExtra: "retained" },
    extended.nodes.paragraph.create(),
  );
  const result = captureRitualVisualV2Raw(node);
  expect(result.durability).toBe("unrestorable");
  expect(result.recovery).toBeNull();
  expect(JSON.parse(result.rawJson!).attrs.syntheticExtra).toBe("retained");
});
it("makes non-JSON state an explicit unavailable branch rather than a stale substitute", () => {
  const node = schema.nodes.doc.create(
    null,
    schema.nodes.ritualAtomV2.create({
      id: "Rule000000000001",
      tag: "hr",
      attrs: { invalid: Number.NaN },
    }),
  );
  expect(captureRitualVisualV2Raw(node)).toEqual({
    durability: "unavailable",
    recovery: null,
    rawJson: null,
  });
});

it("retains a JSON node-count overflow under the byte cap as unrestorable raw", () => {
  const payload = Array(RITUAL_V2_LIMITS.jsonNodes + 1).fill(0);
  const node = schema.nodes.doc.create(
    null,
    schema.nodes.ritualAtomV2.create({
      id: "Rule000000000001",
      tag: "hr",
      attrs: { payload },
    }),
  );
  const result = captureRitualVisualV2Raw(node);
  expect(
    new TextEncoder().encode(result.rawJson!).byteLength,
  ).toBeLessThanOrEqual(RITUAL_VISUAL_RECOVERY_MAX_BYTES);
  expect(result.durability).toBe("unrestorable");
  expect(result.recovery).toBeNull();
  expect(
    JSON.parse(result.rawJson!).content[0].attrs.attrs.payload,
  ).toHaveLength(payload.length);
});

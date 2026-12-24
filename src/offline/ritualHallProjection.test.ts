import { expect, it } from "vitest";
import golden from "../doc/fixtures/ritualMessageV1.json";
import {
  createParticipantLimitFixture,
  createParticipantReadingFixture,
} from "../doc/fixtures/ritualParticipantReading";
import { type RitualRow, ritualHalls } from "../doc/ritualHalls";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "../doc/ritualReaderV2";
import { semanticV2ToJrt } from "../doc/semanticV2";
import { readRitualHallProjection } from "./ritualHallProjection";

const hall = (name: string) => ({
  type: "gdHall",
  children: [{ type: "caption", text: name }],
});
const title = (text: string) => ({ type: "title", text });
const person = () => ({
  type: "person",
  referenceId: "ProjectionPer001",
  role: "stolistes",
  form: "address",
  label: "Stolistes",
  authoredTitle: "Frater",
  sourceLocale: "en",
});
const message = () => ({
  type: "message",
  referenceId: "ProjectionMsg001",
  message: JSON.parse(
    JSON.stringify(golden.message).replaceAll('"candidate"', '"stolistes"'),
  ),
});
function fixture(children: unknown[]) {
  return {
    version: 2 as const,
    renderedJson: JSON.stringify({
      ...semanticV2ToJrt(createParticipantReadingFixture()),
      children,
    }),
  };
}
function ready(input: Parameters<typeof readRitualHallProjection>[0]) {
  const result = readRitualHallProjection(input);
  expect(result.kind).toBe("ready");
  if (result.kind !== "ready") throw Error("Expected synthetic projection");
  return result.projection;
}
function compareWithReading(children: unknown[]) {
  const input = fixture(children);
  const profile = readRitualReaderV2(input.renderedJson);
  expect(profile).not.toBeNull();
  const reading = materializeRitualReaderV2(profile!);
  expect(reading.diagnostics).toEqual([]);
  const expected = ritualHalls(reading.document as unknown as RitualRow).map(
    (item) => ({
      ordinal: item.ordinal,
      name: item.name,
      context: item.context,
      row: item.row,
    }),
  );
  const result = ready(input);
  expect(result).toEqual({ halls: expected, contentLocale: "en" });
  return { input, profile: profile!, result, reading };
}
it("preserves legacy last-key parsing, captions, ordinals and owned display rows without adding a locale", () => {
  const children = [title("Opening"), hall(" First "), hall(" ")];
  const raw = JSON.stringify({ children });
  const input = {
    version: 1 as const,
    renderedJson: raw.replace('"children":', '"children":[],"children":'),
  };
  const result = ready(input);
  expect(result).toEqual({
    halls: [
      { ordinal: 1, name: "First", context: "Opening", row: children[1] },
      { ordinal: 2, name: "Hall 2", context: "Opening", row: children[2] },
    ],
  });
  expect(Object.keys(result.halls[0]).sort()).toEqual([
    "context",
    "name",
    "ordinal",
    "row",
  ]);
});
it.each(["{invalid", "null", '{"children":[null]}'])(
  "contains legacy parse/walk failures for %s without throwing",
  (renderedJson) => {
    expect(readRitualHallProjection({ version: 1, renderedJson })).toEqual({
      kind: "invalid",
    });
  },
);
it("validates original profile2 bytes before normalization could erase duplicate keys", () => {
  const input = fixture([hall("First")]);
  input.renderedJson = input.renderedJson.replace(
    '"version":2',
    '"version":1,"version":2',
  );
  expect(JSON.parse(input.renderedJson).version).toBe(2);
  expect(readRitualHallProjection(input)).toEqual({ kind: "invalid" });
});
it("omits raw context indices when root atoms expand before a title and preserves literal hall metadata", () => {
  const { profile, result, reading } = compareWithReading([
    person(),
    message(),
    title("Opening"),
    hall("First"),
    { type: "note", children: [hall("Second")] },
  ]);
  const raw = ritualHalls(profile as unknown as RitualRow);
  const expanded = ritualHalls(reading.document as unknown as RitualRow);
  expect(expanded[0].contextAt).toBeGreaterThan(raw[0].contextAt!);
  expect(result.halls.map((item) => item.ordinal)).toEqual([1, 2]);
  expect(Object.hasOwn(result.halls[0], "contextAt")).toBe(false);
});
it("keeps hosted footnote order with participant atoms inside the footnote", () => {
  const { result } = compareWithReading([
    title("Opening"),
    hall("Before"),
    { type: "footnote", children: [person(), message(), hall("In note")] },
    { type: "footnotes" },
    hall("After"),
  ]);
  expect(result.halls.map((item) => item.name)).toEqual([
    "Before",
    "In note",
    "After",
  ]);
});
it.each([false, true])(
  "draws a say+do task's hall once and its note at the %s explicit footer",
  (explicit) => {
    const { result } = compareWithReading([
      title("Opening"),
      {
        type: "task",
        say: true,
        do: true,
        role: "hierophant",
        children: [
          person(),
          message(),
          hall("Task"),
          { type: "footnote", children: [hall("Task note")] },
          ...(explicit ? [{ type: "footnotes" }] : []),
        ],
      },
    ]);
    expect(result.halls.map((item) => item.name)).toEqual([
      "Task",
      "Task note",
    ]);
  },
);
it("never lists a hall in an unhosted note", () => {
  const { result } = compareWithReading([
    { type: "footnote", children: [person(), message(), hall("Unhosted")] },
    title("Opening"),
    hall("Reachable"),
  ]);
  expect(result.halls.map((item) => item.name)).toEqual(["Reachable"]);
});
it("rejects a person with hidden structural children", () => {
  expect(
    readRitualHallProjection(
      fixture([{ ...person(), children: [hall("Hidden")] }]),
    ),
  ).toEqual({ kind: "invalid" });
});
it.each([
  [null],
  [{ type: "gdHall", children: [null] }],
  [{ type: "note", children: {} }],
  [{ type: "note", children: 1 }],
  [{ type: "note", children: false }],
])("contains the legacy walk's invalid child shape %j", (row) => {
  const input = fixture([row, hall("Otherwise reachable")]);
  expect(readRitualReaderV2(input.renderedJson)).not.toBeNull();
  expect(readRitualHallProjection(input)).toEqual({ kind: "invalid" });
});
it.each([
  { row: { type: "note", children: null } },
  { row: { type: "note", children: "characters" } },
  { row: 1 },
  { row: false },
  { row: "text" },
  { row: [hall("Inside array")] },
])(
  "keeps legacy non-structural values %j from exposing nested halls",
  ({ row }) => {
    const result = ready(fixture([row, hall("Reachable")]));
    expect(result.halls.map((item) => item.name)).toEqual(["Reachable"]);
  },
);
it("returns valid empty projections with the version-owned language", () => {
  expect(ready(fixture([]))).toEqual({ halls: [], contentLocale: "en" });
  expect(ready({ version: 1, renderedJson: '{"children":[]}' })).toEqual({
    halls: [],
  });
});
it("returns mutable owned hall rows without retaining the frozen profile or its context indices", () => {
  const input = fixture([hall("Owned")]);
  const profile = readRitualReaderV2(input.renderedJson)!;
  expect(Object.isFrozen(profile.children[0])).toBe(true);
  const first = ready(input),
    second = ready(input);
  const row = first.halls[0].row;
  expect(Object.isFrozen(row)).toBe(false);
  expect(row).toEqual(profile.children[0]);
  expect(Object.keys(first.halls[0]).sort()).toEqual([
    "context",
    "name",
    "ordinal",
    "row",
  ]);
  row.children![0].text = "Changed";
  expect(second.halls[0].row.children![0].text).toBe("Owned");
  expect(profile.children[0]).toEqual(hall("Owned"));
});
it("projects an independently valid hall even when default prose expansion reaches the reader output limit", () => {
  const profile = semanticV2ToJrt(createParticipantLimitFixture());
  const input = {
    version: 2 as const,
    renderedJson: JSON.stringify({
      ...profile,
      children: [...profile.children, hall("Independent hall")],
    }),
  };
  const validated = readRitualReaderV2(input.renderedJson);
  expect(validated).not.toBeNull();
  expect(materializeRitualReaderV2(validated!).diagnostics).toContainEqual({
    code: "output-limit",
  });
  expect(ready(input).halls.map((item) => item.name)).toEqual([
    "Independent hall",
  ]);
});
it("fails closed for an untrusted future version rather than throwing", () => {
  expect(
    readRitualHallProjection({ ...fixture([]), version: 3 } as never),
  ).toEqual({ kind: "invalid" });
});

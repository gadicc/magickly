import { GdHall, type HallNode } from "magick-components/gd/hall";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { gdHallArt } from "../app/gd/halls/art";
import { Render } from "../doc/blocks";
import DocContext from "../doc/context";
import { createEnglishParticipantSettings } from "../doc/ritualParticipants";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "../doc/ritualReaderV2";
import { readProfile2 } from "./fixtures/ritualReadV2";
import { inventoryRitualAssetJson } from "./ritualAssetInventory";
import { inventoryRitualAssetJsonV2 } from "./ritualAssetInventoryV2";

const options = {
  knownAppOrigins: [],
  staticPaths: ["/synthetic-participant.svg"],
};
afterEach(() => vi.restoreAllMocks());
it("inventories original image paths before variable text expands, with no fetch or input mutation", () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const source = JSON.stringify(readProfile2()),
    profile = readRitualReaderV2(source)!;
  const inventory = inventoryRitualAssetJsonV2(source, options),
    rawImage = JSON.parse(source).children.length - 1;
  expect(inventory.enumerationComplete).toBe(true);
  expect(inventory.issues).toEqual([]);
  expect(inventory.occurrences.map((row) => row.path)).toEqual([[rawImage]]);
  for (const local of [
    {},
    {
      stolistes: createEnglishParticipantSettings({
        title: "Soror",
        preset: "they",
      }),
    },
  ]) {
    const output = materializeRitualReaderV2(profile, { local });
    const imageIndex = output.document.children.findIndex(
      (node) =>
        node &&
        typeof node === "object" &&
        !Array.isArray(node) &&
        node.type === "img",
    );
    expect(imageIndex).toBeGreaterThan(rawImage);
    expect(inventoryRitualAssetJsonV2(source, options)).toEqual(inventory);
  }
  expect(JSON.stringify(profile)).toBe(source);
  expect(fetch).not.toHaveBeenCalled();
});
it.each(["src", "href", "children"])(
  "rejects interpreted person %s before asset inventory",
  (field) => {
    const raw = readProfile2(),
      person = raw.children.find(
        (node: { type: string }) => node.type === "person",
      );
    person[field] =
      field === "children"
        ? [{ type: "img", src: "https://invalid.example/private.svg" }]
        : "https://invalid.example/private.svg";
    const source = JSON.stringify(raw);
    expect(readRitualReaderV2(source)).toBeNull();
    expect(inventoryRitualAssetJsonV2(source, options)).toMatchObject({
      enumerationComplete: false,
      issues: [{ code: "unsupported-reader-profile", path: [] }],
    });
  },
);
it.each([0, 1])(
  "rejects resource-bearing markup even in unselected message variant %s",
  (index) => {
    const raw = readProfile2(),
      message = raw.children[1].children.find(
        (node: { type: string }) => node.type === "message",
      ).message;
    message.model.variants[index].value.push({
      type: "markup",
      kind: "standalone",
      name: "img",
      options: {
        src: { type: "literal", value: "https://invalid.example/private.svg" },
      },
    });
    const source = JSON.stringify(raw);
    expect(readRitualReaderV2(source)).toBeNull();
    expect(
      inventoryRitualAssetJsonV2(source, options).enumerationComplete,
    ).toBe(false);
  },
);
it("rejects resource-shaped participant settings without treating literal text as an image", () => {
  const raw = readProfile2();
  raw.participantFallbacks.stolistes.src =
    "https://invalid.example/private.svg";
  expect(
    inventoryRitualAssetJsonV2(JSON.stringify(raw), options)
      .enumerationComplete,
  ).toBe(false);
  const literal = readProfile2();
  literal.children.push({
    type: "text",
    value: '<img src="https://invalid.example/literal.svg">',
  });
  expect(
    inventoryRitualAssetJsonV2(JSON.stringify(literal), options).occurrences,
  ).toHaveLength(1);
});
it("retains opaque metadata and hall-owned names without dispatching them as participant prose or resources", () => {
  const url = "https://invalid.example/opaque.svg",
    raw = readProfile2();
  raw.children[0].metadata = {
    type: "message",
    payload: { type: "img", src: url },
  };
  const source = JSON.stringify(raw),
    profile = readRitualReaderV2(source)!;
  expect(inventoryRitualAssetJsonV2(source, options).enumerationComplete).toBe(
    true,
  );
  const html = renderToStaticMarkup(
    <DocContext.Provider value={{ vars: {}, roles: {} }}>
      <Render
        doc={materializeRitualReaderV2(profile).document}
        onChange={undefined}
      />
    </DocContext.Provider>,
  );
  expect(html).not.toContain(url);
  const hall = {
    type: "gdHall",
    children: [
      { type: "person", value: url },
      { type: "message", arbitrary: { src: url } },
    ],
  };
  const hallProfile = {
    version: 2,
    locale: "en",
    participantFallbacks: {},
    children: [hall],
  };
  expect(
    inventoryRitualAssetJsonV2(JSON.stringify(hallProfile), options)
      .enumerationComplete,
  ).toBe(true);
  const ownedHall = readRitualReaderV2(JSON.stringify(hallProfile))!;
  const materializedHall = materializeRitualReaderV2(ownedHall);
  expect(materializedHall.document.children[0]).toEqual(hall);
  expect(
    renderToStaticMarkup(
      <GdHall hall={hall as unknown as HallNode} art={gdHallArt} />,
    ),
  ).not.toContain(url);
});
it("adds no output2 permission to the old inventory and uses its resource failures unchanged", () => {
  const raw = readProfile2();
  raw.children.push({
    type: "span",
    src: "https://invalid.example/resource.svg",
    children: [],
  });
  const source = JSON.stringify(raw),
    next = inventoryRitualAssetJsonV2(source, options),
    old = inventoryRitualAssetJson(source, options);
  expect(next).toEqual(old);
  expect(next.enumerationComplete).toBe(false);
  expect(
    inventoryRitualAssetJsonV2('{"children":[]}', options).enumerationComplete,
  ).toBe(false);
});

it("refuses live object inputs without freezing or mutating them", () => {
  const input = readProfile2(),
    before = JSON.stringify(input);
  expect(inventoryRitualAssetJsonV2(input, options).enumerationComplete).toBe(
    false,
  );
  expect(Object.isFrozen(input)).toBe(false);
  expect(JSON.stringify(input)).toBe(before);
});

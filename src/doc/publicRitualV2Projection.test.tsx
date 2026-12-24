import { createHash } from "node:crypto";
import { blocks as registry } from "json-rich-text/lib/esm/blocks/node.js";
import {
  GdHall,
  type HallArt,
  type HallNode,
  validateHall,
} from "magick-components/gd/hall";
import { MessageFormat } from "messageformat";
import { Suspense } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prerender } from "react-dom/static";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { gdHallArt } from "@/app/gd/halls/art";
import { HALL_PRESETS } from "../../packages/magick-components/src/gd/hall/presets/index";
import {
  compilePublicProjectionFixture,
  PROJECTION_FILE_URL,
  PROJECTION_IGNORED_IDS,
  PROJECTION_LITERAL,
} from "../../tests/fixtures/public-ritual-projection";
import { Render } from "./blocks";
import DocContext from "./context";
import { decodePublicV2, publicReadingGeneration } from "./publicReadingV2";
import {
  PUBLIC_IGNORED_ROW_ID_TYPES,
  projectPublicRitualV2,
} from "./publicRitualV2Projection";
import { roles } from "./ritualBlocks/roles";
import { parseRitualMessageJson, ritualMessageInlines } from "./ritualMessage";
import {
  createEnglishParticipantSettings,
  type ParticipantLayers,
  parseEnglishParticipantSettings,
} from "./ritualParticipants";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "./ritualReaderV2";

vi.mock("server-only", () => ({}));
beforeAll(async () => {
  await import("./ritualBlocks/GdHallDrawing");
}, 60_000);
afterEach(() => vi.restoreAllMocks());
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
function identities(source: string) {
  const profile = readRitualReaderV2(source)!;
  const result: string[] = [];
  const visit = (node: unknown) => {
    if (!record(node) || node.type === "gdHall") return;
    if (node.type === "person" || node.type === "message") {
      result.push(node.referenceId as string);
      if (node.type === "message")
        result.push(
          ...ritualMessageInlines(
            parseRitualMessageJson(JSON.stringify(node.message))!,
          ).map((inline) => inline.id),
        );
      return;
    }
    if (Array.isArray(node.children))
      for (const child of node.children) visit(child);
  };
  for (const row of profile.children) visit(row);
  return result;
}
async function body(source: string, layers: ParticipantLayers = {}) {
  const output = materializeRitualReaderV2(readRitualReaderV2(source)!, layers);
  const errors: unknown[] = [];
  const { prelude } = await prerender(
    <DocContext.Provider value={{ vars: {}, roles }}>
      <Suspense fallback="Unfinished">
        <Render doc={output.document} onChange={undefined} />
      </Suspense>
    </DocContext.Provider>,
    {
      progressiveChunkSize: Infinity,
      onError: (error) => {
        errors.push(error);
      },
    },
  );
  expect(errors).toEqual([]);
  return {
    markup: await new Response(prelude).text(),
    diagnostics: output.diagnostics,
  };
}

describe("public page profile-2 identity projection", () => {
  it("removes all active and ignored canaries while preserving authored literals, DOM attributes and locators", () => {
    const { compiled, semanticIds } = compilePublicProjectionFixture();
    const active = identities(compiled.contentJson);
    expect(active.length).toBeGreaterThan(5);
    const projected = projectPublicRitualV2(compiled.contentJson)!;
    expect(projected).not.toBeNull();
    expect(projectPublicRitualV2(compiled.contentJson)).toBe(projected);
    expect(identities(projected)).toEqual(
      active.map((_, index) => `Public${String(index).padStart(10, "0")}`),
    );
    for (const id of [...active, ...PROJECTION_IGNORED_IDS])
      expect(projected).not.toContain(id);
    for (const id of semanticIds.filter((id) => !active.includes(id)))
      expect(compiled.contentJson).not.toContain(id);
    for (const literal of [
      PROJECTION_LITERAL,
      PROJECTION_FILE_URL,
      "authored-anchor",
      "authored-selector",
      "authored-unknown",
    ])
      expect(projected).toContain(literal);
    expect(
      [
        ...new Set(projected.match(/019af087-0000-7000-8000-[0-9]{12}/g)),
      ].sort(),
    ).toEqual(
      [
        PROJECTION_FILE_URL.match(/019af087-0000-7000-8000-[0-9]{12}/g)!,
        [PROJECTION_LITERAL],
      ]
        .flat()
        .filter((value, index, all) => all.indexOf(value) === index)
        .sort(),
    );
  });

  it("keeps the registered renderer classification exhaustive", () => {
    expect(Object.keys(registry).sort()).toEqual(
      [...PUBLIC_IGNORED_ROW_ID_TYPES, "span", "gdHall"].sort(),
    );
  });

  it.each(PUBLIC_IGNORED_ROW_ID_TYPES)(
    "preserves the actual %s renderer when row metadata is removed",
    async (type) => {
      const row = {
        type,
        id: "IgnoredNode00001",
        _id: "IgnoredNode00002",
        text: "Synthetic title",
        value: "Synthetic value",
        name: "synthetic",
        grade: "0=0",
        summary: "Synthetic summary",
        role: "hierophant",
        say: true,
        href: "/synthetic-link",
        src: "/synthetic.png",
        alt: "Synthetic image",
        children: [{ type: "text", value: "Synthetic child" }],
      };
      const source = JSON.stringify({
        version: 2,
        locale: "en",
        participantFallbacks: {},
        children: [
          { type: "task", role: "hierophant", say: true, children: [row] },
        ],
      });
      const projected = projectPublicRitualV2(source)!;
      expect(projected).not.toBeNull();
      expect(projected).not.toContain("IgnoredNode00001");
      expect(projected).not.toContain("IgnoredNode00002");
      expect(await body(projected)).toEqual(await body(source));
    },
  );

  it.each(["id", "_id"])(
    "rejects extra %s attributes on interpreted person references",
    (field) => {
      const profile = {
        version: 2,
        locale: "en",
        participantFallbacks: {
          stolistes: createEnglishParticipantSettings({
            title: "Frater",
            preset: "he",
          }),
        },
        children: [
          {
            type: "person",
            referenceId: "Person0000000001",
            role: "stolistes",
            form: "subject",
            [field]: "IgnoredNode00001",
          },
        ],
      };
      expect(readRitualReaderV2(JSON.stringify(profile))).toBeNull();
      expect(projectPublicRitualV2(JSON.stringify(profile))).toBeNull();
    },
  );

  it("never changes original raw bytes, their paired hash or the SQL generation", () => {
    const { compiled } = compilePublicProjectionFixture();
    const before = JSON.stringify(compiled);
    const identity = {
      ritualId: "synthetic-ritual",
      artifactId: "synthetic-artifact",
      contentSha256: compiled.contentSha256,
    };
    const generation = publicReadingGeneration(identity);
    const rawPair = decodePublicV2(
      compiled.contentJson,
      compiled.contentSha256,
    );
    expect(projectPublicRitualV2(compiled.contentJson)).not.toBe(
      compiled.contentJson,
    );
    expect(JSON.stringify(compiled)).toBe(before);
    expect(
      decodePublicV2(compiled.contentJson, compiled.contentSha256),
    ).toEqual(rawPair);
    expect(publicReadingGeneration(identity)).toBe(generation);
    expect(
      createHash("sha256").update(compiled.contentJson).digest("hex"),
    ).toBe(compiled.contentSha256);
  });

  it.each([undefined, "he", "she", "they", "custom"] as const)(
    "preserves real SSR body, hall and footnotes with %s settings",
    async (preset) => {
      const { compiled } = compilePublicProjectionFixture();
      const settings =
        preset === "custom"
          ? parseEnglishParticipantSettings({
              title: "Adept",
              subject: "ze",
              object: "zir",
              possessiveDeterminer: "zir",
              possessivePronoun: "zirs",
              reflexive: "zirself",
              verbAgreement: "singular-verb",
            })!
          : preset
            ? createEnglishParticipantSettings({
                title: preset === "she" ? "Soror" : "Frater",
                preset,
              })
            : undefined;
      const layers = settings ? { local: { stolistes: settings } } : {};
      const original = await body(compiled.contentJson, layers);
      const projected = await body(
        projectPublicRitualV2(compiled.contentJson)!,
        layers,
      );
      expect(projected).toEqual(original);
      expect(projected.markup).toContain("Synthetic footnote");
      expect(projected.markup).toContain("<svg");
      expect(projected.markup).not.toContain("Unfinished");
    },
  );

  it("preserves fallback diagnostics by reference ordinal without exposing a production identity map", async () => {
    const { compiled } = compilePublicProjectionFixture();
    const projected = projectPublicRitualV2(compiled.contentJson)!;
    vi.spyOn(MessageFormat.prototype, "formatToParts").mockImplementation(
      () => {
        throw Error("Synthetic message runtime failure");
      },
    );
    const original = await body(compiled.contentJson);
    const next = await body(projected);
    const normalize = (
      source: string,
      diagnostics: typeof original.diagnostics,
    ) =>
      diagnostics.map((item) =>
        "referenceId" in item
          ? {
              code: item.code,
              ordinal: identities(source).indexOf(item.referenceId),
            }
          : item,
      );
    expect(original.diagnostics).toHaveLength(1);
    expect(next.diagnostics).not.toEqual(original.diagnostics);
    expect(normalize(projected, next.diagnostics)).toEqual(
      normalize(compiled.contentJson, original.diagnostics),
    );
    expect(next.markup).toBe(original.markup);
  });

  it.each([
    null,
    3,
    {},
    "{",
    '{"version":2,"version":2,"locale":"en","participantFallbacks":{},"children":[]}',
  ])("rejects invalid original bytes %j before remapping", (source) => {
    expect(projectPublicRitualV2(source)).toBeNull();
  });

  it("does not bless duplicate original identities", () => {
    const { compiled } = compilePublicProjectionFixture();
    const active = identities(compiled.contentJson);
    expect(
      projectPublicRitualV2(
        compiled.contentJson.replaceAll(active[1], active[0]),
      ),
    ).toBeNull();
  });

  it("fails closed when canonical legacy numbers expand beyond the unchanged profile budget", () => {
    const source =
      '{"version":2,"locale":"en","participantFallbacks":{},"children":[{"type":"unknownLegacy","packed":[' +
      Array(200_000).fill("1e20").join(",") +
      "]}]}";
    expect(readRitualReaderV2(source)).not.toBeNull();
    expect(projectPublicRitualV2(source)).toBeNull();
  });
});

describe("fixed app hall art metadata audit", () => {
  const strip = (node: HallNode): HallNode => {
    const { id: _id, _id: _legacyId, ...rest } = node;
    return {
      ...rest,
      ...(node.children ? { children: node.children.map(strip) } : {}),
    };
  };
  const withIds = (node: HallNode): HallNode => ({
    ...node,
    id: "IgnoredHall00001",
    _id: "IgnoredHall00002",
    ...(node.children ? { children: node.children.map(withIds) } : {}),
  });
  function check(hall: HallNode, art = gdHallArt) {
    const noisy = withIds(hall),
      clean = strip(noisy);
    const before = renderToStaticMarkup(<GdHall hall={noisy} art={art} />);
    expect(renderToStaticMarkup(<GdHall hall={clean} art={art} />)).toBe(
      before,
    );
    const original = validateHall(noisy, { art });
    const idDiagnostics = original.filter(
      (item) => item.attribute === "id" || item.attribute === "_id",
    );
    expect(idDiagnostics.length).toBeGreaterThan(0);
    expect(
      idDiagnostics.every((item) =>
        item.attribute === "_id"
          ? item.message.endsWith('"_id" is not an attribute name')
          : /unknown attribute id|attribute id is reserved/.test(item.message),
      ),
    ).toBe(true);
    expect(validateHall(clean, { art })).toEqual(
      original.filter(
        (item) => item.attribute !== "id" && item.attribute !== "_id",
      ),
    );
    expect(before).not.toContain("IgnoredHall00001");
    return before;
  }
  it("preserves all 14 preset SVGs when ignored fields are removed", () => {
    for (const preset of HALL_PRESETS) {
      check(preset.hall);
      expect(
        renderToStaticMarkup(<GdHall hall={preset.hall} art={gdHallArt} />),
      ).toBe(
        renderToStaticMarkup(
          <GdHall hall={strip(preset.hall)} art={gdHallArt} />,
        ),
      );
      const noisy = withIds(preset.hall);
      const rows = (node: HallNode): HallNode[] => [
        node,
        ...(node.children ?? []).flatMap(rows),
      ];
      const idDiagnostics = validateHall(noisy, { art: gdHallArt }).filter(
        (item) => item.attribute === "id" || item.attribute === "_id",
      );
      expect(idDiagnostics).toHaveLength(rows(noisy).length * 2);
      expect(
        new Set(idDiagnostics.map((item) => JSON.stringify(item.path))).size,
      ).toBe(rows(noisy).length);
    }
  });
  it("audits every registered art component, plus captions and unknown/invalid nodes", () => {
    const drawn = new Set<string>();
    const art = new Map<string, HallArt>(
      [...gdHallArt].map(([key, entry]) => [
        key,
        {
          ...entry,
          Component: (props) => {
            drawn.add(key);
            return <entry.Component {...props} />;
          },
        },
      ]),
    );
    for (const key of art.keys()) {
      const node = key.startsWith("item:")
        ? { type: "item", kind: key.slice(5) }
        : key === "lamen"
          ? { type: "officer", role: "stolistes" }
          : { type: key };
      check(
        {
          type: "gdHall",
          children: [
            { type: "floor", children: [{ ...node, x: 2, y: 2 }] },
            { type: "caption", text: PROJECTION_LITERAL },
          ],
        },
        art,
      );
      expect(drawn.has(key), key).toBe(true);
    }
    expect(
      check({
        type: "gdHall",
        children: [
          { type: "floor", width: "bad" },
          { type: "unrecognized" },
          { type: "caption", text: PROJECTION_LITERAL },
        ],
      }),
    ).toContain(PROJECTION_LITERAL);
  });
});

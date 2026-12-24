// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import golden from "./fixtures/semanticV2BrowserFloor.json";
import receipts from "./fixtures/semanticV2BrowserFloorReceipts.json";

const modes = ["native", "absent", "throwing"] as const;
type Mode = (typeof modes)[number];
async function withNative(mode: Mode, check: () => Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(
    String.prototype,
    "isWellFormed",
  )!;
  let calls = 0;
  try {
    if (mode === "absent")
      Reflect.deleteProperty(String.prototype, "isWellFormed");
    else if (mode === "throwing")
      Object.defineProperty(String.prototype, "isWellFormed", {
        configurable: true,
        writable: true,
        value() {
          calls++;
          throw Error("Native Unicode trap");
        },
      });
    vi.resetModules();
    await check();
    expect(calls).toBe(0);
  } finally {
    Object.defineProperty(String.prototype, "isWellFormed", original);
    vi.resetModules();
  }
}
describe("visual browser-floor validation", () => {
  it.each(modes)("keeps exact managed locators with native %s", async (mode) =>
    withNative(mode, async () => {
      const { formatRitualFileLocator, parseRitualFileLocator } = await import(
        "../files/ritualFileLocator"
      );
      const ids = {
        ritualId: receipts.cases[0].parent.id,
        attachmentId: receipts.cases[0].revision.id,
        fileId: receipts.cases[0].artifact.id,
      };
      const canonical = formatRitualFileLocator(ids);
      expect(parseRitualFileLocator(canonical)).toEqual(ids);
    }),
  );
  it.each(modes)(
    "retains complete V2 hall clipboard semantics with native %s",
    async (mode) =>
      withNative(mode, async () => {
        const [{ DOMParser, DOMSerializer }, semantic, visual] =
          await Promise.all([
            import("@tiptap/pm/model"),
            import("./semanticV2"),
            import("./tiptapRitualV2"),
          ]);
        const item = golden.cases.find((c) => c.name === "hall-owned-names")!;
        const source = semantic.parseRitualSemanticV2Json(item.source)!;
        expect(source).not.toBeNull();
        const node = visual.ritualVisualV2Schema.nodeFromJSON(
          visual.semanticV2ToTiptap(source),
        );
        node.check();
        const host = document.createElement("div");
        host.append(
          DOMSerializer.fromSchema(
            visual.ritualVisualV2Schema,
          ).serializeFragment(node.content),
        );
        expect(
          host.querySelector('[data-ritual-v2-atom="gdHall"]'),
        ).not.toBeNull();
        const parsed = DOMParser.fromSchema(visual.ritualVisualV2Schema).parse(
          host,
        );
        parsed.check();
        expect(visual.semanticV2FromTiptap(parsed.toJSON())).toEqual(source);
      }),
  );
});

// Same owned JSON shapes, judged natively through the old hall validator and the
// version-owned strict parser. No participant context is invented for hall tags.
it("preserves native hall validation strength across version policies", async () => {
  const [
    { validateRitualSemantic },
    { parseRitualSemanticV2Json },
    visual,
    { DOMParser, DOMSerializer },
  ] = await Promise.all([
    import("./semantic"),
    import("./semanticV2"),
    import("./tiptapRitualV2"),
    import("@tiptap/pm/model"),
  ]);
  let sequence = 0;
  const node = (tag: unknown, attrs: unknown = {}, children?: unknown[]) => ({
    kind: "element",
    id: `Hall${String(++sequence).padStart(12, "0")}`,
    tag,
    attrs,
    ...(children === undefined ? {} : { children }),
  });
  const cases: unknown[] = [];
  for (const tag of ["point", "person", "message", "note", "circle"])
    for (const value of [null, true, false, 0, 3.5, "Synthetic שלום 😀."])
      cases.push(
        node("gdHall", { label: value }, [node(tag, { label: value })]),
      );
  for (const child of [
    { kind: "text", text: "Forbidden" },
    node("gdHall"),
    node("toString"),
    node("script"),
    node("doctypeX"),
    node("ritualHidden"),
    node("point", { src: "/forbidden" }),
    node("point", { constructor: "forbidden" }),
    node("point", JSON.parse('{"__proto__":{"polluted":true}}')),
    node("point", { label: "\ud800" }),
    node("point", { label: "\udc00" }),
    node("point", { label: "\udc00\ud800" }),
    { ...node("point"), id: "bad" },
  ])
    cases.push(node("gdHall", {}, [child]));
  const duplicate = node("point");
  cases.push(node("gdHall", {}, [duplicate, structuredClone(duplicate)]));
  cases.push(
    node("gdHall", null),
    node("gdHall", []),
    node("gdHall", { style: "forbidden" }),
    node("gdHall", { "bad-key": 1 }),
    node("gdHall", { label: [] }),
    node("gdHall", { label: {} }),
    node("gdHall", { label: "\0" }),
  );
  cases.push(
    node("gdHall", {}, [
      { kind: "annotation", style: "comment", text: "Synthetic" },
    ]),
    node("gdHall", {}, [{ kind: "annotation", style: "blank", text: "" }]),
  );
  const anchor = parseRitualSemanticV2Json(
    golden.cases.find((entry) => entry.name === "hall-owned-names")!.source,
  )!;
  const anchorNode = visual.ritualVisualV2Schema.nodeFromJSON(
    visual.semanticV2ToTiptap(anchor),
  );
  const clean = document.createElement("div");
  clean.append(
    DOMSerializer.fromSchema(visual.ritualVisualV2Schema).serializeFragment(
      anchorNode.content,
    ),
  );
  const results = cases.map((hall) => {
    const old = { format: "magickli-ritual", version: 1, nodes: [hall] },
      next = { ...old, version: 2 };
    const accepted = validateRitualSemantic(old).length === 0;
    expect(parseRitualSemanticV2Json(JSON.stringify(next)) !== null).toBe(
      accepted,
    );
    // Exercise checked()/stringifyVisualV2Json and the actual clipboard parser,
    // not just the equivalent strict-parser call above.
    const model = hall as ReturnType<typeof node>;
    const host = clean.cloneNode(true) as HTMLDivElement;
    const element = host.querySelector('[data-ritual-v2-atom="gdHall"]')!;
    const meta = JSON.parse(element.getAttribute("data-ritual-v2-meta")!);
    // Clipboard metadata represents omitted children with null.
    Object.assign(meta, {
      id: model.id,
      tag: model.tag,
      attrs: model.attrs,
      children: model.children ?? null,
    });
    element.setAttribute("data-ritual-v2-meta", JSON.stringify(meta));
    const parsed = visual.semanticV2FromTiptap(
      DOMParser.fromSchema(visual.ritualVisualV2Schema).parse(host).toJSON(),
    );
    const halls = parsed.nodes.filter(
      (entry) => entry.kind === "element" && entry.tag === "gdHall",
    );
    expect(halls.length === 1).toBe(accepted);
    if (accepted) expect(halls).toEqual([hall]);
    return accepted;
  });
  expect(results).toEqual([
    ...Array(30).fill(true),
    ...Array(21).fill(false),
    true,
    true,
  ]);
});

it.each(modes)(
  "retains V2 managed-image markup and metadata with native %s",
  async (mode) =>
    withNative(mode, async () => {
      const [{ DOMParser, DOMSerializer }, semantic, visual, files] =
        await Promise.all([
          import("@tiptap/pm/model"),
          import("./semanticV2"),
          import("./tiptapRitualV2"),
          import("../files/ritualFileLocator"),
        ]);
      const src = files.formatRitualFileLocator({
        ritualId: receipts.cases[0].parent.id,
        attachmentId: receipts.cases[0].revision.id,
        fileId: receipts.cases[0].artifact.id,
      });
      const source = semantic.parseRitualSemanticV2Json(
        JSON.stringify({
          format: "magickli-ritual",
          version: 2,
          nodes: [
            {
              kind: "element",
              id: "Image00000000001",
              tag: "img",
              attrs: {
                src,
                alt: "Synthetic attached image",
                width: 36,
                height: 36,
              },
            },
          ],
        }),
      )!;
      expect(source).not.toBeNull();
      const node = visual.ritualVisualV2Schema.nodeFromJSON(
        visual.semanticV2ToTiptap(source),
      );
      const host = document.createElement("div");
      host.append(
        DOMSerializer.fromSchema(visual.ritualVisualV2Schema).serializeFragment(
          node.content,
        ),
      );
      expect(host.querySelector("img")!.getAttribute("src")).toBe(src);
      expect(host.querySelector("img")!.getAttribute("alt")).toBe(
        "Synthetic attached image",
      );
      const image = host.querySelector('[data-ritual-v2-atom="img"]')!;
      expect(image).not.toBeNull();
      expect(
        JSON.parse(image.getAttribute("data-ritual-v2-meta")!).attrs.src,
      ).toBe(src);
      expect(
        visual.semanticV2FromTiptap(
          DOMParser.fromSchema(visual.ritualVisualV2Schema)
            .parse(host)
            .toJSON(),
        ),
      ).toEqual(source);
    }),
);

it.each(modes)(
  "uses V2 source-only clipboard policy with native %s",
  async (mode) =>
    withNative(mode, async () => {
      const [{ DOMParser, DOMSerializer }, semantic, visual] =
        await Promise.all([
          import("@tiptap/pm/model"),
          import("./semanticV2"),
          import("./tiptapRitualV2"),
        ]);
      const source = semantic.parseRitualSemanticV2Json(
        golden.cases.find((c) => c.name === "opaque-legacy")!.source,
      )!;
      const node = visual.ritualVisualV2Schema.nodeFromJSON(
        visual.semanticV2ToTiptap(source),
      );
      const host = document.createElement("div");
      host.append(
        DOMSerializer.fromSchema(visual.ritualVisualV2Schema).serializeFragment(
          node.content,
        ),
      );
      expect(
        visual.semanticV2FromTiptap(
          DOMParser.fromSchema(visual.ritualVisualV2Schema)
            .parse(host)
            .toJSON(),
        ),
      ).toEqual(source);
    }),
);

it.each(modes)(
  "rejects invalid structured hall clipboard data with native %s",
  async (mode) =>
    withNative(mode, async () => {
      const [{ DOMParser, DOMSerializer }, semantic, visual] =
        await Promise.all([
          import("@tiptap/pm/model"),
          import("./semanticV2"),
          import("./tiptapRitualV2"),
        ]);
      const source = semantic.parseRitualSemanticV2Json(
        golden.cases.find((entry) => entry.name === "hall-owned-names")!.source,
      )!;
      const node = visual.ritualVisualV2Schema.nodeFromJSON(
        visual.semanticV2ToTiptap(source),
      );
      const clean = document.createElement("div");
      clean.append(
        DOMSerializer.fromSchema(visual.ritualVisualV2Schema).serializeFragment(
          node.content,
        ),
      );
      expect(
        visual.semanticV2FromTiptap(
          DOMParser.fromSchema(visual.ritualVisualV2Schema)
            .parse(clean.cloneNode(true))
            .toJSON(),
        ),
      ).toEqual(source);
      const mutations = [
        (meta: Record<string, unknown>) => {
          meta.children = [{ kind: "text", text: "Forbidden hall text" }];
        },
        (meta: Record<string, unknown>) => {
          meta.children = [
            {
              kind: "element",
              id: "BadNestedHall001",
              tag: "gdHall",
              attrs: {},
            },
          ];
        },
        (meta: Record<string, unknown>) => {
          meta.attrs = { src: "/forbidden.png" };
        },
        (meta: Record<string, unknown>) => {
          meta.attrs = JSON.parse('{"__proto__":{"polluted":true}}');
        },
        (meta: Record<string, unknown>) => {
          meta.id = "bad";
        },
        (meta: Record<string, unknown>) => {
          meta.version = 1;
        },
        (meta: Record<string, unknown>) => {
          meta.children = [
            {
              kind: "element",
              id: "DuplicateHall001",
              tag: "point",
              attrs: {},
            },
            {
              kind: "element",
              id: "DuplicateHall001",
              tag: "point",
              attrs: {},
            },
          ];
        },
      ];
      for (const mutate of mutations) {
        const host = clean.cloneNode(true) as HTMLDivElement;
        const hall = host.querySelector('[data-ritual-v2-atom="gdHall"]')!;
        const meta = JSON.parse(hall.getAttribute("data-ritual-v2-meta")!);
        mutate(meta);
        hall.setAttribute("data-ritual-v2-meta", JSON.stringify(meta));
        const parsed = DOMParser.fromSchema(visual.ritualVisualV2Schema).parse(
          host,
        );
        const result = visual.semanticV2FromTiptap(parsed.toJSON());
        expect(
          result.nodes.some(
            (entry) => entry.kind === "element" && entry.tag === "gdHall",
          ),
        ).toBe(false);
      }
      expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false);
    }),
);

// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { MessageFormat } from "messageformat";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Render } from "./blocks";
import DocContext from "./context";
import golden from "./fixtures/ritualMessageV1.json";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "./ritualReaderV2";
import { parseRitualSemanticV2Json, semanticV2ToJrt } from "./semanticV2";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const he = createEnglishParticipantSettings({ title: "Frater", preset: "he" });
const she = createEnglishParticipantSettings({ title: "Soror", preset: "she" });
const they = createEnglishParticipantSettings({
  title: "Soror",
  preset: "they",
});
const profile = (
  children: unknown[],
  fallbacks: object = { candidate: he },
) => ({ version: 2, locale: "en", participantFallbacks: fallbacks, children });
const person = (form = "subject", extra: object = {}) => ({
  type: "person",
  referenceId: "Person0000000001",
  role: "candidate",
  form,
  ...extra,
});
const message = () => ({
  type: "message",
  referenceId: "Message000000001",
  message: golden.message,
});
const text = (value: unknown): string => {
  if (!value || typeof value !== "object") return "";
  const row = value as Record<string, unknown>;
  return row.type === "text"
    ? String(row.value)
    : Array.isArray(row.children)
      ? row.children.map(text).join("")
      : "";
};
const read = (value: unknown) => readRitualReaderV2(JSON.stringify(value));

describe("profile-2 participant materialization", () => {
  it("rejects invalid contexts even when no participant is interpreted", () => {
    const invalid = { local: { candidate: { subject: 3 } } };
    for (const children of [[], [{ type: "gdHall", children: [person()] }]]) {
      const owned = read(profile(children, {}));
      expect(owned).not.toBeNull();
      expect(() => materializeRitualReaderV2(owned!, invalid)).toThrow(
        "Invalid participant binding",
      );
    }
  });

  it("degrades the whole view deterministically when valid context expansion exceeds the output budget", () => {
    const children = Array.from({ length: 17_000 }, (_, index) => ({
      ...person("title"),
      referenceId: `Person${String(index).padStart(10, "0")}`,
    }));
    const owned = read(profile(children))!;
    expect(owned).not.toBeNull();
    const result = materializeRitualReaderV2(owned, {
      local: { candidate: { title: "x".repeat(256) } },
    });
    expect(text(result.document)).toBe(
      "This ritual is too large to display with these participant settings.",
    );
    expect(result.diagnostics).toEqual([{ code: "output-limit" }]);
    expect(owned.children).toHaveLength(17_000);
  });

  it("checks unselected message branches, cross-variant IDs and inline address hints", () => {
    const invalid = JSON.parse(JSON.stringify(golden.message));
    invalid.model.variants[1].value[0].options["u:id"] =
      invalid.model.variants[0].value[0].options["u:id"];
    expect(read(profile([{ ...message(), message: invalid }]))).toBeNull();
    const missing = JSON.parse(JSON.stringify(golden.message));
    missing.model.variants[1].value[0].options.role.value = "unknown";
    expect(read(profile([{ ...message(), message: missing }]))).toBeNull();
    const mismatch = JSON.parse(JSON.stringify(golden.message));
    Object.assign(mismatch.model.variants[1].value[0].options, {
      form: { type: "literal", value: "address" },
      label: { type: "literal", value: "Candidate" },
      authoredTitle: { type: "literal", value: "Soror" },
      sourceLocale: { type: "literal", value: "en" },
    });
    expect(read(profile([{ ...message(), message: mismatch }]))).toBeNull();
  });

  it("accepts prose list ancestry and own constructor bindings without flattening legacy arrays", () => {
    const owned = read(
      profile(
        [
          {
            type: "ul",
            children: [
              { type: "li", children: [{ ...person(), role: "constructor" }] },
            ],
          },
        ],
        { constructor: he },
      ),
    )!;
    expect(
      text(
        materializeRitualReaderV2(owned, { local: { constructor: she } })
          .document,
      ),
    ).toBe("she");
    const inert = read(profile([[person()]], {}))!;
    const output = materializeRitualReaderV2(inert);
    expect(output.document.children).toEqual([[person()]]);
    const view = render(<Render doc={output.document} onChange={undefined} />);
    expect(view.container.textContent).toBe("");
  });

  it("surfaces a whole-message fallback and diagnostic when the runtime fails", () => {
    const owned = read(profile([message()]))!;
    vi.spyOn(MessageFormat.prototype, "formatToParts").mockImplementation(
      () => {
        throw new Error("Synthetic runtime failure");
      },
    );
    const result = materializeRitualReaderV2(owned);
    expect(text(result.document)).toBe(golden.message.fallback);
    expect(result.diagnostics).toEqual([
      { referenceId: "Message000000001", code: "message-error" },
    ]);
  });

  it("reads actual compiler output and keeps source/profile bytes unchanged across context changes", () => {
    const source = JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [
        {
          kind: "element",
          id: "Declare000000001",
          tag: "declareParticipant",
          attrs: { role: "candidate", locale: "en", settings: he },
        },
        {
          kind: "element",
          id: "Message000000001",
          tag: "message",
          attrs: { message: golden.message },
        },
      ],
    });
    const compiled = semanticV2ToJrt(parseRitualSemanticV2Json(source)!);
    const bytes = JSON.stringify(compiled),
      owned = readRitualReaderV2(bytes)!;
    expect(owned).not.toBeNull();
    for (const [candidate, expected] of [
      [he, "He is ready."],
      [she, "She is ready."],
      [they, "They are ready."],
    ] as const) {
      const result = materializeRitualReaderV2(owned, { local: { candidate } });
      expect(text(result.document)).toBe(expected);
      expect(result.diagnostics).toEqual([]);
      expect(JSON.stringify(owned)).toBe(bytes);
    }
    expect(JSON.stringify(compiled)).toBe(bytes);
    expect(
      materializeRitualReaderV2(owned, {
        local: { candidate: { subject: "they" } },
      }).document,
    ).toEqual(materializeRitualReaderV2(owned).document);
  });

  it("uses the existing renderer with bold variable parts, literal role labels and escaped isolated text", () => {
    const owned = read(
      profile([
        {
          type: "task",
          role: "candidate",
          say: true,
          children: [
            person("address", {
              label: "Candidate",
              authoredTitle: "Frater",
              sourceLocale: "en",
            }),
          ],
        },
      ]),
    )!;
    const result = materializeRitualReaderV2(owned, {
      local: { candidate: { title: "<script>alert(1)</script>" } },
    });
    const view = render(
      <DocContext.Provider value={{ vars: {}, roles: {} }}>
        <Render doc={result.document} onChange={undefined} />
      </DocContext.Provider>,
    );
    expect(view.container.querySelector(".say")?.textContent).toBe(
      "<script>alert(1)</script> Candidate",
    );
    expect(view.container.querySelector("script")).toBeNull();
    expect(view.container.querySelector("b")?.textContent).toBe(
      "<script>alert(1)</script>",
    );
    expect(
      view.container.querySelector("span[dir=auto]")?.getAttribute("style"),
    ).toContain("unicode-bidi: isolate");
    expect(view.container.querySelector("b")?.textContent).not.toContain(
      "Candidate",
    );
  });

  it.each(["root", "summary", "list", "footnote"])(
    "keeps generated titles and messages plain in non-spoken %s content",
    (placement) => {
      const children = [
        person("title"),
        { type: "text", value: " " },
        message(),
        {
          type: "b",
          children: [{ ...person("object"), referenceId: "Person0000000002" }],
        },
      ];
      const container =
        placement === "root"
          ? children
          : placement === "list"
            ? [{ type: "ul", children: [{ type: "li", children }] }]
            : [{ type: placement, children }];
      const owned = read(profile(container))!;
      expect(owned).not.toBeNull();
      const before = JSON.stringify(owned);
      const output = materializeRitualReaderV2(owned, {
        local: { candidate: she },
      });
      expect(text(output.document)).toBe("Soror She is ready.her");
      const generatedBold: unknown[] = [];
      const authoredBold: unknown[] = [];
      const visit = (value: unknown) => {
        if (!value || typeof value !== "object") return;
        const n = value as { type?: string; children?: unknown[] };
        if (n.type === "b") authoredBold.push(n);
        if (n.type === "span") {
          generatedBold.push(
            ...(n.children ?? []).filter(
              (c) => (c as { type?: string }).type === "b",
            ),
          );
        }
        for (const child of n.children ?? []) visit(child);
      };
      visit(output.document);
      expect(generatedBold).toEqual([]);
      expect(authoredBold.map(text)).toEqual(["her"]);
      expect(JSON.stringify(owned)).toBe(before);
    },
  );

  it("resolves action titles and pronouns without generated bold, preserving spoken and authored emphasis", () => {
    const address = (referenceId: string) => ({
      ...person("address", {
        label: "Candidate",
        authoredTitle: "Frater",
        sourceLocale: "en",
      }),
      referenceId,
    });
    const actionMessage = { ...message(), referenceId: "ActionMessage001" };
    const owned = read(
      profile([
        {
          type: "task",
          do: true,
          role: "candidate",
          children: [
            { type: "i", children: [address("ActionPerson0010")] },
            { type: "text", value: ". " },
            actionMessage,
            {
              type: "b",
              children: [{ type: "text", value: " Authored emphasis" }],
            },
          ],
        },
        {
          type: "task",
          say: true,
          role: "candidate",
          children: [
            address("SpeechPerson0010"),
            { ...person(), referenceId: "SpeechSubject010" },
          ],
        },
      ]),
    )!;
    const before = JSON.stringify(owned);
    const result = materializeRitualReaderV2(owned, {
      temple: { candidate: she },
    });
    const view = render(
      <DocContext.Provider value={{ vars: {}, roles: {} }}>
        <Render doc={result.document} onChange={undefined} />
      </DocContext.Provider>,
    );
    const action = view.container.querySelector('[data-kind="do"]')!;
    const speech = view.container.querySelector('[data-kind="say"]')!;
    expect(action.textContent).toContain("Soror Candidate. She is ready.");
    expect(
      [...action.querySelectorAll("b")].map((node) => node.textContent),
    ).toEqual([" Authored emphasis"]);
    expect(
      action.querySelector('span[dir="auto"]')?.getAttribute("style"),
    ).toContain("unicode-bidi: isolate");
    expect(
      [...speech.querySelectorAll("b")].map((node) => node.textContent),
    ).toContain("Soror");
    expect(
      [...speech.querySelectorAll("b")].map((node) => node.textContent),
    ).toContain("she");
    expect(JSON.stringify(owned)).toBe(before);
    expect(result.diagnostics).toEqual([]);
  });
  it.each([
    [he, "Frater", "him"],
    [she, "Soror", "her"],
    [they, "Soror", "them"],
  ] as const)(
    "keeps the wand action pronoun plain while the spoken officer title is bold (%s)",
    (settings, title, object) => {
      const owned = read(
        profile([
          {
            type: "task",
            say: true,
            role: "hierophant",
            children: [
              {
                ...person("address", {
                  label: "Stolistes",
                  authoredTitle: "Frater",
                  sourceLocale: "en",
                }),
                referenceId: "WandSpeech000001",
              },
            ],
          },
          {
            type: "task",
            do: true,
            role: "hierophant",
            children: [
              { type: "text", value: "Hierophant gives " },
              {
                type: "i",
                children: [
                  { ...person("object"), referenceId: "WandAction000001" },
                ],
              },
              { type: "text", value: " the wand." },
            ],
          },
        ]),
      )!;
      const before = JSON.stringify(owned);
      const result = materializeRitualReaderV2(owned, {
        local: { candidate: settings },
      });
      const view = render(
        <DocContext.Provider value={{ vars: {}, roles: {} }}>
          <Render doc={result.document} onChange={undefined} />
        </DocContext.Provider>,
      );
      const action = view.container.querySelector('[data-kind="do"]')!;
      const speech = view.container.querySelector('[data-kind="say"]')!;
      expect(action.textContent).toContain(
        `Hierophant gives ${object} the wand.`,
      );
      expect(action.querySelector("b, strong")).toBeNull();
      expect(action.querySelector('span[dir="auto"]')?.textContent).toBe(
        object,
      );
      expect(speech.textContent).toContain(`${title} Stolistes`);
      expect(
        [...speech.querySelectorAll("b")].map((n) => n.textContent),
      ).toEqual([title]);
      expect(JSON.stringify(owned)).toBe(before);
      expect(result.diagnostics).toEqual([]);
    },
  );
  it.each(["standalone", "inside speech"] as const)(
    "resolves instructional notes without generated bold (%s), preserving ordinary speech and authored emphasis",
    (placement) => {
      const note = {
        type: "note",
        children: [
          {
            ...person("address", {
              label: "Candidate",
              authoredTitle: "Frater",
              sourceLocale: "en",
            }),
            referenceId: "NoteAddress00001",
          },
          { type: "text", value: " gives " },
          { ...person("object"), referenceId: "NoteObject000001" },
          { type: "text", value: " the wand. " },
          { ...message(), referenceId: "NoteMessage00001" },
          {
            type: "b",
            children: [
              { type: "text", value: " Authored instruction emphasis" },
            ],
          },
        ],
      };
      const speech = {
        type: "task",
        say: true,
        role: "candidate",
        children: [
          {
            ...person("address", {
              label: "Candidate",
              authoredTitle: "Frater",
              sourceLocale: "en",
            }),
            referenceId: "NoteSpeech000001",
          },
          { ...person(), referenceId: "NoteSpeech000002" },
          ...(placement === "inside speech" ? [note] : []),
        ],
      };
      const owned = read(
        profile(placement === "standalone" ? [note, speech] : [speech]),
      )!;
      expect(owned).not.toBeNull();
      const before = JSON.stringify(owned),
        result = materializeRitualReaderV2(owned, {
          temple: { candidate: she },
        });
      const view = render(
        <DocContext.Provider value={{ vars: {}, roles: {} }}>
          <Render doc={result.document} onChange={undefined} />
        </DocContext.Provider>,
      );
      const instruction = view.container.querySelector(
        '[data-ritual-frame="note"]',
      )!;
      expect(instruction.textContent).toContain(
        "Soror Candidate gives her the wand. She is ready.",
      );
      expect(instruction.querySelector('span[dir="auto"] > b')).toBeNull();
      expect(
        [...instruction.querySelectorAll("b")].map((n) => n.textContent),
      ).toEqual([" Authored instruction emphasis"]);
      expect(
        instruction.querySelector('span[dir="auto"]')?.getAttribute("style"),
      ).toContain("unicode-bidi: isolate");
      const spoken = view.container.querySelector('[data-kind="say"]')!;
      expect(
        [...spoken.querySelectorAll('span[dir="auto"] > b')].map(
          (n) => n.textContent,
        ),
      ).toEqual(["Soror", "she"]);
      expect(JSON.stringify(owned)).toBe(before);
      expect(result.diagnostics).toEqual([]);
    },
  );
  it("an explicit spoken task inside a note restores spoken variable emphasis", () => {
    const owned = read(
      profile([
        {
          type: "note",
          children: [
            { ...person("object"), referenceId: "OuterNote0000001" },
            {
              type: "task",
              say: true,
              role: "candidate",
              children: [{ ...person(), referenceId: "SpokenNote000001" }],
            },
          ],
        },
      ]),
    )!;
    const result = materializeRitualReaderV2(owned, {
      local: { candidate: she },
    });
    const view = render(
      <DocContext.Provider value={{ vars: {}, roles: {} }}>
        <Render doc={result.document} onChange={undefined} />
      </DocContext.Provider>,
    );
    const note = view.container.querySelector('[data-ritual-frame="note"]')!;
    expect(note.querySelector(':scope > span[dir="auto"]')?.textContent).toBe(
      "her",
    );
    expect(note.querySelector(':scope > span[dir="auto"] > b')).toBeNull();
    expect(
      note.querySelector('[data-kind="say"] span[dir="auto"] > b')?.textContent,
    ).toBe("she");
  });
  it("restores generated spoken emphasis inside nested speech while inline action containers stay plain", () => {
    const owned = read(
      profile([
        {
          type: "task",
          do: true,
          role: "candidate",
          children: [
            {
              type: "i",
              children: [{ ...person(), referenceId: "ActionSubject010" }],
            },
            {
              type: "task",
              say: true,
              role: "candidate",
              children: [{ ...person(), referenceId: "NestedSubject010" }],
            },
          ],
        },
      ]),
    )!;
    const result = materializeRitualReaderV2(owned, {
      local: { candidate: she },
    });
    const view = render(
      <DocContext.Provider value={{ vars: {}, roles: {} }}>
        <Render doc={result.document} onChange={undefined} />
      </DocContext.Provider>,
    );
    expect(view.container.querySelector("i")?.textContent).toBe("she");
    expect(view.container.querySelector("i b")).toBeNull();
    expect(
      view.container.querySelector('[data-kind="say"] b')?.textContent,
    ).toBe("she");
  });
  it("keeps five pronoun forms and independent title choices in the shared resolver", () => {
    const forms = [
      "title",
      "subject",
      "object",
      "possessiveDeterminer",
      "possessivePronoun",
      "reflexive",
    ];
    const owned = read(
      profile(
        forms.map((form, index) => ({
          ...person(form),
          referenceId: `Person${String(index).padStart(10, "0")}`,
        })),
      ),
    )!;
    const result = materializeRitualReaderV2(owned, {
      local: { candidate: { ...she, title: "Frater" } },
    });
    expect(text(result.document)).toBe("Fratersheherherhersherself");
  });

  it("copies hall-owned names without interpreting participant tags or mutating the profile", () => {
    const hall = {
      type: "gdHall",
      children: [person(), { type: "message", arbitrary: "diagram" }],
    };
    const owned = read(profile([hall], {}))!;
    const before = JSON.stringify(owned);
    const result = materializeRitualReaderV2(owned);
    expect(result.document.children).toEqual([hall]);
    const copy = result.document.children[0] as { children: unknown[] };
    copy.children.push("renderer-owned mutation");
    expect(JSON.stringify(owned)).toBe(before);
  });

  it("accepts only complete own-key fallbacks and checks every branch, ID and authored title", () => {
    for (const invalid of [
      { ...profile([]), version: 1 },
      { ...profile([]), locale: "he" },
      { ...profile([]), extra: true },
      profile([person()], {}),
      profile([person()], { candidate: { title: "Frater" } }),
      profile([
        person("address", {
          label: "Candidate",
          authoredTitle: "Soror",
          sourceLocale: "en",
        }),
      ]),
      profile([message()], {}),
      profile([person(), person()]),
      profile([message(), message()]),
      profile([
        { type: "title", children: [{ type: "b", children: [person()] }] },
      ]),
      profile([{ type: "ul", children: [person()] }]),
      profile([{ ...person(), children: [] }]),
      profile([{ type: "declareParticipant" }]),
      profile([{ ...person(), referenceId: "bad" }]),
      profile([{ ...person(), role: "constructor" }], {}),
    ])
      expect(read(invalid)).toBeNull();
    expect(
      read(
        profile([{ ...person(), role: "constructor" }], { constructor: he }),
      ),
    ).not.toBeNull();
    const source = JSON.stringify(profile([person()]));
    expect(
      readRitualReaderV2(
        source.replace('"version":2', '"version":1,"version":2'),
      ),
    ).toBeNull();
    expect(
      readRitualReaderV2(source.replace('"en"', '"en\\ud800"')),
    ).toBeNull();
  });

  it("uses portable Unicode checks and rejects forged profiles or malformed layers", () => {
    const bytes = JSON.stringify(profile([message()]));
    vi.spyOn(String.prototype, "isWellFormed").mockImplementation(() => {
      throw new Error("Unavailable newer built-in");
    });
    const owned = readRitualReaderV2(bytes)!;
    expect(text(materializeRitualReaderV2(owned).document)).toBe(
      "He is ready.",
    );
    expect(() => materializeRitualReaderV2(JSON.parse(bytes))).toThrow();
    expect(() =>
      materializeRitualReaderV2(owned, {
        local: { candidate: { subject: 3 } },
      }),
    ).toThrow();
  });
});

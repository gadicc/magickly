import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createRitualMessage,
  parseRitualMessageJson,
  printRitualMessage,
} from "./ritualMessage";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { parseRitualPug } from "./ritualPug";
import { lexRitualPug } from "./ritualPugLex";
import {
  parseRitualPugV2,
  parseRitualPugV2WithLocations,
  printRitualPugV2,
  RITUAL_PUG_V2_HEADER,
  ritualPugV2Addresses,
} from "./ritualPugV2";
import { parseRitualSemanticV2Json, semanticV2ToJrt } from "./semanticV2";

const he = createEnglishParticipantSettings({ title: "Frater", preset: "he" });
const declarations = (roles = ["stolistes"], settings = he) =>
  roles
    .map(
      (role) =>
        `declareParticipant(role=${JSON.stringify(role)}, locale="en", settings=${JSON.stringify(settings)})/`,
    )
    .join("\n");
const source = (body: string, roles?: string[], settings = he) =>
  `${RITUAL_PUG_V2_HEADER}\n${declarations(roles, settings)}\n${body}\n`;
const roundtrip = (text: string) => {
  const document = parseRitualPugV2(text);
  const printed = printRitualPugV2(document);
  expect(parseRitualPugV2(printed)).toEqual(document);
  expect(printRitualPugV2(parseRitualPugV2(printed))).toBe(printed);
  return { document, printed };
};

describe("Ritual Pug version 2", () => {
  it("preserves blank annotations beside raw messages and after enclosing blocks", () => {
    for (const body of [
      'message(bindings={}, fallback="Fallback").\n  {{Hello}}\nritualBlank/\nnote text',
      'message(bindings={}, fallback="Fallback").\n  {{Hello}}\nritualBlank/',
      'note\n  message(bindings={}, fallback="Fallback").\n    {{Hello}}\n  ritualBlank/\nnote next',
      'note\n  message(bindings={}, fallback="Fallback").\n    {{Hello}}\nritualBlank/\nnote next',
    ]) {
      const { printed } = roundtrip(source(body, []));
      expect(printed).toContain("ritualBlank/");
    }
  });

  it("requires explicit MF2 patterns so blank envelope separators cannot become message text", () => {
    expect(() =>
      parseRitualPugV2(
        source(
          'message(bindings={}, fallback="Fallback").\n  Hello\n\nnote text',
          [],
        ),
      ),
    ).toThrow(/explicit MF2 pattern/);
    const one = parseRitualPugV2(
      source(
        'message#Message000000001(bindings={}, fallback="Fallback").\n  {{Hello}}\nnote text',
        [],
      ),
    );
    const separated = parseRitualPugV2(
      source(
        'message#Message000000001(bindings={}, fallback="Fallback").\n  {{Hello}}\n\nnote text',
        [],
      ),
    );
    expect(semanticV2ToJrt(one).children[0]).toEqual(
      semanticV2ToJrt(separated).children[0],
    );
  });

  it("uses normalized line coordinates for bare-CR envelopes while retaining payload indentation", () => {
    const text = source(
      'message(bindings={}, fallback="Fallback").\n  {{Line\n odd\n  }}\nnote text',
      [],
    );
    expect(
      semanticV2ToJrt(parseRitualPugV2(text.replaceAll("\n", "\r"))),
    ).toMatchObject({ version: 2 });
    const before = semanticV2ToJrt(parseRitualPugV2(text))
      .children[0] as unknown as { message: unknown };
    const after = semanticV2ToJrt(parseRitualPugV2(text.replaceAll("\n", "\r")))
      .children[0] as unknown as { message: unknown };
    expect(after.message).toEqual(before.message);
  });
  it("leaves addresses literal beneath permanently non-prose ancestors", () => {
    const ignored = roundtrip(
      source('title(text="Heading")\n  b Frater Stolistes', []),
    );
    expect(JSON.stringify(ignored.document)).not.toContain('"form":"address"');
  });
  it("recognizes bounded natural addresses alongside existing grade/variable shortcuts", () => {
    const { document, printed } = roundtrip(
      source(
        "Hierophant: Ask Frater Stolistes for ${templeName}, at 0=0 today.",
      ),
    );
    expect(printed).toMatch(/Frater Stolistes#[A-Za-z0-9]{16}/);
    expect(printed).toContain("${templeName#");
    expect(printed).toMatch(/0=0#[A-Za-z0-9]{16}/);
    expect(JSON.stringify(document)).toContain('"authoredTitle":"Frater"');
    expect(semanticV2ToJrt(document).children).toMatchObject([
      { type: "task", role: "hierophant" },
    ]);
    expect(() => parseRitualPug(printed)).toThrow();
  });

  it("freezes exact labels and preserves longer labels, aliases, titles and IDs", () => {
    const bytes = readFileSync(
      new URL("./ritualPugV2Vocabulary.json", import.meta.url),
    );
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      "9cf06232c9ac45e381717685a3366a3771befbbaf2642beb33239ef9fdf715d0",
    );
    const { printed, document } = roundtrip(
      source(
        "note Frater Past Hierophant#AbCdEf0123456789 greets Frater Kerux#BbCdEf0123456789.",
        ["pastHierophant", "keryx"],
      ),
    );
    expect(printed).toContain("Frater Past Hierophant#AbCdEf0123456789");
    expect(printed).toContain("Frater Kerux#BbCdEf0123456789");
    expect(JSON.stringify(document)).toContain('"label":"Kerux"');
    const soror = createEnglishParticipantSettings({
      title: "Soror",
      preset: "they",
    });
    expect(
      roundtrip(source("note Soror Stolistes.", ["stolistes"], soror)).printed,
    ).toContain("Soror Stolistes#");
  });

  it("leaves unknown, plural, possessive, combining-mark, split and malformed-ID lookalikes literal", () => {
    for (const text of [
      "Fratres Stolistes",
      "Frater Stolisties",
      "Frater Stolistes's",
      "Frater Stolistes’s",
      "Frater Stolistes\u0301",
      "Frater\nStolistes",
      "Frater  Stolistes",
      "frater Stolistes",
      "Frater Stolistes#bad",
      "Frater Stolistes-extra",
      "Frater CandidateName",
    ])
      expect(ritualPugV2Addresses(text), text).toEqual([]);
    expect(
      roundtrip(source("note Frater #[b Stolistes]")).document.nodes,
    ).toHaveLength(2);
  });

  it("protects literal wrappers, attributes, annotations, legacy and hall contexts", () => {
    const { document, printed } = roundtrip(
      source(
        'note #[ritualText(value="Frater Stolistes")/] #[img(src="Frater Stolistes")/]\n//- Frater Stolistes\nritualLegacy#AbCdEf0123456789(raw={"type":"unknown-widget","value":"Frater Stolistes"})/\ngdHall\n  person(role="Frater Stolistes")/',
      ),
    );
    expect(JSON.stringify(document)).not.toContain('"form":"address"');
    expect(printed).toContain('ritualText(value="Frater Stolistes")');
    expect(() =>
      parseRitualPugV2(source("gdHall\n  Frater Stolistes")),
    ).toThrow();
  });

  it("prints ambiguous literal/shortcut neighbours explicitly and never changes node boundaries", () => {
    const parsed = parseRitualPugV2(
      source("note Frater Stolistes#AbCdEf0123456789."),
    );
    const value = JSON.parse(JSON.stringify(parsed));
    const note = value.nodes[1];
    const person = note.children[0];
    for (const children of [
      [{ kind: "text", text: "x" }, person],
      [person, { kind: "text", text: "s" }],
      [person, { kind: "text", text: "’s" }],
      [
        { kind: "text", text: "Frater" },
        { kind: "text", text: " Stolistes" },
      ],
      [{ kind: "text", text: "Frater Stolistes" }],
    ]) {
      note.children = children;
      const doc = parseRitualSemanticV2Json(JSON.stringify(value))!;
      expect(parseRitualPugV2(printRitualPugV2(doc))).toEqual(doc);
    }
  });

  it("keeps surviving repeated occurrences attached to their own identities", () => {
    const text = source(
      "note Frater Stolistes#AbCdEf0123456789, Frater Stolistes#BbCdEf0123456789.",
    );
    const remaining = text.replace("Frater Stolistes#AbCdEf0123456789, ", "");
    const { printed } = roundtrip(remaining);
    expect(printed).toContain("Frater Stolistes#BbCdEf0123456789");
    expect(printed).not.toContain("AbCdEf0123456789");
  });

  it("parses raw MF2 blocks, allocating IDs once without Pug interpolation or other shortcuts", () => {
    const text = source(
      'Hierophant:\n  message(bindings={"verb":{"role":"candidate","locale":"en","feature":"verbAgreement"}}, fallback="The candidate is ready.").\n    .input {$verb :string}\n    .match $verb\n    singular-verb {{{#person role=candidate form=subject capitalization=sentence /} {#variable}is{/variable} ready.}}\n    plural-verb {{{#person role=candidate form=subject capitalization=sentence /} {#variable}are{/variable} ready.}}\n    * {{Literal #[markup], 0=0 and Frater Stolistes.}}',
      ["candidate"],
    );
    const { printed, document } = roundtrip(text);
    expect(printed).toContain("message#");
    expect(printed).toContain("u:id=");
    expect(printed).toContain("Literal #[markup], 0=0 and Frater Stolistes.");
    expect(JSON.stringify(document)).not.toContain('"form":"address"');
    expect(JSON.stringify(document)).not.toContain('"tag":"grade"');
  });

  it("preserves multiline attributes, internal blank lines and meaningful whitespace in message bodies", () => {
    const { document } = roundtrip(
      source(
        'message(\n  bindings={},\n  fallback="Visible fallback"\n).\n  {{  Leading spaces\n\n    nested literal\n  trailing  }}',
        [],
      ),
    );
    const envelope = semanticV2ToJrt(document).children[0] as unknown as {
      message: unknown;
    };
    expect(
      printRitualMessage(
        parseRitualMessageJson(JSON.stringify(envelope.message))!,
      ),
    ).toContain("Leading spaces");
    for (const text of [
      "  Leading",
      "\nLeading\n",
      "Line\n\n  Indented\n",
      "Line\n Odd\n\tTab",
      "Line\rBreak",
      " .dot",
      "Literal \\{braces\\} and \\\\ slash",
    ]) {
      const message = createRitualMessage(
        `{{${text}}}`,
        {},
        "Visible fallback",
      );
      const value = parseRitualSemanticV2Json(
        JSON.stringify({
          format: "magickli-ritual",
          version: 2,
          nodes: [
            {
              kind: "element",
              id: "AbCdEf0123456789",
              tag: "message",
              attrs: { message },
            },
          ],
        }),
      )!;
      expect(parseRitualPugV2(printRitualPugV2(value))).toEqual(value);
    }
  });

  it("resets raw mode after a message and never borrows an earlier tag's dot ownership", () => {
    for (const next of ["note.", ".note.", "#note."])
      expect(
        lexRitualPug(
          `message.\n  Literal #[markup]\n${next}\n  #{expression}\n`,
          { rawMessages: true },
        ).some((token) => token.type === "interpolated-code"),
      ).toBe(true);
    expect(() =>
      parseRitualPugV2(
        source(
          'message(bindings={}, fallback="Fallback").\n  {{Literal #[markup]}}\nnote #{expression}',
          [],
        ),
      ),
    ).toThrow();
  });

  it("retains source locations for owned immutable nodes and folded address IDs", () => {
    const { document, locations } = parseRitualPugV2WithLocations(
      source("note Before Frater Stolistes#AbCdEf0123456789."),
    );
    const note = document.nodes[1];
    if (note.kind !== "element" || note.tag !== "note")
      throw new Error("Expected note");
    const person = note.children![1];
    expect(locations.get(person)).toMatchObject({
      line: 3,
      column: 13,
      id: { line: 3, column: 29 },
    });
  });
});

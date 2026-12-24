import { describe, expect, it } from "vitest";
import { createRitualMessage } from "./ritualMessage";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import { parseRitualPugV2 } from "./ritualPugV2";
import { materializeRitualPugV2Ids } from "./ritualPugV2IdentityEdits";

const settings = createEnglishParticipantSettings({
  title: "Frater",
  preset: "he",
});
const head = `//- magickli-ritual-pug 2\ndeclareParticipant(role="stolistes", locale="en", settings=${JSON.stringify(settings)})/\n`;
const strip = (source: string) =>
  source.replace(/#[A-Za-z0-9]{16}/g, "").replace(/ u:id=[A-Za-z0-9]{16}/g, "");

describe("Pug 2 insertion-only identity projection", () => {
  it("reserves explicit IDs before considering retained ownership hints", () => {
    const base = head + "note A\n";
    const first = materializeRitualPugV2Ids(base);
    const retained = first.baseIdentities.at(-1)!;
    const source = base + `note#${retained.id} B\n`;
    const result = materializeRitualPugV2Ids(source, [retained]);
    expect(result.source).toContain(`note#${retained.id} B`);
    expect(
      result.baseIdentities.find((entry) => entry.at === retained.at)!.id,
    ).not.toBe(retained.id);
    expect(parseRitualPugV2(result.source)).toEqual(result.document);
  });

  it("keeps seeded ownership when a fresh node is inserted before it", () => {
    const first = materializeRitualPugV2Ids(head + "note A\n");
    const retained = first.baseIdentities.at(-1)!;
    const inserted = "note Fresh\n";
    const result = materializeRitualPugV2Ids(head + inserted + "note A\n", [
      { at: retained.at + inserted.length, id: retained.id },
    ]);
    expect(result.source).toContain(`note#${retained.id} A`);
    expect(new Set(result.identities.map((entry) => entry.id)).size).toBe(
      result.identities.length,
    );
  });

  it("maps shortcuts after escaped Pug interpolation and multiline message headers", () => {
    for (const escaped of ["\\#[", "\\#{", "\\!{", "\\\\#["]) {
      const source =
        head +
        `note ${escaped} then Frater Stolistes and \${name} at 0=0 today.\n`;
      const result = materializeRitualPugV2Ids(source);
      expect(strip(result.source)).toBe(source);
      expect(result.source).toMatch(/Frater Stolistes#[A-Za-z0-9]{16}/);
      expect(materializeRitualPugV2Ids(result.source).changes).toEqual([]);
    }
    const source =
      head +
      'message(\n  bindings={},\n  fallback="Fallback"\n).\n  {{{#person role=stolistes form=subject /}}}\n';
    expect(strip(materializeRitualPugV2Ids(source).source)).toBe(source);
  });

  it("preserves already explicit MF2 JSON-attribute IDs and reserves them against seeds", () => {
    const base = head + "note A\n";
    const retained = materializeRitualPugV2Ids(base).baseIdentities.at(-1)!;
    const message = createRitualMessage(
      `{{{#person u:id=${retained.id} role=stolistes form=subject /}}}`,
      {},
      "Fallback",
    );
    const source = base + `message(message=${JSON.stringify(message)})/\n`;
    const result = materializeRitualPugV2Ids(source, [retained]);
    expect(result.source).toContain(`u:id`);
    expect(
      result.baseIdentities.find((entry) => entry.at === retained.at)!.id,
    ).not.toBe(retained.id);
    expect(parseRitualPugV2(result.source)).toEqual(result.document);
    expect(materializeRitualPugV2Ids(result.source).changes).toEqual([]);
  });

  it("inserts ordinary, speech, inline and natural-shortcut identities without reformatting", () => {
    const source =
      head +
      [
        "Hierophant: Ask Frater Stolistes for ${name} at 0=0 today.",
        "* Keryx Move.",
        'note  #[b words] #[person(role="stolistes", form="title")/]',
        'ritualLegacy(raw={"type":"unknown-widget","value":"Kept"})/',
        "",
      ].join("\n");
    const result = materializeRitualPugV2Ids(source);
    expect(strip(result.source)).toBe(source);
    expect(result.baseSource).toBe(source);
    expect(result.source).toMatch(/Hierophant#[A-Za-z0-9]{16}:/);
    expect(result.source).toMatch(/\* Keryx#[A-Za-z0-9]{16} Move/);
    expect(result.source).toMatch(/Frater Stolistes#[A-Za-z0-9]{16}/);
    expect(result.source).toMatch(/\$\{name#[A-Za-z0-9]{16}\}/);
    expect(result.source).toMatch(/0=0#[A-Za-z0-9]{16} today/);
    expect(parseRitualPugV2(result.source)).toEqual(result.document);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.changes)).toBe(true);
    const again = materializeRitualPugV2Ids(result.source);
    expect(again.source).toBe(result.source);
    expect(again.document).toEqual(result.document);
    expect(again.changes).toEqual([]);
    expect(again.baseIdentities).toEqual(result.identities);
    const seeded = materializeRitualPugV2Ids(source, result.baseIdentities);
    expect(seeded.source).toBe(result.source);
    expect(seeded.document).toEqual(result.document);
  });

  it("materializes every MF2 branch using actual markup names", () => {
    const source =
      head +
      [
        'message(bindings={"agreement":{"role":"stolistes","locale":"en","feature":"verbAgreement"}}, fallback="Fallback").',
        "  .input {$agreement :string}",
        "  .match $agreement",
        "  singular-verb {{{#person role=stolistes form=subject /} {#variable}is{/variable} ready.}}",
        "  plural-verb {{{#person role=stolistes form=subject /} {#variable}are{/variable} ready.}}",
        "  * {{The officer is ready.}}",
        "",
      ].join("\n");
    const result = materializeRitualPugV2Ids(source);
    expect(strip(result.source)).toBe(source);
    const ids = [...result.source.matchAll(/u:id=([A-Za-z0-9]{16})/g)].map(
      (match) => match[1],
    );
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(materializeRitualPugV2Ids(result.source).changes).toEqual([]);
    expect(
      materializeRitualPugV2Ids(source, result.baseIdentities).source,
    ).toBe(result.source);
  });

  it("keeps existing tag, shortcut, attribute and quoted MF2 identities byte-exact", () => {
    const source =
      head.replace(
        "declareParticipant(",
        "declareParticipant#Declaration00001(",
      ) +
      [
        'note(id="Note000000000001") Frater Stolistes#Person0000000001',
        'message#Message000000001(bindings={}, fallback="Fallback").',
        "  {{{#person u:id=|Inline0000000001| role=stolistes form=subject /} {#variable u:id=Variable00000001}is{/variable}}}",
        "",
      ].join("\n");
    const result = materializeRitualPugV2Ids(source);
    expect(result.source).toBe(source);
    expect(result.changes).toEqual([]);
  });

  it("leaves comment, attribute, explicit-literal and raw MF2 literal contents untouched", () => {
    const literal = "Frater Stolistes ${name} 0=0 u:id=lookalike";
    const source =
      head +
      [
        `//- ${literal}`,
        `title(text=${JSON.stringify(literal)})/`,
        `note\n  ritualText(value=${JSON.stringify(literal)})/`,
        'message(bindings={}, fallback="Fallback").',
        "  {{Literal \\{#person\\} u:id=lookalike and 0=0.}}",
        "",
      ].join("\n");
    const result = materializeRitualPugV2Ids(source);
    expect(strip(result.source)).toBe(source);
    expect(
      result.changes.every((change) => change.insert.startsWith("#")),
    ).toBe(true);
    expect(result.source).toContain(
      `ritualText(value=${JSON.stringify(literal)})/`,
    );
  });

  it("maps raw edits across physical line endings and meaningful odd indentation", () => {
    const base =
      head +
      [
        'message(bindings={}, fallback="Fallback").',
        "  {{A",
        " odd",
        "   {#person",
        " role=stolistes form=subject /}",
        "  }}",
        "",
      ].join("\n");
    for (const ending of ["\n", "\r\n", "\r"]) {
      const source = base.replaceAll("\n", ending);
      const result = materializeRitualPugV2Ids(source);
      expect(strip(result.source)).toBe(source);
      expect(materializeRitualPugV2Ids(result.source).changes).toEqual([]);
    }
  });

  it("materializes hall identities without treating hall message names as MF2", () => {
    const source = head + "gdHall\n  message.\n  item ${name}\n";
    const result = materializeRitualPugV2Ids(source);
    expect(strip(result.source)).toBe(source);
    expect(result.source).not.toContain("u:id=");
    expect(result.source).toMatch(/\$\{name#[A-Za-z0-9]{16}\}/);
  });

  it("refuses invalid or older source instead of repairing or reinterpreting it", () => {
    expect(() =>
      materializeRitualPugV2Ids(head + "note(incomplete="),
    ).toThrow();
    expect(() =>
      materializeRitualPugV2Ids("//- magickli-ritual-pug 1\nnote text"),
    ).toThrow();
  });
});

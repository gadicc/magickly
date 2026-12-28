import { describe, expect, it } from "vitest";
import { ritualMessageSourceIds } from "./ritualMessageSourceIds";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import {
  parseRitualPugV2,
  printRitualPugV2,
  RITUAL_PUG_V2_HEADER,
} from "./ritualPugV2";
import { ritualPugV2IdRanges } from "./ritualPugV2Ids";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";

const settings = createEnglishParticipantSettings({
  title: "Frater",
  preset: "he",
});
const head = `${RITUAL_PUG_V2_HEADER}\ndeclareParticipant#Declaration00001(role="candidate", locale="en", settings=${JSON.stringify(settings)})/\n`;

describe("v2 identity folding", () => {
  it("restores a speech with its text and a grade ID on the following line", () => {
    const source = `${RITUAL_PUG_V2_HEADER}\nHiereus#Task000000000001:\n  | Here is the 2=9#Grade00000000001 grade.\n`;
    const result = processRitualSourceV2Work({ id: 1, source, identities: [] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ranges.map(({ from, to }) => source.slice(from, to))).toEqual(
      ["#Task000000000001", "#Grade00000000001"],
    );
    expect(result.projection.changes).toEqual([]);
    expect(JSON.parse(result.projection.documentJson)).toEqual(
      parseRitualPugV2(source),
    );
  });

  it("maps only real IDs after escaped interpolation in the original source", () => {
    const source =
      head +
      "note \\#[ and \\#{ then Frater Candidate#Address000000001 and ${name#Variable00000001} at 0=0#Grade00000000001 today.\n";
    const ranges = ritualPugV2IdRanges(source)!;
    expect(ranges.map((range) => range.id)).toEqual([
      "Declaration00001",
      "Address000000001",
      "Variable00000001",
      "Grade00000000001",
    ]);
    for (const range of ranges)
      expect(source.slice(range.from, range.to)).toBe(`#${range.id}`);
  });

  it("does not fold comment-body lookalikes but retains actual hall-owned variable IDs", () => {
    for (const comment of ["//-"]) {
      const text = `${head}${comment} annotation\n  Frater Candidate#Literal000000001 and 0=0#Grade00000000001\n`;
      expect(ritualPugV2IdRanges(text)!.map((range) => range.id)).toEqual([
        "Declaration00001",
      ]);
    }
    expect(
      ritualPugV2IdRanges(`${head}// #[b#Literal000000001 literal]\n`),
    ).toBeNull();
    const hall = `${head}gdHall\n  message.\n`;
    expect(parseRitualPugV2(hall)).toBeTruthy();
    expect(ritualPugV2IdRanges(hall)!.map((range) => range.id)).toEqual([
      "Declaration00001",
    ]);
    const text = head + "gdHall\n  item ${name#Variable00000001}\n";
    expect(ritualPugV2IdRanges(text)!.map((range) => range.id)).toEqual([
      "Declaration00001",
      "Variable00000001",
    ]);
    expect(parseRitualPugV2(text)).toBeTruthy();
  });

  it("shares whole-token address boundaries with parsing at grade/variable neighbours", () => {
    const address = "Frater Candidate#Address000000001";
    const grade = "0=0#Grade00000000001";
    const variable = "${name#Variable00000001}";
    for (const text of [
      `${address}${grade}`,
      `${grade}${address}`,
      `${grade} ${address}`,
      `${variable}${address}`,
      `${variable}x${address}`,
      `${address}${variable}`,
      `é${address}`,
      `(${address})`,
    ]) {
      const full = head + "note " + text + "\n";
      const document = parseRitualPugV2(full);
      const note = document.nodes[1];
      if (note.kind !== "element" || note.tag !== "note")
        throw new Error("Expected note");
      const ids = (note.children ?? []).flatMap((node) =>
        node.kind === "element" && node.tag === "person" ? [node.id] : [],
      );
      expect(
        ritualPugV2IdRanges(full)!
          .filter((range) => range.id === "Address000000001")
          .map((range) => range.id),
        text,
      ).toEqual(ids);
    }
  });
  it("folds retained grade IDs without treating non-prose address lookalikes as identities", () => {
    const ignored = `${head}title(text="Heading")\n  b Frater Candidate#Literal000000008 and 0=0#Grade00000000001\n`;
    expect(ritualPugV2IdRanges(ignored)!.map((range) => range.id)).toEqual([
      "Declaration00001",
      "Grade00000000001",
    ]);
  });
  it("finds exact header, address, grade, variable and MF2 markup identities", () => {
    const source = `${head}note#Note000000000001 Frater Candidate#Address000000001, 0=0#Grade00000000001, $\{name#Variable00000001}\nmessage#Message000000001(bindings={}, fallback="Fallback").\n  {{A {#person role=candidate form=subject u:id=|Subject000000001| /} {#variable u:id=Verb000000000001}is{/variable} ready.}}\n`;
    const ranges = ritualPugV2IdRanges(source)!;
    expect(ranges.map((range) => range.id)).toEqual([
      "Declaration00001",
      "Note000000000001",
      "Address000000001",
      "Grade00000000001",
      "Variable00000001",
      "Message000000001",
      "Subject000000001",
      "Verb000000000001",
    ]);
    for (const range of ranges)
      expect(source.slice(range.from, range.to)).toContain(range.id);
    expect(source.slice(ranges.at(-2)!.from, ranges.at(-2)!.to)).toBe(
      "u:id=|Subject000000001|",
    );
    const crlf = source.replaceAll("\n", "\r\n");
    for (const range of ritualPugV2IdRanges(crlf)!)
      expect(crlf.slice(range.from, range.to)).toContain(range.id);
    const cr = source.replaceAll("\n", "\r");
    for (const range of ritualPugV2IdRanges(cr)!)
      expect(cr.slice(range.from, range.to)).toContain(range.id);
  });

  it("excludes literal wrappers, attributes, hall text and MF2 text lookalikes", () => {
    const source = `${head}note #[ritualText(value="Frater Candidate#Literal000000001")/] #[img(src="Frater Candidate#Literal000000002")/]\ngdHall#Hall000000000001\n  person(label="Frater Candidate#Literal000000003")/\nmessage#Message000000001(bindings={}, fallback="Fallback").\n  {{Frater Candidate#Literal000000004 and $\\{name#Literal000000005\\} and 0=0#Literal000000006 and u:id=Literal000000007.}}\n`;
    expect(ritualPugV2IdRanges(source)!.map((range) => range.id)).toEqual([
      "Declaration00001",
      "Hall000000000001",
      "Message000000001",
    ]);
    const hallText = `${head}gdHall\n  item Frater Candidate#Literal000000008\n`;
    expect(ritualPugV2IdRanges(hallText)!.map((range) => range.id)).toEqual([
      "Declaration00001",
    ]);
  });

  it("uses only CST markup ownership and falls back to an ID value when an option wraps lines", () => {
    const source = `${head}message(bindings={}, fallback="Fallback").\n  {{{#person role=candidate form=subject u:id=\n    |Subject000000001| /}}}\n`;
    const range = ritualPugV2IdRanges(source)!.find(
      (range) => range.id === "Subject000000001",
    )!;
    expect(source.slice(range.from, range.to)).toBe("Subject000000001");
    expect(ritualMessageSourceIds("Literal u:id=Subject000000001")).toEqual([]);
    expect(
      ritualMessageSourceIds("{#unknown u:id=Subject000000001 /}"),
    ).toEqual([]);
    expect(
      ritualMessageSourceIds("{$name :string u:id=Subject000000001}"),
    ).toEqual([]);
    expect(
      ritualMessageSourceIds("{#person role=candidate u:id=$dynamic /}"),
    ).toEqual([]);
    expect(ritualMessageSourceIds("{")).toBeNull();
    expect(ritualMessageSourceIds("x".repeat(65537))).toBeNull();
  });

  it("keeps the surviving repeated address ID after an earlier occurrence is deleted", () => {
    const source = `${head}note Frater Candidate#Address000000001, Frater Candidate#Address000000002.\n`;
    const canonical = printRitualPugV2(parseRitualPugV2(source));
    const removed = canonical.replace(
      "Frater Candidate#Address000000001, ",
      "",
    );
    expect(ritualPugV2IdRanges(removed)!.map((range) => range.id)).toContain(
      "Address000000002",
    );
    expect(
      ritualPugV2IdRanges(removed)!.map((range) => range.id),
    ).not.toContain("Address000000001");
  });

  it("maps identities through expanded speech shorthand and preceding multiline annotations", () => {
    const source = `${head}//- Long note\n  continued\n\nHierophant#Task000000000001: Ask Frater Candidate#Address000000001.\n`;
    const ranges = ritualPugV2IdRanges(source)!;
    expect(ranges.map((range) => range.id)).toEqual([
      "Declaration00001",
      "Task000000000001",
      "Address000000001",
    ]);
    for (const range of ranges)
      expect(source.slice(range.from, range.to)).toBe(`#${range.id}`);
  });

  it("returns null for an unsupported header or incomplete source so mapped decorations survive", () => {
    expect(
      ritualPugV2IdRanges("//- magickli-ritual-pug 1\nnote Frater Candidate"),
    ).toBeNull();
    expect(ritualPugV2IdRanges(`${head}note(unfinished=`)).toBeNull();
    expect(
      ritualPugV2IdRanges(
        `${head}message(bindings={}, fallback="Fallback").\n  {\n`,
      ),
    ).toBeNull();
  });
});

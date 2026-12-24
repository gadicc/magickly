import golden from "../fixtures/ritualMessageV1.json";
import { createEnglishParticipantSettings } from "../ritualParticipants";
import { parseRitualSemanticV2Json } from "../semanticV2";
/** Synthetic content for participant-reading UI tests; no member or temple data. */
export function createParticipantReadingFixture() {
  let sequence = 0;
  const node = (tag: string, attrs: object = {}, children?: unknown[]) => ({
    kind: "element",
    id: `Reader${String(++sequence).padStart(10, "0")}`,
    tag,
    attrs,
    ...(children === undefined ? {} : { children }),
  });
  const text = (text: string) => ({ kind: "text", text });
  const result = parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [
        node("declareParticipant", {
          role: "stolistes",
          locale: "en",
          settings: createEnglishParticipantSettings({
            title: "Frater",
            preset: "he",
          }),
        }),
        node("title", { text: "A reading with participants" }),
        node("task", { say: true, role: "hierophant" }, [
          node("person", {
            role: "stolistes",
            form: "address",
            label: "Stolistes",
            authoredTitle: "Frater",
            sourceLocale: "en",
          }),
          text(". "),
          node("message", {
            message: JSON.parse(
              JSON.stringify(golden.message).replaceAll(
                '"candidate"',
                '"stolistes"',
              ),
            ),
          }),
        ]),
        node("note", {}, [
          text("Address "),
          node("person", { role: "stolistes", form: "object" }),
          text(" with "),
          node("person", { role: "stolistes", form: "possessiveDeterminer" }),
          text(" title. This place is "),
          node("person", { role: "stolistes", form: "possessivePronoun" }),
          text(". Let "),
          node("person", { role: "stolistes", form: "object" }),
          text(" speak for "),
          node("person", { role: "stolistes", form: "reflexive" }),
          text("."),
        ]),
        node("note", {}, [text("Literal quotation: “Frater Stolistes”.")]),
        node("img", {
          src: "/synthetic-participant.svg",
          alt: "Synthetic illustration",
        }),
      ],
    }),
  );
  if (!result) throw Error("Invalid synthetic reading");
  return result;
}

/** Two synthetic roles with title expansion that exceeds the reader output bound. */
export function createParticipantLimitFixture() {
  const base = createParticipantReadingFixture();
  const declared = JSON.parse(JSON.stringify(base.nodes[0]));
  declared.attrs.settings.title = "x".repeat(256);
  const result = parseRitualSemanticV2Json(
    JSON.stringify({
      ...base,
      nodes: [
        declared,
        {
          kind: "element",
          id: "LimitDeclare0001",
          tag: "declareParticipant",
          attrs: {
            role: "dadouchos",
            locale: "en",
            settings: createEnglishParticipantSettings({
              title: "Frater",
              preset: "he",
            }),
          },
        },
        {
          kind: "element",
          id: "OverflowNote0001",
          tag: "note",
          attrs: {},
          children: Array.from({ length: 17000 }, (_, i) => ({
            kind: "element",
            id: `Overflow${String(i).padStart(8, "0")}`,
            tag: "person",
            attrs: { role: "stolistes", form: "title" },
          })),
        },
      ],
    }),
  );
  if (!result) throw Error("Invalid synthetic output-limit reading");
  return result;
}

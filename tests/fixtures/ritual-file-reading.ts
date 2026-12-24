import { createParticipantReadingFixture } from "../../src/doc/fixtures/ritualParticipantReading";
import { compileSemanticV2Source } from "../../src/doc/semanticV2Compile";
import { formatRitualFileLocator } from "../../src/files/ritualFileLocator";

/** Reserved synthetic identities for file-access tests, never application data. */
export const fileReadId = (index: number) =>
  `019af086-0000-7000-8000-${String(index).padStart(12, "0")}`;
export const FILE_READ_RITUAL = fileReadId(10);
export const FILE_READ_LOCATORS = [1, 2, 3].map((index) => ({
  ritualId: FILE_READ_RITUAL,
  attachmentId: fileReadId(100 + index),
  fileId: fileReadId(200 + index),
}));
export const FILE_READ_URLS = FILE_READ_LOCATORS.map(formatRitualFileLocator);

/** Real source-2 compiler output: two image grants and a third locator only in text. */
export function compileFileReadFixture() {
  const document = JSON.parse(
    JSON.stringify(createParticipantReadingFixture()),
  );
  document.nodes.find((node) => node.tag === "img").attrs.src =
    FILE_READ_URLS[0] + "#crop";
  document.nodes.push({
    kind: "element",
    id: "FileImage0000001",
    tag: "img",
    attrs: { src: FILE_READ_URLS[1], alt: "Second synthetic file" },
  });
  document.nodes
    .find((node) => node.tag === "note")
    .children.push({
      kind: "text",
      text: ` Literal file locator: ${FILE_READ_URLS[2]}`,
    });
  const source = JSON.stringify(document);
  const compiled = compileSemanticV2Source(source);
  if (!compiled) throw Error("Invalid synthetic file-reading source");
  return { source, compiled };
}

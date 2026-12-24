import { createParticipantReadingFixture } from "../../src/doc/fixtures/ritualParticipantReading";
import { compileSemanticV2Source } from "../../src/doc/semanticV2Compile";
import { formatRitualFileLocator } from "../../src/files/ritualFileLocator";

/** Synthetic identities, deliberately distinct from authored public literals. */
export const projectionId = (index: number) =>
  `019af087-0000-7000-8000-${String(index).padStart(12, "0")}`;
export const PROJECTION_LITERAL = projectionId(9000);
export const PROJECTION_FILE_URL = formatRitualFileLocator({
  ritualId: projectionId(1),
  attachmentId: projectionId(2),
  fileId: projectionId(3),
});
export const PROJECTION_IGNORED_IDS = [50, 51, 52, 53, 54].map(projectionId);
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Real compiler output with historical UUID identities and authored-ID controls. */
export function compilePublicProjectionFixture() {
  const document = JSON.parse(
    JSON.stringify(createParticipantReadingFixture()),
  );
  let sequence = 100;
  const semanticIds: string[] = [];
  const rewrite = (value: unknown) => {
    if (record(value)) {
      if (value.kind === "element") {
        value.id = projectionId(sequence++);
        semanticIds.push(value.id as string);
      }
      const inline = value["u:id"];
      if (record(inline) && inline.type === "literal")
        inline.value = projectionId(sequence++);
      for (const child of Object.values(value)) rewrite(child);
    } else if (Array.isArray(value)) for (const child of value) rewrite(child);
  };
  rewrite(document);
  document.nodes.find(
    (node: { tag?: string }) => node.tag === "img",
  ).attrs.src = PROJECTION_FILE_URL;
  document.nodes.push(
    {
      kind: "legacy",
      id: projectionId(500),
      raw: {
        type: "note",
        id: PROJECTION_IGNORED_IDS[0],
        _id: PROJECTION_IGNORED_IDS[1],
        children: [
          { type: "text", value: `Literal UUID: ${PROJECTION_LITERAL}` },
          {
            type: "span",
            id: "authored-anchor",
            _id: "authored-selector",
            children: [{ type: "text", value: "Authored anchor" }],
          },
          {
            type: "unknownLegacy",
            id: "authored-unknown",
            children: [{ type: "text", value: "Unknown legacy" }],
          },
        ],
      },
    },
    {
      kind: "legacy",
      id: projectionId(501),
      raw: {
        type: "gdHall",
        id: PROJECTION_IGNORED_IDS[2],
        children: [
          {
            type: "caption",
            _id: PROJECTION_IGNORED_IDS[3],
            text: `Literal hall ${PROJECTION_LITERAL}`,
          },
          {
            type: "floor",
            id: PROJECTION_IGNORED_IDS[4],
            children: [{ type: "officer", role: "stolistes", x: 2, y: 2 }],
          },
        ],
      },
    },
  );
  const task = document.nodes.find(
    (node: { tag?: string }) => node.tag === "task",
  );
  task.children.push(
    {
      kind: "legacy",
      id: projectionId(502),
      raw: {
        type: "footnote",
        children: [{ type: "text", value: "Synthetic footnote" }],
      },
    },
    {
      kind: "legacy",
      id: projectionId(503),
      raw: { type: "footnotes", children: [] },
    },
  );
  const source = JSON.stringify(document);
  const compiled = compileSemanticV2Source(source);
  if (!compiled) throw Error("Invalid synthetic public projection source");
  return { source, compiled, semanticIds };
}

/** Valid stored JSON whose exponent-form opaque numbers expand past the presentation budget. */
export function publicProjectionOverflowJson() {
  const { compiled } = compilePublicProjectionFixture();
  const profile = JSON.parse(compiled.contentJson);
  profile.children.push({ type: "unknownLegacy", packed: [] });
  return JSON.stringify(profile).replace(
    '"packed":[]',
    '"packed":[' + Array(200_000).fill("1e20").join(",") + "]",
  );
}

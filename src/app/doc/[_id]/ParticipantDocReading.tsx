import type { ReactNode } from "react";
import DocContext from "@/doc/context";
import { roles } from "@/doc/ritualBlocks/roles";
import type { RitualParticipantMemory } from "@/doc/ritualParticipantMemory";
import {
  ReaderBoundary,
  RitualParticipantOutputSessionV2,
} from "@/doc/ritualParticipantSessionV2";
import type { RitualReaderV2Output } from "@/doc/ritualReaderV2";
import type { DocNode } from "@/schemas";
import DocRender from "./DocRender";

const readingContext = { vars: {}, roles };
function documentBody(document: RitualReaderV2Output["document"]) {
  // The validated legacy vocabulary has a children-only root; DocRender's
  // historical type also requires type, which its reader does not inspect.
  return <DocRender doc={document as DocNode} contentLocale="en" />;
}
function documentLayout(
  document: RitualReaderV2Output["document"],
  controls: ReactNode,
) {
  return (
    <DocRender
      doc={document as DocNode}
      contentLocale="en"
      participantControls={controls}
    />
  );
}

/** Internal client adapter; the caller owns raw artifact integrity and authorization. */
export default function ParticipantDocReading({
  contentJson,
  generation,
  memory,
}: {
  contentJson: string;
  generation: string;
  memory?: RitualParticipantMemory;
}) {
  return (
    <ReaderBoundary
      gridChildren
      key={generation}
      resetFor={contentJson}
      onDefaults={memory ? () => memory.reset() : undefined}
    >
      <DocContext.Provider value={readingContext}>
        <RitualParticipantOutputSessionV2
          contentJson={contentJson}
          generation={generation}
          memory={memory}
          renderBody={documentBody}
          renderLayout={documentLayout}
        />
      </DocContext.Provider>
    </ReaderBoundary>
  );
}

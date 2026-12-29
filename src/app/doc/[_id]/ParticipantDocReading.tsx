import React, { type ReactNode } from "react";
import DocContext from "@/doc/context";
import { roles } from "@/doc/ritualBlocks/roles";
import type { PrivateParticipantActions } from "@/doc/ritualParticipantActions";
import type { RitualParticipantMemory } from "@/doc/ritualParticipantMemory";
import {
  ReaderBoundary,
  RitualParticipantOutputSessionV2,
} from "@/doc/ritualParticipantSessionV2";
import type { RitualReaderV2Output } from "@/doc/ritualReaderV2";
import type { TempleContextControlsProps } from "@/doc/TempleContextControls";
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
  privateActions,
  templeContext,
}: {
  contentJson: string;
  generation: string;
  memory?: RitualParticipantMemory;
  privateActions?: PrivateParticipantActions;
  templeContext?: TempleContextControlsProps;
}) {
  const boundary = React.useRef<ReaderBoundary>(null);
  const previous = React.useRef<string | null>(null);
  // Recheck the independent lease before each composition, including an
  // unrelated locale render after a local clock jump.
  const currentContext =
    templeContext && memory
      ? { ...templeContext, view: memory.contextView() }
      : undefined;
  const focusKey = `${generation}:${currentContext?.view.baselineKey ?? "none"}:${currentContext?.view.localRevision ?? 0}:${currentContext?.view.status ?? "none"}:${currentContext?.choices !== null}`;
  const restoreFocus =
    previous.current !== null &&
    previous.current !== focusKey &&
    boundary.current?.containsFocus();
  React.useLayoutEffect(() => {
    previous.current = focusKey;
    if (
      restoreFocus &&
      (!document.activeElement || document.activeElement === document.body)
    )
      boundary.current?.focusControls();
  }, [focusKey, restoreFocus]);
  return (
    <ReaderBoundary
      ref={boundary}
      gridChildren
      key={generation}
      resetFor={contentJson}
      onDefaults={
        privateActions
          ? privateActions.resetAll
          : templeContext
            ? templeContext.actions.resetAll
            : memory
              ? () => memory.resetToDocumentDefaults()
              : undefined
      }
    >
      <DocContext.Provider value={readingContext}>
        <RitualParticipantOutputSessionV2
          contentJson={contentJson}
          generation={generation}
          memory={memory}
          privateActions={privateActions}
          templeContext={currentContext}
          renderBody={documentBody}
          renderLayout={documentLayout}
        />
      </DocContext.Provider>
    </ReaderBoundary>
  );
}

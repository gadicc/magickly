"use client";

import React from "react";
import { Render } from "./blocks";
import { EnglishProse } from "./EnglishProse";
import {
  ReaderBoundary,
  RitualParticipantOutputSessionV2,
} from "./ritualParticipantSessionV2";
import type { RitualReaderV2Output } from "./ritualReaderV2";
import { type RitualSemanticDocumentV2, semanticV2ToJrt } from "./semanticV2";

function standaloneBody(document: RitualReaderV2Output["document"]) {
  return (
    <EnglishProse>
      <Render doc={document} onChange={undefined} />
    </EnglishProse>
  );
}

/** Client-side reading inputs; settings never enter persisted content or URLs. */
export interface RitualParticipantReadingProps {
  /** Validated in the current semantic module; adopt serialized data before rendering. */
  document: RitualSemanticDocumentV2;
  /** Replace for every account, ritual or external load, even when content is equal. */
  generation: string;
}

/**
 * Editor adapter for local English participant settings. A new generation or an
 * invalid output clears the reading session; same-generation valid edits keep
 * local settings and unfinished forms except changed non-overridden defaults.
 * Removing a participant declaration evicts its local override permanently.
 */
export function RitualParticipantReading({
  document,
  generation,
}: RitualParticipantReadingProps) {
  return (
    <ReaderBoundary key={generation} resetFor={document}>
      <SemanticReading document={document} generation={generation} />
    </ReaderBoundary>
  );
}
function SemanticReading({
  document,
  generation,
}: RitualParticipantReadingProps) {
  const contentJson = React.useMemo(
    () => JSON.stringify(semanticV2ToJrt(document)),
    [document],
  );
  return (
    <RitualParticipantOutputSessionV2
      contentJson={contentJson}
      generation={generation}
      renderBody={standaloneBody}
    />
  );
}

/** Compiled reader input; the caller owns authorization and artifact integrity. */
export interface RitualParticipantOutputReadingV2Props {
  /**
   * Hash-bound, authorized compiled profile-2 JSON, parsed in this runtime.
   * Participant/envelope validation retains the legacy renderer's vocabulary;
   * it is not a general HTML/content sanitizer or an authorization boundary.
   */
  contentJson: string;
  /**
   * Replace for every account, ritual or external load, even with equal bytes.
   * Preserve it across same-data UI language changes and server refreshes.
   */
  generation: string;
}

/** Adopt compiled English output without fetching, compiling source or persisting settings. */
export function RitualParticipantOutputReadingV2({
  contentJson,
  generation,
}: RitualParticipantOutputReadingV2Props) {
  return (
    <ReaderBoundary key={generation} resetFor={contentJson}>
      <RitualParticipantOutputSessionV2
        contentJson={contentJson}
        generation={generation}
        renderBody={standaloneBody}
      />
    </ReaderBoundary>
  );
}

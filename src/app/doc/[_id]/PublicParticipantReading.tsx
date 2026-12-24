"use client";

import type { PublicRitualV2Json } from "@/doc/publicRitualV2Projection";
import ParticipantDocReading from "./ParticipantDocReading";

/** Public RSC boundary: minimized presentation output and a versioned opaque key. */
export default function PublicParticipantReading({
  contentJson,
  generation,
}: {
  contentJson: PublicRitualV2Json;
  generation: string;
}) {
  return (
    <ParticipantDocReading contentJson={contentJson} generation={generation} />
  );
}

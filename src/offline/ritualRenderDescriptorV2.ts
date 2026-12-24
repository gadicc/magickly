import "server-only";
import { createHash } from "node:crypto";
import { isUuidV7 } from "../lib/ids";
import type { RitualRenderDescriptorV2 } from "./ritualReadContractV2";

/** Exact selected profile-2 artifact, from one separately authorized SQL snapshot. */
export interface RitualRenderDescriptorV2Parent {
  id: string;
  currentRevisionId: string;
  version: number;
  /** Required: profile 2 can never substitute an imported legacy archive. */
  currentCompiledArtifactId: string;
}

/** New domain-separated identity; the existing V1 descriptor stays byte-identical. */
export function createRitualRenderDescriptorV2(
  parent: RitualRenderDescriptorV2Parent,
  selected: { contentSha256: string },
): RitualRenderDescriptorV2 {
  const {
    id: parentId,
    currentRevisionId,
    currentCompiledArtifactId,
    version,
  } = parent;
  const { contentSha256 } = selected;
  const id = (value: unknown) =>
    isUuidV7(value) && value === value.toLowerCase();
  if (
    !id(parentId) ||
    !id(currentRevisionId) ||
    !id(currentCompiledArtifactId) ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    Object.is(version, -0) ||
    typeof contentSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(contentSha256)
  )
    throw new TypeError("Invalid profile-2 render descriptor input");
  return {
    descriptorSha256: createHash("sha256")
      .update(
        JSON.stringify([
          "magickli-ritual-render-descriptor-v2",
          parentId,
          currentRevisionId,
          version,
          currentCompiledArtifactId,
          contentSha256,
          "json-rich-text",
          "2",
        ]),
        "utf8",
      )
      .digest("hex"),
    contentSha256: contentSha256,
    outputFormat: "json-rich-text",
    outputFormatVersion: "2",
  };
}

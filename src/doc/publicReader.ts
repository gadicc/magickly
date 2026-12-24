import "server-only";
import { cache } from "react";
import {
  isDeletedPublicSqlRitual,
  publicSqlRenderedReader,
  resolveSqlRitualRouteId,
} from "@/doc/sqlRuntime";
import type { DocNode } from "@/schemas";
import {
  PUBLIC_RITUAL_V2_PROJECTION_VERSION,
  type PublicRitualV2Json,
  projectPublicRitualV2,
} from "./publicRitualV2Projection";

/**
 * Legacy output stores a typeless `{ children: [...] }` root, which the reader
 * renders as a plain node. Keep this permissive format-1 contract unchanged.
 */
function parsePublicDoc(contentJson: string): DocNode | null {
  try {
    const value: unknown = JSON.parse(contentJson);
    return value &&
      typeof value === "object" &&
      Array.isArray((value as Record<string, unknown>).children)
      ? (value as DocNode)
      : null;
  } catch {
    return null;
  }
}

type PublicView =
  | { kind: "v1"; ritual: { id: string; title: string }; doc: DocNode }
  | {
      kind: "v2";
      ritual: { id: string; title: string };
      contentJson: PublicRitualV2Json;
      generation: string;
    };

/** One anonymous lookup per request, shared by the metadata and the page. */
export const loadPublicRitual = cache(async (routeId: string) => {
  const ritualId = await resolveSqlRitualRouteId(routeId).catch(() => null);
  const selected = ritualId
    ? await publicSqlRenderedReader.getRendered(ritualId).catch(() => null)
    : null;
  let publicView: PublicView | null = null;
  if (selected) {
    const ritual = { id: selected.ritual.id, title: selected.ritual.title };
    if (selected.kind === "v2") {
      const contentJson = projectPublicRitualV2(selected.contentJson);
      if (contentJson)
        publicView = {
          kind: "v2",
          ritual,
          contentJson,
          generation: `public-projection-${PUBLIC_RITUAL_V2_PROJECTION_VERSION}:${selected.generation}`,
        };
    } else {
      const doc = parsePublicDoc(selected.contentJson);
      if (doc) publicView = { kind: "v1", ritual, doc };
    }
  }
  // Only asked when nothing public was found, so live rituals pay nothing.
  const deletedPublic =
    ritualId && !selected
      ? await isDeletedPublicSqlRitual(ritualId).catch(() => false)
      : false;
  return { ritualId, publicView, deletedPublic };
});

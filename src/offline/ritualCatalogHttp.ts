import "server-only";
import {
  parseRitualCapabilitiesHeader,
  RITUAL_CAPABILITIES_HEADER,
  type RitualCapabilitiesV1,
} from "./ritualCapabilities";
import { canDeliverRitualReadOutput } from "./ritualReadContractV2";

const OUTPUT_VERSIONS = ["1", "2"] as const;
/** Closed installed catalog output profiles; request claims only narrow these. */
export type CatalogOutputVersion = (typeof OUTPUT_VERSIONS)[number];

function legacyCapabilities() {
  const capabilities = parseRitualCapabilitiesHeader(null);
  if (!capabilities) throw new Error("Invalid legacy ritual capabilities");
  return capabilities;
}
/** The same owned legacy declaration as an absent permission-route header. */
export const LEGACY_RITUAL_CATALOG_CAPABILITIES = legacyCapabilities();

/** A fresh set of compatible installed profiles, using delivery-3 negotiation. */
export function catalogOutputVersions(
  capabilities: RitualCapabilitiesV1,
): ReadonlySet<CatalogOutputVersion> {
  return new Set(
    OUTPUT_VERSIONS.filter((outputFormatVersion) =>
      canDeliverRitualReadOutput(
        capabilities,
        { outputFormat: "json-rich-text", outputFormatVersion },
        3,
      ),
    ),
  );
}

/** Metadata only: a count of halls is on a par with the title (plan 069). */
export interface SqlRitualCatalogEntry {
  id: string;
  title: string;
  templeSlug: string;
  /** The temple's display name, as its members see it on /temples. */
  templeName: string;
  updatedAt: Date | null;
  hallCount: number;
}

/** Unknown delivery/compatibility preserves client state instead of an empty list. */
export const RITUAL_CATALOG_UNAVAILABLE = "unavailable" as const;
export type SqlRitualCatalogResult =
  | SqlRitualCatalogEntry[]
  | typeof RITUAL_CATALOG_UNAVAILABLE
  | null;

const privateHeaders = Object.freeze({
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  Vary: `Cookie, ${RITUAL_CAPABILITIES_HEADER}`,
  "X-Content-Type-Options": "nosniff",
});
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: privateHeaders });

/**
 * `GET /api/rituals/catalog`: 401 signed out, 503 when publication cannot
 * be decided, never cached anywhere. Failures are not logged: the other
 * ritual routes (ritualHttp.ts) answer 503 silently too.
 */
export function createRitualCatalogHandler(
  list: (capabilities: RitualCapabilitiesV1) => Promise<SqlRitualCatalogResult>,
) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET" || new URL(request.url).search !== "")
      return json({ error: "invalid-request" }, 400);
    try {
      const capabilities = parseRitualCapabilitiesHeader(
        request.headers.get(RITUAL_CAPABILITIES_HEADER),
      );
      if (!capabilities) return json({ error: "invalid-request" }, 400);
      const rituals = await list(capabilities);
      if (rituals === null)
        return json({ error: "authentication-required" }, 401);
      if (rituals === RITUAL_CATALOG_UNAVAILABLE)
        return json({ error: "temporarily-unavailable" }, 503);
      return json({ rituals });
    } catch {
      return json({ error: "temporarily-unavailable" }, 503);
    }
  };
}

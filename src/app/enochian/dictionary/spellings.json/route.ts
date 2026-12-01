import { buildSpellings } from "../spellings";

/**
 * Each headword's other spellings, for the entry's "Other spellings" (plan
 * 114, D2). Built at build time and fetched when an entry first opens, as
 * the Keys' uses are (`keys.json`).
 */
export const dynamic = "force-static";

export function GET() {
  return Response.json(buildSpellings());
}

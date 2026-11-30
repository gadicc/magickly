import { buildAttested } from "../attested";

/**
 * How the Keys' witnesses give each word, for the entry's pronunciation
 * block (plan 111, M3). Built at build time and fetched when an entry
 * first opens, as the Keys' uses are (`keys.json`): the Keys stay off the
 * page's bundle.
 */
export const dynamic = "force-static";

export function GET() {
  return Response.json(buildAttested());
}

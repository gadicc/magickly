import { placeFromVercelHeaders } from "@/geo/vercelGeo";
import { isOfficerTimeZone } from "./officerCommands";

/** The administrator may be travelling. Only suggest values for an unconfigured temple. */
export function scheduleSuggestion(
  temple: { hasSettings: boolean },
  headers: Headers,
) {
  if (temple.hasSettings) return null;
  const place = placeFromVercelHeaders(headers);
  if (!place) return null;
  return {
    hemisphere: place.latitude < 0 ? ("south" as const) : ("north" as const),
    timeZone: isOfficerTimeZone(place.timezone) ? place.timezone : null,
  };
}

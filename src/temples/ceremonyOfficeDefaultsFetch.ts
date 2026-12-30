import {
  fetchPrivateCeremonyJsonReply,
  type PrivateCeremonyJsonFetchOptions,
} from "./ceremonyJsonFetch";
import {
  CEREMONY_OFFICE_DEFAULTS_REQUEST_MAX_BYTES,
  CEREMONY_OFFICE_DEFAULTS_RESPONSE_MAX_BYTES,
  parseCeremonyOfficeDefaultsRequest,
} from "./ceremonyOfficeDefaults";
/** Abortable read only; its closed reply is validated separately against the live editor view. */
export function fetchCeremonyOfficeDefaults(
  input: unknown,
  options: PrivateCeremonyJsonFetchOptions,
) {
  return fetchPrivateCeremonyJsonReply(
    {
      path: "office-defaults",
      parse: parseCeremonyOfficeDefaultsRequest,
      requestMax: CEREMONY_OFFICE_DEFAULTS_REQUEST_MAX_BYTES,
      okReplyMax: CEREMONY_OFFICE_DEFAULTS_RESPONSE_MAX_BYTES,
    },
    input,
    options,
  );
}

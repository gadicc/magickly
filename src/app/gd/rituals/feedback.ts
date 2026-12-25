/** What deleting does to downloaded copies (plan 065, §6). */
export const DOWNLOADED_COPIES =
  /*i18n*/ "A downloaded copy may stay readable until the device learns of the deletion. It locks no later than 14 days after the server last confirmed access.";

// Translate only app-owned transport messages, never arbitrary server text.
// Keep aligned with sqlWriteContract, sqlLifecycle and sqlScope.
const FAILURES = new Set([
  /*i18n*/ "This pending operation uses an unsupported ritual protocol. Preserve it for recovery; do not change its identity or retry it as a new operation.",
  /*i18n*/ "The ritual command is invalid or unsupported.",
  /*i18n*/ "The ritual source cannot be compiled. Fix the editor errors and retry.",
  /*i18n*/ "Sign in before saving this ritual.",
  /*i18n*/ "The signed-in account changed. Switch back to the draft owner before retrying.",
  /*i18n*/ "You do not currently have permission for this ritual command.",
  /*i18n*/ "The ritual is unavailable.",
  /*i18n*/ "The ritual has inconsistent stored references and needs repair.",
  /*i18n*/ "The ritual changed since this editor loaded. Keep your source, reload, and merge before saving.",
  /*i18n*/ "This request ID was used for a different operation. Retry only the unchanged original request.",
  /*i18n*/ "The ritual is busy. Retry the identical request with its original request ID.",
  /*i18n*/ "The save result could not be confirmed. Preserve the exact request and retry with its original request ID.",
  /*i18n*/ "The request was not understood. Reload and try again.",
  /*i18n*/ "Sign in and try again.",
  /*i18n*/ "Your signed-in account changed. Switch back and try again.",
  /*i18n*/ "You do not have permission to do this to this ritual.",
  /*i18n*/ "It is being removed and can no longer be restored.",
  /*i18n*/ "Only a ritual in Recently deleted can be deleted permanently.",
  /*i18n*/ "Its removal has already begun.",
  /*i18n*/ "Type the ritual's title exactly to delete it permanently.",
  /*i18n*/ "Its removal can no longer be cancelled: it was requested, or has begun deleting.",
  /*i18n*/ "The change could not be saved. Try again.",
  /*i18n*/ "Check the chosen visibility and try again.",
  /*i18n*/ "You do not have permission to change who can read this ritual.",
  /*i18n*/ "The ritual or the chosen temple or group was not found.",
]);

/** Recognize the safe English transport vocabulary at the presentation boundary. */
export function ritualFailure(message: string): string {
  return FAILURES.has(message)
    ? message
    : /*i18n*/ "The ritual action returned an unrecognized result. Refresh the page and try again.";
}

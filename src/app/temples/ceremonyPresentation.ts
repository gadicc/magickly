/** A historical zone may become unrecognized; privacy controls must still open. */
export function ceremonyDate(
  instant: number,
  timeZone: string,
  locale: string,
): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    }).format(instant);
  } catch {
    return new Date(instant).toISOString();
  }
}
/** These failures invalidate all displayed scoped data, not just a decoration. */
export function ceremonyAccessLost(code: string): boolean {
  return ["NOT_FOUND", "NOT_AUTHENTICATED", "ACCOUNT_CHANGED"].includes(code);
}
export const ceremonyTouchTargets = {
  "@media (pointer: coarse)": {
    "& .MuiButtonBase-root": { minBlockSize: 44, minInlineSize: 44 },
  },
};

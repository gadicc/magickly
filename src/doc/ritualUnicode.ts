/** A Unicode-mode surrogate range matches lone surrogates, never a valid astral code point. */
export function isWellFormedRitualText(value: string): boolean {
  // Keep the Next browser floor; String#isWellFormed needs newer Firefox.
  return !/[\uD800-\uDFFF]/u.test(value);
}

/** Require a visible base; default-ignorable letter fillers and braille blank do not count. */
export function hasVisibleRitualText(value: string): boolean {
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(
    value.replace(/\p{Default_Ignorable_Code_Point}|\u2800/gu, ""),
  );
}

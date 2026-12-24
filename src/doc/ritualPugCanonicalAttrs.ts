/** One canonical attribute's raw spelling and UTF16 range inside its '(' prefix. */
export interface RitualCanonicalAttribute {
  readonly name: string;
  readonly value: string;
  readonly from: number;
  readonly to: number;
}

/** A completely recognized single-line prefix; end is immediately after ')'. */
export interface RitualCanonicalAttributes {
  readonly end: number;
  readonly attributes: readonly RitualCanonicalAttribute[];
}

const lineBreak = (char: string | undefined) => char === "\r" || char === "\n";

/**
 * Read only the printer's canonical JSON attributes, without Pug's quadratic
 * character-history scans. Null leaves the original lexer wholly responsible.
 * The caller supplies this lexer instance's remaining token allowance; exhausting
 * it throws before allocating an oversized queue. Interpolation children have
 * separate allowances; the caller still checks the combined final token count.
 * At exhaustion, this size refusal can preempt a later generic syntax diagnostic.
 */
export function readRitualCanonicalAttributes(
  source: string,
  maxAttributes: number,
): RitualCanonicalAttributes | null {
  if (source[0] !== "(") return null;
  let cursor = 1;
  const attributes: RitualCanonicalAttribute[] = [];
  while (cursor < source.length) {
    const from = cursor;
    const first = source.charCodeAt(cursor);
    if (!((first >= 65 && first <= 90) || (first >= 97 && first <= 122)))
      return null;
    cursor++;
    while (cursor < source.length) {
      const code = source.charCodeAt(cursor);
      if (
        !(
          (code >= 65 && code <= 90) ||
          (code >= 97 && code <= 122) ||
          (code >= 48 && code <= 57)
        )
      )
        break;
      cursor++;
    }
    const name = source.slice(from, cursor);
    if (source[cursor++] !== "=") return null;
    const valueFrom = cursor;
    let quoted = false,
      depth = 0;
    for (; cursor < source.length; cursor++) {
      const char = source[cursor];
      // Pug counts CR/LF as lines. Raw LS/PS inside JSON strings are accepted by
      // its expression parser and retain their UTF16 column positions.
      if (lineBreak(char)) return null;
      if (quoted) {
        if (char === "\\") {
          if (lineBreak(source[cursor + 1])) return null;
          cursor++;
        } else if (char === '"') quoted = false;
      } else if (char === "\u2028" || char === "\u2029") return null;
      else if (char === '"') quoted = true;
      else if (char === "[" || char === "{") depth++;
      else if (char === "]" || char === "}") {
        if (--depth < 0) return null;
      } else if (depth === 0 && (char === "," || char === ")")) break;
    }
    if (quoted || depth !== 0 || cursor === source.length) return null;
    const value = source.slice(valueFrom, cursor);
    try {
      // This admits JSON only, including exact canonical escapes and numbers.
      // Parsed data cannot contain a callable toJSON or accessor.
      if (JSON.stringify(JSON.parse(value)) !== value) return null;
    } catch {
      return null;
    }
    if (attributes.length >= maxAttributes)
      throw new Error("Ritual source is too large");
    attributes.push({ name, value, from, to: cursor });
    if (source[cursor] === ")") return { end: cursor + 1, attributes };
    if (source.slice(cursor, cursor + 2) !== ", ") return null;
    cursor += 2;
  }
  return null;
}

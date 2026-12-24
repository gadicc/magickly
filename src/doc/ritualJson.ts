/**
 * Parse already size-bounded ritual JSON without last-value-wins object keys.
 * JSON.parse remains the grammar authority; the iterative scan only checks keys.
 */
export function parseUniqueRitualJson(source: string): unknown {
  const value: unknown = JSON.parse(source);
  const stack: ({ keys: Set<string>; expectingKey: boolean } | null)[] = [];
  for (let cursor = 0; cursor < source.length; cursor++) {
    const char = source[cursor];
    if (char === '"') {
      const start = cursor++;
      while (cursor < source.length && source[cursor] !== '"') {
        if (source[cursor] === "\\") cursor++;
        cursor++;
      }
      if (cursor >= source.length)
        throw new SyntaxError("Unterminated ritual JSON string");
      const parent = stack.at(-1);
      if (parent?.expectingKey) {
        const key: string = JSON.parse(source.slice(start, cursor + 1));
        if (parent.keys.has(key))
          throw new SyntaxError("Duplicate ritual JSON object key");
        parent.keys.add(key);
        parent.expectingKey = false;
      }
    } else if (char === "{") {
      stack.push({ keys: new Set(), expectingKey: true });
    } else if (char === "[") {
      stack.push(null);
    } else if (char === "}" || char === "]") {
      stack.pop();
    } else if (char === ",") {
      const parent = stack.at(-1);
      if (parent) parent.expectingKey = true;
    }
  }
  return value;
}

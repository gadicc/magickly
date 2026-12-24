/**
 * Map Pug's decoded Text offsets back to its original single-line token bytes.
 * Pug removes one backslash before escaped interpolation (\#[, \#{, \!{).
 * Ordinary tokens use an allocation-free linear map; any mismatch fails closed.
 */
export function ritualPugTextCoordinates(
  source: string,
  from: number,
  to: number,
  text: string,
): ((offset: number) => number | null) | null {
  if (from < 0 || to < from || to > source.length) return null;
  if (source.slice(from, to) === text)
    return (offset) =>
      Number.isSafeInteger(offset) && offset >= 0 && offset <= text.length
        ? from + offset
        : null;
  const positions = new Uint32Array(text.length + 1);
  let read = from;
  for (let index = 0; index < text.length; index++) {
    if (
      source[read] === "\\" &&
      (source.slice(read + 1, read + 3) === "#[" ||
        source.slice(read + 1, read + 3) === "#{" ||
        source.slice(read + 1, read + 3) === "!{")
    )
      read++;
    if (read >= to || source[read] !== text[index]) return null;
    positions[index] = read++;
  }
  if (read !== to) return null;
  positions[text.length] = read;
  return (offset) =>
    Number.isSafeInteger(offset) && offset >= 0 && offset <= text.length
      ? positions[offset]
      : null;
}

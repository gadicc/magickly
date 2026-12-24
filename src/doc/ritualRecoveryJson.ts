/** True only when JSON can preserve the entire raw value without coercion,
 * hidden fields or lost references. Unknown shapes stay retained for recovery. */
export function exactJsonRecovery(value: unknown): boolean {
  const pending = [value],
    seen = new WeakSet<object>();
  let count = 0;
  while (pending.length) {
    if (++count > 1_000_000) return false;
    const item = pending.pop();
    if (item === null || typeof item === "string" || typeof item === "boolean")
      continue;
    if (typeof item === "number") {
      if (!Number.isFinite(item) || Object.is(item, -0)) return false;
      continue;
    }
    if (typeof item !== "object" || seen.has(item)) return false;
    seen.add(item);
    const array = Array.isArray(item);
    if (
      !array &&
      Object.getPrototypeOf(item) !== Object.prototype &&
      Object.getPrototypeOf(item) !== null
    )
      return false;
    const keys = Reflect.ownKeys(item);
    if (array && keys.length !== item.length + 1) return false;
    for (const key of keys) {
      if (array && key === "length") continue;
      const entry = Object.getOwnPropertyDescriptor(item, key)!;
      if (typeof key !== "string" || !entry.enumerable || !("value" in entry))
        return false;
      if (
        array &&
        (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= item.length)
      )
        return false;
      pending.push(entry.value);
    }
  }
  return true;
}

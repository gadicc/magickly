import { isRitualNodeId } from "./ritualNodeIds";

export const RITUAL_SOURCE_V2_MAX_BYTES = 4 * 1024 * 1024;
export const RITUAL_SOURCE_MAX_IDENTITIES = 250_000;

/** Shared source/worker projection envelope; avoid encoding ordinary small buffers. */
export function isBoundedRitualSourceV2(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= RITUAL_SOURCE_V2_MAX_BYTES &&
    (value.length * 3 <= RITUAL_SOURCE_V2_MAX_BYTES ||
      new TextEncoder().encode(value).byteLength <= RITUAL_SOURCE_V2_MAX_BYTES)
  );
}

/** Identity ownership at a source token's end, independent of its optional ID text. */
export interface RitualSourceIdentity {
  readonly at: number;
  readonly id: string;
}

/** Own dense, bounded, position-sorted unique metadata without invoking getters. */
export function readRitualSourceIdentities(
  value: unknown,
  documentLength: number,
): readonly RitualSourceIdentity[] | null {
  try {
    if (
      !Array.isArray(value) ||
      !Number.isSafeInteger(documentLength) ||
      documentLength < 0
    )
      return null;
    const length = Object.getOwnPropertyDescriptor(value, "length")?.value;
    if (
      !Number.isSafeInteger(length) ||
      length < 0 ||
      length > RITUAL_SOURCE_MAX_IDENTITIES ||
      Reflect.ownKeys(value).length !== length + 1
    )
      return null;
    const ids = new Set<string>();
    let previous = -1;
    const owned: RitualSourceIdentity[] = [];
    for (let index = 0; index < length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value"))
        return null;
      const entry: unknown = descriptor.value;
      if (
        !entry ||
        typeof entry !== "object" ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(entry)) ||
        Reflect.ownKeys(entry).length !== 2
      )
        return null;
      const atDescriptor = Object.getOwnPropertyDescriptor(entry, "at"),
        idDescriptor = Object.getOwnPropertyDescriptor(entry, "id");
      if (
        !atDescriptor?.enumerable ||
        !idDescriptor?.enumerable ||
        !Object.hasOwn(atDescriptor, "value") ||
        !Object.hasOwn(idDescriptor, "value")
      )
        return null;
      const at = atDescriptor.value,
        id = idDescriptor.value;
      if (
        !Number.isSafeInteger(at) ||
        at < 0 ||
        Object.is(at, -0) ||
        at > documentLength ||
        !isRitualNodeId(id) ||
        at <= previous ||
        ids.has(id)
      )
        return null;
      previous = at;
      ids.add(id);
      owned.push(Object.freeze({ at, id }));
    }
    return Object.freeze(owned);
  } catch {
    return null;
  }
}

import { isWellFormedRitualText } from "../doc/ritualUnicode";
/** Request negotiation is independent of the strict permission/delivery body versions. */
export const RITUAL_CAPABILITIES_HEADER = "X-Magickli-Ritual-Capabilities";
export const RITUAL_CAPABILITIES_HEADER_LIMIT = 2048;
const MAX_CONTRACTS = 16;

/** Exact, versioned app contracts, not npm versions or authorization claims. */
export interface RitualCapabilitiesV1 {
  readonly version: 1;
  readonly contracts: readonly string[];
}

/** Absent declarations promise only the legacy reader, not source-editor support. */
const legacyCapabilities: RitualCapabilitiesV1 = Object.freeze({
  version: 1,
  contracts: Object.freeze(["json-rich-text/1", "magickli-ritual-runtime/1"]),
});
const noCapabilities: RitualCapabilitiesV1 = Object.freeze({
  version: 1,
  contracts: Object.freeze([]),
});

/** Frozen offer for older builds and the version 1 and 2 wire protocols. */
export const CURRENT_RITUAL_CAPABILITIES: RitualCapabilitiesV1 = Object.freeze({
  version: 1,
  contracts: Object.freeze([
    ...legacyCapabilities.contracts,
    "magickli-semantic-json/1",
    "magickli-ritual-pug/1",
  ]),
});
export const CURRENT_RITUAL_CAPABILITIES_HEADER = JSON.stringify(
  CURRENT_RITUAL_CAPABILITIES,
);

export const RITUAL_READER_V2_CONTRACTS = Object.freeze([
  "json-rich-text/2",
  "magickli-ritual-runtime/2",
] as const);

/** The catalog and both negotiated reading envelopes must agree. This
 * adds no editor contract and never authorizes source or writes. */
export const RITUAL_READER_V2_HEADER = JSON.stringify({
  version: 1,
  contracts: [
    ...CURRENT_RITUAL_CAPABILITIES.contracts,
    ...RITUAL_READER_V2_CONTRACTS,
  ],
});

/**
 * Decode a bounded declaration into an owned immutable copy. Unknown contract
 * identifiers are retained for rolling upgrades; they never imply support for
 * a different version. Missing header means legacy. An unrecognized object
 * schema means no compatible output, allowing permission/source lease renewal
 * across version skew. Invalid JSON, non-objects and excess bytes mean null.
 * JSON duplicate keys follow JSON.parse's last-value semantics; these claims
 * can only narrow delivery, never grant authorization.
 */
export function parseRitualCapabilitiesHeader(
  header: unknown,
): RitualCapabilitiesV1 | null {
  if (header === null) return legacyCapabilities;
  if (
    typeof header !== "string" ||
    header.length > RITUAL_CAPABILITIES_HEADER_LIMIT ||
    !isWellFormedRitualText(header) ||
    new TextEncoder().encode(header).byteLength >
      RITUAL_CAPABILITIES_HEADER_LIMIT
  )
    return null;
  try {
    const value = JSON.parse(header);
    if (!value || typeof value !== "object" || Array.isArray(value))
      return null;
    if (
      Object.keys(value).length !== 2 ||
      !Object.hasOwn(value, "version") ||
      !Object.hasOwn(value, "contracts") ||
      value.version !== 1 ||
      !Array.isArray(value.contracts) ||
      value.contracts.length > MAX_CONTRACTS ||
      value.contracts.some(
        (id: unknown) =>
          typeof id !== "string" ||
          !/^[a-z][a-z0-9-]{0,63}\/[a-z0-9][a-z0-9._-]{0,31}$/.test(id),
      ) ||
      new Set(value.contracts).size !== value.contracts.length
    )
      return noCapabilities;
    return Object.freeze({
      version: 1,
      contracts: Object.freeze([...value.contracts]),
    });
  } catch {
    return null;
  }
}

/**
 * The existing v1 delivery and v2 check envelopes can carry only profile 1.
 * A future client advertising profile 2 cannot widen those wire contracts.
 * Call only with capabilities decoded by parseRitualCapabilitiesHeader.
 */
export function canDeliverRitualOutputV1(
  capabilities: RitualCapabilitiesV1,
  descriptor: { outputFormat: unknown; outputFormatVersion: unknown },
): boolean {
  return (
    descriptor.outputFormat === "json-rich-text" &&
    descriptor.outputFormatVersion === "1" &&
    legacyCapabilities.contracts.every((contract) =>
      capabilities.contracts.includes(contract),
    )
  );
}

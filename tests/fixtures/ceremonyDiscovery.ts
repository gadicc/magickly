import {
  type CeremonyDiscoveryEntry,
  type CeremonyDiscoveryRequest,
  ceremonyDiscoveryScope,
} from "../../src/offline/ceremonyDiscoveryContract";

/** Synthetic exact-scope discovery input, without any stored wording or member data. */
export function discoveryRequest(): CeremonyDiscoveryRequest {
  return {
    version: 1,
    requestId: "019af085-0000-7000-8000-000000000001",
    expectedActorId: "019af085-0000-7000-8000-000000000002",
    templeId: "019af085-0000-7000-8000-000000000003",
    ritualId: "019af085-0000-7000-8000-000000000004",
    expectedContentSha256: "a".repeat(64),
    locale: "en",
    before: null,
  };
}
export function discoveryEntry(n = 1): CeremonyDiscoveryEntry {
  return {
    ceremonyId: `019af085-0000-7000-8000-${n.toString(16).padStart(12, "0")}`,
    revision: 1,
    payloadSha256: "b".repeat(64),
    performanceInstantMs: n,
    timeZone: "UTC",
    label: "Synthetic equinox ceremony",
  };
}
export function discoveryPage(
  request = discoveryRequest(),
  entries = [discoveryEntry()],
) {
  return {
    ...ceremonyDiscoveryScope(request),
    kind: "available" as const,
    ceremonies: entries,
    nextCursor: null,
  };
}

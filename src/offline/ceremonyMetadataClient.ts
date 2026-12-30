"use client";
import {
  type CeremonyDiscoveryRequest,
  type CeremonyDiscoveryResponse,
  parseCeremonyDiscoveryRequest,
} from "./ceremonyDiscoveryContract";
import { readCeremonyDiscoveryPage } from "./ceremonyDiscoveryTransport";
import {
  type CeremonyTempleRequest,
  type CeremonyTempleResponse,
  parseCeremonyTempleRequest,
} from "./ceremonyTempleContract";
import { readCeremonyTemplePage } from "./ceremonyTempleTransport";
import { exactResponse } from "./exactResponse";
import type { PermissionTransportAcceptance } from "./permissionContract";

export const CEREMONY_DISCOVERY_PATH = "/api/rituals/ceremony-discovery";
export const CEREMONY_TEMPLES_PATH = "/api/rituals/ceremony-temples";
export const CEREMONY_METADATA_FETCH_TIMEOUT_MS = 30_000;

async function fetchMetadata<R, T>(
  path: string,
  request: R,
  read: (
    response: Response,
    request: R,
    transport: PermissionTransportAcceptance,
    signal: AbortSignal,
  ) => Promise<T | null>,
  signals: readonly AbortSignal[],
  fetcher: typeof fetch,
): Promise<T | null> {
  const controller = new AbortController(),
    abort = () => controller.abort();
  for (const signal of signals) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", abort, { once: true });
  }
  const timeout = setTimeout(abort, CEREMONY_METADATA_FETCH_TIMEOUT_MS);
  try {
    if (controller.signal.aborted) return null;
    const response = await fetcher(path, {
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
    });
    const exact =
      exactResponse(response, path) &&
      response.headers
        .get("content-type")
        ?.split(";", 1)[0]
        .trim()
        .toLowerCase() === "application/json";
    const reply = await read(
      response,
      request,
      { status: response.status, sameOrigin: exact, uncached: exact },
      controller.signal,
    );
    return controller.signal.aborted ? null : reply;
  } catch {
    return null;
  } finally {
    controller.abort();
    clearTimeout(timeout);
    for (const signal of signals) signal.removeEventListener("abort", abort);
  }
}
/** Explicit browsing only; a validated response is metadata, never a context capability. */
export async function fetchCeremonyDiscovery(
  input: CeremonyDiscoveryRequest,
  signals: readonly AbortSignal[],
  fetcher: typeof fetch = fetch,
): Promise<CeremonyDiscoveryResponse | null> {
  const request = parseCeremonyDiscoveryRequest(input);
  return request
    ? fetchMetadata(
        CEREMONY_DISCOVERY_PATH,
        request,
        readCeremonyDiscoveryPage,
        signals,
        fetcher,
      )
    : null;
}
/** Only the verified account's own current temple names; does not select a publication. */
export async function fetchOwnTemples(
  input: CeremonyTempleRequest,
  signals: readonly AbortSignal[],
  fetcher: typeof fetch = fetch,
): Promise<CeremonyTempleResponse | null> {
  const request = parseCeremonyTempleRequest(input);
  return request
    ? fetchMetadata(
        CEREMONY_TEMPLES_PATH,
        request,
        readCeremonyTemplePage,
        signals,
        fetcher,
      )
    : null;
}

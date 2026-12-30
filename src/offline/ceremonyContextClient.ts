"use client";
import {
  type CeremonyContextContentBinding,
  type CeremonyContextRequest,
  parseCeremonyContextRequest,
} from "./ceremonyContextContract";
import {
  type AcceptedCeremonyContextResponse,
  readCeremonyContextResponse,
} from "./ceremonyContextTransport";
import { exactResponse } from "./exactResponse";

export const CEREMONY_CONTEXT_PATH = "/api/rituals/ceremony-context";
export const CEREMONY_CONTEXT_FETCH_TIMEOUT_MS = 30_000;
/** Read one explicit revision; consumer epochs, content authority and context lifetime supply abort signals. */
export async function fetchCeremonyContext(
  input: CeremonyContextRequest,
  binding: CeremonyContextContentBinding,
  signals: readonly AbortSignal[],
  fetcher: typeof fetch = fetch,
): Promise<AcceptedCeremonyContextResponse | null> {
  const request = parseCeremonyContextRequest(input);
  if (!request || request.pin.contentSha256 !== binding.contentSha256)
    return null;
  const controller = new AbortController(),
    abort = () => controller.abort();
  for (const signal of signals) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", abort, { once: true });
  }
  const timeout = setTimeout(abort, CEREMONY_CONTEXT_FETCH_TIMEOUT_MS);
  try {
    if (controller.signal.aborted) return null;
    const response = await fetcher(CEREMONY_CONTEXT_PATH, {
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
      exactResponse(response, CEREMONY_CONTEXT_PATH) &&
      response.headers
        .get("content-type")
        ?.split(";", 1)[0]
        .trim()
        .toLowerCase() === "application/json";
    const reply = await readCeremonyContextResponse(
      response,
      request,
      binding,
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

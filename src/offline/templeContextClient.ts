"use client";
import type { RitualParticipantBindingSchema } from "../doc/ritualParticipantBindings";
import { exactResponse } from "./exactResponse";
import {
  parseTempleContextRequest,
  type TempleContextRequest,
} from "./templeContextContract";
import {
  type AcceptedTempleContextResponse,
  readTempleContextResponse,
} from "./templeContextTransport";

export const TEMPLE_CONTEXT_PATH = "/api/rituals/temple-context";
export const TEMPLE_CONTEXT_FETCH_TIMEOUT_MS = 30_000;
/** One uncached context check, separately canceled by both content authority and view-local context lifetime. */
export async function fetchTempleContext(
  input: TempleContextRequest,
  schema: RitualParticipantBindingSchema,
  signals: readonly AbortSignal[],
  fetcher: typeof fetch = fetch,
): Promise<AcceptedTempleContextResponse | null> {
  const request = parseTempleContextRequest(input);
  if (!request) return null;
  const controller = new AbortController(),
    abort = () => controller.abort();
  for (const signal of signals) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", abort, { once: true });
  }
  const timeout = setTimeout(abort, TEMPLE_CONTEXT_FETCH_TIMEOUT_MS);
  try {
    if (controller.signal.aborted) return null;
    const response = await fetcher(TEMPLE_CONTEXT_PATH, {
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
      exactResponse(response, TEMPLE_CONTEXT_PATH) &&
      response.headers
        .get("content-type")
        ?.split(";", 1)[0]
        .trim()
        .toLowerCase() === "application/json";
    const reply = await readTempleContextResponse(response, request, schema, {
      status: response.status,
      sameOrigin: exact,
      uncached: exact,
    });
    return controller.signal.aborted ? null : reply;
  } catch {
    return null;
  } finally {
    controller.abort();
    clearTimeout(timeout);
    for (const signal of signals) signal.removeEventListener("abort", abort);
  }
}

import { isUuidV7 } from "../lib/ids";

// Ephemeral same-browser hint. No document, permission or persisted inbox.
// Only the verified reader transport can decide which bundle may be read.
function channel(ownerId: string, ritualId: string) {
  try {
    return new BroadcastChannel(`ritual-published-v1:${ownerId}:${ritualId}`);
  } catch {
    return null;
  }
}

export function announceRitualPublication(
  ownerId: string,
  ritualId: string,
  bundleId: string,
) {
  const sender = channel(ownerId, ritualId);
  try {
    sender?.postMessage(bundleId);
  } catch {
    // An optional notification cannot change a confirmed publication.
  } finally {
    sender?.close();
  }
}

export function watchRitualPublication(
  ownerId: string,
  ritualId: string,
  onPublished: (bundleId: string) => void,
) {
  const receiver = channel(ownerId, ritualId);
  if (!receiver) return () => {};
  receiver.onmessage = (event: MessageEvent<unknown>) => {
    if (isUuidV7(event.data)) onPublished(event.data);
  };
  return () => receiver.close();
}

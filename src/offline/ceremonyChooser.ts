"use client";

import type { CeremonyReadingSelection } from "../doc/ritualParticipantSourceActions";
import { createUuidV7 } from "../lib/ids";
import {
  type CeremonyDiscoveryCursor,
  type CeremonyDiscoveryEntry,
  ceremonyDiscoveryPin,
} from "./ceremonyDiscoveryContract";
import {
  fetchCeremonyDiscovery,
  fetchOwnTemples,
} from "./ceremonyMetadataClient";
import type { CeremonyTempleResponse } from "./ceremonyTempleContract";
import type { OfflineLifecycleCoordinator } from "./lifecycle";

/** A transient row handler belongs to its browsing token as well as the actual display/source scope. */
export interface CeremonyChoiceRow {
  readonly entry: CeremonyDiscoveryEntry;
  choose(): boolean;
}
type Temples = Extract<
  CeremonyTempleResponse,
  { kind: "available" }
>["temples"];
/** Display-only metadata and frozen callbacks. Never persisted, and contains no wording or grants. */
export interface CeremonyChooserView {
  readonly temples: Temples;
  readonly templeId: string | null;
  readonly status:
    | "loading-temples"
    | "choose-temple"
    | "loading-ceremonies"
    | "available"
    | "denied"
    | "authentication-required"
    | "temporarily-unavailable";
  readonly rows: readonly CeremonyChoiceRow[];
  readonly loadingMore: boolean;
  readonly hasMore: boolean;
  readonly actions: Readonly<{
    chooseTemple(templeId: string): boolean;
    refresh(): boolean;
    more(): boolean;
    cancel(): boolean;
  }>;
}
interface ChooserHost {
  readonly binding: {
    readonly ownerId: string;
    readonly ritualId: string;
    readonly contentSha256: string;
  };
  readonly view: Pick<
    ReturnType<OfflineLifecycleCoordinator["register"]>,
    "begin"
  >;
  readonly coordinator: Pick<OfflineLifecycleCoordinator, "commit" | "finish">;
  /** Captured actual display ticket, generation and source marker. */
  isCurrent(): boolean;
  /** Called only inside the matching fresh protected commit. Null closes the chooser. */
  publish(view: CeremonyChooserView | null): void;
  /** Must recheck isChoiceCurrent INSIDE the protected source-switch callback too. */
  select(
    selection: CeremonyReadingSelection,
    isChoiceCurrent: () => boolean,
  ): boolean;
  readonly fetcher?: typeof fetch;
}
interface Browse {
  readonly abort: AbortController;
  readonly temples: Temples;
  readonly templeId: string | null;
  rows: readonly CeremonyChoiceRow[];
  cursor: CeremonyDiscoveryCursor | null;
  busy: boolean;
}
/** Explicit metadata browsing only. Every response uses a NEW content operation and the original browsing token. */
export function createCeremonyChooser(host: ChooserHost) {
  let closed = false,
    browse: Browse | null = null;
  const current = (b: Browse) =>
    !closed && browse === b && !b.abort.signal.aborted && host.isCurrent();
  function retire() {
    browse?.abort.abort();
    browse = null;
  }
  function run(b: Browse | null, write: () => void): boolean {
    const eligible = () =>
      !closed && host.isCurrent() && (b === null || current(b));
    if (!eligible()) return false;
    const operation = host.view.begin();
    if (!operation) return false;
    let accepted = false;
    try {
      return (
        host.coordinator.commit(operation, () => {
          if (!eligible()) return;
          write();
          accepted = true;
        }) && accepted
      );
    } finally {
      host.coordinator.finish(operation);
    }
  }
  function publish(
    b: Browse,
    status: CeremonyChooserView["status"],
    loadingMore = false,
  ) {
    host.publish(
      Object.freeze({
        temples: b.temples,
        templeId: b.templeId,
        status,
        rows: b.rows,
        loadingMore,
        hasMore: b.cursor !== null,
        actions: Object.freeze({
          chooseTemple: (id: string) => chooseTemple(b, id),
          refresh: () =>
            b.templeId === null ? openFor(b) : chooseTemple(b, b.templeId),
          more: () => more(b),
          cancel: () =>
            run(b, () => {
              retire();
              host.publish(null);
            }),
        }),
      }),
    );
  }
  function newBrowse(
    temples: Temples = [],
    templeId: string | null = null,
  ): Browse {
    retire();
    const next: Browse = {
      abort: new AbortController(),
      temples,
      templeId,
      rows: Object.freeze([]),
      cursor: null,
      busy: true,
    };
    browse = next;
    return next;
  }
  async function directory(b: Browse) {
    if (!current(b)) return;
    const reply = await fetchOwnTemples(
      {
        version: 1,
        requestId: createUuidV7(),
        expectedActorId: host.binding.ownerId,
      },
      [b.abort.signal],
      host.fetcher,
    );
    run(b, () => {
      if (reply?.kind === "available") {
        const next = newBrowse(reply.temples);
        next.busy = false;
        publish(next, "choose-temple");
      } else {
        b.busy = false;
        publish(b, reply?.kind ?? "temporarily-unavailable");
      }
    });
  }
  async function page(b: Browse, before: CeremonyDiscoveryCursor | null) {
    if (!current(b) || b.templeId === null) return;
    const reply = await fetchCeremonyDiscovery(
      {
        version: 1,
        requestId: createUuidV7(),
        expectedActorId: host.binding.ownerId,
        templeId: b.templeId,
        ritualId: host.binding.ritualId,
        expectedContentSha256: host.binding.contentSha256,
        locale: "en",
        before,
      },
      [b.abort.signal],
      host.fetcher,
    );
    run(b, () => {
      b.busy = false;
      if (reply?.kind === "available") {
        const seen = new Set(b.rows.map((row) => row.entry.ceremonyId)),
          rows = [...b.rows];
        for (const entry of reply.ceremonies) {
          if (seen.has(entry.ceremonyId)) continue;
          seen.add(entry.ceremonyId);
          const pin = ceremonyDiscoveryPin(reply, entry);
          if (!pin) {
            b.rows = Object.freeze([]);
            b.cursor = null;
            publish(b, "temporarily-unavailable");
            return;
          }
          const row: CeremonyChoiceRow = Object.freeze({
            entry,
            choose: () => {
              const eligible = () => current(b) && b.rows.includes(row);
              return (
                eligible() &&
                host.select(
                  Object.freeze({
                    pin,
                    payloadSha256: entry.payloadSha256,
                    performanceInstantMs: entry.performanceInstantMs,
                    timeZone: entry.timeZone,
                  }),
                  eligible,
                )
              );
            },
          });
          rows.push(row);
        }
        b.rows = Object.freeze(rows);
        b.cursor = reply.nextCursor;
        publish(b, "available");
      } else {
        b.rows = Object.freeze([]);
        b.cursor = null;
        publish(b, reply?.kind ?? "temporarily-unavailable");
      }
    });
  }
  function openFor(expected: Browse | null): boolean {
    return run(expected, () => {
      const b = newBrowse();
      publish(b, "loading-temples");
      queueMicrotask(() => void directory(b));
    });
  }
  function chooseTemple(b: Browse, id: string): boolean {
    if (!b.temples.some((t) => t.templeId === id)) return false;
    return run(b, () => {
      const next = newBrowse(b.temples, id);
      publish(next, "loading-ceremonies");
      queueMicrotask(() => void page(next, null));
    });
  }
  function more(b: Browse): boolean {
    if (b.busy || b.cursor === null) return false;
    return run(b, () => {
      const cursor = b.cursor;
      b.busy = true;
      publish(b, "available", true);
      queueMicrotask(() => void page(b, cursor));
    });
  }
  return Object.freeze({
    open: () => openFor(null),
    /** Retire browsing inside an already accepted source action; the host publishes its new state. */
    retire,
    close() {
      if (closed) return;
      closed = true;
      retire();
    },
  });
}

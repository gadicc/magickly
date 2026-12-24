"use client";

import { fetchRitualCheck } from "../offline/ritualClientTransport";
import type { RitualHeldRecoveryAccessV2 } from "./ritualRetiredRecoveryV2";

/** Existing permission-only check with V1 grants, independent of Source2/SQL4 activation.
 * Each registry action supplies a fresh exact nonce. Construction has no IO and
 * does not refresh/unfence the normal offline/editor runtime. */
export function createRitualHeldRecoveryAccessV2(
  current: () => boolean,
): RitualHeldRecoveryAccessV2 {
  return Object.freeze({
    current,
    async verify(request, signal) {
      const available = () => {
        try {
          return current() === true && !signal.aborted;
        } catch {
          return false;
        }
      };
      if (!available()) return null;
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(abort, 10_000);
      let stopped = () => {};
      const deadline = new Promise<null>((resolve) => {
        stopped = () => resolve(null);
        controller.signal.addEventListener("abort", stopped, { once: true });
      });
      try {
        if (!available()) return null;
        const delivery = await Promise.race([
          Promise.resolve().then(() =>
            available() && !controller.signal.aborted
              ? fetchRitualCheck(request, controller.signal)
              : null,
          ),
          deadline,
        ]);
        return available() && !controller.signal.aborted
          ? (delivery?.permission ?? null)
          : null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        controller.signal.removeEventListener("abort", stopped);
        controller.abort();
      }
    },
  });
}

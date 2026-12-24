// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { BrowserOfflineRuntime } from "../offline/browserRuntime";
import type { OfflineLifecycleState } from "../offline/lifecycle";
import { getRitualRecoveryDownloadsV2 } from "./ritualRecoveryDownloadsV2";

const stop: (() => void)[] = [];
afterEach(() => {
  for (const close of stop.splice(0)) close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function fixture(initial: Partial<OfflineLifecycleState> = {}) {
  vi.useFakeTimers();
  let state: OfflineLifecycleState = {
    phase: "ready",
    generation: 1,
    account: { ownerId: "synthetic-owner", epoch: "synthetic-epoch" },
    cleanupPending: false,
    recovery: { pending: 0, failed: 0, saving: 0 },
    ...initial,
  };
  const listeners = new Set<(state: OfflineLifecycleState) => void>();
  const facade = {
    coordinator: {
      get state() {
        return state;
      },
    },
    subscribeState: vi.fn(
      (listener: (state: OfflineLifecycleState) => void) => {
        listeners.add(listener);
        listener(state);
        return () => {
          listeners.delete(listener);
        };
      },
    ),
  };
  const runtime = facade as unknown as BrowserOfflineRuntime;
  const blobs: Blob[] = [],
    links: HTMLAnchorElement[] = [];
  const create = vi.fn((blob: Blob) => {
    blobs.push(blob);
    return `blob:synthetic-recovery-${blobs.length}`;
  });
  const revoke = vi.fn();
  vi.stubGlobal("URL", { createObjectURL: create, revokeObjectURL: revoke });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function () {
      expect(this.isConnected).toBe(true);
      links.push(this);
    });
  const owner = getRitualRecoveryDownloadsV2(runtime);
  stop.push(() => owner.invalidate());
  return {
    runtime,
    owner,
    blobs,
    links,
    create,
    revoke,
    click,
    listeners,
    deliver(state: OfflineLifecycleState) {
      for (const listener of [...listeners]) listener(state);
    },
    emit(update: Partial<OfflineLifecycleState>) {
      state = { ...state, ...update };
      for (const listener of [...listeners]) listener(state);
    },
  };
}
function bytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });
}
it("constructs without subscriptions, URLs or timers and reuses the actual runtime identity", () => {
  const f = fixture();
  expect(getRitualRecoveryDownloadsV2(f.runtime)).toBe(f.owner);
  expect(f.runtime.subscribeState).not.toHaveBeenCalled();
  expect(f.create).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
it("downloads exact UTF8 JSON and retains only bounded URLs across ordinary presentation close", async () => {
  const f = fixture();
  const text = ' \r\n{"ref":"preserved","text":"שלום😀\u2028\u2029"}\r\n';
  let current = true;
  expect(f.owner.download(text, "held", () => current)).toBe(true);
  const result = bytes(f.blobs[0]);
  expect(f.blobs[0].type).toBe("application/json");
  expect(f.links[0].download).toBe("ritual-held-recovery.json");
  expect(f.links[0].isConnected).toBe(false);
  expect(f.listeners.size).toBe(1);
  current = false;
  expect(f.owner.download("{}", "held", () => current)).toBe(false);
  await vi.advanceTimersByTimeAsync(29_999);
  expect(f.revoke).not.toHaveBeenCalled();
  expect(Array.from(await result)).toEqual(
    Array.from(new TextEncoder().encode(text)),
  );
  await vi.advanceTimersByTimeAsync(1);
  expect(f.revoke).toHaveBeenCalledExactlyOnceWith("blob:synthetic-recovery-1");
  expect(f.listeners.size).toBe(0);
});
it.each(["broken\ud800", "broken\udfff"])(
  "refuses malformed UTF16 %j before allocation",
  (text) => {
    const f = fixture();
    expect(f.owner.download(text, "held", () => true)).toBe(false);
    expect(f.create).not.toHaveBeenCalled();
    expect(f.listeners.size).toBe(0);
  },
);
it("requires current authority and a fixed filename kind before allocating", () => {
  const f = fixture();
  expect(f.owner.download("{}", "held", () => false)).toBe(false);
  expect(
    f.owner.download("{}", "held", () => {
      throw Error("Synthetic retired scope");
    }),
  ).toBe(false);
  expect(f.owner.download("{}", "private-title" as never, () => true)).toBe(
    false,
  );
  expect(f.create).not.toHaveBeenCalled();
});
it.each(["signout", "account"] as const)(
  "revokes after ordinary close on an immediate %s fence before identity changes",
  (lockReason) => {
    const f = fixture();
    let open = true;
    expect(f.owner.download("{}", "held", () => open)).toBe(true);
    open = false;
    f.emit({ generation: 2, phase: "locked", lockReason, revalidating: false });
    expect(f.runtime.coordinator.state.account?.ownerId).toBe(
      "synthetic-owner",
    );
    expect(f.revoke).toHaveBeenCalledOnce();
    expect(f.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  },
);
it.each(["owner", "epoch"] as const)(
  "revokes after a real %s change",
  (field) => {
    const f = fixture();
    f.owner.download("{}", "held", () => true);
    f.emit({
      account: {
        ownerId: field === "owner" ? "other-owner" : "synthetic-owner",
        epoch: field === "epoch" ? "new-epoch" : "synthetic-epoch",
      },
    });
    expect(f.revoke).toHaveBeenCalledOnce();
  },
);
it("keeps URLs through same-account checks, recovery counts, visibility/cache and phase churn", () => {
  const f = fixture();
  f.owner.download("{}", "original", () => true);
  f.emit({
    generation: 2,
    phase: "locked",
    lockReason: "account",
    revalidating: true,
  });
  f.emit({ generation: 3, lockReason: "hidden", revalidating: true });
  f.emit({ generation: 4, lockReason: "resume" });
  f.emit({ phase: "checking", recovery: { pending: 1, saving: 1, failed: 0 } });
  f.emit({ generation: 5, lockReason: "storage", revalidating: false });
  f.emit({ generation: 6, lockReason: "expiry" });
  f.emit({ generation: 7, lockReason: "clock" });
  expect(f.revoke).not.toHaveBeenCalled();
  expect(f.listeners.size).toBe(1);
});
it("permits a separately verified recovery action while the normal runtime stays signout fenced", () => {
  const f = fixture({ phase: "locked", lockReason: "signout", generation: 7 });
  expect(f.owner.download("{}", "held", () => true)).toBe(true);
  f.emit({ generation: 8, lockReason: "hidden" });
  expect(f.revoke).not.toHaveBeenCalled();
  f.emit({ account: null });
  expect(f.revoke).toHaveBeenCalledOnce();
});
it("revokes conservatively when lifecycle generations were skipped", () => {
  const f = fixture();
  f.owner.download("{}", "local", () => true);
  f.emit({ generation: 3, lockReason: "hidden" });
  expect(f.revoke).toHaveBeenCalledOnce();
});
it("revokes all URLs and terminates immediately on disposal, including a later idle get", () => {
  const f = fixture();
  f.owner.download("{}", "held", () => true);
  f.owner.download("{}", "candidate", () => true);
  f.emit({ generation: 2, phase: "locked", lockReason: "dispose" });
  expect(f.revoke).toHaveBeenCalledTimes(2);
  expect(f.listeners.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  expect(f.owner.download("{}", "held", () => true)).toBe(false);
  expect(getRitualRecoveryDownloadsV2(f.runtime)).toBe(f.owner);
  const idle = fixture();
  idle.emit({ phase: "disposed" });
  expect(idle.owner.download("{}", "held", () => true)).toBe(false);
  expect(idle.create).not.toHaveBeenCalled();
});
it("revokes on explicit ritual access loss, removes failed anchors, and leaves idle owners unsubscribed", () => {
  const f = fixture();
  f.click.mockImplementationOnce(() => {
    throw Error("Synthetic click failure");
  });
  expect(f.owner.download("{}", "held", () => true)).toBe(false);
  expect(document.querySelector("a[download]")).toBeNull();
  expect(f.revoke).toHaveBeenCalledOnce();
  expect(f.listeners.size).toBe(0);
  expect(f.owner.download("{}", "held", () => true)).toBe(true);
  f.owner.invalidate();
  expect(f.revoke).toHaveBeenCalledTimes(2);
  expect(f.listeners.size).toBe(0);
});
it.each(["create", "click"] as const)(
  "refuses reliable initiation on reentrant invalidation at %s",
  (when) => {
    const f = fixture();
    if (when === "create")
      f.create.mockImplementationOnce(() => {
        f.owner.invalidate();
        return "blob:synthetic-reentrant";
      });
    else
      f.click.mockImplementationOnce(() => {
        f.owner.invalidate();
      });
    expect(f.owner.download("{}", "held", () => true)).toBe(false);
    expect(f.revoke).toHaveBeenCalledOnce();
    expect(f.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  },
);

it("ignores stale state deliveries without regressing the authority baseline", () => {
  const f = fixture();
  f.owner.download("{}", "held", () => true);
  const baseline = f.runtime.coordinator.state;
  f.emit({ generation: 2, lockReason: "hidden" });
  f.deliver({
    ...baseline,
    generation: 1,
    account: { ownerId: "stale-other", epoch: "stale" },
  });
  f.emit({ generation: 3, lockReason: "resume" });
  expect(f.revoke).not.toHaveBeenCalled();
});
it("contains metadata listener faults and revokes without interrupting later observers", () => {
  const f = fixture();
  f.owner.download("{}", "held", () => true);
  const faulty = new Proxy(f.runtime.coordinator.state, {
    get(target, field, receiver) {
      if (field === "account") throw Error("Synthetic state fault");
      return Reflect.get(target, field, receiver);
    },
  });
  const later = vi.fn();
  f.listeners.add(later);
  expect(() => f.deliver(faulty)).not.toThrow();
  expect(later).toHaveBeenCalledOnce();
  expect(f.revoke).toHaveBeenCalledOnce();
  f.listeners.delete(later);
  expect(f.listeners.size).toBe(0);
});

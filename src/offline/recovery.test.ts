import { describe, expect, it, vi } from "vitest";
import {
  LockedRecoveryQueue,
  RecoveryBlockedError,
  watchRecoveryDeparture,
} from "./recovery";

describe("opaque locked recovery persistence", () => {
  it("deduplicates in-flight work and releases only after durable success", async () => {
    const queue = new LockedRecoveryQueue();
    let resolve!: () => void;
    const wait = new Promise<void>((yes) => {
      resolve = yes;
    });
    const persist = vi.fn(() => wait),
      handle = { persist };
    queue.add(handle);
    queue.add(handle);
    const retry = queue.retry();
    await Promise.resolve();
    expect(persist).toHaveBeenCalledOnce();
    expect(queue.state).toEqual({ pending: 1, saving: 1, failed: 0 });
    resolve();
    await retry;
    expect(queue.state.pending).toBe(0);
  });
  it("retains failed handles without exposing source and isolates throwing observers", async () => {
    const queue = new LockedRecoveryQueue();
    queue.subscribe(() => {
      throw Error("synthetic observer");
    });
    const values: unknown[] = [];
    const remove = queue.subscribe((value) => values.push(value));
    let attempt = 0;
    queue.add({
      persist: async () => {
        if (++attempt === 1) throw Error("synthetic full disk");
      },
    });
    await queue.retry();
    expect(queue.state.failed).toBe(1);
    expect(Object.keys(queue.state).sort()).toEqual([
      "failed",
      "pending",
      "saving",
    ]);
    remove();
    const count = values.length;
    await queue.retry();
    expect(queue.state.pending).toBe(0);
    expect(values).toHaveLength(count);
  });
});

it("publishes an in-flight attempt before a saving observer can reenter retry", async () => {
  const queue = new LockedRecoveryQueue();
  let resolve!: () => void;
  const wait = new Promise<void>((yes) => {
    resolve = yes;
  });
  const persist = vi.fn(() => wait);
  let reentered = false,
    retry: Promise<void> | undefined;
  queue.subscribe((state) => {
    if (state.saving && !reentered) {
      reentered = true;
      retry = queue.retry();
    }
  });
  queue.add({ persist });
  await Promise.resolve();
  expect(reentered).toBe(true);
  expect(persist).toHaveBeenCalledOnce();
  resolve();
  await retry;
  expect(queue.state).toEqual({ pending: 0, saving: 0, failed: 0 });
});

it("retains terminal blocks and their departure warning without retrying them", async () => {
  const queue = new LockedRecoveryQueue(),
    target = new EventTarget();
  queue.subscribe(() => {
    throw new Error("Synthetic observer failure");
  });
  const remove = watchRecoveryDeparture(queue, target);
  const persist = vi.fn(async () => {
    throw new RecoveryBlockedError();
  });
  queue.add({ persist });
  await queue.retry();
  expect(queue.state).toEqual({ pending: 1, saving: 0, failed: 1 });
  await queue.retry();
  const event = new Event("beforeunload", { cancelable: true });
  target.dispatchEvent(event);
  await Promise.resolve();
  expect(event.defaultPrevented).toBe(true);
  expect(persist).toHaveBeenCalledOnce();
  expect(Object.keys(queue.state).sort()).toEqual([
    "failed",
    "pending",
    "saving",
  ]);
  remove();
});

it("rechecks explicit resolution without deleting an unresolved blocked handle", async () => {
  const queue = new LockedRecoveryQueue(),
    handle = {
      persist: vi.fn(async () => {
        throw new RecoveryBlockedError();
      }),
    };
  queue.add(handle);
  await queue.retry();
  expect(await queue.recheckResolved(handle)).toBe(false);
  expect(queue.state.pending).toBe(1);
  await queue.retry();
  expect(handle.persist).toHaveBeenCalledTimes(2);
  const unknown = { persist: vi.fn() };
  expect(await queue.recheckResolved(unknown)).toBe(true);
  expect(unknown.persist).not.toHaveBeenCalled();
});
it("waits the prior attempt before a fresh explicit-resolution recheck", async () => {
  const queue = new LockedRecoveryQueue();
  let release!: () => void,
    attempts = 0;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const handle = {
    persist: vi.fn(async () => {
      if (++attempts === 1) {
        await gate;
        throw new RecoveryBlockedError();
      }
    }),
  };
  queue.add(handle);
  await Promise.resolve();
  const checking = queue.recheckResolved(handle);
  expect(handle.persist).toHaveBeenCalledOnce();
  release();
  expect(await checking).toBe(true);
  expect(handle.persist).toHaveBeenCalledTimes(2);
  expect(queue.state.pending).toBe(0);
});

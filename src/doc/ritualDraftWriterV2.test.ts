import { expect, it, vi } from "vitest";
import {
  type RitualDraftLockManager,
  RitualDraftWriterInactiveError,
  RitualDraftWriterLostError,
  RitualDraftWriterV2,
} from "./ritualDraftWriterV2";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}
function locks() {
  const held = new Set<string>();
  const calls: Parameters<RitualDraftLockManager["request"]>[] = [];
  const request: RitualDraftLockManager["request"] = async (
    name,
    options,
    callback,
  ) => {
    calls.push([name, options, callback]);
    await Promise.resolve();
    if (held.has(name)) return callback(null);
    held.add(name);
    try {
      return await callback({});
    } finally {
      held.delete(name);
    }
  };
  return { manager: { request }, held, calls };
}
it("holds the lock until disposal drains all accepted local work, including failures", async () => {
  const f = locks(),
    writer = new RitualDraftWriterV2("synthetic-a", f.manager);
  expect(await writer.ready).toBe("writer");
  const gate = deferred(),
    order: string[] = [];
  const first = writer
    .run(async () => {
      order.push("first");
      await gate.promise;
      throw Error("Synthetic write failure");
    })
    .catch((error) => error.message);
  const second = writer.run(async () => {
    order.push("second");
    return 2;
  });
  const disposing = writer.dispose();
  expect(writer.active).toBe(false);
  await expect(writer.run(async () => 3)).rejects.toThrow("inactive");
  const next = new RitualDraftWriterV2("synthetic-a", f.manager);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(f.calls).toHaveLength(1);
  expect(f.held.has("synthetic-a")).toBe(true);
  gate.resolve();
  expect(await first).toBe("Synthetic write failure");
  expect(await second).toBe(2);
  await disposing;
  expect(await next.ready).toBe("writer");
  await writer.dispose();
  expect(next.active).toBe(true);
  expect(order).toEqual(["first", "second"]);
  expect(
    f.calls.every(
      ([, options]) =>
        JSON.stringify(options) ===
        JSON.stringify({ mode: "exclusive", ifAvailable: true }),
    ),
  ).toBe(true);
  await next.dispose();
});
it("does not wait indefinitely behind another active same-tab instance", async () => {
  const f = locks(),
    first = new RitualDraftWriterV2("synthetic-b", f.manager);
  expect(await first.ready).toBe("writer");
  const second = new RitualDraftWriterV2("synthetic-b", f.manager);
  expect(await second.ready).toBe("occupied");
  expect(f.calls).toHaveLength(1);
  await second.dispose();
  expect(first.active).toBe(true);
  await first.dispose();
});
it("handles StrictMode mount/dispose/remount before the request callback starts", async () => {
  const f = locks(),
    first = new RitualDraftWriterV2("synthetic-c", f.manager),
    closing = first.dispose(),
    second = new RitualDraftWriterV2("synthetic-c", f.manager);
  expect(await first.ready).toBe("disposed");
  await closing;
  expect(await second.ready).toBe("writer");
  // The first native request was already issued; its late callback refuses
  // ownership, and the replacement requests only after native release.
  expect(f.calls).toHaveLength(2);
  expect(first.active).toBe(false);
  await second.dispose();
});
it("keeps different actor/ritual queues independent while A-B-A drains", async () => {
  const f = locks(),
    a = new RitualDraftWriterV2("synthetic-actor-a", f.manager),
    b = new RitualDraftWriterV2("synthetic-actor-b", f.manager);
  expect(await a.ready).toBe("writer");
  expect(await b.ready).toBe("writer");
  const gate = deferred(),
    job = a.run(() => gate.promise),
    closing = a.dispose();
  const nextA = new RitualDraftWriterV2("synthetic-actor-a", f.manager);
  expect(await b.run(async () => 7)).toBe(7);
  await b.dispose();
  gate.resolve();
  await job;
  await closing;
  expect(await nextA.ready).toBe("writer");
  await nextA.dispose();
});
it("fails closed for unsupported/denied/occupied locks and ignores a late grant after disposal", async () => {
  const unsupported = new RitualDraftWriterV2("synthetic-d", null);
  expect(await unsupported.ready).toBe("unsupported");
  await unsupported.dispose();
  const denied = new RitualDraftWriterV2("synthetic-e", {
    request: vi.fn(async () => {
      throw Error("Synthetic denial");
    }),
  });
  expect(await denied.ready).toBe("unavailable");
  await denied.dispose();
  const occupied = new RitualDraftWriterV2("synthetic-f", {
    request: vi.fn(async (_name, _options, callback) => callback(null)),
  });
  expect(await occupied.ready).toBe("occupied");
  await occupied.dispose();
  const gate = deferred(),
    late = new RitualDraftWriterV2("synthetic-g", {
      request: async (_name, _options, callback) => {
        await gate.promise;
        return callback({});
      },
    });
  await Promise.resolve();
  const closing = late.dispose();
  gate.resolve();
  expect(await late.ready).toBe("disposed");
  await closing;
  expect(late.active).toBe(false);
});

it("cancels waiting successors promptly while preserving the transitive release barrier", async () => {
  const f = locks(),
    a = new RitualDraftWriterV2("synthetic-chain", f.manager);
  expect(await a.ready).toBe("writer");
  const gate = deferred(),
    job = a.run(() => gate.promise),
    closingA = a.dispose();
  const b = new RitualDraftWriterV2("synthetic-chain", f.manager);
  await b.dispose();
  expect(await b.ready).toBe("disposed");
  const c = new RitualDraftWriterV2("synthetic-chain", f.manager);
  await c.dispose();
  expect(await c.ready).toBe("disposed");
  const d = new RitualDraftWriterV2("synthetic-chain", f.manager);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(f.calls).toHaveLength(1);
  gate.resolve();
  await job;
  await closingA;
  expect(await d.ready).toBe("writer");
  await d.dispose();
});
it.each([false, true])(
  "cancels not-started jobs after loss (disposal already draining: %s)",
  async (duringDisposal) => {
    let lose!: (cause: Error) => void;
    let releaseNative!: () => void;
    const manager: RitualDraftLockManager = {
      request: async (_name, _options, callback) => {
        await Promise.resolve();
        void callback({});
        return new Promise<void>((resolve, reject) => {
          releaseNative = resolve;
          lose = reject;
        });
      },
    };
    const a = new RitualDraftWriterV2("synthetic-lost", manager);
    expect(await a.ready).toBe("writer");
    const gate = deferred(),
      running = a.run(() => gate.promise),
      nextJob = vi.fn(async () => 2),
      queued = a.run(nextJob).catch((error) => error);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const earlyDisposal = duringDisposal ? a.dispose() : undefined;
    lose(new DOMException("Synthetic message excluded", "AbortError"));
    expect(await a.ended).toBe("lost");
    expect(a.active).toBe(false);
    expect(a.failure).toBe("AbortError");
    const f = locks();
    if (!duringDisposal) {
      const successor = new RitualDraftWriterV2("synthetic-lost", f.manager);
      // Loss reports before drain; replacement must first dispose the old owner.
      expect(await successor.ready).toBe("occupied");
      await successor.dispose();
    }
    const disposing = earlyDisposal ?? a.dispose(),
      later = new RitualDraftWriterV2("synthetic-lost", f.manager);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(f.calls).toHaveLength(0);
    gate.resolve();
    await running;
    expect(await queued).toBeInstanceOf(RitualDraftWriterLostError);
    expect(nextJob).not.toHaveBeenCalled();
    await disposing;
    expect(await later.ready).toBe("writer");
    await later.dispose();
    void releaseNative;
  },
);
it("distinguishes inactive callers from local write failures and permits non-awaited disposal inside a job", async () => {
  const f = locks(),
    writer = new RitualDraftWriterV2("synthetic-errors", f.manager);
  await expect(writer.run(async () => 0)).rejects.toBeInstanceOf(
    RitualDraftWriterInactiveError,
  );
  expect(await writer.ready).toBe("writer");
  const cause = new Error("Synthetic local failure");
  await expect(
    writer.run(() => {
      throw cause;
    }),
  ).rejects.toBe(cause);
  let closing: Promise<void> | undefined;
  expect(
    await writer.run(async () => {
      closing = writer.dispose();
      return 3;
    }),
  ).toBe(3);
  await closing;
  await expect(writer.run(async () => 4)).rejects.toBeInstanceOf(
    RitualDraftWriterInactiveError,
  );
});
it("fails closed on synchronous manager throws and does not expose arbitrary error names", async () => {
  const manager: RitualDraftLockManager = {
    request() {
      throw {
        name: "Synthetic sensitive identifier",
        message: "Synthetic private text",
      };
    },
  };
  const writer = new RitualDraftWriterV2("synthetic-sync", manager);
  expect(await writer.ready).toBe("unavailable");
  expect(writer.failure).toBe("Error");
  await writer.dispose();
});
it("rejects a second same-tab instance while the first native request is still pending", async () => {
  const gate = deferred(),
    f = locks();
  const first = new RitualDraftWriterV2("synthetic-pending", {
    request: async (...args) => {
      await gate.promise;
      return f.manager.request(...args);
    },
  });
  const second = new RitualDraftWriterV2("synthetic-pending", f.manager);
  expect(await second.ready).toBe("occupied");
  await second.dispose();
  gate.resolve();
  expect(await first.ready).toBe("writer");
  await first.dispose();
});

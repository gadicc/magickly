import { afterEach, describe, expect, it, vi } from "vitest";
import { RitualSourceV2Client } from "./ritualSourceV2Client";
import {
  processRitualSourceV2Work,
  type RitualSourceV2Result,
  type RitualSourceV2Work,
} from "./ritualSourceV2Work";

const head = "//- magickli-ritual-pug 2\n";
function fixture() {
  const worker = {
    onmessage: null as Worker["onmessage"],
    onerror: null as Worker["onerror"],
    onmessageerror: null as Worker["onmessageerror"],
    postMessage: vi.fn<(work: RitualSourceV2Work) => void>(),
    terminate: vi.fn(),
  };
  const client = new RitualSourceV2Client(worker);
  return {
    worker,
    client,
    reply(result: RitualSourceV2Result) {
      worker.onmessage?.call(
        worker as unknown as Worker,
        new MessageEvent("message", { data: result }),
      );
    },
    finish(index = worker.postMessage.mock.calls.length - 1) {
      this.reply(
        structuredClone(
          processRitualSourceV2Work(
            structuredClone(worker.postMessage.mock.calls[index][0]),
          ),
        ),
      );
    },
  };
}

afterEach(() => vi.useRealTimers());

describe("bounded source worker queue", () => {
  it("processes real Pug/MF2 work with no main-thread parser import", async () => {
    const f = fixture(),
      request = f.client.request(head + "note words", []);
    f.finish();
    const result = await request;
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.projection.baseSource).toBe(head + "note words");
      expect(result.ranges).toHaveLength(1);
      expect(result.baseRanges).toEqual([]);
    }
    f.client.dispose();
  });

  it("coalesces many snapshots to one active and one latest, settling superseded promises", async () => {
    const f = fixture();
    const first = f.client.request(head, []).catch((e) => e.name);
    const second = f.client
      .request(head + "note second", [])
      .catch((e) => e.name);
    const latest = f.client.request(head + "note latest", []);
    expect(await first).toBe("AbortError");
    expect(await second).toBe("AbortError");
    expect(f.worker.postMessage).toHaveBeenCalledTimes(1);
    f.finish();
    expect(f.worker.postMessage).toHaveBeenCalledTimes(2);
    expect(f.worker.postMessage.mock.calls[1][0].source).toContain("latest");
    f.finish();
    expect((await latest).ok).toBe(true);
    f.client.dispose();
  });

  it("invalidates composition work and waits for the old reply before posting the new snapshot", async () => {
    const f = fixture(),
      old = f.client.request(head, []).catch((e) => e.name);
    f.client.invalidate();
    expect(await old).toBe("AbortError");
    const current = f.client.request(head + "note composed", []);
    expect(f.worker.postMessage).toHaveBeenCalledTimes(1);
    f.finish();
    f.finish();
    expect((await current).ok).toBe(true);
    f.client.dispose();
  });

  it.each(["error", "messageerror", "timeout", "wrong-id", "wrong-buffer"])(
    "fails closed and settles queued work on %s",
    async (mode) => {
      vi.useFakeTimers();
      const f = fixture(),
        first = f.client.request(head, []).catch((e) => e.message),
        latest = f.client
          .request(head + "note latest", [])
          .catch((e) => e.message);
      if (mode === "error")
        f.worker.onerror?.call(
          f.worker as unknown as Worker,
          new Event("error") as ErrorEvent,
        );
      else if (mode === "messageerror")
        f.worker.onmessageerror?.call(
          f.worker as unknown as Worker,
          new MessageEvent("messageerror"),
        );
      else if (mode === "timeout") vi.advanceTimersByTime(30_000);
      else if (mode === "wrong-id") f.reply({ id: 999, ok: false });
      else {
        const result = processRitualSourceV2Work({
          id: 1,
          source: head + "note wrong",
          identities: [],
        });
        f.reply(result);
      }
      expect(await first).toBe("Source check superseded");
      expect(await latest).toBe("Ritual source worker unavailable");
      expect(f.worker.terminate).toHaveBeenCalledTimes(1);
      await expect(f.client.request(head, [])).rejects.toThrow("unavailable");
      expect(f.worker.onmessage).toBeNull();
    },
  );

  it("handles posting errors, owns metadata and terminates on dispose", async () => {
    const f = fixture(),
      entries = [{ at: head.length, id: "Person0000000001" }];
    const first = f.client.request(head, entries).catch((e) => e.name);
    entries[0].at = 0;
    expect(f.worker.postMessage.mock.calls[0][0].identities[0].at).toBe(
      head.length,
    );
    f.client.dispose();
    expect(await first).toBe("AbortError");
    const broken = fixture();
    broken.worker.postMessage.mockImplementation(() => {
      throw Error("cannot clone");
    });
    await expect(broken.client.request(head, [])).rejects.toThrow(
      "unavailable",
    );
    expect(broken.worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("returns invalid source without losing the worker, and refuses malformed metadata before posting", async () => {
    const f = fixture();
    await expect(
      f.client.request(head, [{ at: -1, id: "Person0000000001" }]),
    ).rejects.toThrow("identity");
    expect(f.worker.postMessage).not.toHaveBeenCalled();
    const invalid = f.client.request(head + "note(incomplete=", []);
    f.finish();
    expect((await invalid).ok).toBe(false);
    const valid = f.client.request(head, []);
    f.finish();
    expect((await valid).ok).toBe(true);
    f.client.dispose();
  });
});

it.each(["legacy", "ambiguous", "oversize", "unicode", "missing"])(
  "declines a worker JSON model envelope on %s",
  async (mode) => {
    const f = fixture(),
      pending = f.client
        .request(head + "note Words", [])
        .catch((error) => error.message);
    const result = processRitualSourceV2Work({
      id: 1,
      source: head + "note Words",
      identities: [],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw Error("Expected model");
    const projection = result.projection as unknown as Record<string, unknown>;
    if (mode === "legacy") {
      projection.document = JSON.parse(String(projection.documentJson));
      delete projection.documentJson;
    }
    if (mode === "ambiguous") projection.document = {};
    if (mode === "oversize")
      projection.documentJson = "x".repeat(4 * 1024 * 1024 + 1);
    if (mode === "unicode") projection.documentJson = "\ud800";
    if (mode === "missing") delete projection.documentJson;
    f.reply(structuredClone(result));
    expect(await pending).toBe("Ritual source worker unavailable");
    expect(f.worker.terminate).toHaveBeenCalledTimes(1);
  },
);

it.each([
  { name: "ASCII escaping", text: '"'.repeat(2_100_000) },
  {
    name: "UTF8 expansion",
    text: '"'.repeat(1_000_000) + "界".repeat(750_000),
  },
])(
  "keeps an in-limit source with oversized $name model nonterminal",
  async ({ text }) => {
    const f = fixture();
    const source = head + "note " + text;
    expect(new TextEncoder().encode(source).byteLength).toBeLessThan(
      4 * 1024 * 1024,
    );
    // Expanded UTF8 JSON exceeds the persisted model's 4 MiB bound.
    expect(
      new TextEncoder().encode(JSON.stringify({ text: source })).byteLength,
    ).toBeGreaterThan(4 * 1024 * 1024);
    const pending = f.client.request(source, []);
    f.finish();
    expect(await pending).toEqual({ id: 1, ok: false });
    expect(f.worker.terminate).not.toHaveBeenCalled();
    const retry = f.client.request(head + "note Smaller", []);
    f.finish();
    expect((await retry).ok).toBe(true);
    f.client.dispose();
  },
);

it("accepts the adjacent under-bound quoted source through the same worker and client", async () => {
  const f = fixture(),
    request = f.client.request(head + "note " + '"'.repeat(2_090_000), []);
  f.finish();
  const result = await request;
  expect(result.ok).toBe(true);
  expect(f.worker.terminate).not.toHaveBeenCalled();
  f.client.dispose();
});

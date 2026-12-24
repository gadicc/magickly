// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { downloadRitualUpgradeSourceV2 } from "./ritualUpgradeDownloadV2";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function bytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });
}

function downloads(fail = false) {
  vi.useFakeTimers();
  const blobs: Blob[] = [];
  const links: HTMLAnchorElement[] = [];
  const revoke = vi.fn();
  const create = vi.fn((blob: Blob) => {
    blobs.push(blob);
    return `blob:synthetic-source-${blobs.length}`;
  });
  vi.stubGlobal("URL", { createObjectURL: create, revokeObjectURL: revoke });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    function () {
      expect(this.isConnected).toBe(true);
      links.push(this);
      if (fail) throw new Error("Synthetic click failure");
    },
  );
  return { blobs, links, revoke, create };
}

it("exports raw UTF-8 without JSON normalization, ref filtering or an added BOM", async () => {
  const probe = downloads();
  const original =
    ' \r\n{"ref":"keep me","text":"Frater Stolistes 🌍\u2028\u2029שלום"}\r\n';
  const candidate = '{"format":"magickli-ritual","version":2,"nodes":[]}';
  downloadRitualUpgradeSourceV2(original, "original", 7);
  downloadRitualUpgradeSourceV2(candidate, "candidate", 7);
  const originalBytes = bytes(probe.blobs[0]);
  const candidateBytes = bytes(probe.blobs[1]);
  expect(probe.links.map((link) => link.download)).toEqual([
    "ritual-v1-saved-7.json",
    "ritual-v2-candidate-7.json",
  ]);
  expect(probe.blobs[0].type).toBe("application/json;charset=utf-8");
  expect(probe.links.map((link) => link.getAttribute("href"))).toEqual([
    "blob:synthetic-source-1",
    "blob:synthetic-source-2",
  ]);
  expect(probe.links.every((link) => !link.isConnected)).toBe(true);
  await vi.advanceTimersByTimeAsync(29_999);
  expect(probe.revoke).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(Array.from(await originalBytes)).toEqual(
    Array.from(new TextEncoder().encode(original)),
  );
  expect(Array.from(await candidateBytes)).toEqual(
    Array.from(new TextEncoder().encode(candidate)),
  );
  expect(probe.revoke.mock.calls).toEqual([
    ["blob:synthetic-source-1"],
    ["blob:synthetic-source-2"],
  ]);
});

it("refuses a lossy original before creating a Blob URL", () => {
  const probe = downloads();
  expect(() =>
    downloadRitualUpgradeSourceV2("broken\ud800", "original", 1),
  ).toThrow(TypeError);
  expect(() => downloadRitualUpgradeSourceV2("{}", "original", -0)).toThrow(
    TypeError,
  );
  expect(probe.create).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("removes an attached anchor and schedules revocation when click throws", async () => {
  const probe = downloads(true);
  expect(() => downloadRitualUpgradeSourceV2("{}", "candidate", 3)).toThrow(
    "Synthetic click failure",
  );
  expect(probe.links[0].isConnected).toBe(false);
  expect(probe.revoke).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(probe.revoke).toHaveBeenCalledWith("blob:synthetic-source-1");
});

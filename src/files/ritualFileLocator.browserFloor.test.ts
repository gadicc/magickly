import { describe, expect, it, vi } from "vitest";

const binding = {
  ritualId: "019a0000-0000-7000-8000-000000000001",
  attachmentId: "019a0000-0000-7000-8000-000000000002",
  fileId: "019a0000-0000-7000-8000-000000000003",
};

describe("exact file locators at the browser floor", () => {
  it.each(["native", "absent", "throwing"])(
    "keeps canonical ASCII bindings with native %s",
    async (mode) => {
      const original = Object.getOwnPropertyDescriptor(
        String.prototype,
        "isWellFormed",
      )!;
      let nativeCalls = 0;
      try {
        if (mode === "absent")
          Reflect.deleteProperty(String.prototype, "isWellFormed");
        else if (mode === "throwing")
          Object.defineProperty(String.prototype, "isWellFormed", {
            configurable: true,
            writable: true,
            value() {
              nativeCalls++;
              throw new Error("Native Unicode trap");
            },
          });
        vi.resetModules();
        const { formatRitualFileLocator, parseRitualFileLocator } =
          await import("./ritualFileLocator");
        const canonical = formatRitualFileLocator(binding);
        expect(parseRitualFileLocator(canonical)).toEqual(binding);
        const replaceId = (value: string) =>
          canonical.replace(binding.fileId, value);
        for (const malformed of [
          "\ud800",
          "\udc00",
          "\udc00\ud800",
          "😀",
          "\0",
          "%00",
          "０",
          "ａ",
        ])
          expect(
            parseRitualFileLocator(
              replaceId(
                binding.fileId.slice(0, 4) +
                  malformed +
                  binding.fileId.slice(5),
              ),
            ),
          ).toBeNull();
        for (const changed of [
          canonical + "&",
          canonical + "#fragment",
          canonical + `&id=${binding.fileId}`,
          canonical + "&extra=1",
          canonical.replace("?id=", "?id= "),
          canonical.replace("?id=", "? id="),
          canonical.replace("?id=", "?%69d="),
          canonical.replace("?id=", "?id=%00"),
          replaceId(binding.fileId.replace("a", "ａ")),
          replaceId(binding.fileId.replace("0", "%30")),
          canonical.toUpperCase(),
          `https://example.test${canonical}`,
          `/api/files?ritualId=${binding.ritualId}&id=${binding.fileId}&attachmentId=${binding.attachmentId}&mode=download`,
        ])
          expect(parseRitualFileLocator(changed)).toBeNull();
        for (const input of [null, undefined, {}, [], 1, true])
          expect(parseRitualFileLocator(input)).toBeNull();

        // The accepted language is exact formatter output. Exercise every UTF16
        // code unit in an ID position without millions of assertion objects.
        let accepted = 0;
        for (let unit = 0; unit <= 0xffff; unit++) {
          const candidate = replaceId(
            binding.fileId.slice(0, 4) +
              String.fromCharCode(unit) +
              binding.fileId.slice(5),
          );
          const parsed = parseRitualFileLocator(candidate);
          if (!parsed) continue;
          if (
            /[^\x00-\x7f]/.test(candidate) ||
            formatRitualFileLocator(parsed) !== candidate
          )
            throw new Error(`Noncanonical locator accepted for unit ${unit}`);
          accepted++;
        }
        expect(accepted).toBe(16); // One lower-case hexadecimal digit.
        expect(nativeCalls).toBe(0);
      } finally {
        Object.defineProperty(String.prototype, "isWellFormed", original);
        vi.resetModules();
      }
    },
  );
});

it("fails closed if URL construction is unavailable", async () => {
  const { formatRitualFileLocator, parseRitualFileLocator } = await import(
    "./ritualFileLocator"
  );
  const canonical = formatRitualFileLocator(binding);
  vi.stubGlobal(
    "URL",
    class {
      constructor() {
        throw new TypeError("Synthetic URL construction failure");
      }
    },
  );
  try {
    expect(parseRitualFileLocator(canonical)).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("requires a canonical binding in every formatter field", async () => {
  const { formatRitualFileLocator } = await import("./ritualFileLocator");
  for (const key of ["ritualId", "attachmentId", "fileId"])
    expect(() =>
      formatRitualFileLocator({ ...binding, [key]: "invalid" }),
    ).toThrow(TypeError);
});

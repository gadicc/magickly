import { expect, it, vi } from "vitest";

// No production imports before the native API is removed/trapped. External
// dependency caches still need the later native consumer acceptance gate.
it.each(["absent", "throwing"])(
  "prepares literal upgrades with native Unicode %s",
  async (mode) => {
    const original = Object.getOwnPropertyDescriptor(
      String.prototype,
      "isWellFormed",
    );
    let nativeCalls = 0;
    try {
      if (mode === "absent")
        Reflect.deleteProperty(String.prototype, "isWellFormed");
      else
        Object.defineProperty(String.prototype, "isWellFormed", {
          configurable: true,
          writable: true,
          value() {
            nativeCalls++;
            throw new Error("Native Unicode trap");
          },
        });
      vi.resetModules();
      const { prepareRitualUpgradeV2 } = await import("./ritualUpgradeV2");
      const { parseRitualPugV2 } = await import("./ritualPugV2");
      const input = {
        format: "magickli-ritual",
        version: 1,
        nodes: [
          {
            kind: "element",
            id: "Upgrade000000001",
            tag: "note",
            attrs: {},
            children: [
              { kind: "text", text: "Frater Stolistes; she, her, his. שלום 🜁" },
            ],
          },
        ],
      };
      const source = JSON.stringify(input),
        result = prepareRitualUpgradeV2(source);
      expect(result.status).toBe("prepared");
      if (result.status !== "prepared")
        throw new Error("Expected portable synthetic upgrade");
      expect(parseRitualPugV2(result.sourcePreview)).toEqual({
        ...input,
        version: 2,
      });
      expect(prepareRitualUpgradeV2(source.replace("שלום", "\ud800"))).toEqual({
        status: "invalid-json",
      });
      expect(prepareRitualUpgradeV2(source.replace("שלום", "\\ud800"))).toEqual(
        { status: "invalid-v1" },
      );
      expect(
        prepareRitualUpgradeV2(
          source.replace('"version":1', '"version":1,"version":1'),
        ),
      ).toEqual({ status: "invalid-json" });
      expect(nativeCalls).toBe(0);
      // A valid V1 input reaches its frozen native-dependent path; the new path
      // above cannot pass merely because the trap was ineffective.
      const legacy = await import("./semantic");
      expect(() => legacy.validateRitualSemantic(input)).toThrow();
      if (mode === "throwing") expect(nativeCalls).toBeGreaterThan(0);
    } finally {
      if (original)
        Object.defineProperty(String.prototype, "isWellFormed", original);
      else Reflect.deleteProperty(String.prototype, "isWellFormed");
      vi.resetModules();
    }
  },
);

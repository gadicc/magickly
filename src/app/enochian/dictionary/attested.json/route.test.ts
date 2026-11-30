import { describe, expect, it } from "vitest";
import { dynamic, GET } from "./route";

describe("/enochian/dictionary/attested.json (plan 111, M3)", () => {
  it("is built once, as a static file", () => {
    expect(dynamic).toBe("force-static");
  });

  it("serves each word's readings from its own rows, not a compound's", async () => {
    const attested = await GET().json();
    expect(attested.TELOCH).toContainEqual(
      expect.objectContaining({ form: "Te loch.", page: 134, leaf: 223 }),
    );
    // NORMOLAP's row says how NORMOLAP is said, not its part MOLAP.
    expect(attested.NORMOLAP).toHaveLength(2);
    expect(attested.MOLAP).toBeUndefined();
  });
});

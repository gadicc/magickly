import { describe, expect, it, vi } from "vitest";
import { createRitualRenderDescriptor } from "./ritualRenderDescriptor";
import { createRitualRenderDescriptorV2 } from "./ritualRenderDescriptorV2";

vi.mock("server-only", () => ({}));
const parent = {
  id: "01994a00-0000-7000-8000-000000000001",
  currentRevisionId: "01994a00-0000-7000-8000-000000000002",
  version: 7,
  currentCompiledArtifactId: "01994a00-0000-7000-8000-000000000003",
};
const selected = { contentSha256: "a".repeat(64) };
describe("explicit profile2 render identity", () => {
  it("pins an independently calculated v2 vector without changing v1 identity", () => {
    expect(createRitualRenderDescriptorV2(parent, selected)).toEqual({
      descriptorSha256:
        "251bf255cecb3fe88e172d63cb6532a680948a2ab6fcbf40c2790e2272695a7e",
      contentSha256: selected.contentSha256,
      outputFormat: "json-rich-text",
      outputFormatVersion: "2",
    });
    expect(
      createRitualRenderDescriptor(parent, selected).descriptorSha256,
    ).toBe("f18202c6c1d23132973302c49ac7d91e65db098989b90732bd42a2da46491629");
  });
  it.each([
    null,
    undefined,
    "",
    "invalid",
    parent.currentCompiledArtifactId.toUpperCase(),
  ])("refuses archive or invalid artifact %j", (currentCompiledArtifactId) =>
    expect(() =>
      createRitualRenderDescriptorV2(
        {
          ...parent,
          currentCompiledArtifactId: currentCompiledArtifactId as string,
        },
        selected,
      ),
    ).toThrow("Invalid profile-2 render descriptor input"),
  );
  it.each([NaN, Infinity, -1, -0, 1.5])(
    "refuses invalid parent version %s",
    (version) =>
      expect(() =>
        createRitualRenderDescriptorV2({ ...parent, version }, selected),
      ).toThrow(TypeError),
  );
  it("binds every selected parent field and exact hash", () => {
    const before = createRitualRenderDescriptorV2(
      parent,
      selected,
    ).descriptorSha256;
    for (const changed of [
      { ...parent, version: 8 },
      { ...parent, id: "01994a00-0000-7000-8000-000000000004" },
      { ...parent, currentRevisionId: "01994a00-0000-7000-8000-000000000004" },
      {
        ...parent,
        currentCompiledArtifactId: "01994a00-0000-7000-8000-000000000004",
      },
    ])
      expect(
        createRitualRenderDescriptorV2(changed, selected).descriptorSha256,
      ).not.toBe(before);
    expect(
      createRitualRenderDescriptorV2(parent, { contentSha256: "b".repeat(64) })
        .descriptorSha256,
    ).not.toBe(before);
    expect(() =>
      createRitualRenderDescriptorV2(parent, { contentSha256: "A".repeat(64) }),
    ).toThrow(TypeError);
  });
});

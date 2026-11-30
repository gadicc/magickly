// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { forgetEntryPopup, useSay } from "./EntryPopup";

afterEach(() => {
  cleanup();
  forgetEntryPopup();
});

describe("useSay (plan 112, decision 5)", () => {
  it("follows the default until a pick, which holds across defaults and a remount", () => {
    const { result, rerender, unmount } = renderHook(
      ({ style }) => useSay(style),
      {
        initialProps: { style: "gd-regardie" as const } as {
          style: "gd-regardie" | "dee-modern";
        },
      },
    );
    expect(result.current.style).toBe("gd-regardie");
    rerender({ style: "dee-modern" });
    expect(result.current.style).toBe("dee-modern");
    act(() => result.current.pick("dee-1580s"));
    expect(result.current.style).toBe("dee-1580s");
    rerender({ style: "gd-regardie" });
    expect(result.current.style).toBe("dee-1580s");
    unmount();
    expect(renderHook(() => useSay("dee-modern")).result.current.style).toBe(
      "dee-1580s",
    );
  });
});

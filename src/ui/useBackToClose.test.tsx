// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBackToClose } from "./useBackToClose";

let close: () => void = () => {};
function Shown({ shown, onClosed }: { shown: boolean; onClosed: () => void }) {
  close = useBackToClose("shown", shown, onClosed);
  return null;
}

/** Waits for the traversal a `history.back()` started to land. */
const landed = () =>
  new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true }),
  );

beforeEach(() => window.history.replaceState({ page: 1 }, "", "/here"));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useBackToClose (plan 112, decision 3)", () => {
  it("adds an entry while shown, beside the page's state, with no change of URL", () => {
    const length = window.history.length;
    render(<Shown shown onClosed={() => {}} />);
    expect(window.history.length).toBe(length + 1);
    expect(window.history.state).toEqual({ page: 1, shown: true });
    expect(window.location.pathname).toBe("/here");
  });

  it("closes on Back", async () => {
    const onClosed = vi.fn();
    render(<Shown shown onClosed={onClosed} />);
    await act(async () => {
      const back = landed();
      window.history.back();
      await back;
    });
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(window.history.state).toEqual({ page: 1 });
  });

  it("goes back once, however often it is closed before Back lands", async () => {
    const onClosed = vi.fn();
    const back = vi.spyOn(window.history, "back");
    render(<Shown shown onClosed={onClosed} />);
    await act(async () => {
      const done = landed();
      close();
      close();
      await done;
    });
    expect(back).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("goes back once by itself when closed some other way, calling nothing", async () => {
    const onClosed = vi.fn();
    const back = vi.spyOn(window.history, "back");
    const { rerender } = render(<Shown shown onClosed={onClosed} />);
    const done = landed();
    act(() => rerender(<Shown shown={false} onClosed={onClosed} />));
    await act(() => done);
    expect(back).toHaveBeenCalledTimes(1);
    expect(onClosed).not.toHaveBeenCalled();
    expect(window.history.state).toEqual({ page: 1 });
    // A traversal of the page's own, with nothing shown, closes nothing.
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(onClosed).not.toHaveBeenCalled();
  });

  it("closes in place when it has no entry, and neutralises one a reload left", () => {
    const onClosed = vi.fn();
    const back = vi.spyOn(window.history, "back");
    window.history.replaceState({ page: 1, shown: true }, "", "/here");
    render(<Shown shown={false} onClosed={onClosed} />);
    expect(window.history.state).toEqual({ page: 1, shown: false });
    close();
    expect(back).not.toHaveBeenCalled();
    expect(onClosed).toHaveBeenCalledTimes(1);
  });
});

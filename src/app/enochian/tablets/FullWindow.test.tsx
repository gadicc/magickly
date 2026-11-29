// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The dialog's chunk, which fails once a test asks it to.
const chunk = vi.hoisted(() => ({ fail: false, loads: 0 }));
vi.mock("@mui/material/Dialog", async (original) => {
  chunk.loads += 1;
  if (chunk.fail) throw new Error("Loading chunk failed");
  return original();
});

import FullWindow from "./FullWindow";

afterEach(cleanup);

describe("the 3D view's full window (plan 104)", () => {
  it("fetches its dialog only when first opened, and closes if it cannot", async () => {
    chunk.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onClose = vi.fn();
    const { rerender } = render(
      <FullWindow open={false} label="Fire" onClose={onClose}>
        <p>inside</p>
      </FullWindow>,
    );
    await Promise.resolve();
    expect(chunk.loads).toBe(0);
    rerender(
      <FullWindow open label="Fire" onClose={onClose}>
        <p>inside</p>
      </FullWindow>,
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(chunk.loads).toBe(1);
  });
});

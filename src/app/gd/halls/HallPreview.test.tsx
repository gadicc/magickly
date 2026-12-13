// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { hallPreset } from "magick-components/gd/hall/presets";
import { afterEach, expect, it, vi } from "vitest";
import HallPreview from "./HallPreview";
import { scenePlan } from "./scenePlan";

const loaded = vi.hoisted(() => vi.fn());
vi.mock("./_three/Hall3D", () => {
  loaded();
  return {
    default: ({ unavailable }: { unavailable: () => void }) => (
      <button type="button" onClick={unavailable}>
        Fail WebGL
      </button>
    ),
  };
});
const plan = scenePlan(hallPreset("neophyte")!.hall);
afterEach(cleanup);
it("keeps the drawing, loads on demand and allows a retry", async () => {
  const view = render(<HallPreview plan={null}>drawing</HallPreview>);
  expect(screen.queryByRole("button")).toBeNull();
  view.rerender(<HallPreview plan={plan}>drawing</HallPreview>);
  expect(loaded).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Explore in 3D"));
  expect(screen.getByText("drawing")).toBeTruthy();
  fireEvent.click(await screen.findByText("Fail WebGL"));
  expect(screen.getByRole("status").textContent).toContain("WebGL");
  fireEvent.click(screen.getByText("Explore in 3D"));
  expect(screen.queryByText("drawing")).toBeNull();
  fireEvent.click(screen.getByText("Floor plan"));
  expect(screen.getByText("drawing")).toBeTruthy();
  view.rerender(<HallPreview plan={plan} />);
  fireEvent.click(screen.getByText("Explore in 3D"));
  fireEvent.click(screen.getByText("Close 3D view"));
});

it("falls back to the drawing if the chunk fails to download", async () => {
  vi.doMock("./_three/Hall3D", () => {
    throw new Error("offline");
  });
  try {
    render(<HallPreview plan={plan}>drawing</HallPreview>);
    fireEvent.click(screen.getByText("Explore in 3D"));
    expect(await screen.findByText(/could not load/)).toBeTruthy();
    expect(screen.getByText("drawing")).toBeTruthy();
  } finally {
    vi.doUnmock("./_three/Hall3D");
  }
});

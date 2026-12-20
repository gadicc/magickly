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
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  Reflect.deleteProperty(navigator, "xr");
  vi.unstubAllGlobals();
});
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

it("keeps unrelated URL state and restores the floor plan with browser Back", async () => {
  history.replaceState(null, "", "/gd/halls/neophyte?a=2#study");
  render(
    <HallPreview slug="neophyte" plan={plan}>
      drawing
    </HallPreview>,
  );
  expect(
    screen.getByRole("link", { name: /Enter VR/ }).getAttribute("href"),
  ).toBe("/vr/temples");
  fireEvent.click(screen.getByText("Explore in 3D"));
  await screen.findByText("Fail WebGL");
  expect(location.search).toBe("?a=2&3d=1");
  expect(location.hash).toBe("#study");
  history.back();
  await screen.findByText("drawing");
  expect(location.search).toBe("?a=2");
  history.forward();
  await screen.findByText("Fail WebGL");
  fireEvent.click(screen.getByText("Floor plan"));
  await screen.findByText("drawing");
  expect(location.search).toBe("?a=2");
});

it("closes a shared 3D link in place, preserving its other settings", async () => {
  history.replaceState({ keep: 1 }, "", "/gd/halls/neophyte?3d=1&a=2#study");
  const length = history.length;
  render(
    <HallPreview slug="neophyte" plan={plan}>
      drawing
    </HallPreview>,
  );
  await screen.findByText("Fail WebGL");
  fireEvent.click(screen.getByText("Floor plan"));
  expect(await screen.findByText("drawing")).toBeTruthy();
  expect(history.length).toBe(length);
  expect(history.state).toEqual({ keep: 1 });
  expect(location.search + location.hash).toBe("?a=2#study");
});

it("opens a direct link without requesting a session and leaves the editor URL alone", async () => {
  history.replaceState(null, "", "/gd/halls/neophyte?3d=1");
  const requestSession = vi.fn();
  Object.defineProperty(navigator, "xr", {
    configurable: true,
    value: { isSessionSupported: async () => true, requestSession },
  });
  const view = render(
    <HallPreview slug="neophyte" plan={plan}>
      drawing
    </HallPreview>,
  );
  await screen.findByText("Fail WebGL");
  expect(requestSession).not.toHaveBeenCalled();
  view.unmount();
  render(<HallPreview plan={plan} />);
  fireEvent.click(screen.getByText("Explore in 3D"));
  fireEvent.click(screen.getByText("Close 3D view"));
  expect(location.search).toBe("?3d=1");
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

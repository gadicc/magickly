// @vitest-environment jsdom
import Dialog from "@mui/material/Dialog";
import { act, cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  RitualEditorProtectedViewV2,
  RitualEditorProtectionV2,
  useRitualEditorProtectedContainerV2,
} from "./RitualEditorProtectedViewV2";

let consoleErrors: ReturnType<typeof vi.spyOn>;
const browserErrors = vi.fn();
beforeEach(() => {
  consoleErrors = vi.spyOn(console, "error").mockImplementation(() => {});
  browserErrors.mockClear();
  window.addEventListener("error", browserErrors);
});
afterEach(() => {
  cleanup();
  window.removeEventListener("error", browserErrors);
  expect(consoleErrors).not.toHaveBeenCalled();
  expect(browserErrors).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

it("allocates no DOM during construction or external-store inspection", () => {
  const create = vi.spyOn(document, "createElement");
  const protection = new RitualEditorProtectionV2();
  expect(protection.getSnapshot()).toBeNull();
  expect(protection.getServerSnapshot()).toBeNull();
  expect(protection.connected).toBe(false);
  const unsubscribe = protection.subscribe(() => {});
  unsubscribe();
  expect(create).not.toHaveBeenCalled();
});

it("retains one connected enclosure through StrictMode and Activity and never reattaches a retired load", async () => {
  const protection = new RitualEditorProtectionV2();
  let constructions = 0;
  const disposed = vi.fn();
  function Child() {
    React.useEffect(() => {
      ++constructions;
      return disposed;
    }, []);
    return <div>Protected synthetic prose</div>;
  }
  const panel = (hidden: boolean) => (
    <React.StrictMode>
      <React.Activity mode={hidden ? "hidden" : "visible"}>
        <RitualEditorProtectedViewV2 protection={protection}>
          <Child />
        </RitualEditorProtectedViewV2>
      </React.Activity>
    </React.StrictMode>
  );
  const ui = render(panel(false));
  const enclosure = protection.getSnapshot();
  expect(enclosure?.isConnected).toBe(true);
  expect(screen.getByText("Protected synthetic prose")).toBeTruthy();
  ui.rerender(panel(true));
  expect(protection.getSnapshot()).toBe(enclosure);
  expect(protection.connected).toBe(true);
  expect(document.body.textContent).toContain("Protected synthetic prose");
  const before = constructions;
  act(() => {
    protection.retire();
    // The assertion runs before React can settle a hidden update.
    expect(document.body.textContent).not.toContain(
      "Protected synthetic prose",
    );
    expect(enclosure?.isConnected).toBe(false);
    expect(protection.connected).toBe(false);
  });
  ui.rerender(panel(false));
  expect(constructions).toBe(before);
  expect(protection.getSnapshot()).toBeNull();
  expect(document.body.textContent).not.toContain("Protected synthetic prose");
  ui.unmount();
  expect(disposed).toHaveBeenCalled();
  protection.retire();
});

it("unmounts portal children normally after immediate visible redaction", () => {
  const protection = new RitualEditorProtectionV2(),
    disposed = vi.fn();
  function Child() {
    React.useLayoutEffect(() => disposed, []);
    return (
      <input aria-label="Protected title" defaultValue="Synthetic secret" />
    );
  }
  const ui = render(
    <RitualEditorProtectedViewV2 protection={protection}>
      <Child />
    </RitualEditorProtectedViewV2>,
  );
  expect(screen.getByLabelText("Protected title")).toBeTruthy();
  act(() => {
    protection.retire();
    expect(
      document.querySelector('input[aria-label="Protected title"]'),
    ).toBeNull();
  });
  expect(disposed).toHaveBeenCalledTimes(1);
  expect(() => ui.unmount()).not.toThrow();
});

it("retires after actual removal and refuses mount replacement or detached mounting", async () => {
  const protection = new RitualEditorProtectionV2();
  const ui = render(
    <RitualEditorProtectedViewV2 protection={protection}>
      Synthetic body
    </RitualEditorProtectedViewV2>,
  );
  const other = document.createElement("div");
  expect(() => protection.attach(other)).toThrow(/connected/);
  document.body.append(other);
  expect(() => protection.attach(other)).toThrow(/replaced/);
  other.remove();
  ui.unmount();
  await act(async () => {});
  expect(protection.getSnapshot()).toBeNull();
  expect(protection.connected).toBe(false);
});

it("removes content even when a notification subscriber throws", () => {
  const protection = new RitualEditorProtectionV2();
  render(
    <RitualEditorProtectedViewV2 protection={protection}>
      Synthetic body
    </RitualEditorProtectedViewV2>,
  );
  protection.subscribe(() => {
    throw Error("Synthetic presentation failure");
  });
  act(() => {
    expect(() => protection.retire()).not.toThrow();
    expect(document.body.textContent).not.toContain("Synthetic body");
  });
});

it("removes an actual modal portal when its container belongs to the enclosure", () => {
  const protection = new RitualEditorProtectionV2();
  function ProtectedModal() {
    const container = useRitualEditorProtectedContainerV2();
    return (
      <Dialog open container={container}>
        <div>Synthetic protected modal prose</div>
      </Dialog>
    );
  }
  const ui = render(
    <RitualEditorProtectedViewV2 protection={protection}>
      <ProtectedModal />
    </RitualEditorProtectedViewV2>,
  );
  const modal = screen.getByText("Synthetic protected modal prose");
  expect(protection.getSnapshot()?.contains(modal)).toBe(true);
  act(() => {
    protection.retire();
    expect(document.body.textContent).not.toContain(
      "Synthetic protected modal prose",
    );
  });
  expect(() => ui.unmount()).not.toThrow();
});

it("renders no protected children when retired before the first commit", () => {
  const protection = new RitualEditorProtectionV2(),
    child = vi.fn(() => <div>Synthetic private body</div>);
  protection.retire();
  const Child = child;
  render(
    <RitualEditorProtectedViewV2 protection={protection}>
      <Child />
    </RitualEditorProtectedViewV2>,
  );
  expect(child).not.toHaveBeenCalled();
  expect(protection.getSnapshot()).toBeNull();
  expect(protection.connected).toBe(false);
  expect(document.body.textContent).not.toContain("Synthetic private body");
});

it("rejects protection replacement and retires the errored instance", async () => {
  const first = new RitualEditorProtectionV2(),
    second = new RitualEditorProtectionV2();
  const caught = vi.fn();
  class Boundary extends React.Component<
    { children: React.ReactNode },
    { failed: boolean }
  > {
    state = { failed: false };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    render() {
      return this.state.failed ? null : this.props.children;
    }
  }
  const ui = render(
    <Boundary>
      <RitualEditorProtectedViewV2 protection={first}>
        Synthetic private body
      </RitualEditorProtectedViewV2>
    </Boundary>,
    { onCaughtError: caught },
  );
  ui.rerender(
    <Boundary>
      <RitualEditorProtectedViewV2 protection={second}>
        Other body
      </RitualEditorProtectedViewV2>
    </Boundary>,
  );
  await act(async () => {});
  expect(caught).toHaveBeenCalledTimes(1);
  expect(caught.mock.calls[0][0].message).toBe(
    "A new protection requires a fresh keyed component",
  );
  expect(first.connected).toBe(false);
  expect(second.getSnapshot()).toBeNull();
  expect(document.body.textContent).not.toContain("Synthetic private body");
});

it("keeps a transition reveal retired without commit-time errors", async () => {
  const protection = new RitualEditorProtectionV2();
  const error = vi.spyOn(console, "error").mockImplementation(() => {}),
    browserError = vi.fn();
  window.addEventListener("error", browserError);
  let setHidden!: React.Dispatch<React.SetStateAction<boolean>>;
  function Panel() {
    const [hidden, update] = React.useState(false);
    setHidden = update;
    return (
      <React.Activity mode={hidden ? "hidden" : "visible"}>
        <RitualEditorProtectedViewV2 protection={protection}>
          Synthetic transition body
        </RitualEditorProtectedViewV2>
      </React.Activity>
    );
  }
  const ui = render(<Panel />);
  act(() => setHidden(true));
  await act(async () => {
    React.startTransition(() => setHidden(false));
    protection.retire();
  });
  ui.unmount();
  window.removeEventListener("error", browserError);
  expect(error).not.toHaveBeenCalled();
  expect(browserError).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain("Synthetic transition body");
});

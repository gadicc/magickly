// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  RitualEditorProtectedViewV2,
  RitualEditorProtectionV2,
} from "./RitualEditorProtectedViewV2";
import {
  RitualStoredRecoveryPanelV2,
  type RitualStoredRecoveryPanelV2Props,
} from "./RitualStoredRecoveryPanelV2";

afterEach(cleanup);
const empty = {
  v1Draft: undefined,
  v1Publication: undefined,
  v2Draft: undefined,
  v2Publication: undefined,
};
function fixture() {
  const protection = new RitualEditorProtectionV2();
  const read = vi
    .fn<RitualStoredRecoveryPanelV2Props["read"]>()
    .mockResolvedValue({ ...empty, v1Draft: "Synthetic old source\r\nשלום" });
  const download = vi.fn<RitualStoredRecoveryPanelV2Props["download"]>(
    () => true,
  );
  const close = vi.fn();
  const node = (open = true, hidden = false, generation = "stored-a") => (
    <React.Activity mode={hidden ? "hidden" : "visible"}>
      <RitualEditorProtectedViewV2 protection={protection}>
        <RitualStoredRecoveryPanelV2
          open={open}
          generation={generation}
          read={read}
          download={download}
          onClose={close}
        />
      </RitualEditorProtectedViewV2>
    </React.Activity>
  );
  return { read, download, close, node };
}
it("does no read while closed and keeps raw prose out of the dialog", async () => {
  const f = fixture(),
    ui = render(f.node(false));
  expect(f.read).not.toHaveBeenCalled();
  ui.rerender(f.node());
  await screen.findByRole("button", {
    name: "Download this complete local value",
  });
  expect(document.body.textContent).not.toContain("Synthetic old source");
  expect(f.read).toHaveBeenCalledTimes(1);
});
it.each(["Changed exact\r\nשלום 🌍", "a\ud800b"])(
  "rereads the selected slot and exports its latest exact string as JSON (%j)",
  async (value) => {
    const f = fixture();
    render(f.node());
    const button = await screen.findByRole("button", {
      name: "Download this complete local value",
    });
    f.read.mockResolvedValue({ ...empty, v1Draft: value });
    fireEvent.click(button);
    await waitFor(() => expect(f.download).toHaveBeenCalledTimes(1));
    expect(f.read).toHaveBeenCalledTimes(2);
    expect(JSON.parse(f.download.mock.calls[0][0])).toBe(value);
    expect(f.download.mock.calls[0][1]).toBe("v1Draft");
    expect(f.download.mock.calls[0][2]()).toBe(true);
  },
);
it.each(["absent", "non-json"])(
  "does not export a previously shown slot that became %s",
  async (kind) => {
    const f = fixture();
    render(f.node());
    const button = await screen.findByRole("button", {
      name: "Download this complete local value",
    });
    f.read.mockResolvedValue({
      ...empty,
      v1Draft: kind === "absent" ? undefined : new Map([["kept", "synthetic"]]),
    });
    fireEvent.click(button);
    await screen.findByText(/The selected stored copy is now absent/);
    expect(f.download).not.toHaveBeenCalled();
    if (kind === "non-json")
      await screen.findByText(
        /This value cannot be exported completely as JSON/,
      );
    else await screen.findByText(/No stored recovery copies were found/);
  },
);
it.each(["close", "hide", "generation"])(
  "withholds an ignored late reread after %s",
  async (kind) => {
    const f = fixture(),
      ui = render(f.node());
    const button = await screen.findByRole("button", {
      name: "Download this complete local value",
    });
    let resolve!: (value: typeof empty) => void;
    f.read.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    fireEvent.click(button);
    await waitFor(() => expect(f.read).toHaveBeenCalledTimes(2));
    const [signal, current] = f.read.mock.calls[1];
    if (kind === "close")
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
    else
      ui.rerender(
        f.node(
          true,
          kind === "hide",
          kind === "generation" ? "stored-b" : "stored-a",
        ),
      );
    expect(signal.aborted).toBe(true);
    expect(current()).toBe(false);
    await act(async () => resolve(empty));
    expect(f.download).not.toHaveBeenCalled();
  },
);

it("fails closed without a protected enclosure", async () => {
  const f = fixture();
  render(
    <RitualStoredRecoveryPanelV2
      open
      generation="missing"
      read={f.read}
      download={f.download}
      onClose={f.close}
    />,
  );
  await act(async () => {});
  expect(f.read).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("labels an initially unexportable stored value separately from absence", async () => {
  const f = fixture();
  f.read.mockResolvedValue({ ...empty, v1Draft: { retained: new Date(0) } });
  render(f.node());
  await screen.findByText("Old editor draft");
  await screen.findByText(/This value cannot be exported completely as JSON/);
  expect(screen.queryByText(/No stored recovery copies were found/)).toBeNull();
  expect(f.download).not.toHaveBeenCalled();
});

it("ignores a double click during a reread and refreshes after Activity reveal", async () => {
  const f = fixture(),
    ui = render(f.node());
  const button = await screen.findByRole("button", {
    name: "Download this complete local value",
  });
  let resolve!: (value: typeof empty) => void;
  f.read.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  fireEvent.click(button);
  fireEvent.click(button);
  expect(f.read).toHaveBeenCalledTimes(2);
  ui.rerender(f.node(true, true));
  await act(async () => resolve(empty));
  expect(f.download).not.toHaveBeenCalled();
  ui.rerender(f.node());
  await screen.findByRole("button", {
    name: "Download this complete local value",
  });
  expect(f.read).toHaveBeenCalledTimes(3);
});

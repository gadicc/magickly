// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import HallPreview from "@/app/gd/halls/HallPreview";
import { GD_HALLS, gdHallPagePath } from "@/render/contracts/gdHall";
import { citeUrl } from "@/sources/works";
import GatewayPage, { PortalPage } from "./GatewayPage";
import { gatewayPlans } from "./plans";

const { dispose, launch, loaded } = vi.hoisted(() => {
  const dispose = vi.fn();
  return {
    dispose,
    launch: vi.fn<typeof import("./_three/gateway").launch>(() => dispose),
    loaded: vi.fn(),
  };
});
vi.mock("./_three/gateway", () => {
  loaded();
  return { launch };
});

function headset(requestSession: () => Promise<unknown>) {
  Object.defineProperty(navigator, "xr", {
    configurable: true,
    value: { requestSession, isSessionSupported: async () => true },
  });
}

function session(environmentBlendMode = "opaque") {
  return Object.assign(new EventTarget(), {
    environmentBlendMode,
    end: vi.fn(async () => {}),
  });
}

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "xr");
  vi.clearAllMocks();
});

it("keeps every hall in order and starts the screen view only on demand", async () => {
  render(<GatewayPage />);
  expect(screen.queryByText("Open in VR")).toBeNull();
  const links = screen
    .getAllByRole("link", { hidden: true })
    .map((link) => link.getAttribute("href"));
  expect(links).toContain("/temples");
  expect(links.slice(2, 2 + GD_HALLS.length)).toEqual(
    GD_HALLS.map(({ slug }) => gdHallPagePath(slug)),
  );
  expect(screen.getByText("Earlier virtual temples")).toBeTruthy();
  expect(loaded).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Explore on screen"));
  await waitFor(() =>
    expect(launch).toHaveBeenCalledWith(
      screen.getByRole("group", { name: "Temple halls in 3D" }),
      null,
      expect.any(Function),
      expect.objectContaining({ plans: expect.any(Array), locale: "en" }),
    ),
  );
  fireEvent.click(screen.getByText("Close 3D view"));
  expect(dispose).toHaveBeenCalledOnce();
});

it("requests floor tracking on the click and gives the session to the viewer", async () => {
  const xr = session();
  const request = vi.fn(async () => xr);
  headset(request);
  const { unmount } = render(<GatewayPage />);
  const vr = await screen.findByText("Open in VR");
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(vr);
  expect(request).toHaveBeenCalledWith("immersive-vr", {
    requiredFeatures: ["local-floor"],
  });
  await waitFor(() =>
    expect(launch).toHaveBeenCalledWith(
      screen.getByRole("group", { name: "Temple halls in 3D" }),
      xr,
      expect.any(Function),
      expect.any(Object),
    ),
  );
  unmount();
  expect(dispose).toHaveBeenCalledOnce();
});

it("ends a permission grant that arrives after cancellation without closing a newer view", async () => {
  const pending = Promise.withResolvers<unknown>();
  headset(() => pending.promise);
  render(<GatewayPage />);
  fireEvent.click(await screen.findByText("Open in VR"));
  await vi.dynamicImportSettled();
  fireEvent.click(screen.getByText("Close 3D view"));
  fireEvent.click(screen.getByText("Explore on screen"));
  const xr = session();
  await act(async () => pending.resolve(xr));
  expect(xr.end).toHaveBeenCalledOnce();
  await waitFor(() => expect(launch).toHaveBeenCalledOnce());
  expect(dispose).not.toHaveBeenCalled();
});

it("declines opaque passthrough and keeps the other choices available", async () => {
  const xr = session();
  headset(async () => xr);
  render(<GatewayPage />);
  fireEvent.click(await screen.findByText("Open with passthrough"));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "surroundings",
  );
  expect(xr.end).toHaveBeenCalledOnce();
  expect(launch).not.toHaveBeenCalled();
  expect(screen.queryByText("Open with passthrough")).toBeNull();
  expect(screen.getByRole("button", { name: "Open in VR" })).toBeTruthy();
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Explore on screen" }),
    ),
  );
});

it("offers a retry after a denied session", async () => {
  headset(async () => {
    throw new Error("denied");
  });
  render(<GatewayPage />);
  fireEvent.click(await screen.findByText("Open in VR"));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "permissions",
  );
  expect(screen.getByRole("button", { name: "Open in VR" })).toBeTruthy();
  expect(launch).not.toHaveBeenCalled();
});

it("requests a public hall on the click and passes its slug straight to the shared rig", async () => {
  const xr = session();
  const request = vi.fn(async () => xr);
  headset(request);
  const plans = gatewayPlans();
  const get = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json(plans));
  try {
    render(
      <HallPreview slug="zelator-1" plan={plans[1]}>
        drawing
      </HallPreview>,
    );
    const button = await screen.findByRole("button", { name: "Enter VR" });
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(request).toHaveBeenCalledWith("immersive-vr", {
      requiredFeatures: ["local-floor"],
    });
    await waitFor(() =>
      expect(launch).toHaveBeenCalledWith(
        expect.anything(),
        xr,
        expect.any(Function),
        expect.objectContaining({
          slug: "zelator-1",
          plans: [],
          start: { plan: plans[1] },
        }),
      ),
    );
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Exit VR"));
    expect(dispose).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Enter VR" })).toBeTruthy();
    expect(screen.getByText("drawing")).toBeTruthy();
  } finally {
    get.mockRestore();
  }
});

it("keeps control debug on the page and out of the GitHub link", async () => {
  headset(async () => session());
  render(<GatewayPage />);
  fireEvent.click(await screen.findByText("Open in VR"));
  await waitFor(() => expect(launch).toHaveBeenCalledOnce());
  const [, , finish, options] = launch.mock.calls[0];
  act(() => {
    options.report?.("left · 7");
    finish(false);
  });
  expect(screen.getByText("left · 7")).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "report an issue" }).getAttribute("href"),
  ).toBe("https://github.com/gadicc/magickly/issues/new");
  fireEvent.click(screen.getByText("Explore on screen"));
  expect(screen.queryByText("left · 7")).toBeNull();
  await waitFor(() => expect(launch).toHaveBeenCalledTimes(2));
});

it("releases the headset when the viewer download fails", async () => {
  vi.doMock("./_three/gateway", () => {
    throw new Error("offline");
  });
  try {
    const xr = session();
    headset(async () => xr);
    render(<GatewayPage />);
    fireEvent.click(await screen.findByText("Open in VR"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(xr.end).toHaveBeenCalledOnce();
    expect(launch).not.toHaveBeenCalled();
  } finally {
    vi.doMock("./_three/gateway", () => ({ launch }));
  }
});

it("leaves the guides on their respective destinations", () => {
  render(<PortalPage />);
  for (const href of ["/vr/enochian", "/vr/temples"])
    expect(document.querySelector('a[href="' + href + '"]')).toBeTruthy();
  expect(screen.queryByText("Earlier virtual temples")).toBeNull();
  expect(screen.queryByText("Scrying in the pyramids")).toBeNull();
  expect(loaded).not.toHaveBeenCalled();
});
it("distinguishes the Earth interpretation from the three reported visions on the tablet page", () => {
  render(<GatewayPage tablets />);
  expect(
    document.querySelector(
      `a[href="${citeUrl("regardie1940", { leaf: 304 })}"]`,
    ),
  ).toBeTruthy();
  expect(screen.getByText(/Air tablet, row 4, column 12/)).toBeTruthy();
  expect(screen.getByText(/Earth tablet, row 13, column 1/)).toBeTruthy();
  expect(
    screen.getByText(/crystal cavern is our own interpretation/),
  ).toBeTruthy();
});
it.each(["earth", "air", "fire", "water", "union"])(
  "enters %s on the same click that requests a headset",
  async (id) => {
    const xr = session();
    headset(async () => xr);
    render(<GatewayPage tablets />);
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "tablet-" + id },
    });
    fireEvent.click(await screen.findByText("Open in VR"));
    await waitFor(() => expect(launch).toHaveBeenCalledOnce());
    expect(launch.mock.calls[0][3].start.tablet).toBe("tablet-" + id);
  },
);

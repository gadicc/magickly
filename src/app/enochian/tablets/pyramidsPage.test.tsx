// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// The router's query as the URL has it, read again on each render.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

// The view as the page loads it, without three.js: it records what it was
// given, so a test can draw its first frame or fail it.
const view = vi.hoisted(() => ({
  props: null as null | Record<string, unknown>,
  renders: 0,
}));
vi.mock("./Tablet3DLoader", () => ({
  default: (props: Record<string, unknown>) => {
    view.props = props;
    view.renders += 1;
    return <div data-testid="view3d" />;
  },
}));

import LocaleProvider from "@/i18n/LocaleProvider";
import { messages as english } from "@/locales/en/messages.js";
import { PUBLIC_PAGES } from "@/seo/pages";
import { pyramidsJsonLd, tabletAltEnglish } from "@/seo/tablets";
import PyramidsText, { PyramidsLede } from "./PyramidsText";
import PyramidsView, { type PyramidsViewProps } from "./PyramidsView";
import {
  pyramidsPosters,
  pyramidsSides,
  pyramidsViews,
} from "./pyramidsPageData";
import { stillOf } from "./stills/stills";
import { tabletQuery } from "./urlState";

const withLocale = (node: React.ReactNode) => (
  <LocaleProvider locale="en" messages={english}>
    {node}
  </LocaleProvider>
);

/** The five tablets and their sides, as the server sends them. */
const VIEWS = pyramidsViews();
const SIDES = pyramidsSides(VIEWS);

/** Synthetic stills, so the view's tests hold before any is captured. */
const POSTERS = {
  fire: {
    light: { path: "/fire-light.webp", width: 1268, height: 759 },
    dark: { path: "/fire-dark.webp", width: 1268, height: 759 },
  },
  union: { light: { path: "/union-light.webp", width: 1268, height: 616 } },
};

function open(search = "", posters: PyramidsViewProps["posters"] = POSTERS) {
  window.history.replaceState(null, "", `/enochian/tablets/pyramids${search}`);
  return render(
    withLocale(<PyramidsView views={VIEWS} sides={SIDES} posters={posters} />),
  );
}

/** The idle callback the page asked for, run. */
function idle() {
  const ask = vi.fn<(callback: () => void) => number>(() => 1);
  vi.stubGlobal("requestIdleCallback", ask);
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  return () => act(() => ask.mock.calls.at(-1)?.[0]());
}

afterEach(() => {
  cleanup();
  view.props = null;
  view.renders = 0;
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "connection");
});

describe("the pyramids page's server HTML (plan 104)", () => {
  const html = renderToString(
    withLocale(
      <>
        <PyramidsLede />
        <PyramidsView views={VIEWS} sides={SIDES} posters={pyramidsPosters()} />
        <PyramidsText />
      </>,
    ),
  )
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'");

  it("has Fire's still as its picture, and no canvas", () => {
    expect(html).not.toContain("<canvas");
    const still = stillOf("fire");
    if (!still) return expect(html).not.toContain("<img");
    expect(html).toMatch(
      new RegExp(`<img[^>]*src="${still.path}"[^>]*fetchPriority="high"`, "i"),
    );
    expect(html).toContain(`alt="${tabletAltEnglish("fire", "3d")}"`);
    expect(html).toContain(`width="${still.width}"`);
    const dark = stillOf("fire", "dark");
    if (dark)
      expect(html).toContain(
        `media="(prefers-color-scheme: dark)" srcSet="${dark.path}"`,
      );
  });

  it("has its text, its citations and the way to a square without a pointer", () => {
    for (const id of [
      "pyramids-square",
      "pyramids-sides",
      "pyramids-gods",
      "pyramids-ours",
      "pyramids-closer",
      "pyramids-sources",
    ])
      expect(html).toContain(`id="${id}"`);
    // Vol. 4's pages by their leaves: p.291, the colours' p.295, the gods'
    // table p.315; vol. 1's badge; the Equinox's plates.
    for (const leaf of [283, 287, 307])
      expect(html).toContain(
        `https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol4-1940/page/n${leaf}`,
      );
    expect(html).toContain("IsraelRegardie-thegoldenDawn-vol1-1937/page/n148");
    expect(html).toContain("crowley-equinox_202110");
    expect(html).toContain(
      `href="/enochian/tablets${tabletQuery({ tablet: "fire", version: "gd", tab: "squares" })}"`,
    );
  });

  it("names one picture in its structured data, Fire's light still", () => {
    const graph = pyramidsJsonLd()["@graph"];
    const still = stillOf("fire");
    expect(graph).toHaveLength(still ? 1 : 0);
    if (still)
      expect(graph[0]).toMatchObject({
        "@type": "ImageObject",
        contentUrl: `https://magick.ly${still.path}`,
        url: "https://magick.ly/enochian/tablets/pyramids",
        encodingFormat: "image/webp",
        license: "https://creativecommons.org/licenses/by/4.0/",
      });
  });

  it("is titled for search", () => {
    expect(PUBLIC_PAGES["/enochian/tablets/pyramids"].title).toBe(
      "Enochian Pyramids: Golden Dawn Tablets in 3D",
    );
  });
});

describe("the pyramids page's view (plan 104)", () => {
  it("opens on Fire, and writes the tablet chosen, Fire as none", () => {
    idle();
    open();
    const fire = screen.getByRole("button", { name: "Fire" });
    expect(fire.getAttribute("aria-pressed")).toBe("true");
    // Next's own history state stays out of it, so that its router takes
    // the new URL rather than restoring the old one on a refresh.
    window.history.replaceState(
      { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: {} },
      "",
    );
    fireEvent.click(screen.getByRole("button", { name: "Union" }));
    expect(window.location.search).toBe("?tablet=union");
    expect(window.history.state).toBeNull();
    expect(screen.getByRole("img").getAttribute("src")).toBe(
      "/union-light.webp",
    );
    fireEvent.click(screen.getByRole("button", { name: "Fire" }));
    expect(window.location.search).toBe("");
  });

  it("takes a tablet from a link, and Fire for one it does not know", () => {
    idle();
    open("?tablet=water");
    expect(
      screen
        .getByRole("button", { name: "Water" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    cleanup();
    open("?tablet=spirit");
    expect(
      screen.getByRole("button", { name: "Fire" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("follows the route's query while it stays mounted, as a link to the bare path", () => {
    idle();
    const { rerender } = open("?tablet=water");
    expect(
      screen
        .getByRole("button", { name: "Water" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    window.history.pushState(null, "", "/enochian/tablets/pyramids");
    rerender(
      withLocale(
        <PyramidsView views={VIEWS} sides={SIDES} posters={POSTERS} />,
      ),
    );
    expect(
      screen.getByRole("button", { name: "Fire" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("keeps the room for the view's buttons and hint before it comes", () => {
    idle();
    open("", {});
    // No poster: the stand-in says it is loading, its row disabled.
    expect(screen.getByText("Loading the 3D view…")).toBeTruthy();
    for (const name of ["Reset", "Full screen", "Zoom in", "Turn clockwise"])
      expect(
        (screen.getByRole("button", { name }) as HTMLButtonElement).disabled,
      ).toBe(true);
    expect(
      screen.getByText(
        /^Drag to turn the tablet, Shift-drag or right-drag to move, Ctrl and the wheel zoom/,
      ),
    ).toBeTruthy();
  });

  it("loads the view after the page's load, on idle, and drops the still at its first frame", async () => {
    const run = idle();
    const state = vi.spyOn(Document.prototype, "readyState", "get");
    state.mockReturnValue("loading");
    open();
    expect(view.props).toBeNull();
    expect(window.requestIdleCallback).not.toHaveBeenCalled();
    state.mockReturnValue("complete");
    act(() => {
      window.dispatchEvent(new Event("load"));
    });
    expect(window.requestIdleCallback).toHaveBeenCalledWith(
      expect.any(Function),
      { timeout: 2000 },
    );
    expect(view.props).toBeNull();
    run();
    expect(screen.getByTestId("view3d")).toBeTruthy();
    expect(view.props).toMatchObject({
      mirrorReversed: false,
      enochian: false,
      label: "The Fire tablet as pyramids, in 3D",
      highlights: { squares: [], anySquare: true },
    });
    // The still stays over the box until the view has drawn.
    expect(screen.getByRole("img")).toBeTruthy();
    act(() => (view.props?.onDrawn as () => void)());
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("draws each tablet picked from its own sides, sent with the page (plan 108)", () => {
    const run = idle();
    open();
    run();
    expect(view.props?.view).toBe(VIEWS.fire);
    expect(view.props?.sides).toBe(SIDES.fire);
    for (const [name, id] of [
      ["Union", "union"],
      ["Water", "water"],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(view.props?.view).toBe(VIEWS[id]);
      expect(view.props?.sides).toBe(SIDES[id]);
      expect(view.props?.sides).toMatchObject({ tablet: id, version: "gd" });
    }
  });

  it("keeps the still, with a link to the flat drawing, where 3D cannot be shown", () => {
    const run = idle();
    open();
    run();
    act(() => (view.props?.unavailable as (why: string) => void)("webgl"));
    expect(screen.queryByTestId("view3d")).toBeNull();
    expect(screen.getByRole("img")).toBeTruthy();
    const status = screen.getByRole("status");
    expect(status.textContent).toContain(
      "This browser cannot show the 3D view",
    );
    expect(status.querySelector("a")?.getAttribute("href")).toBe(
      "/enochian/tablets/fire#pyramids",
    );
  });

  it("waits for a button under Save-Data", () => {
    const run = idle();
    Object.defineProperty(navigator, "connection", {
      value: { saveData: true },
      configurable: true,
    });
    open();
    run();
    expect(window.requestIdleCallback).not.toHaveBeenCalled();
    expect(screen.queryByTestId("view3d")).toBeNull();
    expect(screen.getByRole("img")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Turn it in 3D" }));
    expect(screen.getByTestId("view3d")).toBeTruthy();
  });

  it("names a square tapped, with its link into the tool's Squares tab", async () => {
    const run = idle();
    open();
    run();
    // A servient square of the upper left quarter.
    const square = { row: 3, column: 0 };
    act(() =>
      (
        view.props?.highlights as { onSelect: (s: typeof square) => void }
      ).onSelect(square),
    );
    const link = await screen.findByRole("link", {
      name: "See this square in the tablets tool's Squares tab",
    });
    expect(link.getAttribute("href")).toBe(
      `/enochian/tablets${tabletQuery({ tablet: "fire", version: "gd", tab: "squares", square })}`,
    );
    expect(link.parentElement?.textContent).toMatch(
      /^Row 4, square 1 A servient square of /,
    );
    expect(view.props?.highlights).toMatchObject({
      squares: [square],
      selected: square,
    });
    // Tapped again, it is let go.
    act(() =>
      (
        view.props?.highlights as { onSelect: (s: typeof square) => void }
      ).onSelect(square),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("link", {
          name: "See this square in the tablets tool's Squares tab",
        }),
      ).toBeNull(),
    );
  });
});

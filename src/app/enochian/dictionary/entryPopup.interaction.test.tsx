// @vitest-environment jsdom
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import dictionary from "magick-data/enochian/dictionary";
import type { TabletVersionId } from "magick-data/enochian/tablets";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOADED_TEST_TIMEOUT,
  LOADED_WAIT_TIMEOUT,
} from "../../../../tests/loadBudget";
import { linkedHeadword } from "../tablets/dictionaryLinks";
import { tabletNameLinks } from "../tablets/nameLinks";
import Tablets from "../tablets/tablets";
import { buildAttested } from "./attested";
import Entry from "./Entry";
import { forgetEntryPopup } from "./EntryPopup";
import { ENTRIES_URL, forgetEntries, type ServedEntries } from "./entries";
import { GET } from "./entries.json/route";
import { goTo, importEntryPopupView } from "./entryPopupImport";
import { ATTESTED_URL, forgetAttested } from "./Pronunciation";

// Each test renders the tablets' page, as the names' tests do.
vi.setConfig({
  testTimeout: LOADED_TEST_TIMEOUT,
  hookTimeout: LOADED_TEST_TIMEOUT,
});
configure({ asyncUtilTimeout: LOADED_WAIT_TIMEOUT });

// Imported on the server only; the tests read it directly.
vi.mock("server-only", () => ({}));

// The popup's chunk, which a test can hold back or fail, and where a
// failed load sends the reader.
const chunk = vi.hoisted(() => ({
  fail: false,
  hold: undefined as Promise<void> | undefined,
}));
vi.mock("./entryPopupImport", async (original) => {
  const actual = await original<typeof import("./entryPopupImport")>();
  return {
    goTo: vi.fn(),
    importEntryPopupView: vi.fn(async () => {
      if (chunk.hold) await chunk.hold;
      if (chunk.fail) throw new Error("Loading chunk EntryPopupView failed");
      return actual.importEntryPopupView();
    }),
  };
});

// No app router is mounted: a link records how it would navigate.
vi.mock("next/link", () => ({
  default: ({ replace, prefetch, ...props }: Record<string, unknown>) => (
    <a
      {...(props as React.ComponentProps<"a">)}
      data-replace={String(replace)}
      data-prefetch={String(prefetch)}
    />
  ),
}));

const PAGE = "/enochian/tablets";
const LINKS = tabletNameLinks();
const ALL: ServedEntries = await GET().json();
const attested = buildAttested();

let served: ServedEntries = ALL;
let entriesFail = false;
let width = 1440;
const fetched: string[] = [];

/** A held chunk, and the way to let it go. */
function holdChunk() {
  let release = () => {};
  chunk.hold = new Promise((resolve) => {
    release = resolve;
  });
  return async () => {
    chunk.hold = undefined;
    await act(async () => release());
  };
}

beforeEach(() => {
  window.history.replaceState(null, "", PAGE);
  Element.prototype.scrollIntoView = vi.fn();
  forgetEntryPopup();
  forgetEntries();
  forgetAttested();
  served = ALL;
  entriesFail = false;
  width = 1440;
  chunk.fail = false;
  chunk.hold = undefined;
  fetched.length = 0;
  vi.mocked(goTo).mockClear();
  vi.mocked(importEntryPopupView).mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      fetched.push(url);
      if (url === ENTRIES_URL)
        return entriesFail
          ? new Response(null, { status: 500 })
          : Response.json(served);
      if (url === ATTESTED_URL) return Response.json(attested);
      return new Response(null, { status: 404 });
    }),
  );
  // The window's width for MUI's breakpoints; no motion, so that
  // transitions end at once.
  vi.stubGlobal("matchMedia", (query: string) => {
    const [, edge, px] = /(min|max)-width:\s*([\d.]+)px/.exec(query) ?? [];
    return {
      matches: px
        ? (edge === "min") === width >= Number(px)
        : query.includes("reduced-motion: reduce"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A name's book, by its headword. */
const book = (word: string) =>
  screen
    // Hidden from the accessibility tree while a modal popup is open.
    .getAllByRole("link", { name: `${word} in the dictionary`, hidden: true })
    .find((link) => link.getAttribute("aria-haspopup")) as HTMLElement;

/** The popup, once open. */
const popup = (word: string) => screen.findByRole("dialog", { name: word });

/** Waits for the popup to have gone. */
const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

/** Goes back a history entry, as the browser's Back does. */
const back = () =>
  act(async () => {
    const landed = new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    window.history.back();
    await landed;
  });

/** Opens every group of names on the tab. */
const openAllGroups = () => {
  for (const header of screen
    .getAllByRole("button", { expanded: false })
    .filter((button) => button.id.startsWith("names-")))
    fireEvent.click(header);
};

/** The style chip pressed in the popup. */
const pressedChip = (dialog: HTMLElement) =>
  within(within(dialog).getByRole("group", { name: "Pronunciation style" }))
    .getAllByRole("button")
    .find((chip) => chip.getAttribute("aria-pressed") === "true")?.textContent;

/** Changes the tablet's version, as its menu or Back would. */
const showVersion = (version: TabletVersionId) =>
  act(() => {
    window.history.replaceState(null, "", `${PAGE}?version=${version}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });

describe("a name's dictionary entry in place (plan 112)", () => {
  it("opens over the tool as a popover from 900 px, a dialog named and focused by its heading", async () => {
    render(<Tablets links={LINKS} />);
    fireEvent.click(book("LAIDROM"));
    const dialog = await popup("LAIDROM");
    expect(dialog.className).toContain("MuiPopover-paper");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const heading = within(dialog).getByRole("heading", { level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(
      within(dialog).getByText(dictionary.LAIDROM.meanings[0].meaning),
    ).toBeTruthy();
    expect(pressedChip(dialog)).toBe("GD · Regardie");
    // Its footer opens the dictionary in place of the popup's entry.
    const open = within(dialog).getByRole("link", {
      name: "Open in the dictionary",
    });
    expect(open.getAttribute("href")).toBe("/enochian/dictionary?w=LAIDROM");
    expect(open.dataset.replace).toBe("true");
    expect(open.dataset.prefetch).toBe("false");
    expect(within(dialog).queryByRole("button", { name: "Copy link" })).toBe(
      null,
    );
    // The entries alone: no Keys, no related words, no witnesses for it.
    expect(fetched).toEqual([ENTRIES_URL]);
    // Its own history entry, with no change of URL.
    expect(window.location.pathname + window.location.search).toBe(PAGE);
    expect(window.history.state?.entryPopup).toBe(true);
  });

  it("is the dictionary's sheet below 900 px, kept through a resize", async () => {
    for (const narrow of [768, 375, 844]) {
      width = narrow;
      render(<Tablets links={LINKS} />);
      fireEvent.click(book("MOR"));
      const dialog = await popup("MOR");
      expect(dialog.className, `${narrow}`).toContain("MuiDrawer-paper");
      width = 1440;
      fireEvent(window, new Event("resize"));
      expect(screen.getByRole("dialog", { name: "MOR" })).toBe(dialog);
      cleanup();
      window.history.replaceState(null, "", PAGE);
    }
  });

  it("starts in the tablet's tradition, and holds a pick for the visit", async () => {
    render(<Tablets links={LINKS} />);
    // Before any pick, the version's default, which the links leave out
    // for the dictionary's own.
    expect(book("MOR").getAttribute("href")).toBe("/enochian/dictionary?w=MOR");
    showVersion("dee");
    const first = screen.getAllByRole("link", {
      name: / in the dictionary$/,
    })[0] as HTMLElement;
    const word = (first.getAttribute("aria-label") ?? "").split(" ")[0];
    expect(first.getAttribute("href")).toBe(
      `/enochian/dictionary?w=${word}&say=dee-modern`,
    );
    fireEvent.click(first);
    let dialog = await popup(word);
    expect(pressedChip(dialog)).toBe("Dee · Modern");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Dee · 1580s" }),
    );
    expect(pressedChip(dialog)).toBe("Dee · 1580s");
    expect(
      within(dialog)
        .getByRole("link", { name: "Open in the dictionary" })
        .getAttribute("href"),
    ).toBe(`/enochian/dictionary?w=${word}&say=dee-1580s`);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await closed();
    // The pick holds for the next name, and across versions.
    showVersion("gd");
    expect(book("LAIDROM").getAttribute("href")).toBe(
      "/enochian/dictionary?w=LAIDROM&say=dee-1580s",
    );
    fireEvent.click(book("LAIDROM"));
    dialog = await popup("LAIDROM");
    expect(pressedChip(dialog)).toBe("Dee · 1580s");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await closed();
    // The detail's link carries it too.
    fireEvent.click(
      screen
        .getAllByRole("button")
        .find(
          (button) => button.dataset.nameId === "senior-row-left",
        ) as HTMLElement,
    );
    expect(
      screen
        .getAllByRole("link", { name: "LAIDROM in the dictionary" })
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      "/enochian/dictionary?w=LAIDROM&say=dee-1580s",
      "/enochian/dictionary?w=LAIDROM&say=dee-1580s",
    ]);
    // And a remount, as the Names tab closed and opened again.
    cleanup();
    render(<Tablets links={LINKS} />);
    expect(book("MOR").getAttribute("href")).toBe(
      "/enochian/dictionary?w=MOR&say=dee-1580s",
    );
  });

  it("fetches the witnesses' readings for a word they read, and only then", async () => {
    // IDOIGO, the one linked headword the Keys' witnesses read.
    const tablet = Object.keys(LINKS).find((tablet) =>
      Object.keys(LINKS[tablet] ?? {}).some(
        (id) => linkedHeadword(LINKS, tablet, "gd", id) === "IDOIGO",
      ),
    );
    expect(ALL.IDOIGO?.witnessed).toBe(true);
    window.history.replaceState(null, "", `${PAGE}?tablet=${tablet}`);
    render(<Tablets links={LINKS} />);
    openAllGroups();
    const unread = screen
      .getAllByRole("link", { name: / in the dictionary$/ })
      .find(
        (link) =>
          !ALL[(link.getAttribute("aria-label") ?? "").split(" ")[0]]
            ?.witnessed,
      ) as HTMLElement;
    fireEvent.click(unread);
    let dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await closed();
    expect(fetched).not.toContain(ATTESTED_URL);
    fireEvent.click(book("IDOIGO"));
    dialog = await popup("IDOIGO");
    // Dee's note as Casaubon prints it.
    await waitFor(() => expect(dialog.textContent).toContain("I d oi go."));
    expect(fetched.filter((url) => url === ATTESTED_URL)).toHaveLength(1);
    expect(fetched).not.toContain("/enochian/dictionary/keys.json");
    expect(fetched).not.toContain("/enochian/dictionary/related.json");
  });

  it("closes on Esc, Close, a click outside and Back, going back once, the focus on the book", async () => {
    render(<Tablets links={LINKS} />);
    const ways: Record<string, (dialog: HTMLElement) => Promise<void> | void> =
      {
        Esc: (dialog) => {
          fireEvent.keyDown(dialog, { key: "Escape" });
        },
        Close: (dialog) => {
          const close = within(dialog).getByRole("button", { name: "Close" });
          fireEvent.click(close);
          fireEvent.click(close);
        },
        outside: () => {
          fireEvent.click(
            document.querySelector(".MuiBackdrop-root") as HTMLElement,
          );
        },
        Back: async () => {
          await back();
        },
      };
    for (const [way, close] of Object.entries(ways)) {
      const goesBack = vi.spyOn(window.history, "back");
      fireEvent.click(book("LAIDROM"));
      const dialog = await popup("LAIDROM");
      await waitFor(() => expect(window.history.state?.entryPopup).toBe(true));
      await close(dialog);
      await closed();
      expect(goesBack, way).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(document.activeElement, way).toBe(book("LAIDROM")),
      );
      expect(window.history.state?.entryPopup, way).toBeFalsy();
      expect(window.location.search, way).toBe("");
      goesBack.mockRestore();
    }
  });

  it("is busy while it loads, says so, and takes no second press", async () => {
    const release = holdChunk();
    const { container } = render(<Tablets links={LINKS} />);
    const status = () =>
      [...container.querySelectorAll('[role="status"]')]
        .map((each) => each.textContent)
        .join("");
    fireEvent.click(book("LAIDROM"));
    await waitFor(() =>
      expect(book("LAIDROM").getAttribute("aria-busy")).toBe("true"),
    );
    expect(book("LAIDROM").getAttribute("aria-disabled")).toBe("true");
    expect(book("MOR").getAttribute("aria-busy")).toBe("false");
    expect(status()).toBe("Opening the entry…");
    fireEvent.click(book("LAIDROM"));
    expect(importEntryPopupView).toHaveBeenCalledTimes(1);
    await release();
    await popup("LAIDROM");
    expect(book("LAIDROM").getAttribute("aria-busy")).toBe("false");
    expect(status()).toBe("");
  });

  it("goes to the entry's page if its code or the entries fail, for the reader's current request only", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Tablets links={LINKS} />);
    // The code.
    chunk.fail = true;
    fireEvent.click(book("LAIDROM"));
    await waitFor(() =>
      expect(goTo).toHaveBeenCalledWith("/enochian/dictionary?w=LAIDROM"),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() =>
      expect(book("LAIDROM").getAttribute("aria-busy")).toBe("false"),
    );
    expect(window.history.state?.entryPopup).toBeFalsy();
    // The entries.
    chunk.fail = false;
    forgetEntries();
    entriesFail = true;
    fireEvent.click(book("MOR"));
    await waitFor(() =>
      expect(goTo).toHaveBeenLastCalledWith("/enochian/dictionary?w=MOR"),
    );
    entriesFail = false;
    // Cancelled by Esc while it came: nowhere.
    vi.mocked(goTo).mockClear();
    chunk.fail = true;
    let release = holdChunk();
    fireEvent.click(book("LAIDROM"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() =>
      expect(book("LAIDROM").getAttribute("aria-busy")).toBe("false"),
    );
    await release();
    // Replaced by another book's press: that one's address.
    release = holdChunk();
    fireEvent.click(book("LAIDROM"));
    fireEvent.click(book("MOR"));
    await release();
    await waitFor(() => expect(goTo).toHaveBeenCalledTimes(1));
    expect(goTo).toHaveBeenCalledWith("/enochian/dictionary?w=MOR");
    // The next press fetches afresh, and opens.
    chunk.fail = false;
    const before = vi.mocked(importEntryPopupView).mock.calls.length;
    fireEvent.click(book("LAIDROM"));
    await popup("LAIDROM");
    expect(vi.mocked(importEntryPopupView).mock.calls.length).toBeGreaterThan(
      before,
    );
  });

  it("closes on a bug in the entry without navigating, and reports it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    served = {
      ...ALL,
      LAIDROM: { ...ALL.LAIDROM, meanings: null } as never,
    };
    render(<Tablets links={LINKS} />);
    fireEvent.click(book("LAIDROM"));
    await waitFor(() => expect(reported).toHaveBeenCalledTimes(1));
    expect(reported.mock.calls[0]?.[0]).toBeInstanceOf(TypeError);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() =>
      expect(book("LAIDROM").getAttribute("aria-busy")).toBe("false"),
    );
    expect(goTo).not.toHaveBeenCalled();
  });

  it("fetches its code and the entries on a press or focus, never on a pointer passing", async () => {
    render(<Tablets links={LINKS} />);
    fireEvent.mouseEnter(book("LAIDROM"));
    fireEvent.mouseOver(book("LAIDROM"));
    await act(async () => {});
    expect(importEntryPopupView).not.toHaveBeenCalled();
    expect(fetched).toEqual([]);
    fireEvent.pointerDown(book("LAIDROM"));
    await waitFor(() => expect(fetched).toEqual([ENTRIES_URL]));
    expect(importEntryPopupView).toHaveBeenCalledTimes(1);
    // Focus, on a fresh page.
    cleanup();
    forgetEntryPopup();
    forgetEntries();
    fetched.length = 0;
    vi.mocked(importEntryPopupView).mockClear();
    render(<Tablets links={LINKS} />);
    fireEvent.focus(book("MOR"));
    await waitFor(() => expect(fetched).toEqual([ENTRIES_URL]));
    expect(importEntryPopupView).toHaveBeenCalledTimes(1);
    // The press after it fetches nothing more.
    fireEvent.click(book("MOR"));
    await popup("MOR");
    expect(fetched).toEqual([ENTRIES_URL]);
  });
});

describe("the dictionary's own entry (plan 112)", () => {
  it("keeps Copy link without openInDictionary", () => {
    render(
      <Entry
        word="LAIDROM"
        entry={dictionary.LAIDROM}
        onClose={() => {}}
        headingId="entry"
      />,
    );
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Open in the dictionary" }),
    ).toBeNull();
  });
});

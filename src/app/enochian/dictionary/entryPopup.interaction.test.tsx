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
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOADED_TEST_TIMEOUT,
  LOADED_WAIT_TIMEOUT,
} from "../../../../tests/loadBudget";
import { keyHeadwords, keyReasons } from "../keys/keyEntries";
import { pageKey } from "../keys/keyPage";
import KeyView from "../keys/keys";
import { tabletNameLinks } from "../tablets/nameLinks";
import Tablets from "../tablets/tablets";
import { buildAttested } from "./attested";
import Entry from "./Entry";
import EntryPopup, {
  forgetEntryPopup,
  preloadEntryPopup,
  useSay,
} from "./EntryPopup";
import { ENTRIES_URL, forgetEntries, type ServedEntries } from "./entries";
import { GET } from "./entries.json/route";
import { goTo, importEntryPopupView } from "./entryPopupImport";
import { forgetSpellings, SPELLINGS_URL } from "./OtherSpellings";
import { ATTESTED_URL, forgetAttested } from "./Pronunciation";

// The tool's cases render the tablets' page, as the names' tests do.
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
  window.history.replaceState(null, "", "/somewhere");
  forgetEntryPopup();
  forgetEntries();
  forgetAttested();
  forgetSpellings();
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

/** A page with a button per word that opens its entry, as a page would. */
function Page() {
  const say = useSay("gd-regardie");
  const [open, setOpen] = React.useState<{ word: string; from: HTMLElement }>();
  const [busy, setBusy] = React.useState(false);
  const close = React.useCallback(() => setOpen(undefined), []);
  return (
    <>
      {["LAIDROM", "MOR", "IDOIGO"].map((word) => (
        <button
          key={word}
          type="button"
          aria-busy={(busy && open?.word === word) || undefined}
          onPointerDown={preloadEntryPopup}
          onFocus={preloadEntryPopup}
          onClick={(event) => setOpen({ word, from: event.currentTarget })}
        >
          {word}
        </button>
      ))}
      <button type="button">elsewhere</button>
      <EntryPopup
        word={open?.word}
        anchor={open?.from}
        say={say.style}
        onSay={say.pick}
        onClose={close}
        onBusy={setBusy}
      />
    </>
  );
}

/** A word's button, hidden from the tree while a modal popup is open. */
const button = (name: string) =>
  screen.getByRole("button", { name, hidden: true });
const popup = (word: string) => screen.findByRole("dialog", { name: word });
const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const busy = (word: string) => button(word).getAttribute("aria-busy");
/** Goes back a history entry, as the browser's Back does. */
const back = () =>
  act(async () => {
    const landed = new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    window.history.back();
    await landed;
  });

describe("the dictionary's entry popup (plan 112)", () => {
  it("is a popover from 900 px, a dialog named by its heading and focused", async () => {
    render(<Page />);
    fireEvent.click(button("LAIDROM"));
    const dialog = await popup("LAIDROM");
    expect(dialog.className).toContain("MuiPopover-paper");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const heading = within(dialog).getByRole("heading", { level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(
      within(dialog).getByText(dictionary.LAIDROM.meanings[0].meaning),
    ).toBeTruthy();
    const open = within(dialog).getByRole("link", {
      name: "Open in the dictionary",
    });
    expect(open.getAttribute("href")).toBe("/enochian/dictionary?w=LAIDROM");
    expect(open.dataset.replace).toBe("true");
    expect(open.dataset.prefetch).toBe("false");
    expect(within(dialog).queryByRole("button", { name: "Copy link" })).toBe(
      null,
    );
    // The entries and spellings alone: no Keys, related words or witnesses.
    await waitFor(() => expect(fetched).toEqual([ENTRIES_URL, SPELLINGS_URL]));
    expect(window.location.pathname + window.location.search).toBe(
      "/somewhere",
    );
    expect(window.history.state?.entryPopup).toBe(true);
  });

  it("is the dictionary's sheet below 900 px, kept through a resize", async () => {
    for (const narrow of [768, 375, 844]) {
      width = narrow;
      render(<Page />);
      fireEvent.click(button("MOR"));
      const dialog = await popup("MOR");
      expect(dialog.className, `${narrow}`).toContain("MuiDrawer-paper");
      width = 1440;
      fireEvent(window, new Event("resize"));
      expect(screen.getByRole("dialog", { name: "MOR" })).toBe(dialog);
      cleanup();
      window.history.replaceState(null, "", "/somewhere");
    }
  });

  it("fetches the witnesses' readings only for a word they read", async () => {
    render(<Page />);
    fireEvent.click(button("LAIDROM"));
    let dialog = await popup("LAIDROM");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await closed();
    expect(fetched).not.toContain(ATTESTED_URL);
    fireEvent.click(button("IDOIGO"));
    dialog = await popup("IDOIGO");
    // Dee's note as Casaubon prints it.
    await waitFor(() => expect(dialog.textContent).toContain("I d oi go."));
    expect(fetched.filter((url) => url === ATTESTED_URL)).toHaveLength(1);
  });

  it("closes on Esc, Close, a click outside and Back, going back once, the focus on its button", async () => {
    render(<Page />);
    const ways: Record<string, (dialog: HTMLElement) => unknown> = {
      Esc: (dialog) => fireEvent.keyDown(dialog, { key: "Escape" }),
      Close: (dialog) => {
        const close = within(dialog).getByRole("button", { name: "Close" });
        fireEvent.click(close);
        fireEvent.click(close);
      },
      outside: () =>
        fireEvent.click(
          document.querySelector(".MuiBackdrop-root") as HTMLElement,
        ),
      Back: back,
    };
    for (const [way, close] of Object.entries(ways)) {
      const goesBack = vi.spyOn(window.history, "back");
      fireEvent.click(button("LAIDROM"));
      const dialog = await popup("LAIDROM");
      await waitFor(() => expect(window.history.state?.entryPopup).toBe(true));
      await close(dialog);
      await closed();
      expect(goesBack, way).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(document.activeElement, way).toBe(button("LAIDROM")),
      );
      expect(window.history.state?.entryPopup, way).toBeFalsy();
      goesBack.mockRestore();
    }
  });

  it("is busy while it loads, says so, and takes no second press", async () => {
    const release = holdChunk();
    const { container } = render(<Page />);
    const status = () =>
      container.querySelector('[role="status"]')?.textContent;
    fireEvent.click(button("LAIDROM"));
    await waitFor(() => expect(busy("LAIDROM")).toBe("true"));
    expect(busy("MOR")).toBe(null);
    expect(status()).toBe("Opening the entry…");
    fireEvent.click(button("LAIDROM"));
    expect(importEntryPopupView).toHaveBeenCalledTimes(1);
    await release();
    await popup("LAIDROM");
    expect(busy("LAIDROM")).toBe(null);
    expect(status()).toBe("");
  });

  it("is cancelled while it loads by Esc, a press elsewhere or the focus leaving", async () => {
    render(<Page />);
    const cancels: Record<string, () => void> = {
      Esc: () => fireEvent.keyDown(document.body, { key: "Escape" }),
      press: () => fireEvent.pointerDown(button("elsewhere")),
      blur: () => fireEvent.blur(button("LAIDROM")),
    };
    for (const [how, cancel] of Object.entries(cancels)) {
      forgetEntryPopup();
      const release = holdChunk();
      fireEvent.click(button("LAIDROM"));
      await waitFor(() => expect(busy("LAIDROM"), how).toBe("true"));
      // A press on the button itself is no cancel.
      fireEvent.pointerDown(button("LAIDROM"));
      expect(busy("LAIDROM"), how).toBe("true");
      cancel();
      await waitFor(() => expect(busy("LAIDROM"), how).toBe(null));
      await release();
      expect(screen.queryByRole("dialog"), how).toBeNull();
    }
  });

  it("goes to the entry's page if its code, the entries or the word fail, for the current request only", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Page />);
    const failsTo = async (word: string, setUp: () => void) => {
      vi.mocked(goTo).mockClear();
      forgetEntries();
      setUp();
      fireEvent.click(button(word));
      await waitFor(() =>
        expect(goTo).toHaveBeenCalledWith(`/enochian/dictionary?w=${word}`),
      );
      await waitFor(() => expect(busy(word)).toBe(null));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(window.history.state?.entryPopup).toBeFalsy();
      chunk.fail = false;
      entriesFail = false;
      served = ALL;
    };
    await failsTo("LAIDROM", () => {
      chunk.fail = true;
    });
    await failsTo("MOR", () => {
      entriesFail = true;
    });
    // A headword this build's entries lack.
    await failsTo("IDOIGO", () => {
      const { IDOIGO: _, ...rest } = ALL;
      served = rest;
    });
    // Replaced by another button's press: that one's address alone.
    forgetEntryPopup();
    vi.mocked(goTo).mockClear();
    chunk.fail = true;
    const release = holdChunk();
    fireEvent.click(button("LAIDROM"));
    fireEvent.click(button("MOR"));
    await release();
    await waitFor(() => expect(goTo).toHaveBeenCalledTimes(1));
    expect(goTo).toHaveBeenCalledWith("/enochian/dictionary?w=MOR");
    // The next press fetches afresh, and opens.
    chunk.fail = false;
    const before = vi.mocked(importEntryPopupView).mock.calls.length;
    fireEvent.click(button("LAIDROM"));
    await popup("LAIDROM");
    expect(vi.mocked(importEntryPopupView).mock.calls.length).toBeGreaterThan(
      before,
    );
  });

  it("closes on a bug in the entry without navigating, and reports it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    served = { ...ALL, LAIDROM: { ...ALL.LAIDROM, meanings: null } as never };
    render(<Page />);
    fireEvent.click(button("LAIDROM"));
    await waitFor(() => expect(reported).toHaveBeenCalledTimes(1));
    expect(reported.mock.calls[0]?.[0]).toBeInstanceOf(TypeError);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(busy("LAIDROM")).toBe(null));
    expect(goTo).not.toHaveBeenCalled();
    expect(window.history.state?.entryPopup).toBeFalsy();
  });
});

describe("the entry popup in the tablets tool (plan 112)", () => {
  const LINKS = tabletNameLinks();
  /** A name's book, by its headword. */
  const book = (word: string) =>
    screen
      .getAllByRole("link", { name: `${word} in the dictionary`, hidden: true })
      .find((link) => link.getAttribute("aria-haspopup")) as HTMLElement;
  const pressedChip = (dialog: HTMLElement) =>
    within(within(dialog).getByRole("group", { name: "Pronunciation style" }))
      .getAllByRole("button")
      .find((chip) => chip.getAttribute("aria-pressed") === "true")
      ?.textContent;
  const showVersion = (version: string) =>
    act(() => {
      window.history.replaceState(
        null,
        "",
        `/enochian/tablets?version=${version}`,
      );
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

  it("starts in the tablet's tradition, holds a pick across names, versions and a remount, and both links carry it", async () => {
    window.history.replaceState(null, "", "/enochian/tablets");
    Element.prototype.scrollIntoView = vi.fn();
    render(<Tablets links={LINKS} />);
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
    const dialog = await popup(word);
    expect(pressedChip(dialog)).toBe("Dee · Modern");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Dee · 1580s" }),
    );
    expect(
      within(dialog)
        .getByRole("link", { name: "Open in the dictionary" })
        .getAttribute("href"),
    ).toBe(`/enochian/dictionary?w=${word}&say=dee-1580s`);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await closed();
    showVersion("gd");
    fireEvent.click(
      screen
        .getAllByRole("button")
        .find(
          (each) => each.dataset.nameId === "senior-row-left",
        ) as HTMLElement,
    );
    // The book and the detail's link.
    expect(
      screen
        .getAllByRole("link", { name: "LAIDROM in the dictionary" })
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      "/enochian/dictionary?w=LAIDROM&say=dee-1580s",
      "/enochian/dictionary?w=LAIDROM&say=dee-1580s",
    ]);
    fireEvent.click(book("LAIDROM"));
    expect(pressedChip(await popup("LAIDROM"))).toBe("Dee · 1580s");
    cleanup();
    render(<Tablets links={LINKS} />);
    expect(book("MOR").getAttribute("href")).toBe(
      "/enochian/dictionary?w=MOR&say=dee-1580s",
    );
  });
});

describe("the entry popup on the Keys page (plan 114, D3)", () => {
  const WORDS = ["GOHO", "NORMOLAP", "PIAMOL", "PIAMOL"];
  const KEY = pageKey({
    key: 4,
    sources: [],
    checked: { works: [], covered: [], notCovered: ["x"] },
    rows: WORDS.map((word, i) => ({
      english: `${word.toLowerCase()} ${i + 1}`,
      readings: { casaubon1659: { word } },
    })),
  });
  /** Key 4's page; a word's button by its English. */
  const pressing = (english: string) => {
    render(
      <KeyView
        pageKey={KEY}
        aethyrs={[]}
        headwords={keyHeadwords(WORDS)}
        reasons={keyReasons(WORDS)}
        elsewhere={{
          PIAMOL: [
            { key: 1, row: 65 },
            ...[3, 4].map((row) => ({ key: 4, row })),
          ],
        }}
      />,
    );
    fireEvent.click(button(english));
    return button(english);
  };

  it("opens a word's entry under its place, the button saying so", async () => {
    const word = pressing("goho 1");
    expect(word.getAttribute("aria-haspopup")).toBe("dialog");
    const dialog = await popup("GOHO");
    expect(word.getAttribute("aria-expanded")).toBe("true");
    expect(dialog.textContent).toContain("Key 4, word 1“goho 1” Dee's English");
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("GOHO"),
    );
  });

  it("shows two headwords with the chips and the footer once", async () => {
    pressing("normolap 2");
    const dialog = await popup("NOR");
    expect(dialog.textContent).toContain(
      "NORMOLAP, read as two words: NOR and MOLAP (our reading).",
    );
    const all = (role: string, name: string | RegExp) =>
      within(dialog).queryAllByRole(role, { name });
    expect(all("heading", /^(NOR|MOLAP)$/)).toHaveLength(2);
    expect(all("group", "Pronunciation style")).toHaveLength(1);
    expect(all("button", "Hear this reading")).toHaveLength(2);
    expect(all("button", "Close")).toHaveLength(1);
    expect(
      all("link", / in the dictionary$/).map((a) => a.textContent),
    ).toEqual(["NOR", "MOLAP"]);
    expect(dialog.textContent).toContain("Open in the dictionary:NORMOLAP");
  });

  it("shows a word with no headword: why, its reading without a speaker, its other places", async () => {
    pressing("piamol 3");
    const dialog = await popup("PIAMOL");
    expect(dialog.textContent).toContain(
      "Not in the dictionary. Spelled out letter by letter in Key 1.",
    );
    expect(dialog.textContent).toContain("from its spelling in the Keys");
    expect(
      within(dialog).queryByRole("button", { name: "Hear this reading" }),
    ).toBeNull();
    expect(
      within(dialog)
        .getByRole("link", { name: "Key 4, word 4" })
        .getAttribute("href"),
    ).toBe("#word-4");
    // Another Key's page by client navigation, so the visit's choices
    // carry (plan 115, D3); this Key's word by its hash alone.
    const other = within(dialog).getByRole("link", { name: "Key 1, word 65" });
    expect(other.getAttribute("href")).toBe("/enochian/keys/1#word-65");
    expect(other.className).toContain("MuiLink");
    expect(
      within(dialog).getByRole("link", { name: "Key 4, word 4" }).className,
    ).toBe("");
  });

  it("goes to the first headword's page if it cannot load, or with none reports it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    chunk.fail = true;
    pressing("normolap 2");
    await waitFor(() =>
      expect(goTo).toHaveBeenCalledWith(
        "/enochian/dictionary?w=NOR&say=dee-modern",
      ),
    );
    fireEvent.click(button("piamol 3"));
    await waitFor(() => expect(reported).toHaveBeenCalledTimes(1));
    expect(goTo).toHaveBeenCalledTimes(1);
  });
});

describe("the dictionary's own entry (plan 112)", () => {
  it("keeps Copy link without actions", () => {
    render(
      <Entry
        word="LAIDROM"
        entry={dictionary.LAIDROM}
        onClose={() => {}}
        headingId="entry"
      />,
    );
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
  });
});

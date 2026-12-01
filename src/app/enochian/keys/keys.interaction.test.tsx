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
import type { EnochianKey } from "magick-data/enochian/keys";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOADED_TEST_TIMEOUT,
  LOADED_WAIT_TIMEOUT,
} from "../../../../tests/loadBudget";
import { buildAttested } from "../dictionary/attested";
import { forgetEntryPopup } from "../dictionary/EntryPopup";
import { ENTRIES_URL, forgetEntries } from "../dictionary/entries";
import { GET } from "../dictionary/entries.json/route";
import { goTo, importEntryPopupView } from "../dictionary/entryPopupImport";
import { ATTESTED_URL, forgetAttested } from "../dictionary/Pronunciation";
import { keyHeadwords, keyReasons } from "./keyEntries";
import { pageKey } from "./keyPage";
import Keys, { readAnchor } from "./keys";

vi.setConfig({
  testTimeout: LOADED_TEST_TIMEOUT,
  hookTimeout: LOADED_TEST_TIMEOUT,
});
configure({ asyncUtilTimeout: LOADED_WAIT_TIMEOUT });
vi.mock("server-only", () => ({}));

// The popup's chunk, which a test can fail, and where a failure sends.
const chunk = vi.hoisted(() => ({ fail: false }));
vi.mock("../dictionary/entryPopupImport", async (original) => {
  const actual =
    await original<typeof import("../dictionary/entryPopupImport")>();
  return {
    goTo: vi.fn(),
    importEntryPopupView: vi.fn(async () => {
      if (chunk.fail) throw new Error("Loading chunk EntryPopupView failed");
      return actual.importEntryPopupView();
    }),
  };
});
vi.mock("next/link", () => ({
  default: ({ replace, prefetch, ...props }: Record<string, unknown>) => (
    <a {...(props as React.ComponentProps<"a">)} />
  ),
}));

const ENTRIES = await GET().json();
const ATTESTED = buildAttested();

/** A Key of the words each case needs: one headword, two, none, twice. */
const KEY: EnochianKey = {
  key: 4,
  sources: [{ work: "casaubon1659", page: 109 }],
  checked: { works: [], covered: [], notCovered: ["x"] },
  rows: [
    { english: "saith", readings: { casaubon1659: { word: "GOHO" } } },
    {
      english: "the sons of men",
      readings: { casaubon1659: { word: "NORMOLAP" } },
    },
    {
      english: "whose works",
      readings: { casaubon1659: { word: "SOBHAATH" } },
    },
    { english: "again", readings: { casaubon1659: { word: "SOBHAATH" } } },
  ],
};
const HEADWORDS = keyHeadwords(["GOHO", "NORMOLAP", "SOBHAATH"]);

beforeEach(() => {
  window.history.replaceState(null, "", "/enochian/keys");
  Element.prototype.scrollIntoView = () => {};
  forgetEntryPopup();
  forgetEntries();
  forgetAttested();
  chunk.fail = false;
  vi.mocked(goTo).mockClear();
  vi.mocked(importEntryPopupView).mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === ENTRIES_URL) return Response.json(ENTRIES);
      if (url === ATTESTED_URL) return Response.json(ATTESTED);
      return new Response(null, { status: 404 });
    }),
  );
  // A wide window, so the popup is a popover; no motion.
  vi.stubGlobal("matchMedia", (query: string) => {
    const [, edge, px] = /(min|max)-width:\s*([\d.]+)px/.exec(query) ?? [];
    return {
      matches: px
        ? (edge === "min") === 1440 >= Number(px)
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

/** The page with Key 4 open. */
function renderKeys() {
  const out = render(
    <Keys
      keys={[pageKey(KEY)]}
      aethyrs={[]}
      headwords={HEADWORDS}
      reasons={keyReasons(["SOBHAATH"])}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Key 4" }));
  return out;
}
const word = (name: string) =>
  screen.getAllByRole("button", { name, hidden: true })[0];

describe("a word's popup (plan 114, D3)", () => {
  it("opens its entry under its place, named by the headword", async () => {
    renderKeys();
    expect(word("saith").getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(word("saith"));
    const dialog = await screen.findByRole("dialog", { name: "GOHO" });
    expect(word("saith").getAttribute("aria-expanded")).toBe("true");
    expect(dialog.textContent).toContain("Key 4, word 1");
    expect(dialog.textContent).toContain("“saith”");
    expect(
      within(dialog)
        .getByRole("link", { name: "Open in the dictionary" })
        .getAttribute("href"),
    ).toBe("/enochian/dictionary?w=GOHO&say=dee-modern");
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("GOHO"),
    );
  });

  it("shows a word filed as two headwords with one set of chips and one footer", async () => {
    renderKeys();
    fireEvent.click(word("the sons of men"));
    const dialog = await screen.findByRole("dialog", { name: "NOR" });
    expect(
      within(dialog)
        .getAllByRole("heading", { level: 2 })
        .map((one) => one.textContent),
    ).toEqual(["NOR", "MOLAP"]);
    expect(dialog.textContent).toContain(
      "NORMOLAP is in the dictionary as two words, NOR and MOLAP.",
    );
    expect(
      within(dialog).getAllByRole("group", { name: "Pronunciation style" }),
    ).toHaveLength(1);
    expect(
      within(dialog).getAllByRole("button", { name: "Hear this reading" }),
    ).toHaveLength(2);
    expect(
      within(dialog)
        .getAllByRole("link", { name: / in the dictionary$/ })
        .map((one) => one.textContent),
    ).toEqual(["Open NOR in the dictionary", "Open MOLAP in the dictionary"]);
    expect(
      within(dialog).getAllByRole("button", { name: "Close" }),
    ).toHaveLength(1);
  });

  it("shows a word with no headword: its reading without a speaker, and its other places", async () => {
    renderKeys();
    fireEvent.click(word("whose works"));
    const dialog = await screen.findByRole("dialog", { name: "SOBHAATH" });
    expect(dialog.textContent).toContain(
      'Not in the dictionary. Key 6.39\'s "whose works": not in the dictionary.',
    );
    expect(dialog.textContent).toContain("from its spelling in the Keys");
    expect(
      within(dialog).queryByRole("button", { name: "Hear this reading" }),
    ).toBeNull();
    expect(within(dialog).queryByRole("link", { name: /dictionary/ })).toBe(
      null,
    );
    expect(
      within(dialog)
        .getByRole("link", { name: "Key 4, word 4" })
        .getAttribute("href"),
    ).toBe("#key-4-word-4");
  });

  it("goes to the first headword's page if it cannot load, or with none reports it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    chunk.fail = true;
    renderKeys();
    fireEvent.click(word("the sons of men"));
    await waitFor(() =>
      expect(goTo).toHaveBeenCalledWith(
        "/enochian/dictionary?w=NOR&say=dee-modern",
      ),
    );
    await waitFor(() =>
      expect(word("the sons of men").getAttribute("aria-expanded")).toBe(
        "false",
      ),
    );
    fireEvent.click(word("whose works"));
    await waitFor(() => expect(reported).toHaveBeenCalledTimes(1));
    expect(goTo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("links into the page (plan 074, decision 9)", () => {
  it("reads a link's hash", () => {
    expect(readAnchor("#key-7")).toEqual({ key: 7 });
    expect(readAnchor("#key-7-word-12")).toEqual({ key: 7, row: 12 });
    expect(readAnchor("#aethyr-3-word-4")).toEqual({
      key: 19,
      aethyr: 3,
      row: 4,
    });
    expect(readAnchor("#key-4-header")).toBeNull();
    expect(readAnchor("")).toBeNull();
  });

  it("opens the Key and marks the word a link names, without a popup", () => {
    window.history.replaceState(null, "", "/enochian/keys#key-4-word-1");
    render(<Keys keys={[pageKey(KEY)]} aethyrs={[]} headwords={HEADWORDS} />);
    expect(
      screen
        .getByRole("button", { name: "Key 4" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(word("saith").getAttribute("aria-current")).toBe("location");
    expect(word("saith").className).toContain("key-current");
    expect(word("the sons of men").getAttribute("aria-current")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("follows a link's hash when it changes", () => {
    render(<Keys keys={[pageKey(KEY)]} aethyrs={[]} headwords={HEADWORDS} />);
    const header = screen.getByRole("button", { name: "Key 4" });
    expect(header.getAttribute("aria-expanded")).toBe("false");
    act(() => {
      window.history.replaceState(null, "", "/enochian/keys#key-4-word-2");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(word("the sons of men").getAttribute("aria-current")).toBe(
      "location",
    );
  });
});

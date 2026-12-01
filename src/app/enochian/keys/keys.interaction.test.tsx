// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type EnochianKey, keyByNumber } from "magick-data/enochian/keys";
import { afterEach, describe, expect, it } from "vitest";
import { forgetKeyPrefs } from "./KeyControls";
import { keyView } from "./keyEntries";
import { pageKey } from "./keyPage";
import KeyView, { readAnchor } from "./keys";
import OldKeyLinks, { oldKeysLink } from "./OldKeyLinks";

afterEach(() => {
  cleanup();
  forgetKeyPrefs();
});

const KEY: EnochianKey = {
  key: 4,
  sources: [{ work: "casaubon1659", page: 109 }],
  checked: { works: [], covered: [], notCovered: ["x"] },
  rows: [
    { english: "I have set", readings: { casaubon1659: { word: "OTHIL" } } },
  ],
};

describe("links into a Key's page (plan 115, D2)", () => {
  it("reads a link's hash", () => {
    expect(readAnchor("#word-12")).toEqual({ row: 12 });
    expect(readAnchor("#aethyr-3")).toEqual({ aethyr: 3 });
    expect(readAnchor("#aethyr-3-word-4")).toEqual({ aethyr: 3, row: 4 });
    expect(readAnchor("#key-7-word-12")).toBeNull();
    expect(readAnchor("#key-about")).toBeNull();
    expect(readAnchor("")).toBeNull();
  });

  it("marks and scrolls to the word a link names, without a popup", async () => {
    window.history.replaceState(null, "", "/enochian/keys/4#word-1");
    let scrolled: Element | undefined;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled = this;
    };
    const { container } = render(
      <KeyView pageKey={pageKey(KEY)} aethyrs={[]} headwords={{}} />,
    );
    const word = screen.getByRole("button", { name: "I have set" });
    expect(word.getAttribute("aria-current")).toBe("location");
    expect(word.className).toContain("key-current");
    await waitFor(() => expect(scrolled).toBe(word));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    window.history.replaceState(null, "", "/");
  });

  it("follows a link's hash when it changes", () => {
    window.history.replaceState(null, "", "/enochian/keys/4");
    Element.prototype.scrollIntoView = () => {};
    const { container } = render(
      <KeyView pageKey={pageKey(KEY)} aethyrs={[]} headwords={{}} />,
    );
    expect(container.querySelector(".key-current")).toBeNull();
    act(() => {
      window.history.replaceState(null, "", "/enochian/keys/4#word-1");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(
      container.querySelector(".key-current")?.getAttribute("aria-current"),
    ).toBe("location");
    // The hash gone, the word is no longer marked.
    act(() => {
      window.history.replaceState(null, "", "/enochian/keys/4");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(container.querySelector(".key-current")).toBeNull();
    window.history.replaceState(null, "", "/");
  });
});

describe("links into the old one-page Keys (plan 115, D2)", () => {
  it("go on to the Key, the word or the Aethyr they name", () => {
    expect(oldKeysLink("#key-7")).toBe("/enochian/keys/7");
    expect(oldKeysLink("#key-7-word-12")).toBe("/enochian/keys/7#word-12");
    expect(oldKeysLink("#key-19-word-3")).toBe("/enochian/keys/19#word-3");
    expect(oldKeysLink("#aethyr-3")).toBe("/enochian/keys/19#aethyr-3");
    expect(oldKeysLink("#aethyr-3-word-4")).toBe(
      "/enochian/keys/19#aethyr-3-word-4",
    );
    for (const stays of ["", "#key-0", "#key-20", "#aethyr-31", "#keys-text"])
      expect(oldKeysLink(stays), stays).toBeNull();
  });

  it("are sent on from the index, replacing the old address", () => {
    const replaced: string[] = [];
    const location = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        hash: "#key-4-word-1",
        replace: (to: string) => replaced.push(to),
      },
    });
    render(<OldKeyLinks />);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: location,
    });
    expect(replaced).toEqual(["/enochian/keys/4#word-1"]);
  });
});

it("opens a word's popup from its button", () => {
  render(<KeyView pageKey={pageKey(KEY)} aethyrs={[]} headwords={{}} />);
  const word = screen.getByRole("button", { name: "I have set" });
  fireEvent.click(word);
  expect(word.getAttribute("aria-expanded")).toBe("true");
});

describe("the controls (plan 115, D3)", () => {
  const GD: EnochianKey = {
    ...KEY,
    rows: [
      {
        english: "I have set",
        readings: {
          casaubon1659: { word: "OTHIL" },
          equinox1912no8: { word: "othil" },
        },
      },
    ],
  };

  it("switch the version by pills, and keep the visit's choices from Key to Key", () => {
    const { unmount } = render(
      <KeyView pageKey={pageKey(GD)} aethyrs={[]} headwords={{}} />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Enochian" }));
    const gd = screen.getByRole("button", { name: "Golden Dawn" });
    expect(gd.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(gd);
    expect(gd.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "othil" })).toBeTruthy();
    unmount();
    // The next Key opens as the reader left the last.
    render(<KeyView pageKey={pageKey(GD)} aethyrs={[]} headwords={{}} />);
    expect(
      (screen.getByRole("radio", { name: "Enochian" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(screen.getByRole("button", { name: "othil" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Letters" })).toBeTruthy();
    // No pills in English, where the version changes nothing, nor for a
    // Key with no Golden Dawn reading.
    fireEvent.click(screen.getByRole("radio", { name: "English" }));
    expect(screen.queryByRole("group", { name: "Version" })).toBeNull();
    cleanup();
    render(<KeyView pageKey={pageKey(KEY)} aethyrs={[]} headwords={{}} />);
    fireEvent.click(screen.getByRole("radio", { name: "Enochian" }));
    expect(screen.queryByRole("group", { name: "Version" })).toBeNull();
  });

  it("show Dee's version for a link to a word, whose row is Dee's", () => {
    render(<KeyView pageKey={pageKey(GD)} aethyrs={[]} headwords={{}} />);
    fireEvent.click(screen.getByRole("radio", { name: "Enochian" }));
    fireEvent.click(screen.getByRole("button", { name: "Golden Dawn" }));
    Element.prototype.scrollIntoView = () => {};
    act(() => {
      window.history.replaceState(null, "", "/enochian/keys/4#word-1");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(
      screen.getByRole("button", { name: "Dee" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByRole("button", { name: "OTHIL" })).toBeTruthy();
    window.history.replaceState(null, "", "/");
  });
});

describe("the differences (plan 115, D5)", () => {
  const show = () => {
    const view = keyView(keyByNumber(14)!);
    render(<KeyView {...view} />);
    fireEvent.click(screen.getByRole("radio", { name: "Enochian" }));
    return view;
  };

  it("keep today's signs while off: dotted for uncertain, italics for Crowley's", () => {
    show();
    expect(
      screen.queryByRole("complementary", { name: "Differences" }),
    ).toBeNull();
    expect(document.querySelector("[data-diff]")).toBeNull();
    expect(document.querySelector("[data-uncertain]")).toBeTruthy();
    expect(document.querySelector("[data-crowley]")).toBeTruthy();
  });

  it("mark each word by its categories, the legend counting them from the words", () => {
    const view = show();
    fireEvent.click(screen.getByRole("switch", { name: "Show differences" }));
    const legend = screen.getByRole("complementary", { name: "Differences" });
    const words = [...document.querySelectorAll("[data-differences]")];
    expect(words).toHaveLength(Object.keys(view.differences).length);
    // Each category's count is the words that carry it.
    const items = within(legend).getAllByRole("listitem");
    expect(items.length).toBeGreaterThan(1);
    for (const item of items) {
      const label = item.querySelector("[id]")!;
      const category = label.id.replace("key-diff-", "");
      const carrying = words.filter((word) =>
        word.getAttribute("data-differences")!.split(" ").includes(category),
      );
      expect(item.querySelector(".key-diff-count")?.textContent).toBe(
        String(carrying.length),
      );
      // Each word names its legend items, which a reader hears.
      for (const word of carrying)
        expect(word.getAttribute("aria-describedby")?.split(" ")).toContain(
          label.id,
        );
    }
    // The line is the first category's.
    for (const word of words)
      expect(word.getAttribute("data-differences")).toMatch(
        new RegExp(`^${word.getAttribute("data-diff")}\\b`),
      );
    // Crowley's form keeps its italics.
    expect(
      document.querySelector('[data-diff="crowley"][data-crowley]'),
    ).toBeTruthy();
  });
});

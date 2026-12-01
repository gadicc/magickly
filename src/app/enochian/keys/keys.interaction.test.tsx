// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { EnochianKey } from "magick-data/enochian/keys";
import { afterEach, describe, expect, it } from "vitest";
import { forgetKeyPrefs } from "./KeyControls";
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

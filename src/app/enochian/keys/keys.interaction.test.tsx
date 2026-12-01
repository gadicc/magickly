// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { EnochianKey } from "magick-data/enochian/keys";
import { afterEach, describe, expect, it } from "vitest";
import { pageKey } from "./keyPage";
import Keys, { readAnchor } from "./keys";

afterEach(cleanup);

const KEY: EnochianKey = {
  key: 4,
  sources: [{ work: "casaubon1659", page: 109 }],
  checked: { works: [], covered: [], notCovered: ["x"] },
  rows: [
    { english: "I have set", readings: { casaubon1659: { word: "OTHIL" } } },
  ],
};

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
    // jsdom lays nothing out.
    Element.prototype.scrollIntoView = () => {};
    const { container } = render(
      <Keys keys={[pageKey(KEY)]} aethyrs={[]} headwords={{}} />,
    );
    expect(
      screen
        .getByRole("button", { name: "Key 4" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    const word = screen.getByRole("button", { name: "I have set" });
    expect(word.getAttribute("aria-current")).toBe("location");
    expect(word.className).toContain("key-current");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    window.history.replaceState(null, "", "/");
  });
});

it("follows a link's hash when it changes", () => {
  window.history.replaceState(null, "", "/enochian/keys");
  Element.prototype.scrollIntoView = () => {};
  const { container } = render(
    <Keys keys={[pageKey(KEY)]} aethyrs={[]} headwords={{}} />,
  );
  const header = screen.getByRole("button", { name: "Key 4" });
  expect(header.getAttribute("aria-expanded")).toBe("false");
  act(() => {
    window.history.replaceState(null, "", "/enochian/keys#key-4-word-1");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(header.getAttribute("aria-expanded")).toBe("true");
  expect(
    container.querySelector(".key-current")?.getAttribute("aria-current"),
  ).toBe("location");
  window.history.replaceState(null, "", "/");
});

// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type EnochianKey, keyByNumber } from "magick-data/enochian/keys";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetEntryPopup, useSay } from "../dictionary/EntryPopup";
import { pronounce } from "../pronunciation/pronounce";
import { forgetKeyPrefs } from "./KeyControls";
import { keyView } from "./keyEntries";
import { lookupOf, pageKey } from "./keyPage";
import KeyView, { shownWords, useRespellings } from "./keys";

// The real `pronounce`, watched, so that a test can see it is not called.
vi.mock("../pronunciation/pronounce", async (original) => {
  const real = await original<typeof import("../pronunciation/pronounce")>();
  return { ...real, pronounce: vi.fn(real.pronounce) };
});

afterEach(() => {
  cleanup();
  forgetKeyPrefs();
  forgetEntryPopup();
  vi.mocked(pronounce).mockClear();
});

/** Chooses a pronunciation from the dropdown. */
const choose = (name: string) => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Pronunciation" }));
  fireEvent.click(
    within(screen.getByRole("listbox")).getByRole("option", { name }),
  );
};

const view = (lang: "Enochian" | "Both") =>
  fireEvent.click(screen.getByRole("radio", { name: lang }));

describe("the respellings (plan 115, D4)", () => {
  it("are not computed while the dropdown is Off, nor in English", async () => {
    render(<KeyView {...keyView(keyByNumber(1)!)} />);
    expect(
      screen.queryByRole("combobox", { name: "Pronunciation" }),
    ).toBeNull();
    view("Enochian");
    expect(document.querySelector(".key-said")).toBeNull();
    choose("Off");
    expect(document.querySelector(".key-said")).toBeNull();
    expect(pronounce).not.toHaveBeenCalled();
    choose("Dee · Modern");
    await waitFor(() => expect(pronounce).toHaveBeenCalled());
  });

  it("set each word's reading under it in the Enochian, as pronounce() gives it", async () => {
    const key = keyByNumber(1)!;
    const props = keyView(key);
    render(<KeyView {...props} />);
    view("Enochian");
    choose("Dee · Modern");
    await waitFor(() =>
      expect(document.querySelector(".key-said")?.textContent).not.toBe(""),
    );
    const said = [...document.querySelectorAll(".key-said")].map(
      (one) => one.textContent,
    );
    const shown = props.pageKey.words.filter((word) => word.word);
    for (const index of [0, 1, 2, 10, 40])
      expect(said[index], shown[index].word).toBe(
        pronounce(lookupOf(shown[index])!, "dee-modern")?.respelling ?? "",
      );
  });

  it("are a Said column in Both, empty for a word with no reading", async () => {
    const KEY: EnochianKey = {
      key: 1,
      sources: [],
      checked: { works: [], covered: [], notCovered: ["x"] },
      rows: [
        { english: "I reign", readings: { casaubon1659: { word: "OL" } } },
        {
          english: "beginning",
          readings: { casaubon1659: { word: "" } },
          unspoken: true,
        },
      ],
    };
    render(<KeyView pageKey={pageKey(KEY)} aethyrs={[]} headwords={{}} />);
    view("Both");
    choose("GD · Regardie");
    await waitFor(() =>
      expect(screen.getByRole("columnheader", { name: "Said" })).toBeTruthy(),
    );
    const cells = [...document.querySelectorAll(".key-said-column")].map(
      (cell) => cell.textContent,
    );
    expect(cells).toEqual([pronounce("OL", "gd-regardie")?.respelling, ""]);
  });

  it("read Key 19's Aethyr name in each Aethyr's Call", async () => {
    const { pageKey: call } = keyView(keyByNumber(19)!);
    const slot = call.words.findIndex((_, index) =>
      Object.values(call.aethyrs ?? {}).some((one) => index in one.dee),
    );
    for (const aethyr of [2, 7, 30]) {
      const words = shownWords(call, "dee", aethyr);
      const { result } = renderHook(() => useRespellings(words, "gd-crowley"));
      await waitFor(() => expect(result.current).toBeDefined());
      expect(result.current?.[slot], `Aethyr ${aethyr}`).toBe(
        pronounce(lookupOf(words[slot])!, "gd-crowley")?.respelling,
      );
    }
  });

  it("set the popup's style when chosen, and Off leaves it alone", () => {
    const Style = () => <i data-testid="style">{useSay("dee-modern").style}</i>;
    render(
      <>
        <KeyView {...keyView(keyByNumber(2)!)} />
        <Style />
      </>,
    );
    view("Enochian");
    choose("Off");
    expect(screen.getByTestId("style").textContent).toBe("dee-modern");
    choose("GD · Crowley");
    expect(screen.getByTestId("style").textContent).toBe("gd-crowley");
    choose("Off");
    expect(screen.getByTestId("style").textContent).toBe("gd-crowley");
  });
});

// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import dictionary from "magick-data/enochian/dictionary";
import { type EnochianKey, keyByNumber } from "magick-data/enochian/keys";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetEntryPopup } from "../dictionary/EntryPopup";
import { pronounce } from "../pronunciation/pronounce";
import { clipKey, clipPath } from "../pronunciation/voice/key";
import { VOICES } from "../pronunciation/voice/voices";
import { forgetKeyPrefs } from "./KeyControls";
import { keyView } from "./keyEntries";
import { pageKey } from "./keyPage";
import KeyView from "./keys";

// OL is its own headword; RESTIL is filed under RESTEL, so its respelling
// (RESTIL's) is not what RESTEL's clip says.
const KEY: EnochianKey = {
  key: 1,
  sources: [],
  checked: { works: [], covered: [], notCovered: ["x"] },
  rows: [
    { english: "I reign", readings: { casaubon1659: { word: "OL" } } },
    { english: "and", readings: { casaubon1659: { word: "RESTIL" } } },
  ],
};
const HEADWORDS = { RESTIL: ["RESTEL"] };

const played: string[] = [];
const { createObjectURL, revokeObjectURL } = URL;
/** The clips asked for, each answered when the test says. */
const asked: { url: string; answer: (response: Response) => void }[] = [];

beforeEach(() => {
  played.length = asked.length = 0;
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
    this: HTMLAudioElement,
  ) {
    played.push(this.getAttribute("src") ?? "");
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  // jsdom has no object URLs.
  Object.assign(URL, {
    createObjectURL: () => "blob:clip",
    revokeObjectURL() {},
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url: string) =>
        new Promise((answer) => {
          asked.push({ url, answer });
        }),
    ),
  );
});
afterEach(() => {
  cleanup();
  forgetKeyPrefs();
  forgetEntryPopup();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const choose = (name: string) => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "Pronunciation" }));
  fireEvent.click(
    within(screen.getByRole("listbox")).getByRole("option", { name }),
  );
};
const view = (lang: "Enochian" | "Both") =>
  fireEvent.click(screen.getByRole("radio", { name: lang }));
const show = async (style = "GD · Regardie") => {
  render(<KeyView pageKey={pageKey(KEY)} aethyrs={[]} headwords={HEADWORDS} />);
  view("Both");
  choose(style);
  return screen.findByRole("button", { name: "Hear OL" });
};
const pathFor = async (word: string, style: "gd-regardie") =>
  clipPath(
    VOICES[0],
    style,
    word,
    await clipKey(VOICES[0], pronounce(word, style)?.ipa ?? ""),
  );
const note = () => document.querySelector(".key-say-note") as HTMLElement;

describe("the Keys' speakers (plan 115, D4)", () => {
  it("show only in Both with a pronunciation, and only for a headword", async () => {
    render(
      <KeyView pageKey={pageKey(KEY)} aethyrs={[]} headwords={HEADWORDS} />,
    );
    view("Both");
    expect(screen.queryByRole("button", { name: /^Hear / })).toBeNull();
    choose("Dee · Modern");
    await screen.findByRole("button", { name: "Hear OL" });
    // RESTIL has its respelling, but no speaker.
    const restil = document.querySelectorAll(".key-said-column")[1];
    expect(restil.textContent).not.toBe("");
    expect(within(restil as HTMLElement).queryByRole("button")).toBeNull();
    expect(note().textContent).toContain(
      "The speakers play a synthetic voice, George, reading the words in this style.",
    );
    // Not under the words in the Enochian view, and none with it Off.
    view("Enochian");
    expect(screen.queryByRole("button", { name: /^Hear / })).toBeNull();
    expect(note()).toBeNull();
    view("Both");
    choose("Off");
    expect(screen.queryByRole("button", { name: /^Hear / })).toBeNull();
    expect(note()).toBeNull();
  });

  it("plays the word's clip in the style, and a second press stops it", async () => {
    const speaker = await show();
    fireEvent.click(speaker);
    // The player is unlocked in the tap.
    expect(played).toEqual([""]);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].url).toBe(await pathFor("OL", "gd-regardie"));
    expect(speaker.getAttribute("aria-busy")).toBe("true");
    asked[0].answer(new Response(new Uint8Array(4)));
    await waitFor(() => expect(played).toEqual(["", "blob:clip"]));
    await waitFor(() =>
      expect(speaker.getAttribute("aria-label")).toBe("Stop"),
    );
    const pause = vi.mocked(HTMLMediaElement.prototype.pause);
    pause.mockClear();
    fireEvent.click(speaker);
    expect(pause).toHaveBeenCalled();
    expect(speaker.getAttribute("aria-label")).toBe("Hear OL");
    expect(asked).toHaveLength(1);
  });

  it("goes idle when another speaker takes the player, and can't stop it", async () => {
    const two: EnochianKey = {
      ...KEY,
      rows: [
        KEY.rows[0],
        { english: "over you", readings: { casaubon1659: { word: "SONF" } } },
      ],
    };
    render(<KeyView pageKey={pageKey(two)} aethyrs={[]} headwords={{}} />);
    view("Both");
    choose("GD · Regardie");
    const ol = await screen.findByRole("button", { name: "Hear OL" });
    fireEvent.click(ol);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(ol.getAttribute("aria-label")).toBe("Stop");
    // SONF takes the player while OL's clip is still on its way.
    fireEvent.click(screen.getByRole("button", { name: "Hear SONF" }));
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(ol.getAttribute("aria-label")).toBe("Hear OL");
    asked[1].answer(new Response(new Uint8Array(4)));
    await waitFor(() => expect(played.at(-1)).toBe("blob:clip"));
    // OL's late clip is not played over it.
    asked[0].answer(new Response(new Uint8Array(4)));
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: /^(Stop|Hear SONF)$/ }),
      ).toHaveLength(1),
    );
    expect(played.filter((src) => src === "blob:clip")).toHaveLength(1);
    expect(ol.getAttribute("aria-label")).toBe("Hear OL");
  });

  it("speaks only dictionary headwords on a real Key's page", async () => {
    render(<KeyView {...keyView(keyByNumber(1)!)} />);
    view("Both");
    choose("GD · Regardie");
    const buttons = await screen.findAllByRole("button", { name: /^Hear / });
    // The say route answers only a headword (plan 113, I1).
    const words = buttons.map((one) =>
      (one.getAttribute("aria-label") ?? "").slice("Hear ".length),
    );
    expect(words.length).toBeGreaterThan(70);
    for (const word of words)
      expect(Object.hasOwn(dictionary, word)).toBe(true);
  });

  it("says a refusal in the page's status line", async () => {
    const speaker = await show();
    const status = within(note()).getByRole("status");
    expect(status.textContent).toBe("");
    fireEvent.click(speaker);
    await waitFor(() => expect(asked).toHaveLength(1));
    asked[0].answer(new Response(null, { status: 429 }));
    await waitFor(() =>
      expect(status.textContent).toBe(
        "Too many new clips today. Try again after midnight UTC.",
      ),
    );
    expect(speaker.getAttribute("aria-label")).toBe("Hear OL");
    // A new press clears it.
    fireEvent.click(speaker);
    expect(status.textContent).toBe("");
    // Its fetch follows the key's hash: let it land here, not in the next test.
    await waitFor(() => expect(asked).toHaveLength(2));
  });

  it("clears a refusal when the style changes", async () => {
    const speaker = await show();
    fireEvent.click(speaker);
    await waitFor(() => expect(asked).toHaveLength(1));
    asked[0].answer(new Response(null, { status: 429 }));
    await waitFor(() =>
      expect(within(note()).getByRole("status").textContent).not.toBe(""),
    );
    choose("Dee · Modern");
    await screen.findByRole("button", { name: "Hear OL" });
    expect(within(note()).getByRole("status").textContent).toBe("");
  });
});

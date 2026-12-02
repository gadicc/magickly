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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { USES_URL } from "../dictionary/InTheKeys";
import { SPELLINGS_URL } from "../dictionary/OtherSpellings";
import { forgetHints, HINTS_URL } from "./hints/load";
import { buildKeysTable } from "./keysTable";
import { TRANSLATOR_LIMITATIONS } from "./limitations";
import { forgetTranslator } from "./load";
import { KEYS_TABLE_URL } from "./lookup";
import { lookupRuleNotes } from "./ruleNotes.server";
import { MAX_WORDS } from "./tokens";
import Translator from "./translator";

// The AI reading's offer reads the session; these tests never sign in.
vi.mock("@/auth/client", () => ({
  useSession: () => ({ data: null, isPending: false }),
}));

// Each test builds the translator afresh, which on a loaded CI shard takes
// a few seconds; the 1s default for `waitFor` failed there (run 44694366508).
configure({ asyncUtilTimeout: 5_000 });

const PATH = "/enochian/translate";
const TABLE = buildKeysTable();
const notes = lookupRuleNotes();

/** Every request the page made: its URL and anything sent with it. */
let requests: { url: string; init?: RequestInit }[] = [];
/**
 * Serves the real slim Keys table, as the route does, and an empty hint
 * table (`hints.interaction.test.tsx` tests the hints).
 */
function serveTable(fail = false) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      if (fail) return new Response("", { status: 503 });
      if (String(url) === KEYS_TABLE_URL) return Response.json(TABLE);
      if (String(url) === USES_URL) return Response.json({});
      if (String(url) === HINTS_URL) return Response.json({ hints: [] });
      return new Response("", { status: 404 });
    }),
  );
}

beforeEach(() => {
  window.history.replaceState(null, "", PATH);
  requests = [];
  forgetTranslator();
  forgetHints();
  serveTable();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// An open sheet hides the rest of the page from assistive technology.
const latinBox = () =>
  screen.getByRole("textbox", {
    name: "English or Latin letters",
    hidden: true,
  }) as HTMLTextAreaElement;
const type = (text: string) =>
  fireEvent.change(latinBox(), { target: { value: text } });
const results = () => screen.getByRole("region", { name: "Word by word" });
const output = () =>
  screen.getByRole("region", { name: "Translation", hidden: true });
/** The language row: the source, then the target. */
const languages = () =>
  [...document.querySelectorAll(".tr-langs .tr-lang")].map(
    (one) => one.textContent,
  );
/** What the output box's status lines say. */
const statuses = () =>
  within(output())
    .getAllByRole("status")
    .map((one) => one.textContent)
    .filter(Boolean);
const swap = () =>
  fireEvent.click(screen.getByRole("button", { name: "Swap languages" }));
const dir = () => new URLSearchParams(window.location.hash.slice(1)).get("dir");
/** Each tile's words, as shown. */
const tiles = () =>
  within(results())
    .queryAllByRole("listitem")
    .filter((item) => item.classList.contains("tr-tile"))
    .map((item) => item.textContent ?? "");
/** The limitations shown, each once. */
const limitations = () =>
  [...results().querySelectorAll(".tr-limits li")].map(
    (item) => item.textContent,
  );
/** The output box's Latin line. */
const latin = () => output().querySelector(".tr-latin")?.textContent;
const liveRegion = (container: HTMLElement) =>
  container.querySelector('[aria-live="polite"]')?.textContent;

/** Renders the page with a fragment, as a shared link would arrive. */
function arrive(hash = "") {
  window.history.replaceState(null, "", `${PATH}${hash}`);
  return render(<Translator notes={notes} />);
}

describe("the translator page (plan 081, step E)", () => {
  it("translates a shared link's text on a cold load", async () => {
    arrive("#q=the%20house%20of%20God");
    await waitFor(() => expect(tiles().length).toBe(2));
    expect(latinBox().value).toBe("the house of God");
    // One box for the text: the script is shown, not typed in.
    expect(screen.getAllByRole("textbox", { hidden: true })).toHaveLength(1);
    const [house, god] = tiles();
    expect(house).toMatch(/^SALMAN.*the house.*Key 11\.16/);
    expect(god).toMatch(/^MAD.*of God.*Key 13\.18/);
    // MAD has rivals, offered on the tile.
    expect(god).toContain("2 other forms");
    expect(languages()).toEqual(["English (detected)", "Enochian"]);
  });

  it("fetches the Keys table once, lazily, carrying nothing of the text", async () => {
    const { container } = arrive();
    // Nothing is fetched for a reader who hasn't typed.
    await act(async () => {});
    expect(requests).toEqual([]);
    type("over you");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    type("I reign over you");
    await waitFor(() => expect(liveRegion(container)).toMatch(/3 forms/));
    // The hint table comes with the first English result, whatever it
    // holds (plan 081, S11).
    expect(requests.map((one) => one.url)).toEqual([KEYS_TABLE_URL, HINTS_URL]);
    // Only the origin as its referrer, wherever the page is loaded from.
    expect(requests[0].init?.referrerPolicy).toBe("origin");
  });

  it("sends no text anywhere: no request carries it, nor the query string", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const beacon = vi.fn(() => true);
    vi.stubGlobal("navigator", { ...navigator, sendBeacon: beacon });
    const xhr = vi.spyOn(XMLHttpRequest.prototype, "open");
    arrive();
    type("secret words of power");
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    await waitFor(() => expect(tiles().length).toBeGreaterThan(0));
    // Open a tile: the entry's "In the Keys" and "Other spellings" fetch
    // their maps, also blind; the result fetches the whole hint table,
    // blind too.
    fireEvent.click(results().querySelector(".tr-open") as HTMLElement);
    await waitFor(() => expect(requests.length).toBe(4));
    for (const { url, init } of requests) {
      expect([KEYS_TABLE_URL, USES_URL, SPELLINGS_URL, HINTS_URL]).toContain(
        url,
      );
      expect(url).not.toMatch(/secret|power|\?/);
      expect(init?.body).toBeUndefined();
    }
    expect(beacon).not.toHaveBeenCalled();
    expect(xhr).not.toHaveBeenCalled();
    xhr.mockRestore();
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("#q=secret+words+of+power");
  });

  it("keeps any character the text holds through the fragment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const text = "fire & light #1 + water\nof God?";
    arrive();
    type(text);
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    const hash = window.location.hash;
    expect(hash).toMatch(/^#q=/);
    expect(new URLSearchParams(hash.slice(1)).get("q")).toBe(text);
    // A shared link with that fragment gives the same text back.
    cleanup();
    arrive(hash);
    await waitFor(() => expect(latinBox().value).toBe(text));
  });

  it("goes Back and Forward through texts the URL held", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    arrive();
    type("light");
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#q=light");
    // A link to another text: a history entry of its own.
    act(() => {
      window.location.hash = "#q=house";
    });
    await waitFor(() => expect(latinBox().value).toBe("house"));
    act(() => window.history.back());
    await waitFor(() => expect(latinBox().value).toBe("light"));
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#q=light");
    act(() => window.history.forward());
    await waitFor(() => expect(latinBox().value).toBe("house"));
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#q=house");
  });

  it("leaves the text alone for an in-page anchor", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    arrive("#q=house");
    await waitFor(() => expect(latinBox().value).toBe("house"));
    act(() => {
      window.location.hash = "#translator-text";
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(latinBox().value).toBe("house");
    // Nor is the anchor overwritten until the text changes.
    expect(window.location.hash).toBe("#translator-text");
  });

  it("cancels a pending write when an anchor is followed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    arrive();
    type("abcd");
    act(() => {
      window.location.hash = "#translator-text";
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#translator-text");
    expect(latinBox().value).toBe("abcd");
    // Typing away and back to the same text is a change: it is written.
    type("abcde");
    type("abcd");
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#q=abcd");
  });

  it("keeps a link to an anchor as it is", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    arrive("#translator-text");
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#translator-text");
    expect(latinBox().value).toBe("");
  });

  it("cancels a pending write on Back to an entry with the same fragment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    arrive("#q=house");
    await waitFor(() => expect(latinBox().value).toBe("house"));
    // History: house, light, house.
    act(() => {
      window.location.hash = "#q=light";
    });
    await waitFor(() => expect(latinBox().value).toBe("light"));
    act(() => {
      window.location.hash = "#q=house";
    });
    await waitFor(() => expect(latinBox().value).toBe("house"));
    type("house of God");
    act(() => window.history.go(-2));
    await waitFor(() => expect(latinBox().value).toBe("house"));
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#q=house");
    // The entries are as they were.
    act(() => window.history.forward());
    await waitFor(() => expect(latinBox().value).toBe("light"));
    expect(window.location.hash).toBe("#q=light");
  });

  it("treats a text with no words as no result", async () => {
    const { container } = arrive("#q=%3F%20...%20!");
    await waitFor(() => expect(requests).toHaveLength(1));
    await waitFor(() =>
      expect(
        screen.getByText(
          "Type a word or a sentence, in English or in Enochian.",
        ),
      ).toBeTruthy(),
    );
    expect(results().textContent).toBe("");
    expect(screen.queryByRole("note")).toBeNull();
    expect(liveRegion(container)).toBe("");
  });

  it("keeps the text in the fragment without a history entry per keystroke", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    arrive();
    const length = window.history.length;
    type("light");
    type("light of");
    expect(window.location.hash).toBe("");
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#q=light+of");
    expect(window.location.pathname).toBe(PATH);
    expect(window.history.length).toBe(length);
  });

  it("follows the fragment when it changes", async () => {
    arrive();
    act(() => {
      window.location.hash = "#q=SALMAN";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await waitFor(() => expect(latinBox().value).toBe("SALMAN"));
    await waitFor(() =>
      expect(languages()).toEqual(["Enochian (detected)", "English"]),
    );
  });

  it("names the languages, the source detected until the reader swaps", async () => {
    arrive();
    // Nothing typed: English into Enochian, the lookup's tie, not a guess.
    expect(languages()).toEqual(["English", "Enochian"]);
    expect(output().textContent).toBe(
      "Type a word or a sentence, in English or in Enochian.",
    );
    type("OL SONF VORSG");
    await waitFor(() =>
      expect(languages()).toEqual(["Enochian (detected)", "English"]),
    );
  });

  it("swaps as Google's does: the output into the box, the direction in the fragment", async () => {
    arrive("#q=I%20reign%20over%20you%2C%20says%20the%20God%20of%20justice.");
    await waitFor(() =>
      expect(output().querySelector(".tr-latin")?.textContent).toBe(
        "OL SONF VORSG, GOHO IAD BALT",
      ),
    );
    swap();
    expect(latinBox().value).toBe("OL SONF VORSG, GOHO IAD BALT");
    // Written at once, not after the pause.
    expect(dir()).toBe("enochian");
    expect(new URLSearchParams(window.location.hash.slice(1)).get("q")).toBe(
      "OL SONF VORSG, GOHO IAD BALT",
    );
    expect(languages()).toEqual(["Enochian", "English"]);
    await waitFor(() =>
      expect(output().querySelector(".tr-out-text")?.textContent).toBe(
        "I Raign over you, saith the God of Justice",
      ),
    );
    expect(
      screen.getByRole("heading", { name: "Word by word: Enochian → English" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", {
        name: "Word by word: English → Enochian",
      }),
    ).toBeNull();
    // And back: the English goes in, read as English.
    swap();
    expect(latinBox().value).toBe("I Raign over you, saith the God of Justice");
    expect(dir()).toBe("english");
    expect(languages()).toEqual(["English", "Enochian"]);
  });

  it("moves clean text: the reader's own word, never a placeholder, and back", async () => {
    const { container } = arrive("#q=torzu%20gohe%20L");
    await waitFor(() =>
      expect(output().querySelector(".tr-out-text")?.textContent).toBe(
        "Arise [gohe?] of the first",
      ),
    );
    swap();
    expect(latinBox().value).toBe("Arise gohe of the first");
    expect(dir()).toBe("english");
    // The live region says the new direction.
    await waitFor(() =>
      expect(liveRegion(container)).toMatch(
        /^Reading English into Enochian\. English into Enochian: /,
      ),
    );
    // Its gap shown in the box, but not moved back.
    await waitFor(() =>
      expect(output().querySelector(".tr-latin")?.textContent).toBe(
        "TORZU ‘gohe’ (no form) L",
      ),
    );
    swap();
    expect(latinBox().value).toBe("TORZU L");
    expect(dir()).toBe("enochian");
    await waitFor(() =>
      expect(liveRegion(container)).toMatch(
        /^Reading Enochian into English\. /,
      ),
    );
  });

  it("moves an English sentence's forms without its gaps, keeping the pauses", async () => {
    arrive("#q=light%20of%20master%2C%20and%20fire");
    await waitFor(() =>
      expect(output().querySelector(".tr-latin")?.textContent).toBe(
        "OLPIRT ‘master’ (no form), OD PRGE",
      ),
    );
    swap();
    expect(latinBox().value).toBe("OLPIRT, OD PRGE");
    await waitFor(() =>
      expect(output().querySelector(".tr-out-text")?.textContent).toBe(
        "light, And with the fire",
      ),
    );
    swap();
    expect(latinBox().value).toBe("light, And with the fire");
    expect(dir()).toBe("english");
  });

  it("reads the text afresh at the swap, never a translation still to catch up", async () => {
    arrive("#q=light%20of%20master%2C%20and%20fire");
    await waitFor(() =>
      expect(output().querySelector(".tr-latin")?.textContent).toBe(
        "OLPIRT ‘master’ (no form), OD PRGE",
      ),
    );
    const button = screen.getByRole("button", { name: "Swap languages" });
    // Two presses before the deferred results render, as in a browser:
    // dispatched outside `act` (Testing Library's `fireEvent` wraps each in
    // one), each press rendered in the microtask after it, the deferred
    // work left for a later task.
    const press = async () => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    };
    await press();
    await press();
    await act(async () => {});
    expect(latinBox().value).toBe("light, And with the fire");
    expect(dir()).toBe("english");
    // Typed and swapped at once: the new text moves, not the old one's.
    const box = latinBox();
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    setValue?.call(box, "light of God");
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
    await press();
    await act(async () => {});
    expect(latinBox().value).toBe("OLPIRT MAD");
    expect(dir()).toBe("enochian");
  });

  it("goes Back and Forward across a swap, each entry with its direction", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    arrive("#q=house");
    await waitFor(() => expect(latin()).toBe("SALMAN"));
    // A link to another text: a history entry of its own, then swapped.
    // The swap replaces that entry, as typing does.
    act(() => {
      window.location.hash = "#q=light%20of%20God";
    });
    await waitFor(() => expect(latin()).toBe("OLPIRT MAD"));
    swap();
    expect(window.location.hash).toBe("#q=OLPIRT+MAD&dir=enochian");
    act(() => window.history.back());
    await waitFor(() => expect(latinBox().value).toBe("house"));
    // The earlier entry's own direction: guessed, not the swap's.
    expect(languages()).toEqual(["English (detected)", "Enochian"]);
    await waitFor(() => expect(latin()).toBe("SALMAN"));
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#q=house");
    act(() => window.history.forward());
    await waitFor(() => expect(latinBox().value).toBe("OLPIRT MAD"));
    expect(languages()).toEqual(["Enochian", "English"]);
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(dir()).toBe("enochian");
  });

  it("swaps only the direction when there is nothing to move", async () => {
    arrive("#q=the");
    await waitFor(() =>
      expect(output().textContent).toBe(
        "No Enochian here: each word is left out by rule.",
      ),
    );
    swap();
    expect(latinBox().value).toBe("the");
    expect(dir()).toBe("enochian");
  });

  it("guesses the direction again when typing empties the box", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    arrive("#q=DSSALMAN&dir=enochian");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    type("");
    expect(languages()).toEqual(["English", "Enochian"]);
    type("house");
    await waitFor(() =>
      expect(languages()).toEqual(["English (detected)", "Enochian"]),
    );
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.hash).toBe("#q=house");
  });

  it("says the direction is guessed while the Keys load, and for a text with no words", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    arrive("#q=house");
    expect(await screen.findByText("Loading the Keys…")).toBeTruthy();
    expect(languages()).toEqual(["English (detected)", "Enochian"]);
    cleanup();
    forgetTranslator();
    serveTable();
    arrive("#q=%3F");
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(languages()).toEqual(["English (detected)", "Enochian"]);
  });

  it("clears the text and guesses the direction again", async () => {
    arrive("#q=DSSALMAN&dir=enochian");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Clear the text" }));
    expect(latinBox().value).toBe("");
    expect(window.location.hash).toBe("");
    expect(languages()).toEqual(["English", "Enochian"]);
    expect(screen.queryByRole("button", { name: "Clear the text" })).toBeNull();
  });

  it("counts the words against the cap", async () => {
    arrive();
    expect(document.querySelector(".tr-count")?.textContent).toBe(
      "0 / 500 words",
    );
    // The box is described by its count.
    const count = document.querySelector(".tr-count") as HTMLElement;
    expect(latinBox().getAttribute("aria-describedby")).toBe(count.id);
    expect(count.classList.contains("tr-over")).toBe(false);
    type("fire, and light!");
    expect(document.querySelector(".tr-count")?.textContent).toBe(
      "3 / 500 words",
    );
  });

  it("reads a chosen direction from a shared link", async () => {
    arrive("#q=DSSALMAN&dir=enochian");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    expect(languages()).toEqual(["Enochian", "English"]);
  });

  it("shows both readings for a short input that scores both ways", async () => {
    arrive("#q=I");
    await waitFor(() => expect(tiles()).toHaveLength(2));
    expect(languages()).toEqual(["English (detected)", "Enochian"]);
    const headings = within(results())
      .getAllByRole("heading", { level: 2 })
      .map((one) => one.textContent);
    expect(headings).toEqual([
      "Word by word: English → Enochian",
      "Word by word: Enochian → English",
    ]);
    expect(tiles()).toEqual([
      expect.stringMatching(/^OL.*I.*Key 1\.1.*by rule.*rule G21/),
      expect.stringMatching(/^I.*is.*Key 1\.13/),
    ]);
    // The swap reads the same text the other way, as the switch did.
    swap();
    expect(latinBox().value).toBe("I");
    expect(window.location.hash).toBe("#q=I&dir=enochian");
    await waitFor(() =>
      expect(
        within(results()).getAllByRole("heading", { level: 2 }),
      ).toHaveLength(1),
    );
    expect(languages()).toEqual(["Enochian", "English"]);
  });

  it("announces a short summary in a polite live region, once typing pauses", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { container } = arrive("#q=the%20light%20of%20God%20and%20master");
    await waitFor(() =>
      expect(liveRegion(container)).toBe(
        "English into Enochian: 3 forms, 1 word left out by rule, 1 gap.",
      ),
    );
    type("the light of God and master and");
    type("the light of God and master and fire");
    await waitFor(() => expect(tiles()).toHaveLength(7));
    // Not yet: the region waits for the same pause as the URL.
    expect(liveRegion(container)).toBe(
      "English into Enochian: 3 forms, 1 word left out by rule, 1 gap.",
    );
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(liveRegion(container)).toBe(
      "English into Enochian: 5 forms, 1 word left out by rule, 1 gap.",
    );
  });
});

// 500 tiles took over 5s to render on CI (run 44694366508).
describe("a long paste", { timeout: 15_000 }, () => {
  it("reads only the first 500 words, says so, and keeps all in the fragment", async () => {
    const { container } = arrive();
    const text = `${Array(MAX_WORDS).fill("light").join(" ")} master`;
    type(text);
    await waitFor(() => expect(tiles()).toHaveLength(MAX_WORDS));
    expect(tiles().join(" ")).not.toContain("master");
    expect(screen.getByText("Only the first 500 words are read.").tagName).toBe(
      "P",
    );
    await waitFor(() =>
      expect(liveRegion(container)).toMatch(
        /^English into Enochian: .* Only the first 500 words are read\.$/,
      ),
    );
    expect(new URLSearchParams(window.location.hash.slice(1)).get("q")).toBe(
      text,
    );
    // The count stands out past the cap.
    expect(document.querySelector(".tr-count.tr-over")?.textContent).toBe(
      "501 / 500 words",
    );
    // Cut at the cap, the swap moves nothing: the text stays, read the
    // other way.
    swap();
    expect(latinBox().value).toBe(text);
    expect(dir()).toBe("enochian");
    // Up to the cap, nothing is said.
    type(Array(MAX_WORDS).fill("light").join(" "));
    await waitFor(() =>
      expect(
        screen.queryByText("Only the first 500 words are read."),
      ).toBeNull(),
    );
  });
});

describe("English into Enochian (decisions 5 and 17)", () => {
  it("reads a superlative as its base, a near match with no rule", async () => {
    arrive("#q=greatest");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    const [greatest] = tiles();
    expect(greatest).toMatch(/^DRILPA.*near match: read as “great”/);
    expect(greatest).not.toContain("rule G16");
  });

  it("marks a lone am as carrying its I", async () => {
    arrive("#q=I%20really%20am");
    await waitFor(() => expect(tiles()).toHaveLength(3));
    expect(tiles()[2]).toMatch(/^ZIR.*carries “I”/);
  });

  it("puts the tiles first, then the notice and the limitations", async () => {
    arrive("#q=house");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    const note = screen.getByRole("note");
    expect(note.textContent).toMatch(/^No one who reads Enochian has reviewed/);
    expect(note.textContent).toContain("a gap is a word we have no form for");
    expect(limitations()).toEqual(TRANSLATOR_LIMITATIONS.lookup);
    // The tiles, then the notice, then the limitations (layout A, so the
    // words show under the boxes without a scroll).
    const tile = results().querySelector(".tr-tile") as HTMLElement;
    const limit = results().querySelector(".tr-limits li") as HTMLElement;
    expect(
      tile.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      note.compareDocumentPosition(limit) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows the limitations once, whichever way it reads", async () => {
    arrive("#q=SALMAN");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    expect(screen.queryByRole("note")).toBeNull();
    expect(limitations()).toEqual(TRANSLATOR_LIMITATIONS.lookup);
    // After the tiles when reading Enochian.
    const tile = results().querySelector(".tr-tile") as HTMLElement;
    const limits = results().querySelector(".tr-limits") as HTMLElement;
    expect(
      tile.compareDocumentPosition(limits) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    cleanup();
    // Both ways: once, beside the notice.
    arrive("#q=I");
    await waitFor(() => expect(tiles()).toHaveLength(2));
    expect(limitations()).toEqual(TRANSLATOR_LIMITATIONS.lookup);
  });

  it("shows rule chips for words left out, opening the note", async () => {
    arrive("#q=the%20light");
    await waitFor(() => expect(tiles()).toHaveLength(2));
    expect(tiles()[0]).toMatch(/^left out.*the.*rule G4/);
    const chip = screen.getByRole("button", {
      name: "Rule G4, There are no articles",
    });
    expect(chip.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(chip);
    const popover = await screen.findByRole("dialog", {
      name: "G4. There are no articles",
    });
    expect(popover.textContent).toContain(
      'Enochian has no word for "the", "a" or "an".',
    );
    expect(popover.textContent).toContain(
      "Sources: Laycock (Weiser, 2001), p. 43;",
    );
    fireEvent.keyDown(popover, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("marks a moved possessive and a verb read plain, each with its rule", async () => {
    arrive("#q=his%20son%20came");
    await waitFor(() => expect(tiles()).toHaveLength(3));
    const [son, his, came] = tiles();
    expect(son).toMatch(/^NOR/);
    expect(his).toMatch(
      /^TOX.*his.*by rule.*rule G22.*moved after its noun.*rule G22/,
    );
    expect(came).toMatch(/^NIIS.*came.*read as “come”.*rule G16/);
    fireEvent.click(
      screen.getByRole("button", { name: /^Rule G16, Most verbs/ }),
    );
    expect((await screen.findByRole("dialog")).textContent).toContain(
      "a verb usually has one form",
    );
  });

  it("shows a gap with its nearest forms, each with its source", async () => {
    arrive("#q=master");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    const [gap] = within(results())
      .getAllByRole("listitem")
      .filter((item) => item.classList.contains("tr-gap"));
    expect(gap.textContent).toMatch(/^no formmaster.*nearest:.*GEIAD/);
    const geiad = within(gap).getByRole("button", { name: "GEIAD" });
    expect(geiad.nextSibling?.textContent).toMatch(/^Key \d+\.\d+/);
    // A nearest form opens its entry.
    fireEvent.click(geiad);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "GEIAD" })).toBeTruthy();
  });

  it("lists a form's alternatives, each with its source", async () => {
    arrive("#q=fire");
    await waitFor(() => expect(tiles().length).toBeGreaterThan(0));
    expect(tiles()[0]).toMatch(
      /^PRGE.*fire.*dictionary, EMPM.*also in the Keys/,
    );
    fireEvent.click(screen.getByRole("button", { name: "3 other forms" }));
    const list = await screen.findByRole("dialog", {
      name: "Other forms for “fire”",
    });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "BITOMdictionary, EMPM",
      "IALPIRGAHdictionary, WE",
      "MALPRGdictionary, WE",
    ]);
  });

  it("opens a tile's entry in a sheet on a phone", async () => {
    arrive("#q=the%20house");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    // The tile's respelling is shown, but its name stays short.
    const tile = screen.getByRole("button", { name: /^SALMAN/ });
    const said = tile.querySelector(".tr-said")?.textContent ?? "";
    expect(said).toMatch(/^Said: sah-/);
    expect(screen.queryByRole("button", { name: /Said|sah-/ })).toBeNull();
    fireEvent.click(tile);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "SALMAN" })).toBeTruthy();
    // The entry gives the respelling instead.
    expect(sheet.textContent).toContain(
      `Respelled: ${said.slice("Said: ".length)}`,
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens an entry in the pane on a wide screen", async () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("min-width"),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      arrive("#q=the%20house");
      await waitFor(() => expect(tiles()).toHaveLength(1));
      fireEvent.click(screen.getByRole("button", { name: /^SALMAN/ }));
      expect(
        await screen.findByRole("heading", { name: "SALMAN" }),
      ).toBeTruthy();
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      window.matchMedia = matchMedia;
    }
  });
});

describe("Enochian into English (decisions 13–17)", () => {
  it("gives Dee's own English for a run of his lines", async () => {
    arrive("#q=OL%20SONF%20VORSG");
    await waitFor(() => expect(tiles()).toHaveLength(3));
    const line = within(results()).getByText("I Raign over you");
    expect(line.closest(".tr-line")?.textContent).toBe(
      "Dee’s own English: I Raign over you",
    );
  });

  it("marks our division of Dee's English by text, with a label", async () => {
    arrive("#q=BALT%20ZIRDO");
    await waitFor(() => expect(tiles()).toHaveLength(2));
    const line = results().querySelector(".tr-line");
    expect(line?.textContent).toBe(
      "word by word: of Justice ‹I am› (our division of Dee’s English)",
    );
    // The tile marks it too.
    expect(tiles()[1]).toContain("‹I am›");
  });

  it("tags the word-by-word stretch of a mixed line", async () => {
    arrive("#q=OL%20SONF%20VORSG%20BALT");
    await waitFor(() => expect(tiles()).toHaveLength(4));
    const line = results().querySelector(".tr-line");
    expect(line?.textContent).toBe(
      "Dee’s own English, and word by word where marked: I Raign over you word by word: of Justice",
    );
  });

  it("marks a split with the rule that made it, opening the rule", async () => {
    arrive("#q=DSSALMAN&dir=enochian");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    expect(tiles()[0]).toMatch(/^DS.*which.*SALMAN.*split by rule.*rule G26/);
    fireEvent.click(
      screen.getByRole("button", { name: /^Rule G26, Small words/ }),
    );
    expect((await screen.findByRole("dialog")).textContent).toContain(
      "G26. Small words join the next word",
    );
  });

  it("labels Leitch's spellings with his page", async () => {
    arrive("#q=PRGEL");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    expect(tiles()[0]).toMatch(/^PURGEL.*Leitch’s spelling, vol\. II p\. 432/);
  });

  it("says a word is not in our data, with the nearest spellings", async () => {
    arrive("#q=SALMANX&dir=enochian");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    expect(tiles()[0]).toMatch(
      /^SALMANXnot in our datanearest spellings: .*SALMAN/,
    );
    expect(results().querySelector(".tr-line")?.textContent).toBe(
      "word by word: [SALMANX?] (not in our data)",
    );
  });

  it("opens a word only in the Keys at its rows", async () => {
    // ZOMDV was one until the Keys' table read it as ZOMD (plan 114).
    arrive("#q=PIAMOL");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /^PIAMOL/ }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "PIAMOL" })).toBeTruthy();
    expect(sheet.textContent).toContain(
      "This word is in Dee’s Keys but not in our dictionary.",
    );
    // Dee's English there is our division of it: marked, not quoted.
    expect(sheet.querySelector(".entry-quote")?.textContent).toMatch(
      /^‹.+› \(our division of Dee’s English\)$/,
    );
    const link = within(sheet).getAllByRole("link")[0];
    expect(link.getAttribute("href")).toMatch(
      /^\/enochian\/keys\/\d+#word-\d+$/,
    );
  });
});

describe("the output box", () => {
  const script = () => output().querySelector(".tr-box-script");
  const respelling = () =>
    output().querySelector(".tr-respelling")?.textContent;

  it("gives English into Enochian three ways, with the text's pauses and a gap", async () => {
    arrive("#q=light%20of%20master%2C%20and%20fire");
    // A screen reader hears the gap as having no form, after its English.
    await waitFor(() =>
      expect(latin()).toBe("OLPIRT ‘master’ (no form), OD PRGE"),
    );
    const heard = output().querySelector(".tr-latin span");
    expect(heard?.textContent).toBe(" (no form)");
    expect((heard as HTMLElement).style.position).toBe("absolute");
    // The tiles in order, a chip left out and the gap as its English.
    const forms = [...results().querySelectorAll(".tr-tile .tr-form")]
      .map((form) => form.textContent)
      .filter((form) => form !== "left out")
      .map((form) => (form === "no form" ? "‘master’" : form));
    expect(forms).toEqual(["OLPIRT", "‘master’", "OD", "PRGE"]);
    expect(latin()?.replace(/ \(no form\)|[,.]/g, "")).toBe(forms.join(" "));
    // The same line in the script, which the font draws right to left,
    // the gap as "…" since it can't draw English.
    expect(script()?.textContent).toBe("OLPIRT …, OD PRGE");
    expect(script()?.getAttribute("aria-hidden")).toBe("true");
    // Respelled as the speaker says it: the gap a comma, unsaid.
    expect(respelling()).toBe("Said: oh-lah-pee-ray-tah, oh-dah pay-ray-jay");
    expect(
      within(output()).getByRole("button", {
        name: "Hear the Enochian translation",
      }),
    ).toBeTruthy();
  });

  it("gives Enochian into English as one line, word by word, said to be so", async () => {
    arrive("#q=Micma%2C%20goho%20Piad%2C%20zir%20comselh");
    await waitFor(() =>
      expect(output().querySelector(".tr-out-text")?.textContent).toBe(
        "behold, saith your God, I am a Circle",
      ),
    );
    expect(output().textContent).toContain(
      "Word by word from Dee’s Keys and the dictionary: not a sentence.",
    );
    // The reader's Enochian, in the script and respelled, under the box.
    const input = latinBox().parentElement as HTMLElement;
    expect(input.querySelector(".tr-box-script")?.textContent).toBe(
      "Micma, goho Piad, zir comselh",
    );
    expect(input.querySelector(".tr-respelling")?.textContent).toBe(
      "Said: mee-kah-mah, goh-hoh pee-ah-dah, zoh-dee-ray koh-may-say-lah-hay",
    );
    expect(
      within(input).getByRole("button", { name: "Hear your Enochian" }),
    ).toBeTruthy();
    // Each tile respells the reader's word.
    expect(tiles()[0]).toMatch(/mee-kah-mah$/);
  });

  it("copies the output", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    arrive("#q=the%20house%20of%20God");
    await waitFor(() => expect(latin()).toBe("SALMAN MAD"));
    fireEvent.click(
      within(output()).getByRole("button", { name: "Copy the translation" }),
    );
    await waitFor(() => expect(statuses()).toEqual(["Copied."]));
    expect(writeText).toHaveBeenCalledWith("SALMAN MAD");
    cleanup();
    arrive("#q=OL%20SONF%20VORSG");
    await waitFor(() =>
      expect(output().querySelector(".tr-out-text")?.textContent).toBe(
        "I Raign over you",
      ),
    );
    fireEvent.click(
      within(output()).getByRole("button", { name: "Copy the translation" }),
    );
    await waitFor(() =>
      expect(writeText).toHaveBeenLastCalledWith("I Raign over you"),
    );
    // A gap is copied as the reader's English, in quotes (plan 117, §1),
    // without the note a screen reader hears.
    cleanup();
    arrive("#q=light%20of%20master");
    await waitFor(() => expect(latin()).toBe("OLPIRT ‘master’ (no form)"));
    fireEvent.click(
      within(output()).getByRole("button", { name: "Copy the translation" }),
    );
    await waitFor(() =>
      expect(writeText).toHaveBeenLastCalledWith("OLPIRT ‘master’"),
    );
  });

  it("says it copied again on a second copy", async () => {
    let done = () => {};
    const writeText = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          done = resolve;
        }),
    );
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    arrive("#q=house");
    await waitFor(() => expect(latin()).toBe("SALMAN"));
    const copy = within(output()).getByRole("button", {
      name: "Copy the translation",
    });
    fireEvent.click(copy);
    await act(async () => done());
    expect(statuses()).toEqual(["Copied."]);
    // Emptied as the second copy starts, so it is said once more.
    fireEvent.click(copy);
    expect(statuses()).toEqual([]);
    await act(async () => done());
    expect(statuses()).toEqual(["Copied."]);
  });

  it("says when it can't copy", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
    arrive("#q=house");
    await waitFor(() => expect(latin()).toBe("SALMAN"));
    fireEvent.click(
      within(output()).getByRole("button", { name: "Copy the translation" }),
    );
    await waitFor(() => expect(statuses()).toEqual(["Couldn’t copy it."]));
  });
});

describe("the keypad (plan 074)", () => {
  const key = (name: string) =>
    screen.getByRole("button", { name: new RegExp(`^${name},`) });
  const keypadButton = () =>
    screen.getByRole("button", { name: "Type in the Enochian script" });

  it("opens from its button and types into the box at the caret, keeping focus", async () => {
    const { container } = arrive();
    expect(
      screen.queryByRole("group", { name: "Enochian letters" }),
    ).toBeNull();
    // Its button keeps the box's focus and caret, as the keys do.
    expect(fireEvent.mouseDown(keypadButton())).toBe(false);
    fireEvent.click(keypadButton());
    expect(
      screen.getByRole("group", { name: "Enochian letters" }),
    ).toBeTruthy();
    expect(keypadButton().getAttribute("aria-pressed")).toBe("true");
    const box = latinBox();
    expect(document.activeElement).toBe(box);
    // Focusing the box starts loading the Keys.
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(fireEvent.mouseDown(key("Med"))).toBe(false);
    fireEvent.click(key("Med"));
    fireEvent.click(key("Ur"));
    expect(box.value).toBe("OL");
    expect(document.activeElement).toBe(box);
    await waitFor(() => expect(liveRegion(container)).toBeTruthy());
    // Read as Enochian: shown in the script under the box.
    await waitFor(() =>
      expect(
        (box.parentElement as HTMLElement).querySelector(".tr-box-script")
          ?.textContent,
      ).toBe("OL"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete a letter" }));
    expect(box.value).toBe("O");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(
      screen.queryByRole("group", { name: "Enochian letters" }),
    ).toBeNull();
  });

  it("stays reachable while open, whatever the text", async () => {
    arrive();
    fireEvent.click(keypadButton());
    type("light");
    // English, but the keypad is open: its button still closes it.
    expect(keypadButton().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(keypadButton());
    expect(
      screen.queryByRole("group", { name: "Enochian letters" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Type in the Enochian script" }),
    ).toBeNull();
  });

  it("blurs and refocuses a box already focused, so a phone reads inputmode afresh", async () => {
    arrive();
    const box = latinBox();
    act(() => box.focus());
    const blurred = vi.fn();
    box.addEventListener("blur", blurred);
    fireEvent.click(keypadButton());
    expect(blurred).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(box);
    // The blur doesn't close it.
    expect(
      screen.getByRole("group", { name: "Enochian letters" }),
    ).toBeTruthy();
  });

  it("keeps the keypad open through Clear", async () => {
    arrive();
    fireEvent.click(keypadButton());
    fireEvent.click(key("Med"));
    expect(latinBox().value).toBe("O");
    const clear = screen.getByRole("button", { name: "Clear the text" });
    // Clear keeps the box's focus, as the keypad's keys do.
    expect(fireEvent.mouseDown(clear)).toBe(false);
    fireEvent.click(clear);
    expect(latinBox().value).toBe("");
    expect(
      screen.getByRole("group", { name: "Enochian letters" }),
    ).toBeTruthy();
    expect(document.activeElement).toBe(latinBox());
  });

  it("takes a touch screen's keyboard away only while it is open", async () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("pointer: coarse"),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      arrive();
      expect(latinBox().getAttribute("inputmode")).toBeNull();
      fireEvent.click(keypadButton());
      expect(latinBox().getAttribute("inputmode")).toBe("none");
      fireEvent.keyDown(latinBox(), { key: "Escape" });
      expect(latinBox().getAttribute("inputmode")).toBeNull();
    } finally {
      window.matchMedia = matchMedia;
    }
  });
});

describe("loading the Keys", () => {
  it("says when they fail, and tries again", async () => {
    serveTable(true);
    arrive("#q=house");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "The Keys didn’t load.",
    );
    serveTable();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(tiles()).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

// @vitest-environment jsdom
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { citeUrl } from "@/sources/works";
import {
  LOADED_TEST_TIMEOUT,
  LOADED_WAIT_TIMEOUT,
} from "../../../../tests/loadBudget";
import { pronounce } from "../pronunciation/pronounce";
import { RULES } from "../pronunciation/rules";
import { buildAttested } from "./attested";
import Dictionary from "./dictionary";
import { ATTESTED_URL, forgetAttested } from "./Pronunciation";
import { wordLink } from "./urlState";

// Each test renders the whole dictionary, as its interaction tests do.
vi.setConfig({
  testTimeout: LOADED_TEST_TIMEOUT,
  hookTimeout: LOADED_TEST_TIMEOUT,
});
configure({ asyncUtilTimeout: LOADED_WAIT_TIMEOUT });

const PATH = "/enochian/dictionary";
const attested = buildAttested();
const params = () => new URLSearchParams(window.location.search);

beforeEach(() => {
  window.history.replaceState(null, "", PATH);
  Element.prototype.scrollIntoView = vi.fn();
  forgetAttested();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === ATTESTED_URL
        ? Response.json(attested)
        : new Response(null, { status: 404 }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const openWord = async (word: string) => {
  window.history.replaceState(null, "", `${PATH}?w=${word}`);
  render(<Dictionary uses={{}} />);
  return screen.findByRole("dialog");
};

describe("an entry's pronunciation (plan 110, D2)", () => {
  it("switches the reading with the chips, and keeps the style in the URL", async () => {
    const sheet = await openWord("TELOCH");
    const gd = pronounce("TELOCH", "gd-regardie");
    expect(within(sheet).getByText(gd?.respelling ?? "")).toBeTruthy();
    expect(within(sheet).getByText(`/${gd?.ipa}/`)).toBeTruthy();
    const regardie = within(sheet).getByRole("button", {
      name: "GD · Regardie",
    });
    expect(regardie.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(
      within(sheet).getByRole("button", { name: "Dee · Modern" }),
    );
    await waitFor(() => expect(params().get("say")).toBe("dee-modern"));
    expect(within(sheet).getByText("tee-LOTCH")).toBeTruthy();
    expect(
      within(sheet).getByText("Derived by Dee's rules, in modern English"),
    ).toBeTruthy();
    expect(params().get("w")).toBe("TELOCH");
    // The default is left out of the URL.
    fireEvent.click(regardie);
    await waitFor(() => expect(params().has("say")).toBe(false));
  });

  it("opens the derivation on How?, each rule linked to its page", async () => {
    window.history.replaceState(null, "", `${PATH}?w=TELOCH&say=dee-1580s`);
    render(<Dictionary uses={{}} />);
    const sheet = await screen.findByRole("dialog");
    await within(sheet).findByText("tay-LOTCH");
    const how = within(sheet).getByRole("button", { name: "How?" });
    expect(how.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(how);
    expect(how.getAttribute("aria-expanded")).toBe("true");
    const table = within(sheet).getByRole("table", {
      name: "How the reading is derived",
    });
    expect(within(table).getByText("Syllables: TE · LOCH")).toBeTruthy();
    expect(within(table).getByText("Stress on LOCH")).toBeTruthy();
    const rule = within(table).getByRole("link", {
      name: RULES["dee.ch-final"].name,
    });
    expect(rule.getAttribute("href")).toBe(
      "/enochian/pronunciation/dee#dee.ch-final",
    );
    // A row's note once, after the last reading it explains.
    const notes = within(sheet).getAllByText(/^Damaged in the print/);
    expect(notes).toHaveLength(1);
    expect(notes[0].closest("li")?.textContent).toContain("telocahe");
    // The Golden Dawn's rules are on their own page.
    fireEvent.click(
      within(sheet).getByRole("button", { name: "GD · Crowley" }),
    );
    const gd = within(sheet).getAllByRole("link", {
      name: RULES["gd.final-vowel-crowley"].name,
    });
    expect(gd[0].getAttribute("href")).toBe(
      "/enochian/pronunciation/golden-dawn#gd.final-vowel-crowley",
    );
  });

  it("shows no reading for a word the rules refuse", async () => {
    const sheet = await openWord("A-BABALOND");
    expect(within(sheet).queryByText("Pronunciation")).toBeNull();
    expect(within(sheet).queryByRole("button", { name: "How?" })).toBeNull();
  });

  it("cites each witness's reading by its page, with the note on it", async () => {
    const sheet = await openWord("GOHO");
    const dee = await within(sheet).findByRole("link", {
      name: "Casaubon 1659, p. 86",
    });
    expect(dee.getAttribute("href")).toBe(
      citeUrl("casaubon1659", { leaf: 179 }),
    );
    expect(dee.closest("li")?.textContent).toContain("“GOTTO.”");
    expect(dee.closest("li")?.textContent).toContain("misprints");
    const crowley = within(sheet).getByRole("link", {
      name: "The Equinox I(8), p. 103",
    });
    expect(crowley.closest("li")?.textContent).toContain("gohu");
    // Schueler's reading stays, named at work level.
    expect(within(sheet).getByText(/^Said goh-hoh/)).toBeTruthy();
  });
});

describe("the style in the URL (plan 110, M1)", () => {
  it("survives an entry's opening and closing", async () => {
    render(<Dictionary uses={{}} />);
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "death" },
    });
    fireEvent.click((await screen.findAllByRole("option"))[0]);
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Dee · 1580s" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(params().get("say")).toBe("dee-1580s"));
    expect(params().get("w")).toBeNull();
    // The next word opens in it.
    fireEvent.click((await screen.findAllByRole("option"))[0]);
    const next = await screen.findByRole("dialog");
    expect(
      within(next)
        .getByRole("button", { name: "Dee · 1580s" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    // Back or Forward to another page: popstate, but not ours to write.
    window.history.replaceState(null, "", "/enochian/keys?k=1");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(window.location.search).toBe("?k=1");
  });

  it("is carried by a word's link, and left out for the default", () => {
    expect(wordLink("TELOCH", "dee-modern")).toBe(
      `${window.location.origin}${PATH}?w=TELOCH&say=dee-modern`,
    );
    expect(wordLink("TELOCH")).toBe(
      `${window.location.origin}${PATH}?w=TELOCH`,
    );
  });
});

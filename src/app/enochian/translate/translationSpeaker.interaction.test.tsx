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
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOADED_TEST_TIMEOUT } from "../../../../tests/loadBudget";
import { USES_URL } from "../dictionary/InTheKeys";
import { pronounce } from "../pronunciation/pronounce";
import type { StyleId } from "../pronunciation/rules";
import { clipKey, clipPath } from "../pronunciation/voice/key";
import { VOICES } from "../pronunciation/voice/voices";
import { forgetHints, HINTS_URL } from "./hints/load";
import { buildKeysTable } from "./keysTable";
import { clock } from "./labels";
import { forgetTranslator } from "./load";
import { KEYS_TABLE_URL } from "./lookup";
import { lookupRuleNotes } from "./ruleNotes.server";
import { parseRun, SPEAK_PATH, type SpeakRefusal } from "./speak/run";
import { type Spoken, spokenRun } from "./spoken";
import TranslationSpeaker, { forgetCopies } from "./TranslationSpeaker";
import Translator from "./translator";

const auth = { session: { data: null as unknown, isPending: false } };
vi.mock("@/auth/client", () => ({ useSession: () => auth.session }));

configure({ asyncUtilTimeout: 5_000 });

/** The requests the speaker made, each answered when the test says. */
let asked: {
  url: string;
  init?: RequestInit;
  answer: (response: Response) => void;
  fail: (error: Error) => void;
}[] = [];
/** Each `play()`, by the player's `src` at the time ("" for the unlock). */
let played: string[] = [];
let paused = 0;
let player: HTMLMediaElement | undefined;
const objectUrls = vi.fn(() => "blob:sound");
const { createObjectURL, revokeObjectURL } = URL;
const TABLE = buildKeysTable();

beforeEach(() => {
  asked = [];
  played = [];
  paused = 0;
  auth.session = { data: { user: {} }, isPending: false };
  forgetCopies();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    player = this;
    played.push(this.getAttribute("src") ?? "");
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {
    paused++;
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  // jsdom has no object URLs.
  Object.assign(URL, { createObjectURL: objectUrls, revokeObjectURL() {} });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === KEYS_TABLE_URL) return Response.json(TABLE);
      if (url === USES_URL) return Response.json({});
      if (url === HINTS_URL) return Response.json({ hints: [] });
      return new Promise<Response>((answer, fail) =>
        asked.push({ url, init, answer, fail }),
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  objectUrls.mockClear();
});

/** A run of the reader's own Enochian. */
const spokenOf = (text: string) =>
  spokenRun({ input: "enochian", tokens: [], line: [] }, text) as Spoken;
const sound = (units = 1) =>
  new Response(new Uint8Array(4), { headers: { "X-Speak-Units": `${units}` } });
const refused = (refusal: SpeakRefusal, status: number) =>
  Response.json(refusal, { status });
/** Lets a dropped sound's handler run to its end. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 50)));

/** The speaker, its style held as the page holds it. */
function Harness({ spoken }: { spoken: Spoken }) {
  const [style, setStyle] = React.useState<StyleId>("gd-regardie");
  return (
    <p>
      <TranslationSpeaker
        spoken={spoken}
        language="enochian"
        style={style}
        onStyle={setStyle}
      />
    </p>
  );
}
const show = (text: string) => render(<Harness spoken={spokenOf(text)} />);
const hear = () =>
  fireEvent.click(screen.getByRole("button", { name: "Hear your Enochian" }));
const stopIt = () =>
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
const line = () => document.querySelector(".tts-line")?.textContent ?? "";
const status = () => screen.getByRole("status").textContent;
const ended = () => act(() => player?.dispatchEvent(new Event("ended")));

describe("the translator's speaker (plan 116, §7)", () => {
  it("sends the run and nothing else, and says what it uses before and after", async () => {
    show("ol sonf; vorsg");
    expect(line()).toBe("Hearing this uses 1 of today’s 100.");
    hear();
    // The player is unlocked in the tap.
    expect(played).toEqual([""]);
    expect(line()).toBe("Voicing 3 words…");
    // Said in the status region, so screen readers hear it.
    expect(status()).toBe("Voicing 3 words…");
    await waitFor(() => expect(asked).toHaveLength(1));
    const [{ url, init }] = asked;
    expect(url).toBe(SPEAK_PATH);
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      voice: VOICES[0].id,
      style: "gd-regardie",
      text: "OL SONF, VORSG",
    });
    expect(parseRun(body.text)).toBeDefined();
    asked[0].answer(sound(1));
    await waitFor(() => expect(played).toEqual(["", "blob:sound"]));
    const playing =
      "A synthetic voice, George, reading the words. Derived by the Golden Dawn rules, as Regardie reads them.";
    expect(line()).toBe(playing);
    expect(status()).toBe(playing);
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    ended();
    expect(line()).toBe("It used 1 of today’s 100.");
    expect(status()).toBe("");
  });

  it("speaks of the shared allowance signed out, and of the cut", async () => {
    auth.session = { data: null, isPending: false };
    const words = Array.from({ length: 201 }, () => "OL").join(" ");
    show(words);
    expect(line()).toBe(
      "Hearing this uses 9 of today’s allowance shared by readers not signed in, at most 10 a day for each address. Reads the first 200 words.",
    );
  });

  it("keeps a render that lands after Stop, and plays it next with no call", async () => {
    show("OL SONF");
    hear();
    await waitFor(() => expect(asked).toHaveLength(1));
    stopIt();
    asked[0].answer(sound(1));
    await settle();
    expect(objectUrls).not.toHaveBeenCalled();
    expect(line()).toBe("It used 1 of today’s 100.");
    hear();
    await waitFor(() => expect(objectUrls).toHaveBeenCalledTimes(1));
    expect(asked).toHaveLength(1);
    ended();
    expect(line()).toBe("It used none of your allowance.");
  });

  it("joins a render under way rather than asking twice", async () => {
    show("OL SONF");
    hear();
    await waitFor(() => expect(asked).toHaveLength(1));
    stopIt();
    hear();
    await settle();
    expect(asked).toHaveLength(1);
    asked[0].answer(sound(1));
    await waitFor(() => expect(objectUrls).toHaveBeenCalledTimes(1));
    expect(played.filter(Boolean)).toEqual(["blob:sound"]);
  });

  it("plays a new style at once, chosen by keyboard, with one call", async () => {
    show("OL SONF");
    const style = screen.getByRole("button", {
      name: "Pronunciation style: GD · Regardie",
    });
    expect(style.getAttribute("aria-haspopup")).toBe("menu");
    fireEvent.click(style);
    const menu = await screen.findByRole("menu", {
      name: "Pronunciation styles",
    });
    await waitFor(() =>
      expect(document.activeElement?.textContent).toMatch(/^GD · Regardie/),
    );
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toMatch(/^GD · Crowley/);
    fireEvent.keyDown(document.activeElement as Element, { key: "Enter" });
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(JSON.parse(String(asked[0].init?.body)).style).toBe("gd-crowley");
    expect(
      screen.getByRole("button", { name: "Pronunciation style: GD · Crowley" }),
    ).toBeTruthy();
  });

  it("words each refusal", async () => {
    const resetAt = "2026-12-03T00:00:00.000Z";
    const time = clock(resetAt);
    const cases: [Response | Error, string][] = [
      [
        refused(
          {
            state: "allowance",
            scope: "user",
            units: 3,
            left: 1,
            limit: 100,
            resetAt,
          },
          429,
        ),
        `Hearing this needs 3, and you have 1 of today’s 100 left. They renew at ${time}.`,
      ],
      [
        refused(
          {
            state: "allowance",
            scope: "client",
            units: 3,
            left: 2,
            limit: 10,
            resetAt,
          },
          429,
        ),
        `Hearing this needs 3, and 2 are left of the 10 a day for each address not signed in (readers sharing an address share them). They renew at ${time}.`,
      ],
      [
        refused(
          {
            state: "allowance",
            scope: "anonymous",
            units: 3,
            left: 1,
            limit: 500,
            resetAt,
          },
          429,
        ),
        `Too little is left of today’s allowance shared by readers not signed in: hearing this needs 3, and 1 is left. It renews at ${time}; signed in, you have your own.`,
      ],
      [
        refused({ state: "ceiling", resetAt }, 503),
        `Hearing Enochian read aloud has stopped for everyone today: the day’s limit is reached. It starts again at ${time}.`,
      ],
      [
        refused({ state: "off" }, 503),
        "Hearing Enochian read aloud is turned off for now.",
      ],
      [
        refused({ state: "unavailable" }, 503),
        "Couldn’t voice it just now; it used none of your allowance. Try again later.",
      ],
      [
        refused({ state: "failed", units: 2 }, 502),
        "Couldn’t voice it; it used 2 of your allowance. Try again later.",
      ],
      [new Error("network"), "Couldn’t voice it. Try again."],
    ];
    show("OL SONF");
    for (const [answer, words] of cases) {
      const before = asked.length;
      hear();
      await waitFor(() => expect(asked).toHaveLength(before + 1));
      // A network failure rejects the request.
      if (answer instanceof Error) asked[before].fail(answer);
      else asked[before].answer(answer);
      await waitFor(() =>
        expect(screen.getByRole("status").textContent).toBe(words),
      );
    }
    expect(objectUrls).not.toHaveBeenCalled();
  });

  it("shows no failure when play() rejects after Stop", async () => {
    let reject: (error: Error) => void = () => {};
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      player = this;
      const src = this.getAttribute("src") ?? "";
      played.push(src);
      return src
        ? new Promise<void>((_, no) => {
            reject = no;
          })
        : Promise.resolve();
    });
    show("OL SONF");
    hear();
    await waitFor(() => expect(asked).toHaveLength(1));
    asked[0].answer(sound(1));
    await waitFor(() => expect(played).toEqual(["", "blob:sound"]));
    stopIt();
    // The browser rejects a play() that a pause interrupted.
    await act(async () => reject(new Error("AbortError")));
    await settle();
    expect(status()).toBe("");
    expect(line()).toBe("It used 1 of today’s 100.");
  });

  it("goes idle when another speaker takes the player, and leaves its sound playing", async () => {
    function Two() {
      const [style, setStyle] = React.useState<StyleId>("gd-regardie");
      return (
        <>
          <p>
            <TranslationSpeaker
              spoken={spokenOf("OL SONF")}
              language="english"
              style={style}
              onStyle={setStyle}
            />
          </p>
          <p>
            <TranslationSpeaker
              spoken={spokenOf("ZIR IAD")}
              language="enochian"
              style={style}
              onStyle={setStyle}
            />
          </p>
        </>
      );
    }
    render(<Two />);
    const first = () => document.querySelectorAll(".tts-line")[0].textContent;
    fireEvent.click(
      screen.getByRole("button", { name: "Hear the Enochian translation" }),
    );
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(first()).toBe("Voicing 2 words…");
    hear();
    await waitFor(() => expect(asked).toHaveLength(2));
    // The first is idle again: its button hears, and only the second stops.
    expect(first()).toBe("Hearing this uses 1 of today’s 100.");
    expect(screen.getAllByRole("button", { name: "Stop" })).toHaveLength(1);
    asked[1].answer(sound(1));
    await waitFor(() => expect(objectUrls).toHaveBeenCalledTimes(1));
    const before = paused;
    // The first's render lands late: kept, not played, nothing paused.
    asked[0].answer(sound(1));
    await settle();
    expect(objectUrls).toHaveBeenCalledTimes(1);
    expect(paused).toBe(before);
    expect(first()).toBe("It used 1 of today’s 100.");
    expect(screen.getAllByRole("button", { name: "Stop" })).toHaveLength(1);
    // Pressed again, it plays its copy with no call.
    fireEvent.click(
      screen.getByRole("button", { name: "Hear the Enochian translation" }),
    );
    await waitFor(() => expect(objectUrls).toHaveBeenCalledTimes(2));
    expect(asked).toHaveLength(2);
  });

  it("counts a dictionary word that can't use the say route, with no Web Crypto", async () => {
    vi.stubGlobal("crypto", {});
    render(<Harness spoken={{ ...spokenOf("TELOCH"), key: "TELOCH" }} />);
    expect(line()).toBe("Hearing this uses 1 of today’s 100.");
    hear();
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].url).toBe(SPEAK_PATH);
  });

  it("plays one word spelled as its key from the say route", async () => {
    render(<Harness spoken={{ ...spokenOf("TELOCH"), key: "TELOCH" }} />);
    expect(line()).toBe("Hearing a single dictionary word is free.");
    hear();
    await waitFor(() => expect(asked).toHaveLength(1));
    const ipa = pronounce("TELOCH", "gd-regardie")?.ipa ?? "";
    expect(asked[0].url).toBe(
      clipPath(
        VOICES[0],
        "gd-regardie",
        "TELOCH",
        await clipKey(VOICES[0], ipa),
      ),
    );
    expect(asked[0].init).toEqual({ referrerPolicy: "origin" });
    // The dictionary speaker's words for its refusals.
    asked[0].answer(new Response(null, { status: 429 }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Too many new clips today. Try again after midnight UTC.",
      ),
    );
  });

  it("stops when the text changes or it leaves the page", async () => {
    const { rerender, unmount } = show("OL SONF");
    hear();
    await waitFor(() => expect(asked).toHaveLength(1));
    const before = paused;
    rerender(<Harness spoken={spokenOf("OL SONF VORSG")} />);
    expect(paused).toBe(before + 1);
    asked[0].answer(sound(1));
    await settle();
    expect(objectUrls).not.toHaveBeenCalled();
    expect(line()).toBe("Hearing this uses 1 of today’s 100.");
    hear();
    await waitFor(() => expect(asked).toHaveLength(2));
    asked[1].answer(sound(1));
    await waitFor(() => expect(objectUrls).toHaveBeenCalledTimes(1));
    const playing = paused;
    unmount();
    expect(paused).toBe(playing + 1);
  });
});

describe("the speaker on the translator page (plan 116, §7)", () => {
  const notes = lookupRuleNotes();
  beforeEach(() => {
    window.history.replaceState(null, "", "/enochian/translate");
    forgetTranslator();
    forgetHints();
  });
  const type = (text: string) =>
    fireEvent.change(
      screen.getByRole("textbox", { name: "English or Latin letters" }),
      { target: { value: text } },
    );

  it(
    "names each section's speaker, sends only the Enochian, and has none with nothing to say",
    async () => {
      render(<Translator notes={notes} />);
      const output = () => screen.getByRole("region", { name: "Translation" });
      // English as the source: the output box's speaker, and no other.
      type("I");
      expect(
        await within(output()).findByRole("button", {
          name: "Hear the Enochian translation",
        }),
      ).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Hear your Enochian" }),
      ).toBeNull();
      // Read the other way, the input box's speaker, told apart.
      fireEvent.click(screen.getByRole("button", { name: "Swap languages" }));
      const input = screen.getByRole("textbox", {
        name: "English or Latin letters",
      }).parentElement as HTMLElement;
      expect(
        await within(input).findByRole("button", {
          name: "Hear your Enochian",
        }),
      ).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Hear the Enochian translation" }),
      ).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Swap languages" }));
      type("light of God");
      fireEvent.click(
        await screen.findByRole("button", {
          name: "Hear the Enochian translation",
        }),
      );
      await waitFor(() => expect(asked).toHaveLength(1));
      const body = String(asked[0].init?.body);
      expect(Object.keys(JSON.parse(body))).toEqual(["voice", "style", "text"]);
      expect(body).not.toMatch(/light|God|#/);
      expect(parseRun(JSON.parse(body).text)).toBeDefined();
      // Only a word left out by rule: nothing to say.
      type("the");
      await waitFor(() =>
        expect(
          screen.queryByRole("button", {
            name: "Hear the Enochian translation",
          }),
        ).toBeNull(),
      );
    },
    LOADED_TEST_TIMEOUT,
  );

  it(
    "sends exactly the reader's Enochian from the input box's speaker",
    async () => {
      render(<Translator notes={notes} />);
      type("Micma, goho Piad. zir comselh");
      const input = screen.getByRole("textbox", {
        name: "English or Latin letters",
      }).parentElement as HTMLElement;
      fireEvent.click(
        await within(input).findByRole("button", {
          name: "Hear your Enochian",
        }),
      );
      await waitFor(() => expect(asked).toHaveLength(1));
      expect(asked[0].url).toBe(SPEAK_PATH);
      expect(JSON.parse(String(asked[0].init?.body))).toEqual({
        voice: VOICES[0].id,
        style: "gd-regardie",
        text: "MICMA, GOHO PIAD. ZIR COMSELH",
      });
    },
    LOADED_TEST_TIMEOUT,
  );

  it(
    "respells in the style its menu chooses, in the box and the tiles",
    async () => {
      render(<Translator notes={notes} />);
      type("I reign over you");
      const respelling = () =>
        document.querySelector(".tr-out .tr-respelling")?.textContent;
      const sonf = () =>
        screen.getByRole("button", { name: /^SONF/ }).textContent;
      await waitFor(() =>
        expect(respelling()).toBe("Said: ohl soh-noof voh-ray-sah-jee"),
      );
      expect(sonf()).toContain("soh-noof");
      fireEvent.click(
        screen.getByRole("button", {
          name: "Pronunciation style: GD · Regardie",
        }),
      );
      fireEvent.click(
        await screen.findByRole("menuitem", { name: /^Dee · Modern/ }),
      );
      // The choice plays at once, as before (plan 116).
      await waitFor(() => expect(asked).toHaveLength(1));
      expect(JSON.parse(String(asked[0].init?.body)).style).toBe("dee-modern");
      expect(respelling()).not.toContain("soh-noof");
      expect(sonf()).not.toContain("soh-noof");
      expect(sonf()).toContain(respelling()?.split(" ")[2] ?? "missing");
    },
    LOADED_TEST_TIMEOUT,
  );
});

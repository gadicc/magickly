// @vitest-environment jsdom

import { createHash } from "node:crypto";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { resolveHall } from "magick-components/gd/hall";
import { MessageFormat } from "messageformat";
import { afterEach, expect, it, vi } from "vitest";
import LocaleProvider, { useUiLanguage } from "../i18n/LocaleProvider";
import LocaleTheme from "../i18n/LocaleTheme";
import { messages as english } from "../locales/en/messages.js";
import { messages as hebrew } from "../locales/he/messages.js";
import DocContext from "./context";
import golden from "./fixtures/ritualMessageV1.json";
import {
  createParticipantLimitFixture,
  createParticipantReadingFixture as fixture,
} from "./fixtures/ritualParticipantReading";
import {
  RitualParticipantOutputReadingV2,
  RitualParticipantReading,
} from "./RitualParticipantReading";
import {
  createEnglishParticipantSettings,
  parseEnglishParticipantSettings,
} from "./ritualParticipants";
import { printRitualPugV2 } from "./ritualPugV2";
import * as readerModule from "./ritualReaderV2";
import { parseRitualSemanticV2Json, semanticV2ToJrt } from "./semanticV2";

afterEach(() => {
  router.refresh.mockClear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const context = {
  vars: {},
  roles: {
    stolistes: { name: "Stolistes" },
    hierophant: { name: "Hierophant" },
  },
};
function panel(document: ReturnType<typeof fixture>, generation = "a") {
  return (
    <DocContext.Provider value={context}>
      <RitualParticipantReading document={document} generation={generation} />
    </DocContext.Provider>
  );
}
function form() {
  return within(
    screen.getByRole("form", { name: "Reading settings for Stolistes" }),
  );
}
function open() {
  fireEvent.click(
    screen.getByText("Stolistes", { selector: "bdi" }).closest("summary")!,
  );
}
function reading() {
  return screen.getByRole("region", { name: "Ritual reading" });
}
function change(label: string, value: string) {
  fireEvent.change(form().getByLabelText(label), { target: { value } });
}
function apply() {
  fireEvent.click(
    form().getByRole("button", { name: "Apply to this reading" }),
  );
}

it("keeps unfinished settings through same-generation task insertion and removal", () => {
  const document = fixture();
  const withoutTask = parseRitualSemanticV2Json(
    JSON.stringify({
      ...document,
      nodes: document.nodes.filter(
        (node) => node.kind !== "element" || node.tag !== "task",
      ),
    }),
  );
  expect(withoutTask).not.toBeNull();
  const withExtraTask = parseRitualSemanticV2Json(
    JSON.stringify({
      ...document,
      nodes: [
        ...document.nodes,
        {
          kind: "element",
          id: "ExtraTask0000001",
          tag: "task",
          attrs: { say: true, role: "hierophant" },
          children: [{ kind: "text", text: "Additional instruction" }],
        },
      ],
    }),
  );
  expect(withExtraTask).not.toBeNull();
  const errors = vi.spyOn(console, "error");
  const caught = vi.fn(),
    recoverable = vi.fn(),
    windowError = vi.fn();
  window.addEventListener("error", windowError);
  try {
    const mounted = render(panel(document), {
      onCaughtError: caught,
      onRecoverableError: recoverable,
    });
    open();
    change("Form of address", "Unfinished title");
    mounted.rerender(panel(withExtraTask!));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(reading().textContent).toContain("Frater Stolistes. He is ready.");
    expect(reading().textContent).toContain("Additional instruction");
    expect(
      (form().getByLabelText("Form of address") as HTMLInputElement).value,
    ).toBe("Unfinished title");
    mounted.rerender(panel(withoutTask!));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(reading().querySelector('[data-ritual-frame="task"]')).toBeNull();
    expect(
      (form().getByLabelText("Form of address") as HTMLInputElement).value,
    ).toBe("Unfinished title");
    for (const callback of [errors, caught, recoverable, windowError])
      expect(callback).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("error", windowError);
  }
});

it("changes all forms and agreement locally, preserving authored source, JSON and content hash without fetch", () => {
  const document = fixture(),
    json = JSON.stringify(document),
    source = printRitualPugV2(document),
    hash = createHash("sha256").update(json).digest("hex");
  const fetch = vi.fn(() => Promise.reject(Error("Unexpected fetch")));
  vi.stubGlobal("fetch", fetch);
  const store = vi.spyOn(Storage.prototype, "setItem"),
    push = vi.spyOn(history, "pushState"),
    replace = vi.spyOn(history, "replaceState");
  render(panel(document));
  const image = screen.getByAltText("Synthetic illustration");
  expect(reading().textContent).toContain("Frater Stolistes. He is ready.");
  open();
  change("Form of address", "Soror");
  change("Pronouns", "she");
  apply();
  expect(reading().textContent).toContain("Soror Stolistes. She is ready.");
  expect(reading().textContent).toContain(
    "Address her with her title. This place is hers. Let her speak for herself.",
  );
  expect(reading().textContent).toContain(
    "Literal quotation: “Frater Stolistes”.",
  );
  expect(reading().querySelector("b")?.textContent).toBe("Soror");
  expect(
    [...reading().querySelectorAll("b")].some((node) =>
      node.textContent?.includes("Stolistes"),
    ),
  ).toBe(false);
  change("Pronouns", "they");
  change("Reflexive pronoun", "themselves");
  apply();
  expect(reading().textContent).toContain("Soror Stolistes. They are ready.");
  expect((form().getByLabelText("Pronouns") as HTMLSelectElement).value).toBe(
    "they",
  );
  expect(reading().textContent).toContain(
    "Address them with their title. This place is theirs. Let them speak for themselves.",
  );
  expect(JSON.stringify(document)).toBe(json);
  expect(printRitualPugV2(document)).toBe(source);
  expect(
    createHash("sha256").update(JSON.stringify(document)).digest("hex"),
  ).toBe(hash);
  expect(fetch).not.toHaveBeenCalled();
  expect(store).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
  expect(screen.getByAltText("Synthetic illustration")).toBe(image);
  expect(image.getAttribute("src")).toBe("/synthetic-participant.svg");
});
it("keeps title independent, accepts explicit custom forms, and rejects partial form input without changing the reading", () => {
  render(panel(fixture()));
  open();
  change("Form of address", "Soror");
  apply();
  expect(reading().textContent).toContain("Soror Stolistes. He is ready.");
  change("Pronouns", "custom");
  change("Subject (they)", "ze");
  change("Object (them)", "zir");
  change("Possessive determiner (their)", "zir");
  change("Possessive pronoun (theirs)", "zirs");
  change("Reflexive pronoun", "zirself");
  change("Verb agreement", "plural-verb");
  apply();
  expect(reading().textContent).toContain("Ze are ready.");
  expect(reading().textContent).toContain(
    "Address zir with zir title. This place is zirs. Let zir speak for zirself.",
  );
  change("Subject (they)", "");
  apply();
  expect(screen.getByRole("alert").textContent).toContain(
    "highlighted form of address, pronoun forms",
  );
  expect(
    form().getByLabelText("Subject (they)").getAttribute("aria-invalid"),
  ).toBe("true");
  expect(
    form().getByLabelText("Object (them)").getAttribute("aria-invalid"),
  ).toBe("false");
  expect(
    form().getByLabelText("Form of address").getAttribute("aria-invalid"),
  ).toBe("false");
  expect(reading().textContent).toContain("Ze are ready.");
});
it("resets both applied overrides and unfinished form input at an explicit new reading generation", () => {
  const document = fixture(),
    view = render(panel(document));
  open();
  change("Form of address", "Soror");
  change("Pronouns", "she");
  apply();
  expect(reading().textContent).toContain("Soror Stolistes. She is ready.");
  change("Form of address", "Unfinished");
  view.rerender(panel(document, "b"));
  expect(reading().textContent).toContain("Frater Stolistes. He is ready.");
  open();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
  change("Form of address", "Soror");
  apply();
  fireEvent.click(
    form().getByRole("button", { name: "Use document defaults" }),
  );
  expect(reading().textContent).toContain("Frater Stolistes. He is ready.");
});

it("clears unfinished input even when document defaults are already active", () => {
  render(panel(fixture()));
  open();
  change("Form of address", "Unfinished");
  change("Pronouns", "custom");
  change("Subject (they)", "");
  apply();
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(
    form().getByRole("button", { name: "Use document defaults" }),
  );
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(reading().textContent).toContain("He is ready.");
});
it("escapes custom titles in the real reader", () => {
  render(panel(fixture()));
  open();
  change("Form of address", "<script>synthetic</script>");
  apply();
  expect(reading().textContent).toContain(
    "<script>synthetic</script> Stolistes",
  );
  expect(reading().querySelector("script")).toBeNull();
});

it("preserves applied settings and unfinished input across same-generation rerenders and edited document identities", () => {
  const document = fixture(),
    view = render(panel(document));
  open();
  change("Form of address", "Soror");
  change("Pronouns", "she");
  apply();
  change("Form of address", "Unfinished");
  view.rerender(panel(document));
  expect(reading().textContent).toContain("Soror Stolistes. She is ready.");
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Unfinished");
  const changed = JSON.parse(JSON.stringify(document));
  changed.nodes[1].attrs.text = "Edited within this reading";
  const edited = parseRitualSemanticV2Json(JSON.stringify(changed))!;
  view.rerender(panel(edited));
  expect(reading().textContent).toContain("Edited within this reading");
  expect(reading().textContent).toContain("Soror Stolistes. She is ready.");
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Unfinished");
});

it("keeps another participant's reading and unfinished form untouched", () => {
  const base = fixture();
  const second = createEnglishParticipantSettings({
    title: "Soror",
    preset: "she",
  });
  const document = parseRitualSemanticV2Json(
    JSON.stringify({
      ...base,
      nodes: [
        ...base.nodes,
        {
          kind: "element",
          id: "SecondDecl000001",
          tag: "declareParticipant",
          attrs: { role: "dadouchos", locale: "en", settings: second },
        },
        {
          kind: "element",
          id: "SecondNote000001",
          tag: "note",
          attrs: {},
          children: [
            { kind: "text", text: "Second officer: " },
            {
              kind: "element",
              id: "SecondAddr000001",
              tag: "person",
              attrs: {
                role: "dadouchos",
                form: "address",
                label: "Dadouchos",
                authoredTitle: "Soror",
                sourceLocale: "en",
              },
            },
          ],
        },
      ],
    }),
  )!;
  render(panel(document));
  fireEvent.click(
    screen.getByText("Dadouchos", { selector: "bdi" }).closest("summary")!,
  );
  const other = within(
    screen.getByRole("form", { name: "Reading settings for Dadouchos" }),
  );
  fireEvent.change(other.getByLabelText("Form of address"), {
    target: { value: "Other unfinished draft" },
  });
  open();
  change("Form of address", "Soror");
  change("Pronouns", "she");
  apply();
  expect(reading().textContent).toContain("Soror Stolistes. She is ready.");
  expect(reading().textContent).toContain("Second officer: Soror Dadouchos");
  expect(
    (other.getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Other unfinished draft");
});

it("trims mobile whitespace and identifies the invalid visible field in preset mode", () => {
  render(panel(fixture()));
  open();
  change("Form of address", " Soror ");
  change("Pronouns", "she");
  apply();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Soror");
  expect((form().getByLabelText("Pronouns") as HTMLSelectElement).value).toBe(
    "she",
  );
  change("Reflexive pronoun", "  herself  ");
  apply();
  expect(
    (form().getByLabelText("Reflexive pronoun") as HTMLInputElement).value,
  ).toBe("herself");
  change("Form of address", "   ");
  apply();
  expect(
    form().getByLabelText("Form of address").getAttribute("aria-invalid"),
  ).toBe("true");
  expect(screen.getByRole("alert").textContent).toContain(
    "form of address or reflexive pronoun",
  );
  expect(reading().textContent).toContain("Soror Stolistes. She is ready.");
});

it("puts a whole-message runtime fallback warning before the reading", () => {
  vi.spyOn(MessageFormat.prototype, "formatToParts").mockImplementation(() => {
    throw Error("Synthetic runtime failure");
  });
  render(panel(fixture()));
  const warning = screen.getByRole("alert");
  expect(warning.textContent).toContain("authored fallback");
  expect(
    warning.compareDocumentPosition(reading()) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(reading().textContent).toContain(golden.message.fallback);
});

it("explains whole-reading output limits and can reset all applied settings without discarding the source", () => {
  const document = createParticipantLimitFixture();
  const source = JSON.stringify(document);
  render(panel(document));
  const warning = screen.getByRole("alert");
  expect(warning.textContent).toContain("too large to display");
  expect(warning.textContent).toContain("with its document defaults");
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  expect(screen.queryByText(/This ritual is too large/)).toBeNull();
  expect(
    screen.queryByRole("button", {
      name: "Use document defaults for all participants",
    }),
  ).toBeNull();
  fireEvent.click(
    screen.getByText("Dadouchos", { selector: "bdi" }).closest("summary")!,
  );
  const other = within(
    screen.getByRole("form", { name: "Reading settings for Dadouchos" }),
  );
  fireEvent.change(other.getByLabelText("Form of address"), {
    target: { value: "Non-overridden unfinished draft" },
  });
  open();
  change("Form of address", "x".repeat(255));
  apply();
  fireEvent.click(
    screen.getByRole("button", {
      name: "Use document defaults for all participants",
    }),
  );
  expect(globalThis.document.activeElement).toBe(
    screen.getByRole("heading", { name: "Participants in this reading" }),
  );
  fireEvent.click(
    screen.getByText("Dadouchos", { selector: "bdi" }).closest("summary")!,
  );
  expect(
    (
      within(
        screen.getByRole("form", { name: "Reading settings for Dadouchos" }),
      ).getByLabelText("Form of address") as HTMLInputElement
    ).value,
  ).toBe("Frater");
  open();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("x".repeat(256));
  expect(
    screen.queryByRole("button", {
      name: "Use document defaults for all participants",
    }),
  ).toBeNull();
  expect(JSON.stringify(document)).toBe(source);
});

it.each(["changed", "unchanged", "enter", "reset"])(
  "preserves focus on the stable disclosure after %s Apply/reset",
  (mode) => {
    render(panel(fixture()));
    open();
    if (mode === "reset") {
      change("Form of address", "Soror");
      apply();
    }
    if (mode === "changed" || mode === "enter") change("Pronouns", "she");
    const summary = screen
      .getByText("Stolistes", { selector: "bdi" })
      .closest("summary")!;
    if (mode === "enter") {
      const title = form().getByLabelText("Form of address");
      act(() => title.focus());
      fireEvent.submit(
        screen.getByRole("form", { name: "Reading settings for Stolistes" }),
      );
    } else {
      const button = form().getByRole("button", {
        name:
          mode === "reset" ? "Use document defaults" : "Apply to this reading",
      });
      act(() => button.focus());
      fireEvent.click(button);
    }
    expect(globalThis.document.activeElement).toBe(summary);
    expect(summary.textContent).toContain(
      mode === "reset" ? "Document defaults" : "Local settings",
    );
  },
);

it("keeps focus in the invalid field after a rejected submit", () => {
  render(panel(fixture()));
  open();
  change("Form of address", "");
  const title = form().getByLabelText("Form of address");
  act(() => title.focus());
  fireEvent.submit(
    screen.getByRole("form", { name: "Reading settings for Stolistes" }),
  );
  expect(globalThis.document.activeElement).toBe(title);
  expect(title.getAttribute("aria-invalid")).toBe("true");
});

it("refreshes a non-overridden form when its declared defaults change in the current editing generation", () => {
  const document = fixture(),
    view = render(panel(document));
  open();
  change("Form of address", "Unfinished draft");
  const changed = JSON.parse(JSON.stringify(document));
  changed.nodes[0].attrs.settings = createEnglishParticipantSettings({
    title: "Frater",
    preset: "she",
  });
  view.rerender(panel(parseRitualSemanticV2Json(JSON.stringify(changed))!));
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
  expect((form().getByLabelText("Pronouns") as HTMLSelectElement).value).toBe(
    "she",
  );
  expect(reading().textContent).toContain("Frater Stolistes. She is ready.");
});

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useServerInsertedHTML: () => {},
}));
const compiled = () => JSON.stringify(semanticV2ToJrt(fixture()));
function outputPanel(contentJson: string, generation = "a") {
  return (
    <DocContext.Provider value={context}>
      <RitualParticipantOutputReadingV2
        contentJson={contentJson}
        generation={generation}
      />
    </DocContext.Provider>
  );
}
it("reads compiled output directly with the same participant behavior", () => {
  render(outputPanel(compiled()));
  open();
  change("Form of address", "Soror");
  change("Pronouns", "they");
  apply();
  expect(reading().textContent).toContain("Soror Stolistes. They are ready.");
  expect(reading().querySelector("b")?.textContent).toBe("Soror");
  expect(reading().querySelector('[lang="en"][dir="ltr"]')).not.toBeNull();
});
it.each([
  "{}",
  '{"version":1,"children":[]}',
  '{"version":3,"children":[]}',
  "{",
])("withholds incompatible or malformed compiled output %s", (contentJson) => {
  render(outputPanel(contentJson));
  expect(screen.getByRole("alert").textContent).toContain(
    "This reading is unavailable",
  );
  expect(screen.queryByRole("form")).toBeNull();
  expect(screen.queryByRole("region")).toBeNull();
});
it("clears settings through valid-invalid-valid transitions in the same generation", () => {
  const contentJson = compiled();
  const ui = render(outputPanel(contentJson));
  open();
  change("Form of address", "Soror");
  apply();
  change("Form of address", "Unfinished");
  ui.rerender(outputPanel("{}"));
  expect(screen.queryByRole("form")).toBeNull();
  ui.rerender(outputPanel(contentJson));
  open();
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
  expect(reading().textContent).toContain("Frater Stolistes");
});
it("evicts overrides when declarations disappear instead of reviving them on readdition", () => {
  const contentJson = compiled();
  const ui = render(outputPanel(contentJson));
  open();
  change("Form of address", "Soror");
  apply();
  const absent = JSON.parse(contentJson);
  absent.participantFallbacks = {};
  absent.children = [];
  ui.rerender(outputPanel(JSON.stringify(absent)));
  expect(screen.queryByRole("form")).toBeNull();
  ui.rerender(outputPanel(contentJson));
  open();
  expect(reading().textContent).toContain("Frater Stolistes");
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
  expect(
    screen.getByText("Stolistes", { selector: "bdi" }).closest("summary")!
      .textContent,
  ).toContain("Document defaults");
});
it("withholds materialization exceptions without exposing partial prose or settings", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(readerModule, "materializeRitualReaderV2").mockImplementation(() => {
    throw Error("Synthetic materialization failure");
  });
  render(outputPanel(compiled()));
  expect(screen.getByRole("alert").textContent).toContain(
    "This reading is unavailable",
  );
  expect(screen.queryByRole("form")).toBeNull();
  expect(screen.queryByRole("region")).toBeNull();
});
function ChooseHebrew() {
  const { choose } = useUiLanguage();
  return (
    <button type="button" onClick={() => void choose("he")}>
      Hebrew UI
    </button>
  );
}
it("switches controls to Hebrew in place while retaining English prose, data, local choices and unfinished drafts", async () => {
  localStorage.clear();
  const storage = vi.spyOn(Storage.prototype, "setItem");
  render(
    <LocaleProvider locale="en" messages={english} policy="private">
      <LocaleTheme>
        <ChooseHebrew />
        {outputPanel(compiled())}
      </LocaleTheme>
    </LocaleProvider>,
  );
  open();
  change("Form of address", "Soror");
  change("Pronouns", "they");
  apply();
  const title = form().getByLabelText("Form of address") as HTMLInputElement;
  fireEvent.change(title, { target: { value: "Unfinished" } });
  fireEvent.click(screen.getByRole("button", { name: "Hebrew UI" }));
  await waitFor(() => expect(screen.getByLabelText("צורת פנייה")).toBe(title));
  expect(title.value).toBe("Unfinished");
  expect(title.getAttribute("lang")).toBe("en");
  expect(title.getAttribute("dir")).toBe("auto");
  const region = screen.getByRole("region", { name: "קריאת הטקס" });
  expect(region.textContent).toContain("Soror Stolistes. They are ready.");
  expect(region.querySelector('[lang="en"][dir="ltr"]')).not.toBeNull();
  expect(region.closest('[lang="he"][dir="rtl"]')).not.toBeNull();
  const participant = screen.getByText("Stolistes", { selector: "bdi" });
  expect(participant.closest("summary")?.textContent).toContain(
    "הגדרות מקומיות",
  );
  const pronouns = screen.getByLabelText("כינויי גוף") as HTMLSelectElement;
  expect(pronouns.value).toBe("they");
  expect(pronouns.querySelector('option[value="they"]')?.textContent).toBe(
    "\u2066they / them\u2069",
  );
  expect(screen.getByText(/בחרו/).textContent).toContain(
    "\u2066themself\u2069",
  );
  expect(router.refresh).toHaveBeenCalledTimes(1);
  // Only the deliberate UI-locale choice is persisted, never a nested default
  // color mode or participant setting from either theme provider.
  expect(storage.mock.calls.map(([key]) => key)).toEqual([
    "magickly-ui-locale",
  ]);
});
it("translates unavailable and default-only size failures under a Hebrew UI", () => {
  const ui = render(
    <LocaleProvider locale="he" messages={hebrew}>
      {outputPanel("{}")}
    </LocaleProvider>,
  );
  expect(screen.getByRole("alert").textContent).toContain("הקריאה אינה זמינה");
  ui.rerender(
    <LocaleProvider locale="he" messages={hebrew}>
      {outputPanel(
        JSON.stringify(semanticV2ToJrt(createParticipantLimitFixture())),
      )}
    </LocaleProvider>,
  );
  expect(screen.getByRole("alert").textContent).toContain("ברירות המחדל");
  expect(screen.queryByRole("region", { name: "קריאת הטקס" })).toBeNull();
  expect(screen.queryByText(/This ritual is too large/)).toBeNull();
});
it("resets local settings after a size diagnostic and restores focus to the stable heading", () => {
  const original = readerModule.materializeRitualReaderV2;
  vi.spyOn(readerModule, "materializeRitualReaderV2").mockImplementation(
    (profile, layers) =>
      parseEnglishParticipantSettings(layers?.local?.stolistes)?.title ===
      "Oversized synthetic title"
        ? {
            document: { children: [] },
            diagnostics: [{ code: "output-limit" }],
          }
        : original(profile, layers),
  );
  render(outputPanel(compiled()));
  open();
  change("Form of address", "Oversized synthetic title");
  apply();
  expect(screen.getByRole("alert").textContent).toContain(
    "Try shorter participant settings or document defaults",
  );
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  fireEvent.click(
    screen.getByRole("button", {
      name: "Use document defaults for all participants",
    }),
  );
  expect(reading().textContent).toContain("Frater Stolistes");
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Participants in this reading" }),
  );
  expect(screen.queryByRole("alert")).toBeNull();
});
it("keeps unfinished form input when compiled fallback property order changes", () => {
  const contentJson = compiled(),
    ui = render(outputPanel(contentJson));
  open();
  change("Form of address", "Unfinished order-independent draft");
  const changed = JSON.parse(contentJson);
  changed.participantFallbacks.stolistes = Object.fromEntries(
    Object.entries(changed.participantFallbacks.stolistes).reverse(),
  );
  ui.rerender(outputPanel(JSON.stringify(changed)));
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Unfinished order-independent draft");
  expect(reading().textContent).toContain("Frater Stolistes");
});
it("can retry a failed local materialization from document defaults", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const original = readerModule.materializeRitualReaderV2;
  vi.spyOn(readerModule, "materializeRitualReaderV2").mockImplementation(
    (profile, layers) => {
      if (
        parseEnglishParticipantSettings(layers?.local?.stolistes)?.title ===
        "Synthetic failure"
      )
        throw Error("Synthetic local failure");
      return original(profile, layers);
    },
  );
  render(outputPanel(compiled()));
  open();
  change("Form of address", "Synthetic failure");
  apply();
  expect(screen.queryByRole("form")).toBeNull();
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  const retry = screen.getByRole("button", {
    name: "Try again with document defaults",
  });
  const stable = retry.closest('[tabindex="-1"]');
  fireEvent.click(retry);
  expect(reading().textContent).toContain("Frater Stolistes");
  expect(document.activeElement).toBe(stable);
  expect(screen.queryByRole("alert")).toBeNull();
});
it("contains an actual legacy Render exception and recovers on changed output", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const invalid = JSON.parse(compiled());
  invalid.children.push({
    type: "span",
    style: "{",
    children: [{ type: "text", value: "must not escape" }],
  });
  const ui = render(outputPanel(JSON.stringify(invalid)));
  expect(screen.getByRole("alert").textContent).toContain(
    "This reading is unavailable",
  );
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  ui.rerender(outputPanel(compiled()));
  expect(reading().textContent).toContain("Frater Stolistes");
});
it("never dispatches participant-shaped metadata or hall-owned names as participant prose", () => {
  const raw = JSON.parse(compiled());
  const hidden = {
    type: "person",
    role: "undeclared",
    form: "subject",
    value: "Uninterpreted metadata",
  };
  raw.children = [
    {
      type: "note",
      metadata: hidden,
      children: [{ type: "text", value: "Visible safe prose" }],
    },
  ];
  render(outputPanel(JSON.stringify(raw)));
  expect(reading().textContent).toContain("Visible safe prose");
  expect(reading().textContent).not.toContain("Uninterpreted metadata");
  const hall = {
    type: "gdHall",
    children: [hidden, { type: "message", arbitrary: "diagram" }],
  };
  // The actual hall layout owns its vocabulary. Unknown art has a missing-art
  // placeholder; it never uses the ritual participant resolver or generic Render.
  expect(
    resolveHall(hall).objects.map((object) => ({
      artKey: object.artKey,
      missing: object.missing,
      labels: object.labels,
      text: object.text,
    })),
  ).toEqual([
    { artKey: "person", missing: true, labels: [], text: undefined },
    { artKey: "message", missing: true, labels: [], text: undefined },
  ]);
});

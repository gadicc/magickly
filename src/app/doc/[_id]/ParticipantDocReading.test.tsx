// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createParticipantLimitFixture,
  createParticipantReadingFixture,
} from "@/doc/fixtures/ritualParticipantReading";
import { READER_TEXT_SIZE_KEY } from "@/doc/readerTextSize";
import { createRitualMessage } from "@/doc/ritualMessage";
import {
  ReaderBoundary,
  RitualParticipantOutputSessionV2,
} from "@/doc/ritualParticipantSessionV2";
import { createEnglishParticipantSettings } from "@/doc/ritualParticipants";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "@/doc/ritualReaderV2";
import { semanticV2ToJrt } from "@/doc/semanticV2";
import LocaleProvider, { useUiLanguage } from "@/i18n/LocaleProvider";
import LocaleTheme from "@/i18n/LocaleTheme";
import { messages as english } from "@/locales/en/messages.js";
import { messages as hebrew } from "@/locales/he/messages.js";
import ReaderShell from "../ReaderShell";
import ParticipantDocReading from "./ParticipantDocReading";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => window.location.pathname,
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const offset = Object.getOwnPropertyDescriptor(window, "pageYOffset");
const height = Object.getOwnPropertyDescriptor(window, "innerHeight");
const oldScroll = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  router.refresh.mockClear();
  if (offset) Object.defineProperty(window, "pageYOffset", offset);
  if (height) Object.defineProperty(window, "innerHeight", height);
  if (oldScroll)
    Object.defineProperty(Element.prototype, "scrollIntoView", oldScroll);
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});
beforeEach(() => {
  history.replaceState(null, "", "/doc/synthetic");
  localStorage.clear();
  document.cookie = "magickly-ui-locale=; Max-Age=0; Path=/";
});
function raw() {
  const value = JSON.parse(
    JSON.stringify(semanticV2ToJrt(createParticipantReadingFixture())),
  );
  value.children.unshift({
    type: "declareVar",
    name: "myRole",
    default: "hierophant",
    label: "Synthetic role",
    varType: "select",
    children: [
      { type: "option", value: "hierophant", label: "Hierophant" },
      { type: "option", value: "member", label: "Member" },
    ],
  });
  value.children.unshift({
    type: "declareVar",
    name: "motto",
    default: "Synthetic default",
    label: "Synthetic motto",
    varType: "text",
  });
  value.children.push({
    type: "gdHall",
    children: [{ type: "caption", text: "Synthetic hall" }],
  });
  return value;
}
function ChooseHebrew() {
  const { choose } = useUiLanguage();
  return (
    <button type="button" onClick={() => void choose("he")}>
      Choose Hebrew UI
    </button>
  );
}
function view(
  contentJson: string,
  locale: "en" | "he" = "en",
  generation = "reading-a",
) {
  return (
    <LocaleProvider
      locale={locale}
      messages={locale === "he" ? hebrew : english}
      policy="private"
    >
      <LocaleTheme>
        <ChooseHebrew />
        <ReaderShell>
          <ParticipantDocReading
            contentJson={contentJson}
            generation={generation}
          />
        </ReaderShell>
      </LocaleTheme>
    </LocaleProvider>
  );
}
function mount(
  contentJson: string,
  locale: "en" | "he" = "en",
  generation = "reading-a",
) {
  return render(view(contentJson, locale, generation));
}
function openControls(locale: "en" | "he" = "en") {
  fireEvent.click(
    screen.getByRole("button", {
      name: locale === "he" ? /^תפריט הקריאה/ : /^Reader menu/,
    }),
  );
}
function form(name = "Stolistes") {
  return within(
    screen.getByRole("form", { name: "Reading settings for " + name }),
  );
}
function openParticipant(name = "Stolistes") {
  fireEvent.click(
    screen.getByText(name, { selector: "bdi" }).closest("summary")!,
  );
}
function apply(name = "Stolistes") {
  fireEvent.click(
    form(name).getByRole("button", { name: "Apply to this reading" }),
  );
}
function dismissPopover() {
  fireEvent.click(document.querySelector(".MuiBackdrop-root")!);
}

it("supplies human role names without an ancestor DocContext", () => {
  const content = JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: {
      pastHierophant: createEnglishParticipantSettings({
        title: "Frater",
        preset: "he",
      }),
    },
    children: [
      {
        type: "person",
        referenceId: "PastPerson000001",
        role: "pastHierophant",
        form: "title",
      },
    ],
  });
  expect(readRitualReaderV2(content)).not.toBeNull();
  mount(content);
  expect(
    screen.getByRole("form", { name: "Reading settings for Past Hierophant" }),
  ).toBeTruthy();
  expect(
    screen.queryByRole("form", { name: "Reading settings for PastHierophant" }),
  ).toBeNull();
});

it("places one participant panel beside one body in the reader shell", () => {
  mount(JSON.stringify(raw()));
  const shell = document.querySelector("[data-reader-shell]")!;
  const controls = shell.querySelector('[data-reader-area="controls"]')!;
  const body = shell.querySelector('[data-reader-area="body"]')!;
  expect(controls.parentElement).toBe(body.parentElement);
  expect(controls.parentElement?.style.display).toBe("contents");
  expect(controls.parentElement?.parentElement).toBe(shell);
  expect(
    within(controls as HTMLElement).getAllByRole("heading", {
      name: "Participants in this reading",
    }),
  ).toHaveLength(1);
  expect(
    within(body as HTMLElement).queryByRole("heading", {
      name: "Participants in this reading",
    }),
  ).toBeNull();
  expect(
    screen.getAllByRole("region", { name: "Ritual reading" }),
  ).toHaveLength(1);
});

it("returns keyboard focus to the participant heading after grid-boundary recovery", () => {
  let broken = true;
  function SyntheticFailure() {
    if (broken) throw new Error("Synthetic reader fault");
    return (
      <h2 tabIndex={-1} data-reader-recovery-focus="">
        Recovered participant controls
      </h2>
    );
  }
  vi.spyOn(console, "error").mockImplementation(() => {});
  render(
    <ReaderBoundary resetFor="synthetic" gridChildren>
      <SyntheticFailure />
    </ReaderBoundary>,
  );
  const retry = screen.getByRole("button", {
    name: "Try again with document defaults",
  });
  retry.focus();
  broken = false;
  fireEvent.click(retry);
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Recovered participant controls" }),
  );
});

it("retains applied choices, unfinished input, zoom and an open hall through a real locale-provider change", async () => {
  const content = JSON.stringify(raw()),
    storage = vi.spyOn(Storage.prototype, "setItem"),
    replace = vi.spyOn(history, "replaceState");
  mount(content);
  const choose = screen.getByRole("button", { name: "Choose Hebrew UI" });
  openParticipant();
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "Soror" },
  });
  fireEvent.change(form().getByLabelText("Pronouns"), {
    target: { value: "they" },
  });
  apply();
  const reading = screen.getByRole("region", { name: "Ritual reading" });
  expect(reading.textContent).toContain("Soror Stolistes. They are ready.");
  expect(reading.querySelector("b")?.textContent).toBe("Soror");
  const input = form().getByLabelText("Form of address") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "Unfinished title" } });
  openControls();
  fireEvent.click(screen.getByRole("menuitem", { name: "Text size" }));
  fireEvent.click(screen.getByRole("button", { name: "increase font size" }));
  expect(
    within(
      document.querySelector<HTMLElement>(
        ".MuiPopover-paper:not(.MuiMenu-paper)",
      )!,
    ).getByText("105%"),
  ).toBeTruthy();
  dismissPopover();
  openControls();
  fireEvent.click(screen.getByRole("menuitem", { name: "Halls" }));
  const dialog = await screen.findByRole("dialog", { name: "Synthetic hall" });
  const close = within(dialog).getByRole("button", { name: "Close" });
  close.focus();
  fireEvent.click(choose);
  await waitFor(() =>
    expect(input.labels?.[0]?.textContent).toBe("צורת פנייה"),
  );
  expect(input.value).toBe("Unfinished title");
  expect(input.isConnected).toBe(true);
  expect(reading.textContent).toContain("Soror Stolistes. They are ready.");
  expect(screen.queryByRole("dialog", { name: "Synthetic hall" })).toBe(dialog);
  expect(document.activeElement).toBe(close);
  expect(
    reading.querySelector('.docBody[lang="en"][dir="ltr"]'),
  ).not.toBeNull();
  expect(within(dialog).getByText("1 מתוך 1")).toBeTruthy();
  expect(
    within(dialog).getByText("Synthetic hall", {
      selector: 'bdi[lang="en"][dir="ltr"]',
    }),
  ).toBeTruthy();
  const diagram = dialog.querySelector("[data-testid=hall-pan-zoom-content]")!;
  expect(diagram.querySelector('figure[lang="en"][dir="ltr"]')).not.toBeNull();
  await waitFor(() =>
    expect(diagram.querySelector("figure svg")).not.toBeNull(),
  );
  expect(diagram.querySelector("div > figure")).not.toBeNull();
  fireEvent.click(close);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const translatedInput = screen.getByLabelText("צורת פנייה");
  expect(translatedInput).toBe(input);
  const variable = screen.getByLabelText("Synthetic motto");
  expect(variable.getAttribute("lang")).toBe("en");
  expect(variable.getAttribute("dir")).toBe("auto");
  const roleControl = screen.getByRole("combobox", { name: "Synthetic role" });
  const roleLabel = document.getElementById(
    roleControl.getAttribute("aria-labelledby")!,
  );
  expect(
    roleLabel?.querySelector('bdi[lang="en"][dir="ltr"]')?.textContent,
  ).toBe("Synthetic role");
  expect(
    roleControl.querySelector('bdi[lang="en"][dir="ltr"]')?.textContent,
  ).toBe("Hierophant");
  fireEvent.mouseDown(roleControl);
  expect(
    screen
      .getByRole("option", { name: "Member" })
      .querySelector('bdi[lang="en"][dir="ltr"]')?.textContent,
  ).toBe("Member");
  fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  openControls("he");
  fireEvent.click(screen.getByRole("menuitem", { name: "גודל הכתב" }));
  expect(
    within(
      document.querySelector<HTMLElement>(
        ".MuiPopover-paper:not(.MuiMenu-paper)",
      )!,
    ).getByText("105%"),
  ).toBeTruthy();
  expect(router.refresh).toHaveBeenCalledTimes(1);
  expect(storage.mock.calls.map(([key]) => key)).toEqual([
    READER_TEXT_SIZE_KEY,
    "magickly-ui-locale",
  ]);
  expect(replace).not.toHaveBeenCalled();
  expect(location.search).toBe("");
  expect(content).not.toContain("Soror");
});

function navigationContent() {
  const message = createRitualMessage(
    `.input {$candidateVerb :string}
.match $candidateVerb
singular-verb {{One is ready.}}
plural-verb {{{#person role=candidate form=subject capitalization=sentence /} {#variable}are{/variable} ready.}}
* {{The candidate is ready.}}`,
    {
      candidateVerb: {
        role: "candidate",
        locale: "en",
        feature: "verbAgreement",
      },
    },
    "The candidate is ready.",
  );
  return JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: {
      candidate: createEnglishParticipantSettings({
        title: "Frater",
        preset: "he",
      }),
    },
    children: [
      {
        type: "declareVar",
        name: "myRole",
        default: "hierophant",
        hidden: true,
      },
      { type: "message", referenceId: "RootMessage00001", message },
      ...[1, 2, 3].map((n) => ({
        type: "task",
        role: n === 1 ? "member" : "hierophant",
        say: true,
        children: [{ type: "text", value: "Synthetic task " + n }],
      })),
    ],
  });
}
it("keeps next-task counting and pixel return after participant root splicing", () => {
  const content = navigationContent(),
    profile = readRitualReaderV2(content);
  expect(profile).not.toBeNull();
  if (!profile) throw Error("Invalid navigation fixture");
  const a = materializeRitualReaderV2(profile).document,
    b = materializeRitualReaderV2(profile, {
      local: {
        candidate: createEnglishParticipantSettings({
          title: "Frater",
          preset: "they",
        }),
      },
    }).document;
  const indices = (doc: typeof a) =>
    doc.children.flatMap((n, i) =>
      n && typeof n === "object" && !Array.isArray(n) && n.type === "task"
        ? [i]
        : [],
    );
  expect([a.children.length, b.children.length]).toEqual([5, 8]);
  expect([indices(a), indices(b)]).toEqual([
    [2, 3, 4],
    [5, 6, 7],
  ]);
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: 500,
    writable: true,
  });
  Object.defineProperty(window, "pageYOffset", {
    configurable: true,
    value: 0,
    writable: true,
  });
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(
    function (this: HTMLElement) {
      return (this.matches('[data-ritual-frame="task"]')
        ? [this.getBoundingClientRect()]
        : []) as unknown as DOMRectList;
    },
  );
  const originalRect = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (!this.matches('[data-ritual-frame="task"]'))
        return originalRect.call(this);
      const text = this.textContent ?? "";
      const top = text.includes("Synthetic task 1")
        ? 4000
        : text.includes("Synthetic task 2")
          ? 4200
          : 4600;
      return new DOMRect(0, top - window.pageYOffset, 400, 60);
    },
  );
  const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  const back = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  mount(content);
  fireEvent.scroll(window);
  openParticipant("Candidate");
  // Applying expands the message roots; the drawn task sequence stays unchanged.
  Object.defineProperty(window, "pageYOffset", {
    configurable: true,
    value: 2800,
    writable: true,
  });
  fireEvent.change(form("Candidate").getByLabelText("Pronouns"), {
    target: { value: "they" },
  });
  apply("Candidate");
  expect(
    screen.getByRole("region", { name: "Ritual reading" }).textContent,
  ).toContain("They are ready.");
  const control = screen.getByRole("button", {
    name: /^Reader menu/,
  });
  openControls();
  fireEvent.click(
    screen.getByRole("menuitem", { name: "Jump to your next line" }),
  );
  // Task 2 ends at viewport1460; the jump leaves88px below it in500px.
  expect(scroll).toHaveBeenCalledExactlyOnceWith(0, 1048);
  expect(control.textContent).toBe("1");
  openControls();
  openControls();
  fireEvent.click(screen.getByRole("menuitem", { name: "Jump back" }));
  expect(back).toHaveBeenCalledExactlyOnceWith(0, 2800);
});

it("contains an actual legacy Render exception without exposing its error message", () => {
  const content = raw();
  content.children.push({
    type: "img",
    src: "/synthetic-broken.svg",
    style: "{",
  });
  const json = JSON.stringify(content);
  expect(readRitualReaderV2(json)).not.toBeNull();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mount(json);
  expect(screen.getByRole("alert").textContent).toContain(
    "This reading is unavailable",
  );
  expect(screen.queryByRole("form")).toBeNull();
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  let parserMessage = "";
  try {
    JSON.parse("{");
  } catch (error) {
    parserMessage = (error as Error).message;
  }
  expect(parserMessage).not.toBe("");
  expect(document.body.textContent).not.toContain(parserMessage);
});
it("withholds DocView for an oversized document default", () => {
  const content = JSON.stringify(
    semanticV2ToJrt(createParticipantLimitFixture()),
  );
  mount(content);
  expect(screen.getByRole("alert").textContent).toContain("too large");
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Ritual reading controls" }),
  ).toBeNull();
});

function insertedRules(node: Element, property?: string) {
  const classes = [...node.classList].filter((name) =>
    /^(mui|muirtl|ritual-ltr)-/.test(name),
  );
  expect(classes.length).toBeGreaterThan(0);
  const rules: CSSStyleRule[] = [];
  function visit(list: CSSRuleList) {
    for (const rule of list) {
      if ("selectorText" in rule) rules.push(rule as CSSStyleRule);
      if ("cssRules" in rule) visit((rule as CSSGroupingRule).cssRules);
    }
  }
  for (const sheet of document.styleSheets) visit(sheet.cssRules);
  const matched = rules.filter((rule) =>
    classes.some((name) => rule.selectorText.includes("." + name)),
  );
  expect(matched.length).toBeGreaterThan(0);
  return matched
    .map((rule) =>
      property ? rule.style.getPropertyValue(property) : rule.cssText,
    )
    .join("\n")
    .replace(/\s+/g, "");
}
it.each(["en", "he"] as const)(
  "uses real physical English styles and ambient %s menu styles/origins",
  async (locale) => {
    const rect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return this.matches('button[role="menuitem"]')
          ? {
              x: 500,
              y: 400,
              left: 500,
              right: 540,
              top: 400,
              bottom: 440,
              width: 40,
              height: 40,
              toJSON() {
                return {};
              },
            }
          : rect.call(this);
      },
    );
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.matches(".MuiPopover-paper") ? 200 : 0;
      },
    );
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.matches(".MuiPopover-paper") ? 100 : 0;
      },
    );
    mount(JSON.stringify(raw()), locale);
    const task = document.querySelector(
      '[data-ritual-frame="task"][data-audience="self"]',
    )!;
    // Main now owns physical task offsets in its CSS module. Its frame/browser
    // checks cover those rules; keep the English cache boundary and real portal
    // style/origin assertions here, independent of the interface direction.
    const prose = task.closest('.docBody[lang="en"][dir="ltr"]')!;
    expect(prose).not.toBeNull();
    expect(prose.className).toContain("ritual-ltr-");
    const dial = document.querySelector(".MuiSpeedDial-root")!;
    expect(insertedRules(dial)).toContain(
      locale === "he" ? "left:16px" : "right:16px",
    );
    expect(insertedRules(dial)).not.toContain(
      locale === "he" ? "right:16px" : "left:16px",
    );
    for (const action of [
      locale === "he" ? "גודל הכתב" : "Text size",
      locale === "he" ? "תוכן העניינים" : "Contents",
    ]) {
      openControls(locale);
      fireEvent.click(screen.getByRole("menuitem", { name: action }));
      const isContents =
        action === (locale === "he" ? "תוכן העניינים" : "Contents");
      const paper = document.querySelector(
        isContents
          ? "#toc .MuiMenu-paper"
          : ".MuiPopover-paper:not(.MuiMenu-paper)",
      ) as HTMLElement;
      expect(paper).not.toBeNull();
      expect(paper.closest(".docBody")).toBeNull();
      expect(paper.className).toContain(locale === "he" ? "muirtl-" : "mui-");
      await waitFor(() =>
        expect(paper.style.left).toBe(locale === "he" ? "540px" : "300px"),
      );
      const css = insertedRules(paper);
      expect(css).toContain(locale === "he" ? "left:-5px" : "right:-5px");
      expect(css).not.toContain(locale === "he" ? "right:-5px" : "left:-5px");
      dismissPopover();
      await waitFor(() =>
        expect(document.querySelector(".MuiPopover-root")).toBeNull(),
      );
    }
  },
);
it("resets ephemeral settings and drafts on a new generation even with identical content", () => {
  const content = JSON.stringify(raw()),
    mounted = mount(content);
  openParticipant();
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "Soror" },
  });
  apply();
  const draft = form().getByLabelText("Form of address");
  fireEvent.change(draft, { target: { value: "Unfinished" } });
  mounted.rerender(view(content, "en", "reading-b"));
  expect(
    screen.getByRole("region", { name: "Ritual reading" }).textContent,
  ).toContain("Frater Stolistes. He is ready.");
  openParticipant();
  const fresh = form().getByLabelText("Form of address") as HTMLInputElement;
  expect(fresh).not.toBe(draft);
  expect(fresh.value).toBe("Frater");
});
it("keeps hall ordinals and title hashes after a root message expands", async () => {
  const scrolled = vi.fn();
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: scrolled,
  });
  const value = JSON.parse(navigationContent());
  value.children.unshift({ type: "title", text: "Synthetic navigation" });
  value.children.push({
    type: "gdHall",
    children: [{ type: "caption", text: "Synthetic navigation hall" }],
  });
  const content = JSON.stringify(value),
    profile = readRitualReaderV2(content);
  expect(profile).not.toBeNull();
  if (!profile) throw Error("Invalid anchor fixture");
  expect([
    materializeRitualReaderV2(profile).document.children.length,
    materializeRitualReaderV2(profile, {
      local: {
        candidate: createEnglishParticipantSettings({
          title: "Frater",
          preset: "they",
        }),
      },
    }).document.children.length,
  ]).toEqual([7, 10]);
  mount(content);
  expect(document.querySelectorAll("#hall-1")).toHaveLength(1);
  expect(document.getElementById("Synthetic_navigation")).not.toBeNull();
  openParticipant("Candidate");
  fireEvent.change(form("Candidate").getByLabelText("Pronouns"), {
    target: { value: "they" },
  });
  apply("Candidate");
  expect(document.querySelectorAll("#hall-1")).toHaveLength(1);
  expect(document.getElementById("Synthetic_navigation")).not.toBeNull();
  openControls();
  fireEvent.click(screen.getByRole("menuitem", { name: "Contents" }));
  const entry = screen.getByRole("menuitem", { name: "Synthetic navigation" });
  expect(entry.querySelector('bdi[lang="en"][dir="ltr"]')).not.toBeNull();
  fireEvent.click(entry);
  expect(location.hash).toBe("#Synthetic_navigation");
  expect(scrolled).toHaveBeenCalledExactlyOnceWith();
  expect(scrolled.mock.contexts[0]).toBe(
    document.getElementById("Synthetic_navigation"),
  );
});

it.each([undefined, ""])(
  "does not manufacture labels or outline content for an absent/empty authored label (%s)",
  (label) => {
    const content = raw();
    for (const node of content.children)
      if (node.type === "declareVar") node.label = label;
    const json = JSON.stringify(content);
    expect(readRitualReaderV2(json)).not.toBeNull();
    mount(json);
    const field = screen
      .getByDisplayValue("Synthetic default")
      .closest(".MuiFormControl-root")!;
    expect(field.querySelector("label")).toBeNull();
    expect(field.querySelector("fieldset bdi")).toBeNull();
    const select = within(
      document.querySelector<HTMLElement>('[data-reader-area="controls"]')!,
    )
      .getByRole("combobox", { name: "" })
      .closest(".MuiFormControl-root")!;
    expect(select.querySelector("fieldset bdi")).toBeNull();
  },
);

it("restores heading focus across both output-limit layout transitions", () => {
  const content = JSON.parse(
    JSON.stringify(semanticV2ToJrt(createParticipantLimitFixture())),
  );
  content.participantFallbacks.stolistes.title = "Frater";
  // Use the real bounded materializer and forms. The layout seam avoids mounting
  // 17,000 identical text spans; the app's actual DocRender has its own tests.
  render(
    <LocaleProvider locale="en" messages={english} policy="private">
      <LocaleTheme>
        <RitualParticipantOutputSessionV2
          contentJson={JSON.stringify(content)}
          generation="limit-crossing"
          renderBody={() => <p>Restored bounded reading</p>}
          renderLayout={(_document, controls) => (
            <main>
              {controls}
              <section aria-label="Ritual reading">
                Restored bounded reading
              </section>
            </main>
          )}
        />
      </LocaleTheme>
    </LocaleProvider>,
  );
  expect(screen.getByRole("region", { name: "Ritual reading" })).toBeTruthy();
  openParticipant();
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "x".repeat(256) },
  });
  apply();
  expect(screen.getByRole("alert").textContent).toContain("too large");
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Participants in this reading" }),
  );
  const reset = screen.getByRole("button", {
    name: "Use document defaults for all participants",
  });
  reset.focus();
  fireEvent.click(reset);
  expect(screen.getByRole("region", { name: "Ritual reading" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Participants in this reading" }),
  );
});

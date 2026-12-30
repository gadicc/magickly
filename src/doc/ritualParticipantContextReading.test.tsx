// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { participantContextReadingFixture } from "../../tests/fixtures/participantContextReading";
import ParticipantDocReading from "../app/doc/[_id]/ParticipantDocReading";
import ReaderShell from "../app/doc/ReaderShell";
import LocaleProvider, { useUiLanguage } from "../i18n/LocaleProvider";
import LocaleTheme from "../i18n/LocaleTheme";
import { messages as english } from "../locales/en/messages.js";
import { messages as hebrew } from "../locales/he/messages.js";
import {
  createParticipantLimitFixture,
  createParticipantReadingFixture,
} from "./fixtures/ritualParticipantReading";
import { RitualParticipantMemory } from "./ritualParticipantMemory";
import { RitualParticipantOutputSessionV2 } from "./ritualParticipantSessionV2";
import { createEnglishParticipantSettings } from "./ritualParticipants";
import * as readerModule from "./ritualReaderV2";
import { semanticV2ToJrt } from "./semanticV2";
import type { TempleContextControlsProps } from "./TempleContextControls";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  history.replaceState(null, "", "/doc/synthetic-context");
  localStorage.clear();
  document.cookie = "magickly-ui-locale=; Max-Age=0; Path=/";
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  router.refresh.mockClear();
});
function content() {
  const raw = JSON.parse(
    JSON.stringify(semanticV2ToJrt(createParticipantReadingFixture())),
  );
  raw.participantFallbacks.dadouchos = createEnglishParticipantSettings({
    title: "Frater",
    preset: "he",
  });
  raw.children.push(
    {
      type: "task",
      say: true,
      role: "hierophant",
      children: [
        {
          type: "person",
          referenceId: "C3Reader00000001",
          role: "dadouchos",
          form: "title",
        },
        { type: "text", value: " waits." },
      ],
    },
    {
      type: "task",
      do: true,
      role: "hierophant",
      children: [
        {
          type: "person",
          referenceId: "C3Reader00000002",
          role: "stolistes",
          form: "address",
          label: "Stolistes",
          authoredTitle: "Frater",
          sourceLocale: "en",
        },
        { type: "text", value: ". Pass the cup to " },
        {
          type: "person",
          referenceId: "C3Reader00000003",
          role: "stolistes",
          form: "object",
        },
        { type: "text", value: "." },
      ],
    },
  );
  return JSON.stringify(raw);
}
type Fixture = ReturnType<typeof participantContextReadingFixture>;
function ChooseHebrew() {
  const { choose } = useUiLanguage();
  return (
    <button type="button" onClick={() => void choose("he")}>
      Choose Hebrew UI
    </button>
  );
}
function view(
  f: Fixture,
  templeContext?: TempleContextControlsProps,
  locale: "en" | "he" = "en",
  generation = "context-reading",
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
            contentJson={f.contentJson}
            generation={generation}
            memory={f.memory}
            templeContext={templeContext}
          />
        </ReaderShell>
      </LocaleTheme>
    </LocaleProvider>
  );
}
/** Publish below the language providers, as the private reader does; provider context must stay stable. */
function ParentPublication({ fixture: f }: { fixture: Fixture }) {
  const [, publish] = useReducer((value: number) => value + 1, 0);
  return (
    <>
      <button type="button" onClick={publish}>
        Publish context
      </button>
      <ReaderShell>
        <ParticipantDocReading
          contentJson={f.contentJson}
          generation="context-reading"
          memory={f.memory}
        />
      </ReaderShell>
    </>
  );
}
function body() {
  return document.querySelector<HTMLElement>('[data-reader-area="body"]')!;
}
function summary(role = "Stolistes") {
  return screen
    .getByText(role, { selector: "summary bdi" })
    .closest("summary")!;
}
function form(role = "Stolistes") {
  return within(
    screen.getByRole("form", { name: `Reading settings for ${role}` }),
  );
}
function applyTitle(title: string, role = "Stolistes") {
  fireEvent.click(summary(role));
  fireEvent.change(form(role).getByLabelText("Form of address"), {
    target: { value: title },
  });
  fireEvent.click(
    form(role).getByRole("button", { name: "Apply to this reading" }),
  );
}
const withValues = "Ceremony defaults apply where you have not set your own.";
const withoutValues =
  "This ceremony sets no participant defaults. Document defaults apply where you have not set your own.";
const unavailable =
  "Ceremony defaults are not available. Document defaults apply where you have not set your own.";

describe("checked memory-backed participant composition", () => {
  it("resolves ceremony speech and action wording, with generated bold only in speech", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateCeremony();
    render(view(f));
    expect(body().textContent).toContain("Soror Stolistes. She is ready.");
    const action = body().querySelector('[data-kind="do"]')!;
    const speech = body().querySelector('[data-kind="say"]')!;
    expect(action.textContent).toContain(
      "Soror Stolistes. Pass the cup to her.",
    );
    expect(action.querySelectorAll("b")).toHaveLength(0);
    const note = [
      ...body().querySelectorAll('[data-ritual-frame="note"]'),
    ].find((n) => n.textContent?.startsWith("Address "))!;
    expect(note.textContent).toContain("Address her with her title.");
    expect(note.querySelector('span[dir="auto"] > b')).toBeNull();
    expect(
      [...speech.querySelectorAll("b")].map((node) => node.textContent),
    ).toContain("Soror");
    expect(
      [...speech.querySelectorAll("b")].some(
        (node) => node.textContent?.toLowerCase() === "she",
      ),
    ).toBe(true);
    expect(screen.getByText(withValues)).toBeTruthy();
    expect(summary().textContent).toContain("Ceremony defaults");
    fireEvent.click(summary());
    expect(
      (form().getByLabelText("Form of address") as HTMLInputElement).value,
    ).toBe("Frater");
    expect((form().getByLabelText("Pronouns") as HTMLSelectElement).value).toBe(
      "he",
    );
    expect(
      form().getByRole("button", { name: "Use ceremony defaults" }),
    ).toBeTruthy();
  });
  it("uses document labels for fallback-only ceremony roles and never mixes stale C1 props", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateTemple();
    const stale = f.templeControls();
    await f.activateCeremony({ fallback: true });
    render(view(f, stale));
    expect(body().textContent).toContain("Frater Stolistes. He is ready.");
    expect(body().textContent).not.toContain("Temple title");
    expect(
      screen.queryByRole("region", {
        name: "Temple defaults for this reading",
      }),
    ).toBeNull();
    expect(screen.getByText(withoutValues)).toBeTruthy();
    expect(summary().textContent).toContain("Document defaults");
    fireEvent.click(summary());
    expect(
      form().getByRole("button", { name: "Use document defaults" }),
    ).toBeTruthy();
    expect(
      form().queryByRole("button", { name: "Use ceremony defaults" }),
    ).toBeNull();
    expect(f.memory.readingContext().layers).not.toHaveProperty("temple");
  });
  it("uses complete document grammar for a title-only ceremony component without prefill", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateCeremony({ titleOnly: true });
    render(view(f));
    expect(body().textContent).toContain("Soror Stolistes. He is ready.");
    fireEvent.click(summary());
    expect(
      (form().getByLabelText("Form of address") as HTMLInputElement).value,
    ).toBe("Frater");
    expect((form().getByLabelText("Pronouns") as HTMLSelectElement).value).toBe(
      "he",
    );
  });
  it.each(["temple", "ceremony"] as const)(
    "%s expiry on own Apply pauses both earlier and just-applied locals without a parent render",
    async (source) => {
      const f = participantContextReadingFixture(content());
      if (source === "temple") await f.activateTemple();
      else await f.activateCeremony();
      const controls = source === "temple" ? f.templeControls() : undefined;
      f.memory.apply("stolistes", f.ownSettings);
      render(view(f, controls));
      expect(body().textContent).toContain("My own title Stolistes");
      f.setNow(1500);
      applyTitle("New local choice", "Dadouchos");
      expect(f.memory.readApplied()).toEqual({});
      expect(f.memory.readingContext().suspendedCount).toBe(2);
      expect(body().textContent).toContain("Frater Stolistes. He is ready.");
      expect(body().textContent).not.toContain("My own title");
      expect(body().textContent).not.toContain("New local choice");
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Participants in this reading" }),
      );
      if (source === "temple") {
        const panel = within(
          screen.getByRole("region", {
            name: "Temple defaults for this reading",
          }),
        );
        expect(
          panel.getByText(
            "This reading's temple defaults have expired. Check for a fresh copy and choose it to continue.",
          ),
        ).toBeTruthy();
        expect(
          panel.getByRole("button", { name: "Reapply local settings" }),
        ).toBeTruthy();
        expect(panel.queryByText("Temple title")).toBeNull();
      } else {
        expect(screen.getByText(unavailable)).toBeTruthy();
        expect(
          screen.getByText("Some of your settings are paused."),
        ).toBeTruthy();
        expect(
          screen.queryByRole("button", { name: "Reapply local settings" }),
        ).toBeNull();
      }
    },
  );
  it("observes clock rollback on a local Reset without relying on an adapter update", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateCeremony();
    f.memory.apply("dadouchos", f.ownSettings);
    render(view(f));
    fireEvent.click(summary());
    f.setNow(999);
    fireEvent.click(
      form().getByRole("button", { name: "Use ceremony defaults" }),
    );
    expect(f.memory.readingContext()).toMatchObject({
      status: "clock-rollback",
      local: {},
      layers: {},
      suspendedCount: 1,
    });
    expect(body().textContent).toContain("Frater Stolistes. He is ready.");
    expect(screen.getByText("Some of your settings are paused.")).toBeTruthy();
  });
  it("recomposes on an identical-props parent publication in ceremony mode", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateCeremony();
    render(
      <LocaleProvider locale="en" messages={english} policy="private">
        <LocaleTheme>
          <ParentPublication fixture={f} />
        </LocaleTheme>
      </LocaleProvider>,
    );
    expect(body().textContent).toContain("Soror Stolistes. She is ready.");
    f.setNow(1500);
    fireEvent.click(screen.getByRole("button", { name: "Publish context" }));
    expect(body().textContent).toContain("Frater Stolistes. He is ready.");
    expect(screen.getByText(unavailable)).toBeTruthy();
  });
  it("rechecks through a real locale-only provider change", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateCeremony();
    f.memory.apply("stolistes", f.ownSettings);
    render(view(f));
    f.setNow(1500);
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Choose Hebrew UI" })),
    );
    expect(body().textContent).toContain("Frater Stolistes. He is ready.");
    expect(body().textContent).not.toContain("My own title");
    expect(f.memory.readingContext()).toMatchObject({
      local: {},
      suspendedCount: 1,
    });
    expect(
      body().getAttribute("lang") ??
        body().querySelector("[lang]")?.getAttribute("lang"),
    ).toBe("en");
  });
  it("retains own drafts on ordinary renders and applies/resets through the owner map", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateCeremony();
    const mounted = render(view(f));
    fireEvent.click(summary());
    fireEvent.change(form().getByLabelText("Form of address"), {
      target: { value: "My unfinished title" },
    });
    mounted.rerender(view(f));
    expect(
      (form().getByLabelText("Form of address") as HTMLInputElement).value,
    ).toBe("My unfinished title");
    fireEvent.click(
      form().getByRole("button", { name: "Apply to this reading" }),
    );
    expect(f.memory.readApplied().stolistes.title).toBe("My unfinished title");
    expect(body().textContent).toContain(
      "My unfinished title Stolistes. He is ready.",
    );
    fireEvent.click(
      form().getByRole("button", { name: "Use ceremony defaults" }),
    );
    expect(f.memory.readApplied()).toEqual({});
    expect(body().textContent).toContain("Soror Stolistes. She is ready.");
  });
  it("reflects withdrawal and explains paused locals on the next real composition", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateCeremony();
    f.memory.apply("stolistes", f.ownSettings);
    const mounted = render(view(f));
    await f.withdrawCeremony();
    mounted.rerender(view(f));
    expect(body().textContent).toContain("Frater Stolistes. He is ready.");
    expect(screen.getByText(unavailable)).toBeTruthy();
    expect(screen.getByText("Some of your settings are paused.")).toBeTruthy();
    expect(f.memory.readingContext().status).toBe("withdrawn");
  });
  it.each(["temple", "ceremony"] as const)(
    "memory-only adapter retry detaches %s values before remount",
    async (source) => {
      const f = participantContextReadingFixture(content());
      if (source === "temple") await f.activateTemple();
      else await f.activateCeremony();
      vi.spyOn(console, "error").mockImplementation(() => {});
      const fault = vi
        .spyOn(readerModule, "materializeRitualReaderV2")
        .mockImplementation(() => {
          throw Error("Synthetic body failure");
        });
      render(view(f));
      const retry = screen.getByRole("button", {
        name: "Try again with document defaults",
      });
      fault.mockRestore();
      fireEvent.click(retry);
      expect(body().textContent).toContain("Frater Stolistes. He is ready.");
      expect(body().textContent).not.toContain("Temple title");
      expect(f.memory.readingContext().layers).toEqual({});
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Participants in this reading" }),
      );
    },
  );
  it("uses exactly one owner clock for each composition, with no extra adapter reader", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateTemple();
    const controls = f.templeControls();
    const presentations = vi.spyOn(f.memory, "readingPresentation");
    const materializations = vi.spyOn(
      readerModule,
      "materializeRitualReaderV2",
    );
    const oldSnapshot = vi.spyOn(f.memory, "readingContext");
    const oldView = vi.spyOn(f.memory, "contextView");
    f.resetClockReads();
    render(view(f, controls));
    const expectOneCapture = () => {
      expect(presentations.mock.calls.length).toBeGreaterThan(0);
      expect(f.clockReads()).toBe(presentations.mock.calls.length);
      expect(materializations.mock.calls.length).toBe(
        presentations.mock.calls.length,
      );
      expect(oldSnapshot).not.toHaveBeenCalled();
      expect(oldView).not.toHaveBeenCalled();
    };
    expectOneCapture();
    const mountedCount = presentations.mock.calls.length;
    applyTitle("Own clock choice");
    expect(presentations.mock.calls.length).toBeGreaterThan(mountedCount);
    expectOneCapture();
    const appliedCount = presentations.mock.calls.length;
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Choose Hebrew UI" })),
    );
    expect(presentations.mock.calls.length).toBeGreaterThan(appliedCount);
    expectOneCapture();
    expect(body().textContent).toContain("Own clock choice Stolistes");
  });
  it("never selects, adopts or reapplies a shared context while composing", async () => {
    const f = participantContextReadingFixture(content());
    await f.activateCeremony();
    const actions = [
      vi.spyOn(f.memory, "selectCeremony"),
      vi.spyOn(f.memory, "adoptContextCandidate"),
      vi.spyOn(f.memory, "reapplySuspended"),
    ];
    const mounted = render(view(f));
    applyTitle("Own independent choice");
    mounted.rerender(view(f));
    for (const action of actions) expect(action).not.toHaveBeenCalled();
  });
  it("keeps the public no-memory adapter free of private context reads", () => {
    const read = vi.spyOn(
      RitualParticipantMemory.prototype,
      "readingPresentation",
    );
    render(
      <LocaleProvider locale="en" messages={english} policy="private">
        <LocaleTheme>
          <ReaderShell>
            <ParticipantDocReading
              contentJson={content()}
              generation="public-reading"
            />
          </ReaderShell>
        </LocaleTheme>
      </LocaleProvider>,
    );
    expect(body().textContent).toContain("Frater Stolistes. He is ready.");
    expect(read).not.toHaveBeenCalled();
    applyTitle("My public reading choice");
    expect(body().textContent).toContain(
      "My public reading choice Stolistes. He is ready.",
    );
    expect(read).not.toHaveBeenCalled();
  });
});

it("detaches an over-limit ceremony copy and recomposes document defaults without a stale snapshot", async () => {
  const raw = JSON.parse(
    JSON.stringify(semanticV2ToJrt(createParticipantLimitFixture())),
  );
  raw.participantFallbacks.stolistes.title = "Frater";
  const f = participantContextReadingFixture(JSON.stringify(raw));
  await f.activateCeremony({ title: "x".repeat(256) });
  render(
    <LocaleProvider locale="en" messages={english} policy="private">
      <LocaleTheme>
        <RitualParticipantOutputSessionV2
          contentJson={f.contentJson}
          generation="ceremony-limit"
          memory={f.memory}
          renderBody={() => <p>Bounded synthetic reading</p>}
          renderLayout={(_document, controls) => (
            <main>
              {controls}
              <section aria-label="Ritual reading">
                Bounded synthetic reading
              </section>
            </main>
          )}
        />
      </LocaleTheme>
    </LocaleProvider>,
  );
  // Keep the real bounded materializer/forms; the layout seam avoids 17,000 DOM spans.
  expect(screen.getByRole("alert").textContent).toContain(
    "This reading is too large to display with its ceremony defaults. Try document defaults.",
  );
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  fireEvent.click(
    screen.getByRole("button", {
      name: "Use document defaults for this ceremony reading",
    }),
  );
  expect(screen.queryByRole("alert")).toBeNull();
  expect(
    screen.getByRole("region", { name: "Ritual reading" }).textContent,
  ).toContain("Bounded synthetic reading");
  expect(f.memory.readingContext().layers).toEqual({});
  expect(f.memory.beginCeremony(true)).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Participants in this reading" }),
  );
});
it("keeps a valid ceremony and own unfinished forms through a real Hebrew UI change", async () => {
  const f = participantContextReadingFixture(content());
  await f.activateCeremony();
  render(view(f));
  fireEvent.click(summary());
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "Unfinished ceremony-local wording" },
  });
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Choose Hebrew UI" })),
  );
  expect(
    screen.getByDisplayValue("Unfinished ceremony-local wording"),
  ).toBeTruthy();
  expect(body().textContent).toContain("Soror Stolistes. She is ready.");
  expect(f.memory.readApplied()).toEqual({});
});
it("restores a valid ceremony and own draft after the protected caller unmounts a hidden reading", async () => {
  const f = participantContextReadingFixture(content());
  await f.activateCeremony();
  const mounted = render(view(f));
  fireEvent.click(summary());
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "Retained unfinished wording" },
  });
  f.memory.hide("hidden");
  mounted.unmount();
  expect(document.querySelector('[data-reader-area="body"]')).toBeNull();
  f.setNow(1100);
  f.reopen();
  render(view(f));
  expect(body().textContent).toContain("Soror Stolistes. She is ready.");
  fireEvent.click(summary());
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Retained unfinished wording");
});
it("does not steal surviving focus outside the changing participant controls", async () => {
  const f = participantContextReadingFixture(content());
  await f.activateCeremony();
  const mounted = render(view(f));
  const other = screen.getByRole("button", { name: "Choose Hebrew UI" });
  other.focus();
  f.setNow(1500);
  mounted.rerender(view(f));
  expect(body().textContent).toContain("Frater Stolistes. He is ready.");
  expect(document.activeElement).toBe(other);
});
it("delegates recovery to supplied protected reset actions even after the active source changed", async () => {
  const f = participantContextReadingFixture(content());
  await f.activateTemple();
  const supplied = f.templeControls();
  const reset = vi.spyOn(supplied.actions, "resetAll");
  await f.activateCeremony();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = vi
    .spyOn(readerModule, "materializeRitualReaderV2")
    .mockImplementation(() => {
      throw Error("Synthetic body failure");
    });
  render(view(f, supplied));
  const retry = screen.getByRole("button", {
    name: "Try again with document defaults",
  });
  failure.mockRestore();
  fireEvent.click(retry);
  expect(reset).toHaveBeenCalledOnce();
  expect(f.memory.readingContext().layers).toEqual({});
  expect(body().textContent).toContain("Frater Stolistes. He is ready.");
});

it.each(["values", "fallback", "expired"] as const)(
  "renders reviewed Hebrew %s notices while ritual wording and editable defaults stay English",
  async (kind) => {
    const f = participantContextReadingFixture(content());
    await f.activateCeremony({ fallback: kind === "fallback" });
    if (kind === "expired") {
      f.memory.apply("stolistes", f.ownSettings);
      f.setNow(1500);
    }
    render(view(f, undefined, "he"));
    const notice = {
      values:
        "ברירות המחדל של אירוע הטקס חלות בתפקידים שלא הגדרתם להם הגדרות משלכם.",
      fallback:
        "באירוע הטקס הזה לא הוגדרו ברירות מחדל למשתתפים. ברירות המחדל של המסמך חלות בתפקידים שלא הגדרתם להם הגדרות משלכם.",
      expired:
        "ברירות המחדל של אירוע הטקס אינן זמינות. ברירות המחדל של המסמך חלות בתפקידים שלא הגדרתם להם הגדרות משלכם.",
    }[kind];
    expect(screen.getByText(notice)).toBeTruthy();
    expect(body().textContent).toContain(
      kind === "values"
        ? "Soror Stolistes. She is ready."
        : "Frater Stolistes. He is ready.",
    );
    expect(summary().textContent).toContain(
      kind === "values"
        ? "ברירות המחדל של אירוע הטקס"
        : "ברירות המחדל של המסמך",
    );
    fireEvent.click(summary());
    const ownForm = within(screen.getByRole("form", { name: /Stolistes/ }));
    expect(
      (ownForm.getByDisplayValue("Frater") as HTMLInputElement).value,
    ).toBe("Frater");
    if (kind === "values")
      expect(
        ownForm.getByRole("button", {
          name: "שימוש בברירות המחדל של אירוע הטקס",
        }),
      ).toBeTruthy();
    if (kind === "expired")
      expect(screen.getByText("חלק מההגדרות שלכם מושהות.")).toBeTruthy();
  },
);

it("private unfinished input survives suspension but is refused for changed authored defaults", () => {
  const f = participantContextReadingFixture(content());
  const mounted = render(view(f));
  fireEvent.click(summary());
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "Earlier unfinished participant title" },
  });
  const changed = JSON.parse(f.contentJson);
  changed.participantFallbacks.stolistes = createEnglishParticipantSettings({
    title: "Tutor",
    preset: "they",
  });
  // Authored address references must agree with the changed declaration.
  const updateAddresses = (node: Record<string, unknown>) => {
    if (
      node.type === "person" &&
      node.role === "stolistes" &&
      node.form === "address"
    )
      node.authoredTitle = "Tutor";
    if (Array.isArray(node.children)) node.children.forEach(updateAddresses);
  };
  updateAddresses(changed);
  expect(
    readerModule.readRitualReaderV2(JSON.stringify(changed)),
  ).not.toBeNull();
  mounted.rerender(view({ ...f, contentJson: JSON.stringify(changed) }));
  if (!(summary().parentElement as HTMLDetailsElement).open)
    fireEvent.click(summary());
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Tutor");
});
it("a new private reading generation cannot restore another scope's unfinished input even with equal defaults", () => {
  const f = participantContextReadingFixture(content());
  const mounted = render(view(f));
  fireEvent.click(summary());
  fireEvent.change(form().getByLabelText("Form of address"), {
    target: { value: "Original reading unfinished input" },
  });
  mounted.rerender(view(f, undefined, "en", "distinct-owned-reading"));
  fireEvent.click(summary());
  expect(
    (form().getByLabelText("Form of address") as HTMLInputElement).value,
  ).toBe("Frater");
});

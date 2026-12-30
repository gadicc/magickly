// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type ReactNode, useLayoutEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { participantContextReadingFixture } from "../../tests/fixtures/participantContextReading";
import ParticipantDocReading from "../app/doc/[_id]/ParticipantDocReading";
import LocaleProvider, { useUiLanguage } from "../i18n/LocaleProvider";
import LocaleTheme from "../i18n/LocaleTheme";
import { messages } from "../locales/en/messages.js";
import {
  createParticipantLimitFixture,
  createParticipantReadingFixture,
} from "./fixtures/ritualParticipantReading";
import type { PrivateParticipantActions } from "./ritualParticipantActions";
import { RitualParticipantOutputSessionV2 } from "./ritualParticipantSessionV2";
import type { RitualReaderV2Output } from "./ritualReaderV2";
import * as readerModule from "./ritualReaderV2";
import { semanticV2ToJrt } from "./semanticV2";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  history.replaceState(null, "", "/doc/synthetic-protected-actions");
  localStorage.clear();
  document.cookie = "magickly-ui-locale=; Max-Age=0; Path=/";
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
type Fixture = ReturnType<typeof participantContextReadingFixture>;
function content() {
  return JSON.stringify(semanticV2ToJrt(createParticipantReadingFixture()));
}
function ToggleLanguage() {
  const { locale, choose } = useUiLanguage();
  return (
    <button
      type="button"
      data-proof-ui-locale={locale}
      onClick={() => void choose(locale === "en" ? "he" : "en")}
    >
      Switch proof language
    </button>
  );
}
function provider(children: ReactNode) {
  return (
    <LocaleProvider locale="en" messages={messages} policy="private">
      <LocaleTheme>
        <ToggleLanguage />
        {children}
      </LocaleTheme>
    </LocaleProvider>
  );
}
/** Component contract doubles only. Actual authority is exercised in the factory and protected-reader tests. */
function channel(
  f: Fixture,
  allow: () => boolean = () => true,
): PrivateParticipantActions {
  return Object.freeze<PrivateParticipantActions>({
    apply: vi.fn((role, settings) => {
      if (!allow()) return false;
      f.memory.apply(role, settings);
      return true;
    }),
    resetRole: vi.fn((role) => {
      if (!allow()) return false;
      f.memory.reset(role);
      return true;
    }),
    resetAll: vi.fn(() => {
      if (!allow()) return false;
      f.memory.resetToDocumentDefaults();
      return true;
    }),
    verify: vi.fn(allow),
  });
}
function view(f: Fixture, actions: PrivateParticipantActions) {
  return provider(
    <ParticipantDocReading
      contentJson={f.contentJson}
      generation="protected-composition"
      memory={f.memory}
      privateActions={actions}
    />,
  );
}
function openForm() {
  const summary = screen
    .getByText("Stolistes", { selector: "summary bdi" })
    .closest("summary");
  if (!summary) throw Error("Missing synthetic participant disclosure");
  fireEvent.click(summary);
  return within(
    screen.getByRole("form", { name: "Reading settings for Stolistes" }),
  );
}
it("leaves owned draft text and focus unchanged when Apply or role Reset refuses", () => {
  const f = participantContextReadingFixture(content());
  f.memory.apply("stolistes", f.ownSettings);
  const actions = channel(f, () => false);
  render(view(f, actions));
  const form = openForm(),
    title = form.getByLabelText("Form of address");
  fireEvent.change(title, { target: { value: "  Unapplied draft  " } });
  title.focus();
  const apply = vi.spyOn(f.memory, "apply"),
    reset = vi.spyOn(f.memory, "reset");
  fireEvent.click(form.getByRole("button", { name: "Apply to this reading" }));
  expect(actions.apply).toHaveBeenCalledOnce();
  expect(apply).not.toHaveBeenCalled();
  expect((title as HTMLInputElement).value).toBe("  Unapplied draft  ");
  expect(document.activeElement).toBe(title);
  fireEvent.click(form.getByRole("button", { name: "Use document defaults" }));
  expect(actions.resetRole).toHaveBeenCalledOnce();
  expect(reset).not.toHaveBeenCalled();
  expect((title as HTMLInputElement).value).toBe("  Unapplied draft  ");
  expect(document.activeElement).toBe(title);
  expect(f.memory.readApplied()).toEqual({ stolistes: f.ownSettings });
});
it("does not remount a failed boundary or fall back to memory when private recovery refuses", () => {
  const f = participantContextReadingFixture(content()),
    actions = channel(f, () => false);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = vi
    .spyOn(readerModule, "materializeRitualReaderV2")
    .mockImplementation(() => {
      throw Error("Synthetic private recovery failure");
    });
  render(view(f, actions));
  const retry = screen.getByRole("button", {
    name: "Try again with document defaults",
  });
  retry.focus();
  failure.mockRestore();
  const materialize = vi.spyOn(readerModule, "materializeRitualReaderV2"),
    reset = vi.spyOn(f.memory, "resetToDocumentDefaults");
  fireEvent.click(retry);
  expect(actions.resetAll).toHaveBeenCalledOnce();
  expect(reset).not.toHaveBeenCalled();
  expect(materialize).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: "Try again with document defaults" }),
  ).toBe(retry);
  expect(document.activeElement).toBe(retry);
});
it("normalizes an accepted unchanged private Apply and uses the exact channel for role Reset", () => {
  const f = participantContextReadingFixture(content()),
    actions = channel(f);
  f.memory.apply("stolistes", {
    ...f.ownSettings,
    title: "Frater",
  });
  render(view(f, actions));
  const form = openForm();
  const originalTitle = form.getByLabelText("Form of address");
  fireEvent.change(form.getByLabelText("Form of address"), {
    target: { value: "  Frater  " },
  });
  fireEvent.click(form.getByRole("button", { name: "Apply to this reading" }));
  expect(screen.getByDisplayValue("Frater")).toBe(originalTitle);
  expect(actions.apply).toHaveBeenCalledOnce();
  fireEvent.click(form.getByRole("button", { name: "Use document defaults" }));
  expect(actions.resetRole).toHaveBeenCalledOnce();
  expect(f.memory.readApplied()).toEqual({});
});
async function limitedFixture() {
  const raw = JSON.parse(
    JSON.stringify(semanticV2ToJrt(createParticipantLimitFixture())),
  );
  raw.participantFallbacks.stolistes.title = "Frater";
  const f = participantContextReadingFixture(JSON.stringify(raw));
  await f.activateCeremony({ title: "x".repeat(256) });
  return f;
}
function limitedView(
  f: Fixture,
  actions: PrivateParticipantActions,
  layout: boolean,
  body: (document: RitualReaderV2Output["document"]) => ReactNode,
  arranged: (
    document: RitualReaderV2Output["document"],
    controls: ReactNode,
  ) => ReactNode,
) {
  return provider(
    <RitualParticipantOutputSessionV2
      contentJson={f.contentJson}
      generation="protected-limit"
      memory={f.memory}
      privateActions={actions}
      renderBody={body}
      renderLayout={layout ? arranged : undefined}
    />,
  );
}
function SyntheticBody({ onMount }: { onMount(): void }) {
  useLayoutEffect(() => {
    onMount();
  }, [onMount]);
  return (
    <section aria-label="Ritual reading">Bounded synthetic reading</section>
  );
}
function bodyCallbacks() {
  const mounts = vi.fn();
  const body = vi.fn(() => <SyntheticBody onMount={mounts} />);
  const arranged = vi.fn(
    (_document: RitualReaderV2Output["document"], controls: ReactNode) => (
      <main>
        {controls}
        <SyntheticBody onMount={mounts} />
      </main>
    ),
  );
  return { body, arranged, mounts };
}
it("refuses an output-limit reset without fallback, focus change or body callbacks", async () => {
  const f = await limitedFixture(),
    actions = channel(f, () => false),
    { body, arranged } = bodyCallbacks();
  render(limitedView(f, actions, true, body, arranged));
  const reset = vi.spyOn(f.memory, "resetToDocumentDefaults");
  const button = screen.getByRole("button", {
    name: "Use document defaults for this ceremony reading",
  });
  button.focus();
  fireEvent.click(button);
  expect(actions.resetAll).toHaveBeenCalledOnce();
  expect(reset).not.toHaveBeenCalled();
  expect(body).not.toHaveBeenCalled();
  expect(arranged).not.toHaveBeenCalled();
  expect(actions.verify).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", {
      name: "Use document defaults for this ceremony reading",
    }),
  ).toBe(button);
  expect(document.activeElement).toBe(button);
});
for (const layout of [false, true]) {
  it(`retains the body gate across repeated genuine locale renders and later permits one lift (layout=${layout})`, async () => {
    const f = await limitedFixture();
    let allowed = false;
    const actions = channel(f, () => allowed),
      { body, arranged, mounts } = bodyCallbacks();
    render(limitedView(f, actions, layout, body, arranged));
    const additions: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node.textContent?.includes("Bounded synthetic reading"))
            additions.push(node.textContent);
    });
    observer.observe(document.body, { subtree: true, childList: true });
    try {
      f.setNow(1500);
      const outside = screen.getByRole("button", {
        name: "Switch proof language",
      });
      outside.focus();
      await act(async () => fireEvent.click(outside));
      await waitFor(() =>
        expect(outside.getAttribute("data-proof-ui-locale")).toBe("he"),
      );
      const firstChecks = vi.mocked(actions.verify).mock.calls.length;
      expect(firstChecks).toBeGreaterThan(0);
      expect(body).not.toHaveBeenCalled();
      expect(arranged).not.toHaveBeenCalled();
      expect(additions).toEqual([]);
      await act(async () => fireEvent.click(outside));
      await waitFor(() =>
        expect(outside.getAttribute("data-proof-ui-locale")).toBe("en"),
      );
      expect(vi.mocked(actions.verify).mock.calls.length).toBeGreaterThan(
        firstChecks,
      );
      expect(body).not.toHaveBeenCalled();
      expect(arranged).not.toHaveBeenCalled();
      expect(additions).toEqual([]);
      const refusedChecks = vi.mocked(actions.verify).mock.calls.length;
      allowed = true;
      await act(async () => fireEvent.click(outside));
      await waitFor(() =>
        expect(outside.getAttribute("data-proof-ui-locale")).toBe("he"),
      );
      expect(actions.verify).toHaveBeenCalledTimes(refusedChecks + 1);
      expect(mounts).toHaveBeenCalledOnce();
      expect(layout ? arranged : body).toHaveBeenCalled();
      expect(layout ? body : arranged).not.toHaveBeenCalled();
      expect(
        screen.getByRole("region", { name: "Ritual reading" }).textContent,
      ).toContain("Bounded synthetic reading");
      expect(document.activeElement).toBe(outside);
    } finally {
      observer.disconnect();
    }
  });
}
it("focuses the final layout heading after a valid staged reset, and clears approval for the next limited cycle", async () => {
  const f = await limitedFixture(),
    actions = channel(f),
    { body, arranged } = bodyCallbacks();
  const mounted = render(limitedView(f, actions, true, body, arranged));
  fireEvent.click(
    screen.getByRole("button", {
      name: "Use document defaults for this ceremony reading",
    }),
  );
  expect(actions.verify).toHaveBeenCalledOnce();
  expect(arranged).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Participants in this reading" }),
  );
  f.setNow(1600);
  await f.activateCeremony({ title: "x".repeat(256) });
  mounted.rerender(limitedView(f, actions, true, body, arranged));
  expect(screen.queryByRole("region", { name: "Ritual reading" })).toBeNull();
  f.setNow(2100);
  mounted.rerender(limitedView(f, actions, true, body, arranged));
  expect(actions.verify).toHaveBeenCalledTimes(2);
  expect(arranged).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Participants in this reading" }),
  );
});
it("does not inherit a different private channel's approval during a gated lift", async () => {
  const f = await limitedFixture(),
    denied = channel(f, () => false),
    { body, arranged } = bodyCallbacks();
  const mounted = render(limitedView(f, denied, true, body, arranged));
  f.setNow(1500);
  mounted.rerender(limitedView(f, denied, true, body, arranged));
  expect(denied.verify).toHaveBeenCalledOnce();
  expect(arranged).not.toHaveBeenCalled();
  const replacement = channel(f);
  mounted.rerender(limitedView(f, replacement, true, body, arranged));
  expect(replacement.verify).toHaveBeenCalledOnce();
  expect(denied.verify).toHaveBeenCalledOnce();
  expect(arranged).toHaveBeenCalledOnce();
});

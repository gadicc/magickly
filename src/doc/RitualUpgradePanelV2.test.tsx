// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import LocaleProvider, { useUiLanguage } from "../i18n/LocaleProvider";
import { messages as english } from "../locales/en/messages.js";
import { messages as hebrew } from "../locales/he/messages.js";
import historic from "./fixtures/ritualUpgradeOperationV1.json";
import {
  RitualEditorProtectedViewV2,
  RitualEditorProtectionV2,
} from "./RitualEditorProtectedViewV2";
import {
  RitualUpgradePanelV2,
  type RitualUpgradePanelV2Props,
} from "./RitualUpgradePanelV2";
import type {
  RitualUpgradeCoordinatorViewV2,
  RitualUpgradeLocalRecoveryV2,
} from "./ritualUpgradeCoordinatorV2";
import { readRitualUpgradeOperationV2 } from "./ritualUpgradeOperationV2";
import * as conversion from "./ritualUpgradeV2";
import type { AcceptedSqlSemanticSourceV2 } from "./sqlSemanticSourceV2Contract";
import {
  SQL_RITUAL_WRITE_MESSAGES,
  type SqlRitualWriteResult,
} from "./sqlWriteContract";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const pending = readRitualUpgradeOperationV2(
  historic.pending,
  historic.pending.ownerId,
  historic.pending.ritualId,
)!;
const confirmed = readRitualUpgradeOperationV2(
  historic.confirmed,
  historic.pending.ownerId,
  historic.pending.ritualId,
)!;
const emptyLocal = (): RitualUpgradeLocalRecoveryV2 => ({
  v1Draft: undefined,
  v1Publication: undefined,
  v2Draft: undefined,
  v2Publication: undefined,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}
function fixture(overrides: Partial<RitualUpgradeCoordinatorViewV2> = {}) {
  let view: RitualUpgradeCoordinatorViewV2 = {
    phase: "review",
    issue: null,
    operation: null,
    lastSave: null,
    busy: false,
    canBegin: true,
    canRetry: false,
    unsupported: false,
    source: {
      title: "Synthetic ritual",
      revisionId: pending.baseRevisionId,
      parentVersion: pending.baseVersion,
      sourceFormat: "magickli-semantic-json",
      sourceFormatVersion: "1",
      source: pending.originalSource,
    },
    ...overrides,
  };
  let raw: unknown = view.operation ?? undefined;
  let local: RitualUpgradeLocalRecoveryV2 | null = emptyLocal();
  const controller: RitualUpgradePanelV2Props["controller"] = {
    get view() {
      return view;
    },
    recovery: vi.fn(() =>
      view.phase === "access-changed" || view.phase === "disposed"
        ? null
        : structuredClone({ upgrade: raw, local }),
    ),
    begin: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    refresh: vi.fn(async () => {}),
    forget: vi.fn(async () => false),
    acknowledgeLegacy: vi.fn(() => "acknowledged" as const),
    handoff: vi.fn(async () => null),
  };
  const onClose = vi.fn(),
    onHandoff = vi.fn();
  const node = (
    open = true,
    locale: "en" | "he" = "en",
    overrides: Partial<RitualUpgradePanelV2Props> = {},
    extra?: ReactNode,
  ) => (
    <LocaleProvider
      locale={locale}
      messages={locale === "en" ? english : hebrew}
      policy="private"
    >
      {extra}
      <RitualUpgradePanelV2
        open={open}
        generation="synthetic-load"
        controller={controller}
        view={view}
        onClose={onClose}
        onHandoff={onHandoff}
        {...overrides}
      />
    </LocaleProvider>
  );
  return {
    controller,
    node,
    onClose,
    onHandoff,
    get view() {
      return view;
    },
    set view(next) {
      view = next;
    },
    set raw(next: unknown) {
      raw = next;
    },
    set local(next: RitualUpgradeLocalRecoveryV2 | null) {
      local = next;
    },
  };
}
const button = (name: string) => screen.getByRole("button", { name });
const prepare = () => fireEvent.click(button("Prepare upgrade candidate"));
function TestLocaleActions({
  capture,
}: {
  capture(choose: ReturnType<typeof useUiLanguage>["choose"]): void;
}) {
  const { choose } = useUiLanguage();
  capture(choose);
  return null;
}

it("prepares explicitly and submits only the exact reviewed saved-source candidate", async () => {
  const f = fixture();
  const run = vi.spyOn(conversion, "prepareRitualUpgradeV2");
  render(f.node());
  expect(run).not.toHaveBeenCalled();
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(true);
  prepare();
  const projection = screen.getByRole("region", {
    name: "Upgrade candidate projection",
  });
  expect(projection.getAttribute("dir")).toBe("ltr");
  expect(projection.getAttribute("lang")).toBe("en");
  expect(document.activeElement).toBe(projection);
  fireEvent.click(button("Save reviewed upgrade"));
  await waitFor(() => expect(f.controller.begin).toHaveBeenCalledOnce());
  expect(f.controller.begin).toHaveBeenCalledWith({
    baseRevisionId: pending.baseRevisionId,
    baseVersion: pending.baseVersion,
    originalSource: pending.originalSource,
    candidateSource: run.mock.results[0].value.documentJson,
  });
});
it("drops preparation after close and rejects a same-parent source change", () => {
  const f = fixture();
  const page = render(f.node());
  prepare();
  f.view = {
    ...f.view,
    source: { ...f.view.source!, source: f.view.source!.source + " " },
  };
  page.rerender(f.node());
  expect(
    screen.queryByRole("region", { name: "Upgrade candidate projection" }),
  ).toBeNull();
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(true);
  prepare();
  page.rerender(f.node(false));
  page.rerender(f.node());
  expect(
    screen.queryByRole("region", { name: "Upgrade candidate projection" }),
  ).toBeNull();
});
it("allows null-title preview and downloads while withholding Save until an explicit title choice", () => {
  const f = fixture({ phase: "review", issue: "title", canBegin: true });
  f.view = { ...f.view, source: { ...f.view.source!, title: null } };
  render(f.node());
  prepare();
  expect(
    screen.getByRole("region", { name: "Upgrade candidate projection" }),
  ).toBeTruthy();
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(true);
  expect(button("Download original saved source")).toBeTruthy();
  expect(f.controller.begin).not.toHaveBeenCalled();
});

it("keeps title input focus, refuses overlong text without clipping, and submits the exact chosen title", async () => {
  const f = fixture({ issue: "title" });
  f.view = { ...f.view, source: { ...f.view.source!, title: null } };
  render(f.node());
  prepare();
  const input = screen.getByRole("textbox", {
    name: "Replacement title",
  }) as HTMLTextAreaElement;
  expect(input.getAttribute("maxlength")).toBeNull();
  expect(document.activeElement).toBe(input);
  input.focus();
  fireEvent.change(input, { target: { value: "x".repeat(501) } });
  expect(input.value).toHaveLength(501);
  expect(document.activeElement).toBe(input);
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(true);
  expect(
    screen.getByText(
      "The title is too long or contains unsupported characters.",
    ),
  ).toBeTruthy();
  const chosen = "  Chosen\nשלום 🌍  ";
  fireEvent.change(input, { target: { value: chosen } });
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "" } });
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(true);
  fireEvent.change(input, { target: { value: chosen } });
  fireEvent.click(button("Save reviewed upgrade"));
  await waitFor(() => expect(f.controller.begin).toHaveBeenCalledOnce());
  expect(vi.mocked(f.controller.begin).mock.calls[0][0]).toMatchObject({
    replacementTitle: chosen,
    originalSource: pending.originalSource,
  });
});

it("preserves typed text when an empty-title choice is toggled and across equal fresh-source rerenders", async () => {
  const f = fixture({ issue: "title" });
  f.view = { ...f.view, source: { ...f.view.source!, title: null } };
  const page = render(f.node());
  prepare();
  const input = screen.getByRole("textbox", {
    name: "Replacement title",
  }) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: "Keep this choice" } });
  input.focus();
  const alternativeFocus = screen.getByRole("checkbox", {
    name: "Use an empty title",
  });
  alternativeFocus.focus();
  f.view = { ...f.view, source: { ...f.view.source! } };
  page.rerender(f.node());
  expect(document.activeElement).toBe(alternativeFocus);
  expect(input.value).toBe("Keep this choice");
  const empty = screen.getByRole("checkbox", { name: "Use an empty title" });
  fireEvent.click(empty);
  expect(input.disabled).toBe(true);
  expect(input.value).toBe("Keep this choice");
  fireEvent.click(empty);
  expect(input.disabled).toBe(false);
  expect(input.value).toBe("Keep this choice");
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(false);
  f.view = { ...f.view, busy: true };
  page.rerender(f.node());
  expect(input.disabled).toBe(true);
  expect((empty as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(empty);
  expect((empty as HTMLInputElement).checked).toBe(false);
  fireEvent.change(input, { target: { value: "Ignored while busy" } });
  f.view = { ...f.view, busy: false };
  page.rerender(f.node());
  expect(input.value).toBe("Keep this choice");
  const done = deferred<void>();
  vi.mocked(f.controller.begin).mockReturnValue(done.promise);
  fireEvent.click(button("Save reviewed upgrade"));
  expect(input.disabled).toBe(true);
  expect((empty as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(empty);
  expect((empty as HTMLInputElement).checked).toBe(false);
  fireEvent.change(input, { target: { value: "Ignored while working" } });
  done.resolve();
  await waitFor(() => expect(input.disabled).toBe(false));
  expect(input.value).toBe("Keep this choice");
});

it("requires a separate empty-title choice, and unchecking it restores the missing-choice gate", async () => {
  const f = fixture({ issue: "title" });
  f.view = { ...f.view, source: { ...f.view.source!, title: null } };
  render(f.node());
  prepare();
  const empty = screen.getByRole("checkbox", { name: "Use an empty title" });
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(true);
  fireEvent.click(empty);
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(false);
  fireEvent.click(empty);
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(true);
  fireEvent.click(empty);
  fireEvent.click(button("Save reviewed upgrade"));
  await waitFor(() => expect(f.controller.begin).toHaveBeenCalledOnce());
  expect(vi.mocked(f.controller.begin).mock.calls[0][0]).toHaveProperty(
    "replacementTitle",
    "",
  );
});

it("keeps the chosen title through legacy review and clears it when source identity changes", () => {
  const f = fixture({ issue: "title" });
  f.view = { ...f.view, source: { ...f.view.source!, title: null } };
  const page = render(f.node());
  prepare();
  fireEvent.change(screen.getByRole("textbox", { name: "Replacement title" }), {
    target: { value: "Chosen" },
  });
  f.view = {
    ...f.view,
    phase: "legacy-review",
    issue: "legacy",
    canBegin: false,
  };
  page.rerender(f.node());
  expect(
    (
      screen.getByRole("textbox", {
        name: "Replacement title",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("Chosen");
  f.view = { ...f.view, phase: "review", issue: "title", canBegin: true };
  page.rerender(f.node());
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(false);
  f.view = {
    ...f.view,
    source: {
      ...f.view.source!,
      parentVersion: f.view.source!.parentVersion + 1,
    },
  };
  page.rerender(f.node());
  expect(
    screen.queryByRole("textbox", { name: "Replacement title" }),
  ).toBeNull();
  prepare();
  expect(
    (
      screen.getByRole("textbox", {
        name: "Replacement title",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("");
  expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(true);
});

it.each(
  (["pending", "saving", "confirmed"] as const).flatMap((phase) =>
    ["Retained title", "", "(empty title)"].map((title) => ({ phase, title })),
  ),
)(
  "shows a retained title when no saved source is loaded, without allowing edits (%#)",
  ({ phase, title }) => {
    const operation = readRitualUpgradeOperationV2(
      {
        ...(phase === "confirmed" ? historic.confirmed : historic.pending),
        version: 2,
        request: { ...historic.pending.request, title },
      },
      historic.pending.ownerId,
      historic.pending.ritualId,
    )!;
    const f = fixture({
      phase,
      source: null,
      operation,
      canBegin: false,
      canRetry: phase === "pending",
    });
    const page = render(f.node());
    expect(screen.getByText("Requested title")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Requested title" })).toBeTruthy();
    expect(screen.getByText(title || "(empty title)")).toBeTruthy();
    if (title === "") {
      expect(screen.getByText("(empty title)").closest("em")).not.toBeNull();
      expect(screen.getByText("The title is empty.")).toBeTruthy();
    } else expect(screen.queryByText("The title is empty.")).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: "Replacement title" }),
    ).toBeNull();
    f.view = { ...f.view, phase: "access-changed" };
    page.rerender(f.node());
    expect(screen.queryByText(title || "(empty title)")).toBeNull();
  },
);
it("retries a retained request without preparing a new candidate, including double clicks", async () => {
  const f = fixture({
    phase: "pending",
    source: null,
    operation: pending,
    canBegin: false,
    canRetry: true,
  });
  const run = vi.spyOn(conversion, "prepareRitualUpgradeV2");
  const done = deferred<void>();
  vi.mocked(f.controller.retry).mockReturnValue(done.promise);
  render(f.node());
  fireEvent.click(button("Retry the same Save"));
  fireEvent.click(button("Retry the same Save"));
  expect(f.controller.retry).toHaveBeenCalledOnce();
  expect(run).not.toHaveBeenCalled();
  done.resolve();
  await waitFor(() =>
    expect(button("Retry the same Save").hasAttribute("disabled")).toBe(false),
  );
});
it("pins Forget to the operation shown when the confirmation dialog opened", async () => {
  const f = fixture({
    phase: "pending",
    source: null,
    operation: pending,
    canBegin: false,
    canRetry: true,
  });
  const page = render(f.node());
  fireEvent.click(button("Forget this local upgrade operation"));
  expect(screen.getByText(/This Save may already have completed/)).toBeTruthy();
  expect(f.controller.forget).not.toHaveBeenCalled();
  f.view = {
    ...f.view,
    phase: "confirmed",
    operation: confirmed,
    canRetry: false,
  };
  f.raw = confirmed;
  page.rerender(f.node());
  fireEvent.click(button("Forget reviewed operation"));
  await waitFor(() =>
    expect(f.controller.forget).toHaveBeenCalledWith(pending),
  );
  expect(screen.getByText(/Nothing was removed/)).toBeTruthy();
  expect(f.controller.begin).not.toHaveBeenCalled();
});
it.each([1, 2, 99])(
  "keeps unsupported/damaged version%s rows without offering Forget",
  (version) => {
    const f = fixture({
      phase: "recovery",
      source: null,
      unsupported: true,
      canBegin: false,
    });
    f.raw = { ...historic.pending, version, state: "broken" };
    render(f.node());
    expect(
      screen.queryByRole("button", {
        name: "Forget this local upgrade operation",
      }),
    ).toBeNull();
    expect(
      screen.getByText(
        version === 1 || version === 2
          ? /This local operation is damaged/
          : /uses an unsupported format/,
      ),
    ).toBeTruthy();
  },
);
it("does not claim an exact JSON export for unsupported local values", () => {
  const f = fixture({ phase: "legacy-review", canBegin: false });
  f.local = { ...emptyLocal(), v1Draft: new Map([["draft", "Opaque work"]]) };
  vi.mocked(f.controller.acknowledgeLegacy).mockReturnValue("noncomparable");
  render(f.node());
  expect(
    screen.getByText(/cannot be exported completely as JSON/),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", {
      name: "Download this complete local value",
    }),
  ).toBeNull();
  fireEvent.click(button("Keep reviewed old work separate"));
  expect(screen.getByText(/cannot be compared safely/)).toBeTruthy();
  expect(f.controller.acknowledgeLegacy).toHaveBeenCalledWith({
    ...emptyLocal(),
    v1Draft: new Map([["draft", "Opaque work"]]),
  });
});
it.each(Object.keys(SQL_RITUAL_WRITE_MESSAGES))(
  "renders safe complete UI guidance for %s",
  (code) => {
    const f = fixture({
      phase: "pending",
      source: null,
      operation: pending,
      canBegin: false,
      canRetry: true,
      lastSave: {
        ok: false,
        code,
        message:
          SQL_RITUAL_WRITE_MESSAGES[
            code as keyof typeof SQL_RITUAL_WRITE_MESSAGES
          ],
        retryable: code === "RETRYABLE" || code === "UNAVAILABLE",
      } as SqlRitualWriteResult,
    });
    render(f.node());
    expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(code, { exact: true })).toBeNull();
  },
);
it("falls back for an unknown transient Save code without rendering it", () => {
  const f = fixture({
    phase: "pending",
    source: null,
    operation: pending,
    canBegin: false,
    canRetry: true,
    lastSave: {
      ok: false,
      code: "FUTURE_CODE",
      message: "Raw private diagnostic",
      retryable: false,
    } as unknown as SqlRitualWriteResult,
  });
  render(f.node());
  expect(
    screen.getByText(/server result could not be interpreted/),
  ).toBeTruthy();
  expect(screen.queryByText("Raw private diagnostic")).toBeNull();
});
it("does not deliver a handoff after this panel unmounts", async () => {
  const f = fixture({
    phase: "confirmed",
    source: null,
    operation: confirmed,
    canBegin: false,
  });
  const done = deferred<AcceptedSqlSemanticSourceV2 | null>();
  vi.mocked(f.controller.handoff).mockReturnValue(done.promise);
  const page = render(f.node());
  fireEvent.click(button("Continue to the editor"));
  page.unmount();
  done.resolve({ source: null } as AcceptedSqlSemanticSourceV2);
  await done.promise;
  await Promise.resolve();
  expect(f.onHandoff).not.toHaveBeenCalled();
});
it("redacts stale visible source and closes an open Forget dialog on access loss", () => {
  const f = fixture({
    phase: "pending",
    source: null,
    operation: pending,
    canBegin: false,
    canRetry: true,
  });
  const page = render(f.node());
  fireEvent.click(button("Forget this local upgrade operation"));
  f.view = {
    ...f.view,
    phase: "access-changed",
    operation: null,
    source: null,
    canRetry: false,
  };
  page.rerender(f.node());
  expect(
    screen.queryByRole("button", { name: "Forget reviewed operation" }),
  ).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Download original saved source" }),
  ).toBeNull();
});
it("keeps candidate projection LTR within Hebrew interface", () => {
  const f = fixture();
  render(f.node(true, "he"));
  const prepareButton = screen.getByRole("button", {
    name: "הכנת מועמד לשדרוג",
  });
  fireEvent.click(prepareButton);
  expect(screen.getByRole("region").getAttribute("dir")).toBe("ltr");
});

it("keeps the chosen title across an English/Hebrew UI change and redacts it after access changes", async () => {
  const f = fixture({ issue: "title" });
  f.view = { ...f.view, source: { ...f.view.source!, title: null } };
  let choose!: ReturnType<typeof useUiLanguage>["choose"];
  const driver = (
    <TestLocaleActions
      capture={(next) => {
        choose = next;
      }}
    />
  );
  const page = render(f.node(true, "en", {}, driver));
  prepare();
  fireEvent.change(screen.getByRole("textbox", { name: "Replacement title" }), {
    target: { value: "Chosen שלום" },
  });
  await act(async () => {
    expect(await choose("he")).toBe(true);
  });
  await screen.findByRole("textbox", { name: "כותרת חלופית" });
  expect(
    (
      screen.getByRole("textbox", {
        name: "כותרת חלופית",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("Chosen שלום");
  expect(
    screen.getByRole("checkbox", { name: "שימוש בכותרת ריקה" }),
  ).toBeTruthy();
  expect(screen.getByRole("region").getAttribute("dir")).toBe("ltr");
  await act(async () => {
    expect(await choose("en")).toBe(true);
  });
  await screen.findByRole("textbox", { name: "Replacement title" });
  expect(
    (
      screen.getByRole("textbox", {
        name: "Replacement title",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("Chosen שלום");
  f.view = { ...f.view, phase: "access-changed" };
  page.rerender(f.node(true, "en", {}, driver));
  expect(screen.queryByDisplayValue("Chosen שלום")).toBeNull();
});

it("keeps already-format2 null titles in recovery without offering a first-upgrade repair", () => {
  const f = fixture({ phase: "recovery", issue: "title", canBegin: false });
  f.view = {
    ...f.view,
    source: { ...f.view.source!, sourceFormatVersion: "2", title: null },
  };
  render(f.node());
  expect(
    screen.getByText(
      "The saved title needs repair before this editor can open. Download the saved source for recovery.",
    ),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Prepare upgrade candidate" }),
  ).toBeNull();
  expect(
    screen.queryByRole("textbox", { name: "Replacement title" }),
  ).toBeNull();
  expect(button("Download original saved source")).toBeTruthy();
});

it("retires the unsaved preview once the operation becomes pending or confirmed", () => {
  const f = fixture();
  const page = render(f.node());
  prepare();
  f.view = {
    ...f.view,
    phase: "confirmed",
    operation: confirmed,
    canBegin: false,
  };
  f.raw = confirmed;
  page.rerender(f.node());
  expect(screen.queryByText(/This candidate has not been saved/)).toBeNull();
  expect(screen.getByText(/This operation was accepted/)).toBeTruthy();
});
it("shows repair guidance when preparation throws without losing original recovery", () => {
  const f = fixture();
  vi.spyOn(conversion, "prepareRitualUpgradeV2").mockImplementation(() => {
    throw Error("Synthetic unavailable converter");
  });
  render(f.node());
  prepare();
  expect(screen.getByText(/could not be prepared/)).toBeTruthy();
  expect(button("Download original saved source")).toBeTruthy();
});

it("downloads exact source/operation content locally and revokes URLs on access redaction", async () => {
  const f = fixture({
    phase: "pending",
    source: null,
    operation: pending,
    canBegin: false,
    canRetry: true,
  });
  const blobs: Blob[] = [],
    revoke = vi.fn();
  vi.stubGlobal("URL", {
    createObjectURL: (blob: Blob) => {
      blobs.push(blob);
      return "blob:synthetic-" + blobs.length;
    },
    revokeObjectURL: revoke,
  });
  const clicks: HTMLAnchorElement[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    function () {
      clicks.push(this);
    },
  );
  const page = render(f.node());
  fireEvent.click(button("Download original saved source"));
  fireEvent.click(button("Download complete upgrade operation"));
  const read = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(blob);
    });
  expect(await read(blobs[0])).toBe(pending.originalSource);
  expect(JSON.parse(await read(blobs[1]))).toEqual(pending);
  expect(clicks.map((anchor) => anchor.download)).toEqual([
    "ritual-upgrade-original.json",
    "ritual-upgrade-operation.json",
  ]);
  expect(revoke).not.toHaveBeenCalled();
  f.view = {
    ...f.view,
    phase: "access-changed",
    operation: null,
    source: null,
    canRetry: false,
  };
  page.rerender(f.node());
  expect(revoke.mock.calls.map(([url]) => url)).toEqual([
    "blob:synthetic-1",
    "blob:synthetic-2",
  ]);
});
it("does not call the editor callback when Continue completes after dialog close", async () => {
  const f = fixture({
    phase: "confirmed",
    source: null,
    operation: confirmed,
    canBegin: false,
  });
  const done = deferred<AcceptedSqlSemanticSourceV2 | null>();
  vi.mocked(f.controller.handoff).mockReturnValue(done.promise);
  const page = render(f.node());
  fireEvent.click(button("Continue to the editor"));
  page.rerender(f.node(false));
  done.resolve({ source: null } as AcceptedSqlSemanticSourceV2);
  await done.promise;
  await Promise.resolve();
  expect(f.onHandoff).not.toHaveBeenCalled();
});

it("rejects a late handoff after the coordinator instance changes", async () => {
  const f = fixture({
      phase: "confirmed",
      source: null,
      operation: confirmed,
      canBegin: false,
    }),
    next = fixture();
  const done = deferred<AcceptedSqlSemanticSourceV2 | null>();
  vi.mocked(f.controller.handoff).mockReturnValue(done.promise);
  const page = render(f.node());
  fireEvent.click(button("Continue to the editor"));
  page.rerender(
    f.node(true, "en", { controller: next.controller, view: next.view }),
  );
  done.resolve({ source: null } as AcceptedSqlSemanticSourceV2);
  await done.promise;
  await Promise.resolve();
  expect(f.onHandoff).not.toHaveBeenCalled();
});
it("submits one Save while the reviewed candidate's first action is in flight", async () => {
  const f = fixture(),
    done = deferred<void>();
  vi.mocked(f.controller.begin).mockReturnValue(done.promise);
  render(f.node());
  prepare();
  fireEvent.click(button("Save reviewed upgrade"));
  fireEvent.click(button("Save reviewed upgrade"));
  expect(f.controller.begin).toHaveBeenCalledOnce();
  done.resolve();
  await waitFor(() =>
    expect(button("Save reviewed upgrade").hasAttribute("disabled")).toBe(
      false,
    ),
  );
});

it("rejects a stale Save event before the parent's notification rerenders", async () => {
  const f = fixture();
  render(f.node());
  prepare();
  f.view = {
    ...f.view,
    source: { ...f.view.source!, source: f.view.source!.source + " " },
  };
  fireEvent.click(button("Save reviewed upgrade"));
  await waitFor(() =>
    expect(screen.getByText(/Nothing was removed/)).toBeTruthy(),
  );
  expect(f.controller.begin).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("region", { name: "Upgrade candidate projection" }),
  ).toBeNull();
});

it("cannot report Keep after an explicit Forget has started", async () => {
  const f = fixture({
    phase: "pending",
    source: null,
    operation: pending,
    canBegin: false,
    canRetry: true,
  });
  const done = deferred<boolean>();
  vi.mocked(f.controller.forget).mockReturnValue(done.promise);
  render(f.node());
  fireEvent.click(button("Forget this local upgrade operation"));
  fireEvent.click(button("Forget reviewed operation"));
  expect(button("Keep operation").hasAttribute("disabled")).toBe(true);
  fireEvent.click(button("Keep operation"));
  fireEvent.keyDown(
    screen.getByRole("dialog", { name: "Forget the reviewed operation?" }),
    { key: "Escape", code: "Escape" },
  );
  expect(
    screen.getByRole("dialog", { name: "Forget the reviewed operation?" }),
  ).toBeTruthy();
  done.resolve(true);
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Forget the reviewed operation?" }),
    ).toBeNull(),
  );
  expect(screen.queryByText(/Nothing was removed/)).toBeNull();
  expect(f.controller.forget).toHaveBeenCalledOnce();
});
it("distinguishes stale legacy acknowledgement from unsupported data", () => {
  const f = fixture({ phase: "legacy-review", canBegin: false });
  f.local = { ...emptyLocal(), v1Draft: { source: "Comparable work" } };
  vi.mocked(f.controller.acknowledgeLegacy).mockReturnValue("changed");
  render(f.node());
  fireEvent.click(button("Keep reviewed old work separate"));
  expect(screen.getByText(/Nothing was removed/)).toBeTruthy();
  expect(screen.queryByText(/cannot be compared safely/)).toBeNull();
});
it("does not offer preparation over a retained operation after a source refresh", () => {
  const f = fixture({
    phase: "pending",
    operation: pending,
    canBegin: false,
    canRetry: true,
  });
  const run = vi.spyOn(conversion, "prepareRitualUpgradeV2");
  render(f.node());
  expect(
    screen.queryByRole("button", { name: "Prepare upgrade candidate" }),
  ).toBeNull();
  expect(run).not.toHaveBeenCalled();
});
it("refuses a lossy raw source download instead of replacing a lone surrogate", () => {
  const f = fixture();
  f.view = { ...f.view, source: { ...f.view.source!, source: "\ud800" } };
  const make = vi.fn();
  vi.stubGlobal("URL", { createObjectURL: make, revokeObjectURL: vi.fn() });
  render(f.node());
  fireEvent.click(button("Download original saved source"));
  expect(
    screen.getByText(/cannot be exported completely as JSON/),
  ).toBeTruthy();
  expect(make).not.toHaveBeenCalled();
});

it("keeps an initiated URL through ordinary close and revokes it at 30 seconds", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const f = fixture({
      phase: "pending",
      source: null,
      operation: pending,
      canBegin: false,
      canRetry: true,
    }),
    revoke = vi.fn();
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:synthetic-timed",
    revokeObjectURL: revoke,
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const page = render(f.node());
  fireEvent.click(button("Download original saved source"));
  page.rerender(f.node(false));
  expect(revoke).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(29_999);
  });
  expect(revoke).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:synthetic-timed");
});
it("revokes existing URLs when a retired controller is replaced", () => {
  const f = fixture({
      phase: "pending",
      source: null,
      operation: pending,
      canBegin: false,
      canRetry: true,
    }),
    next = fixture(),
    revoke = vi.fn();
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:synthetic-retired",
    revokeObjectURL: revoke,
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const page = render(f.node());
  fireEvent.click(button("Download original saved source"));
  f.view = {
    ...f.view,
    phase: "disposed",
    operation: null,
    source: null,
    canRetry: false,
  };
  page.rerender(
    f.node(true, "en", { controller: next.controller, view: next.view }),
  );
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:synthetic-retired");
});
it("refuses stale download clicks before access-redaction notification renders", () => {
  const f = fixture({
      phase: "pending",
      source: null,
      operation: pending,
      canBegin: false,
      canRetry: true,
    }),
    create = vi.fn();
  vi.stubGlobal("URL", { createObjectURL: create, revokeObjectURL: vi.fn() });
  render(f.node());
  const buttons = [
    button("Download original saved source"),
    button("Download upgrade candidate"),
    button("Download complete upgrade operation"),
  ];
  f.view = {
    ...f.view,
    phase: "access-changed",
    operation: null,
    source: null,
    canRetry: false,
  };
  for (const element of buttons) fireEvent.click(element);
  expect(create).not.toHaveBeenCalled();
});

it("preserves local slot order, previews and coordinator-memory rereads", () => {
  const f = fixture(),
    initiate = vi.fn(() => true);
  f.local = {
    v2Publication: { source: "new-publication" },
    v2Draft: { source: "new-draft" },
    v1Publication: { source: "old-publication" },
    v1Draft: { source: "old-draft" },
  };
  render(f.node(true, "en", { download: initiate }));
  expect(
    screen
      .getAllByRole("heading", { level: 6 })
      .map((heading) => heading.textContent),
  ).toEqual([
    "Old editor draft",
    "Old editor pending publication",
    "New editor draft",
    "New editor pending publication",
  ]);
  expect(screen.getByText('{"source":"old-draft"}')).toBeTruthy();
  const download = screen.getAllByRole("button", {
    name: "Download this complete local value",
  })[0];
  expect(
    document.getElementById(download.getAttribute("aria-describedby")!)!
      .textContent,
  ).toBe("Old editor draft");
  f.local = { ...emptyLocal(), v1Draft: { source: "latest-memory-value" } };
  fireEvent.click(download);
  expect(initiate.mock.calls).toEqual([
    [
      JSON.stringify({ source: "latest-memory-value" }),
      "v1Draft",
      expect.any(Function),
    ],
  ]);
});

it("passes exact originals and complete operations to the supplied download owner without allocating local URLs", () => {
  const f = fixture({
    phase: "pending",
    source: null,
    operation: pending,
    canBegin: false,
    canRetry: true,
  });
  const initiate = vi.fn(() => true),
    make = vi.fn();
  vi.stubGlobal("URL", { createObjectURL: make, revokeObjectURL: vi.fn() });
  render(f.node(true, "en", { download: initiate }));
  fireEvent.click(button("Download original saved source"));
  fireEvent.click(button("Download complete upgrade operation"));
  expect(initiate.mock.calls).toEqual([
    [pending.originalSource, "original", expect.any(Function)],
    [JSON.stringify(pending), "operation", expect.any(Function)],
  ]);
  expect(make).not.toHaveBeenCalled();
});
it.each(["refused", "throws"] as const)(
  "does not fall back to local URLs when the supplied download owner %s",
  (outcome) => {
    const f = fixture(),
      make = vi.fn();
    const initiate = vi.fn(() => {
      if (outcome === "throws") throw Error("Synthetic download failure");
      return false;
    });
    vi.stubGlobal("URL", { createObjectURL: make, revokeObjectURL: vi.fn() });
    render(f.node(true, "en", { download: initiate }));
    fireEvent.click(button("Download original saved source"));
    expect(initiate).toHaveBeenCalledOnce();
    expect(make).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        "This action could not complete. Your saved source and retained local work remain available for recovery.",
      ),
    ).not.toBeNull();
  },
);

it("passes live panel redaction into the supplied owner's internal checkpoints", () => {
  const f = fixture();
  const initiate = vi.fn<NonNullable<RitualUpgradePanelV2Props["download"]>>(
    (_text, _kind, current) => {
      expect(current()).toBe(true);
      f.view = { ...f.view, phase: "access-changed" };
      expect(current()).toBe(false);
      return false;
    },
  );
  render(f.node(true, "en", { download: initiate }));
  fireEvent.click(button("Download original saved source"));
  expect(initiate).toHaveBeenCalledOnce();
  expect(
    screen.queryByText(
      "This action could not complete. Your saved source and retained local work remain available for recovery.",
    ),
  ).toBeNull();
});

it("keeps both upgrade and Forget dialogs inside the terminal protected enclosure", async () => {
  const protection = new RitualEditorProtectionV2();
  const f = fixture({
    phase: "pending",
    operation: pending,
    canBegin: false,
    canRetry: true,
  });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const browserError = vi.fn();
  window.addEventListener("error", browserError);
  const ui = render(
    <RitualEditorProtectedViewV2 protection={protection}>
      {f.node()}
    </RitualEditorProtectedViewV2>,
  );
  const outer = screen.getByRole("dialog", { name: "Upgrade ritual format" });
  expect(protection.getSnapshot()?.contains(outer)).toBe(true);
  fireEvent.click(button("Forget this local upgrade operation"));
  await waitFor(() =>
    expect(
      screen.getByRole("dialog", { name: "Forget the reviewed operation?" }),
    ).toBeTruthy(),
  );
  expect(
    Array.from(document.querySelectorAll('[role="dialog"]')).every((dialog) =>
      protection.getSnapshot()?.contains(dialog),
    ),
  ).toBe(true);
  act(() => {
    protection.retire();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  ui.unmount();
  window.removeEventListener("error", browserError);
  expect(error).not.toHaveBeenCalled();
  expect(browserError).not.toHaveBeenCalled();
});

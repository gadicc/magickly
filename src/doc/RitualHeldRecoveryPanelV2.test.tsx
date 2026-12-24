// @vitest-environment jsdom
import "fake-indexeddb/auto";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createRitualRetirementV2Fixture } from "../../tests/fixtures/ritualEditorRetirementV2";
import { ritualHeldRecoveryPermission } from "../../tests/fixtures/ritualHeldRecoveryV2";
import LocaleProvider from "../i18n/LocaleProvider";
import { messages as english } from "../locales/en/messages.js";
import { messages as hebrew } from "../locales/he/messages.js";
import type {
  RitualPermissionRequestV1,
  RitualPermissionResponseV1,
} from "../offline/permissionContract";
import { LockedRecoveryQueue } from "../offline/recovery";
import {
  RitualHeldRecoveryPanelV2,
  type RitualHeldRecoveryPanelV2Props,
} from "./RitualHeldRecoveryPanelV2";
import { RetiredRitualEditorsV2 } from "./ritualRetiredRecoveryV2";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));

const finish: (() => Promise<void>)[] = [];
afterEach(async () => {
  cleanup();
  for (const close of finish.splice(0).reverse()) await close();
  vi.restoreAllMocks();
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
async function fixture(captureFailed = false) {
  const f = await createRitualRetirementV2Fixture();
  finish.push(f.dispose);
  vi.mocked(f.ports.store.save).mockRejectedValue(
    new Error("Synthetic full disk"),
  );
  f.core.captureTitle("Synthetic private held title");
  await f.writer.run(async () => {});
  const handle = f.core.captureRetirementRecovery({ captureFailed })!,
    queue = new LockedRecoveryQueue(),
    registry = new RetiredRitualEditorsV2(queue);
  queue.add(handle);
  registry.retain(f.core, handle);
  await f.core.dispose();
  await queue.retry();
  let active = true;
  const verify = vi.fn(async (request: RitualPermissionRequestV1) =>
    ritualHeldRecoveryPermission(request),
  );
  const download = vi.fn<RitualHeldRecoveryPanelV2Props["download"]>(
      () => true,
    ),
    onResolved = vi.fn(),
    onClose = vi.fn();
  const props: RitualHeldRecoveryPanelV2Props = {
    open: true,
    generation: "synthetic-held-load",
    ownerId: f.base.ownerId,
    ritualId: f.base.ritualId,
    registry,
    access: { verify, current: () => active },
    version: 0,
    download,
    onResolved,
    onClose,
  };
  return {
    ...f,
    handle,
    queue,
    registry,
    props,
    verify,
    download,
    onResolved,
    onClose,
    retire: () => {
      active = false;
    },
    resumePresentation: () => {
      active = true;
    },
  };
}
function view(
  props: RitualHeldRecoveryPanelV2Props,
  locale: "en" | "he" = "en",
) {
  return (
    <LocaleProvider
      locale={locale}
      messages={locale === "en" ? english : hebrew}
    >
      <RitualHeldRecoveryPanelV2 {...props} />
    </LocaleProvider>
  );
}
it("renders only metadata without verification, source disclosure or a download", async () => {
  const f = await fixture();
  render(view(f.props));
  expect(
    screen.getByRole("heading", { name: "Recover held ritual changes" }),
  ).not.toBeNull();
  expect(screen.getByText("Recovery copy 1")).not.toBeNull();
  expect(screen.queryByText("Synthetic private held title")).toBeNull();
  expect(f.verify).not.toHaveBeenCalled();
  expect(f.download).not.toHaveBeenCalled();
  expect(f.writer.active).toBe(true);
});
it("downloads complete JSON then requires a separate saved-file acknowledgement and fresh verification", async () => {
  const f = await fixture();
  render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await waitFor(() => expect(f.download).toHaveBeenCalledOnce());
  expect(f.download.mock.calls[0][0]).toContain("Synthetic private held title");
  expect(f.writer.active).toBe(true);
  fireEvent.click(
    screen.getByRole("button", { name: "I have saved this recovery file" }),
  );
  await waitFor(() => expect(f.onResolved).toHaveBeenCalledOnce());
  expect(f.verify).toHaveBeenCalledTimes(2);
  expect(f.verify.mock.calls[0][0].requestId).not.toBe(
    f.verify.mock.calls[1][0].requestId,
  );
  expect(f.queue.state.pending).toBe(0);
  expect(
    screen.getByText("There are no held changes in this tab."),
  ).not.toBeNull();
});
it("keeps the held copy after a failed download and never offers saved-file acknowledgement", async () => {
  const f = await fixture();
  f.download.mockReturnValue(false);
  render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await screen.findByText(
    "Access could not be verified or the recovery action could not finish. Keep this tab open and try again.",
  );
  expect(
    screen.queryByRole("button", { name: "I have saved this recovery file" }),
  ).toBeNull();
  expect(f.writer.active).toBe(true);
  expect(f.queue.state.pending).toBe(1);
});
it("requires explicit discard and prevents Keep/Escape from implying cancellation after it starts", async () => {
  const f = await fixture(),
    reply = deferred<RitualPermissionResponseV1>();
  f.verify.mockImplementationOnce(async () => reply.promise);
  render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Discard these held changes" }),
  );
  let dialog = screen.getByRole("dialog", { name: "Discard held changes?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Keep changes" }));
  expect(f.verify).not.toHaveBeenCalled();
  expect(f.writer.active).toBe(true);
  fireEvent.click(
    screen.getByRole("button", { name: "Discard these held changes" }),
  );
  dialog = screen.getByRole("dialog", { name: "Discard held changes?" });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Discard held copy" }),
  );
  expect(
    within(dialog).getByRole("button", { name: "Keep changes" }),
  ).toHaveProperty("disabled", true);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(
    screen.getByRole("dialog", { name: "Discard held changes?" }),
  ).not.toBeNull();
  await waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
  reply.resolve(ritualHeldRecoveryPermission(f.verify.mock.calls[0][0]));
  await waitFor(() => expect(f.onResolved).toHaveBeenCalledOnce());
  expect(f.download).not.toHaveBeenCalled();
  expect(f.writer.active).toBe(false);
});
it("drops a late export when the panel closes", async () => {
  const f = await fixture(),
    reply = deferred<RitualPermissionResponseV1>();
  f.verify.mockImplementationOnce(async () => reply.promise);
  const page = render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
  page.rerender(view({ ...f.props, open: false }));
  await act(async () => {
    reply.resolve(ritualHeldRecoveryPermission(f.verify.mock.calls[0][0]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(f.download).not.toHaveBeenCalled();
  expect(f.onResolved).not.toHaveBeenCalled();
  expect(f.writer.active).toBe(true);
  expect(f.queue.state.pending).toBe(1);
});
it("drops the old action after a new generation and does not forward bytes to the replacement download port", async () => {
  const f = await fixture(),
    reply = deferred<RitualPermissionResponseV1>();
  f.verify.mockImplementationOnce(async () => reply.promise);
  const page = render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
  const nextDownload = vi.fn(() => true);
  page.rerender(
    view({
      ...f.props,
      generation: "replacement-load",
      download: nextDownload,
    }),
  );
  await act(async () => {
    reply.resolve(ritualHeldRecoveryPermission(f.verify.mock.calls[0][0]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(f.download).not.toHaveBeenCalled();
  expect(nextDownload).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: "I have saved this recovery file" }),
  ).toBeNull();
});
it("uses the latest committed download port for the same valid action scope", async () => {
  const f = await fixture(),
    reply = deferred<RitualPermissionResponseV1>();
  f.verify.mockImplementationOnce(async () => reply.promise);
  const page = render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
  const nextDownload = vi.fn(() => true);
  page.rerender(view({ ...f.props, download: nextDownload, version: 1 }));
  reply.resolve(ritualHeldRecoveryPermission(f.verify.mock.calls[0][0]));
  await waitFor(() => expect(nextDownload).toHaveBeenCalledOnce());
  expect(f.download).not.toHaveBeenCalled();
});
it("redacts stale discard controls and disables actions when the presentation retires", async () => {
  const f = await fixture(),
    page = render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Discard these held changes" }),
  );
  f.retire();
  page.rerender(view({ ...f.props, version: 1 }));
  expect(
    screen.queryByRole("dialog", { name: "Discard held changes?" }),
  ).toBeNull();
  expect(
    screen.getByRole("button", { name: "Download recovery file" }),
  ).toHaveProperty("disabled", true);
  expect(f.verify).not.toHaveBeenCalled();
});
it("offers no complete-download acknowledgement when physical capture failed", async () => {
  const f = await fixture(true);
  render(view(f.props));
  expect(
    screen.queryByRole("button", { name: "Download recovery file" }),
  ).toBeNull();
  expect(
    screen.queryByRole("button", { name: "I have saved this recovery file" }),
  ).toBeNull();
  expect(
    screen.getByText(
      "The latest edit could not be captured completely. A complete recovery download is unavailable. Keep this tab open.",
    ),
  ).not.toBeNull();
});
it("renders translated Hebrew controls without revealing held prose", async () => {
  const f = await fixture();
  render(view(f.props, "he"));
  expect(
    screen.getByRole("heading", { name: "שחזור שינויים בטקס" }),
  ).not.toBeNull();
  expect(
    screen.getByRole("button", { name: "הורדת קובץ שחזור" }),
  ).not.toBeNull();
  expect(screen.queryByText("Synthetic private held title")).toBeNull();
});

it("does not turn a completed release into an error when its notification throws", async () => {
  const f = await fixture();
  f.onResolved.mockImplementation(() => {
    throw new Error("Synthetic observer failure");
  });
  render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Discard these held changes" }),
  );
  fireEvent.click(
    within(
      screen.getByRole("dialog", { name: "Discard held changes?" }),
    ).getByRole("button", { name: "Discard held copy" }),
  );
  await waitFor(() => expect(f.queue.state.pending).toBe(0));
  await screen.findByText("There are no held changes in this tab.");
  expect(
    screen.queryByText(
      "Access could not be verified or the recovery action could not finish. Keep this tab open and try again.",
    ),
  ).toBeNull();
  expect(f.writer.active).toBe(false);
});
it("ordinary Close only notifies the owner and does not discard held work", async () => {
  const f = await fixture();
  render(view(f.props));
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(f.onClose).toHaveBeenCalledOnce();
  expect(f.verify).not.toHaveBeenCalled();
  expect(f.queue.state.pending).toBe(1);
  expect(f.writer.active).toBe(true);
});

it("shows a failed discard inside its still-open confirmation and retains the copy", async () => {
  const f = await fixture();
  f.verify.mockImplementation(async (request) => ({
    version: 1,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    ritualId: request.ritualId,
    kind: "denied",
  }));
  render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Discard these held changes" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Discard held changes?" });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Discard held copy" }),
  );
  await waitFor(() =>
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "Access could not be verified",
    ),
  );
  expect(
    within(dialog).getByRole("button", { name: "Keep changes" }),
  ).toHaveProperty("disabled", false);
  expect(f.writer.active).toBe(true);
  expect(f.queue.state.pending).toBe(1);
});
it("clears busy state after a temporary presentation pause", async () => {
  const f = await fixture(),
    reply = deferred<RitualPermissionResponseV1>();
  f.verify.mockImplementationOnce(async () => reply.promise);
  const page = render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
  f.retire();
  page.rerender(view({ ...f.props, version: 1 }));
  await act(async () => {
    reply.resolve(ritualHeldRecoveryPermission(f.verify.mock.calls[0][0]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(f.download).not.toHaveBeenCalled();
  f.resumePresentation();
  page.rerender(view({ ...f.props, version: 2 }));
  expect(
    screen.getByRole("button", { name: "Download recovery file" }),
  ).toHaveProperty("disabled", false);
});
it("the same delayed-response flush starts a download while its panel stays current", async () => {
  const f = await fixture(),
    reply = deferred<RitualPermissionResponseV1>();
  f.verify.mockImplementationOnce(async () => reply.promise);
  render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
  await act(async () => {
    reply.resolve(ritualHeldRecoveryPermission(f.verify.mock.calls[0][0]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(f.download).toHaveBeenCalledOnce();
});

it("clears an earlier download error before opening discard confirmation", async () => {
  const f = await fixture();
  f.download.mockReturnValue(false);
  render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await screen.findByText(
    "Access could not be verified or the recovery action could not finish. Keep this tab open and try again.",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Discard these held changes" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Discard held changes?" });
  expect(within(dialog).queryByRole("alert")).toBeNull();
  expect(f.writer.active).toBe(true);
});

it("labels a partial physical download for manual recovery and withholds saved-file acknowledgement", async () => {
  const f = await fixture(true);
  f.core.retainPhysicalTitle("Pending physical title", true);
  render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await screen.findByText(
    "Some edits could not be captured as an editable ritual. This file is for manual recovery and may be incomplete. Check it before deciding whether to discard the held copy.",
  );
  expect(JSON.parse(f.download.mock.calls[0][0])).toMatchObject({
    version: 3,
    complete: false,
  });
  expect(
    screen.queryByRole("button", { name: "I have saved this recovery file" }),
  ).toBeNull();
  expect(f.writer.active).toBe(true);
  expect(f.queue.state.pending).toBe(1);
});

it("passes the held action's live retirement fence through download initiation", async () => {
  const f = await fixture();
  f.download.mockImplementationOnce((_json, current) => {
    expect(current()).toBe(true);
    f.retire();
    expect(current()).toBe(false);
    return true;
  });
  render(view(f.props));
  fireEvent.click(
    screen.getByRole("button", { name: "Download recovery file" }),
  );
  await waitFor(() => expect(f.download).toHaveBeenCalledOnce());
  expect(
    screen.queryByRole("button", { name: "I have saved this recovery file" }),
  ).toBeNull();
  expect(f.writer.active).toBe(true);
});

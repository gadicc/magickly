// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createUuidV7 } from "../lib/ids";
import DocContext from "./context";
import { RitualSourceHostV2 } from "./RitualSourceHostV2";
import type { RitualSourceHostPortsV2 } from "./ritualSourceHostV2Contract";
import { processRitualSourceV2Work } from "./ritualSourceV2Work";
import type { SemanticDraftV2 } from "./semanticDraftV2Contract";

Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function fixture(occupied = false) {
  const base = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    baseRevisionId: createUuidV7(),
    baseVersion: 1,
    title: "Synthetic ritual",
    documentJson: '{"format":"magickli-ritual","version":2,"nodes":[]}',
  };
  let row: unknown;
  const store = {
    namespace: "magickli-harness-source-host-ui",
    load: vi.fn(async () => structuredClone(row)),
    save: vi.fn(async (draft: SemanticDraftV2) => {
      row = structuredClone(draft);
    }),
    confirm: vi.fn<RitualSourceHostPortsV2["store"]["confirm"]>(
      async () => false,
    ),
    clear: vi.fn(async () => false),
  };
  const request = vi.fn<
    ReturnType<RitualSourceHostPortsV2["createParser"]>["request"]
  >(async (source, identities) =>
    structuredClone(processRitualSourceV2Work({ id: 1, source, identities })),
  );
  const ports: RitualSourceHostPortsV2 = {
    store,
    transport: {
      save: vi.fn<RitualSourceHostPortsV2["transport"]["save"]>(async () => ({
        ok: false,
        code: "UNAVAILABLE",
        message: "Unknown",
        retryable: true,
      })),
    },
    print: async () => "//- magickli-ritual-pug 2\n",
    createWriter: () => {
      let active = !occupied,
        queue = Promise.resolve();
      return {
        ready: Promise.resolve(occupied ? "occupied" : "writer"),
        ended: new Promise(() => {}),
        get active() {
          return active;
        },
        failure: undefined,
        run<T>(job: () => Promise<T>) {
          const result = queue.then(job);
          queue = result.then(
            () => {},
            () => {},
          );
          return result;
        },
        async dispose() {
          active = false;
          await queue;
        },
      };
    },
    createParser: () => ({
      request,
      invalidate() {},
      dispose() {},
    }),
    operationId: createUuidV7,
    now: () => 1,
  };
  return {
    base,
    ports,
    request,
    store,
    seed(value: unknown) {
      row = value;
    },
    get row() {
      return row;
    },
  };
}
const context = { vars: {}, roles: {} };
function panel(f: ReturnType<typeof fixture>, generation = "initial") {
  return (
    <React.StrictMode>
      <DocContext.Provider value={context}>
        <RitualSourceHostV2
          generation={generation}
          base={f.base}
          ports={f.ports}
        />
      </DocContext.Provider>
    </React.StrictMode>
  );
}
it("opens the real source panel, preserves title edits, and retries the exact pending request", async () => {
  const f = fixture();
  render(panel(f));
  const title = await screen.findByLabelText("Ritual title");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save ritual" })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  fireEvent.change(title, { target: { value: "Edited ritual" } });
  await waitFor(() => expect(f.row).toMatchObject({ title: "Edited ritual" }));
  fireEvent.click(screen.getByRole("button", { name: "Save ritual" }));
  await screen.findByRole("button", { name: "Retry pending save" });
  const request = vi.mocked(f.ports.transport.save).mock.calls[0][0];
  fireEvent.change(title, { target: { value: "Newer local title" } });
  fireEvent.click(screen.getByRole("button", { name: "Retry pending save" }));
  await waitFor(() => expect(f.ports.transport.save).toHaveBeenCalledTimes(2));
  expect(vi.mocked(f.ports.transport.save).mock.calls[1][0]).toEqual(request);
  expect(request.title).toBe("Edited ritual");
  await waitFor(() =>
    expect(f.row).toMatchObject({
      title: "Newer local title",
      pending: request,
    }),
  );
});
it("shows a read-only source when another tab owns the draft", async () => {
  const f = fixture(true);
  const { container } = render(panel(f));
  expect(await screen.findByLabelText("Ritual title")).toHaveProperty(
    "disabled",
    true,
  );
  expect(screen.getByRole("button", { name: "Save ritual" })).toHaveProperty(
    "disabled",
    true,
  );
  expect(
    container.querySelector(".cm-content")?.getAttribute("contenteditable"),
  ).toBe("false");
  expect(f.store.save).not.toHaveBeenCalled();
});
it("leaves unsupported recovery untouched and offers export without mounting source", async () => {
  const f = fixture();
  f.seed({ ...f.base, futureVersion: 9 });
  const { container } = render(panel(f));
  await screen.findByText(/uses unsupported recovery information/);
  expect(
    screen.getByRole("button", { name: "Export recovery" }),
  ).toHaveProperty("disabled", false);
  expect(container.querySelector(".cm-editor")).toBeNull();
  expect(f.store.save).not.toHaveBeenCalled();
});
it("does not replay a late save result into a replacement account generation", async () => {
  const first = fixture(),
    next = fixture();
  let response!: (
    result: Awaited<ReturnType<RitualSourceHostPortsV2["transport"]["save"]>>,
  ) => void;
  vi.mocked(first.ports.transport.save).mockReturnValue(
    new Promise((resolve) => {
      response = resolve;
    }),
  );
  const mounted = render(panel(first));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save ritual" })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save ritual" }));
  await waitFor(() => expect(first.ports.transport.save).toHaveBeenCalled());
  mounted.rerender(panel(next, "next-account"));
  await screen.findByLabelText("Ritual title");
  await act(async () => {
    response({
      ok: true,
      replayed: false,
      ritualId: first.base.ritualId,
      revisionId: createUuidV7(),
      version: 2,
      updatedAt: "2026-11-18T00:00:00.000Z",
    });
  });
  expect(first.store.confirm).not.toHaveBeenCalled();
  expect(next.store.confirm).not.toHaveBeenCalled();
  expect((first.row as SemanticDraftV2).pending).toBeTruthy();
});

it("passive checks preserve restored CRLF and do not write an unedited draft", async () => {
  const f = fixture();
  const row = {
    ...f.base,
    sourceBuffer: "//- magickli-ritual-pug 2\r\n",
    sourceDialect: "pug-v2",
    sourceDirty: false,
    sourceConflict: false,
    pending: null,
    updatedAt: 1,
  };
  f.seed(row);
  render(panel(f));
  await screen.findByLabelText("Ritual title");
  await waitFor(() =>
    expect(f.request.mock.calls.length).toBeGreaterThanOrEqual(2),
  );
  await waitFor(() =>
    expect(screen.queryByText(/preview shows the last valid/)).toBeNull(),
  );
  expect(f.store.save).not.toHaveBeenCalled();
  expect(f.row).toEqual(row);
});

it("starts a connected recovery download and keeps its URL alive while the browser accepts it", async () => {
  const f = fixture();
  render(panel(f));
  await screen.findByLabelText("Ritual title");
  const create = vi.fn(() => "blob:synthetic-recovery"),
    revoke = vi.fn();
  const OriginalURL = URL;
  vi.stubGlobal(
    "URL",
    class extends OriginalURL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.isConnected).toBe(true);
      expect(this.download).toBe("ritual-editor-recovery.json");
    });
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name: "Export recovery" }));
  expect(click).toHaveBeenCalledOnce();
  expect(create).toHaveBeenCalledOnce();
  expect(revoke).not.toHaveBeenCalled();
  expect(
    document.querySelector('a[download="ritual-editor-recovery.json"]'),
  ).toBeNull();
  act(() => vi.advanceTimersByTime(30_000));
  expect(revoke).toHaveBeenCalledWith("blob:synthetic-recovery");
});

it("keeps unpreserved input editable after an earlier Save succeeds without claiming a durable local draft", async () => {
  const f = fixture();
  f.store.confirm.mockImplementation(async (receipt) => {
    const row = f.row as SemanticDraftV2;
    if (row.pending?.operationId !== receipt.operationId) return false;
    f.seed({
      ...row,
      baseRevisionId: receipt.expectedRevisionId,
      baseVersion: receipt.expectedVersion,
      pending: null,
    });
    return "retained-recovery";
  });
  render(panel(f));
  const title = await screen.findByLabelText("Ritual title");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save ritual" })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save ritual" }));
  const retry = await screen.findByRole("button", {
    name: "Retry pending save",
  });
  const newer = "x".repeat(40_001);
  fireEvent.change(title, { target: { value: newer } });
  await screen.findByText(/exceeds local draft limits/);
  vi.mocked(f.ports.transport.save).mockResolvedValueOnce({
    ok: true,
    replayed: false,
    ritualId: f.base.ritualId,
    revisionId: createUuidV7(),
    version: 2,
    updatedAt: "2026-11-18T00:00:00.000Z",
  });
  fireEvent.click(retry);
  await screen.findByText(
    "The requested version was saved. Newer edits remain in this editor.",
  );
  expect(screen.getByText(/exceeds local draft limits/)).toBeTruthy();
  expect(title).toHaveProperty("disabled", false);
  expect((title as HTMLInputElement).value === newer).toBe(true);
  expect(f.row).toMatchObject({
    baseVersion: 2,
    pending: null,
    title: f.base.title,
  });
  expect(f.store.save).toHaveBeenCalledTimes(1);
});

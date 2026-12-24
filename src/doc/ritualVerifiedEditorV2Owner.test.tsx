// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ritualHeldRecoveryPermission } from "../../tests/fixtures/ritualHeldRecoveryV2";
import { upgradeAdmissionDelivery } from "../../tests/fixtures/ritualUpgradeAdmissionV2";
import { createUuidV7 } from "../lib/ids";
import type { BrowserOfflineRuntime } from "../offline/browserRuntime";
import type { OfflineLifecycleState } from "../offline/lifecycle";
import type { RitualPermissionRequestV1 } from "../offline/permissionContract";
import { LockedRecoveryQueue } from "../offline/recovery";
import { RitualEditorProtectedViewV2 } from "./RitualEditorProtectedViewV2";
import { getRitualEditorRecoveryV2 } from "./ritualEditorRecoveryV2";
import type { RitualUpgradeLocalRecoveryV2 } from "./ritualUpgradeCoordinatorV2";
import {
  canReopenVerifiedEditorV2,
  RitualVerifiedEditorV2Owner,
} from "./ritualVerifiedEditorV2Owner";

const calls = vi.hoisted(() => ({
  runtime: vi.fn(),
  adapters: vi.fn(),
  verify: vi.fn(),
  invalidate: vi.fn(),
  download: vi.fn(),
}));
vi.mock("../offline/browserRuntime", () => ({
  getBrowserOfflineRuntime: calls.runtime,
}));
vi.mock("./ritualBrowserAdaptersV2", () => ({
  createRitualBrowserAdaptersV2: calls.adapters,
}));
vi.mock("./ritualHeldRecoveryAccessV2", () => ({
  createRitualHeldRecoveryAccessV2: (current: () => boolean) => ({
    current,
    verify: calls.verify,
  }),
}));
vi.mock("./ritualRecoveryDownloadsV2", () => ({
  getRitualRecoveryDownloadsV2: () => ({
    download: calls.download,
    invalidate: calls.invalidate,
  }),
}));
const owners: RitualVerifiedEditorV2Owner[] = [];
beforeEach(() => vi.clearAllMocks());
afterEach(async () => {
  for (const owner of owners.splice(0)) await owner.dispose();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function deniedPermission(request: RitualPermissionRequestV1) {
  return {
    version: 1 as const,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    ritualId: request.ritualId,
    kind: "denied" as const,
  };
}
function fixture() {
  vi.stubGlobal("navigator", { ...navigator, locks: { request: vi.fn() } });
  const scope = {
    ownerId: createUuidV7(),
    ritualId: createUuidV7(),
    generation: "synthetic-verified-load",
  };
  let state: OfflineLifecycleState = {
    phase: "ready",
    generation: 1,
    account: { ownerId: scope.ownerId, epoch: createUuidV7() },
    cleanupPending: false,
    recovery: { pending: 0, saving: 0, failed: 0 },
  };
  const listeners = new Set<(state: OfflineLifecycleState) => void>();
  const runtime = {
    coordinator: {
      get state() {
        return state;
      },
    },
    recovery: new LockedRecoveryQueue(),
    start: vi.fn(async () => {}),
    refreshVerifiedAccount: vi.fn(async () => true),
    subscribeState: vi.fn((listener) => {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    }),
  } as unknown as BrowserOfflineRuntime;
  const controller = {
    view: { phase: "review", source: null },
    start: vi.fn(async () => {}),
    dispose: vi.fn(async () => {}),
  };
  let notifyController = () => {};
  const adapters = {
    inspectLocalRecovery: vi
      .fn<() => Promise<RitualUpgradeLocalRecoveryV2>>()
      .mockResolvedValue({
        v1Draft: undefined,
        v1Publication: undefined,
        v2Draft: undefined,
        v2Publication: undefined,
      }),
    createCoordinator: vi.fn((changed: () => void) => {
      notifyController = changed;
      return controller;
    }),
    normalHost: vi.fn<() => React.ReactElement | null>(() => (
      <p>Synthetic normal body</p>
    )),
  };
  calls.runtime.mockReturnValue(runtime);
  calls.adapters.mockReturnValue(adapters);
  calls.verify.mockImplementation(async (request) =>
    ritualHeldRecoveryPermission(request),
  );
  const owner = new RitualVerifiedEditorV2Owner(scope, vi.fn());
  owners.push(owner);
  return {
    scope,
    owner,
    runtime,
    controller,
    adapters,
    listeners,
    notifyController() {
      notifyController();
    },
    get state() {
      return state;
    },
    emit(next: Partial<OfflineLifecycleState>) {
      state = { ...state, ...next };
      for (const listener of listeners) listener(state);
    },
  };
}
function Harness({
  owner,
  hidden = false,
}: {
  owner: RitualVerifiedEditorV2Owner;
  hidden?: boolean;
}) {
  return (
    <React.Activity mode={hidden ? "hidden" : "visible"}>
      <Committed owner={owner} />
    </React.Activity>
  );
}
function Committed({ owner }: { owner: RitualVerifiedEditorV2Owner }) {
  const root = React.useRef<HTMLDivElement>(null);
  const snapshot = React.useSyncExternalStore(
    owner.subscribe,
    owner.getSnapshot,
    owner.getSnapshot,
  );
  React.useLayoutEffect(() => owner.connect(root.current!), [owner]);
  React.useEffect(() => owner.start(), [owner]);
  return (
    <div ref={root}>
      <output>{snapshot.phase}</output>
      <RitualEditorProtectedViewV2 protection={owner.protection}>
        {snapshot.host ??
          (snapshot.upgrade && <p>Synthetic protected upgrade prose</p>)}
      </RitualEditorProtectedViewV2>
    </div>
  );
}

it("constructs speculative owners without obtaining runtime or browser services", () => {
  const f = fixture();
  owners.push(new RitualVerifiedEditorV2Owner(f.scope, vi.fn()));
  expect(f.owner.getSnapshot().phase).toBe("idle");
  expect(calls.runtime).not.toHaveBeenCalled();
  expect(calls.verify).not.toHaveBeenCalled();
  expect(calls.adapters).not.toHaveBeenCalled();
});

it("starts only one verified load through StrictMode and keeps connected Activity ownership", async () => {
  const f = fixture();
  const ui = render(
    <React.StrictMode>
      <Harness owner={f.owner} />
    </React.StrictMode>,
  );
  await screen.findByText("Synthetic protected upgrade prose");
  expect(calls.runtime).toHaveBeenCalledTimes(1);
  expect(f.runtime.start).toHaveBeenCalledTimes(1);
  expect(f.runtime.refreshVerifiedAccount).toHaveBeenCalledTimes(1);
  expect(calls.verify).toHaveBeenCalledTimes(1);
  expect(calls.adapters).toHaveBeenCalledTimes(1);
  ui.rerender(
    <React.StrictMode>
      <Harness owner={f.owner} hidden />
    </React.StrictMode>,
  );
  expect(f.controller.dispose).not.toHaveBeenCalled();
  ui.rerender(
    <React.StrictMode>
      <Harness owner={f.owner} />
    </React.StrictMode>,
  );
  expect(calls.runtime).toHaveBeenCalledTimes(1);
  expect(f.owner.actionCurrent()).toBe(true);
});

it.each([
  "refresh-failed",
  "foreign-account",
  "permission-unavailable",
  "source-edit-denied",
] as const)(
  "starts no private editor capability when initial verification is %s",
  async (kind) => {
    const f = fixture();
    if (kind === "refresh-failed")
      vi.mocked(f.runtime.refreshVerifiedAccount).mockResolvedValue(false);
    if (kind === "foreign-account")
      f.emit({ account: { ownerId: createUuidV7(), epoch: createUuidV7() } });
    if (kind === "permission-unavailable") calls.verify.mockResolvedValue(null);
    if (kind === "source-edit-denied")
      calls.verify.mockImplementation(async (request) => {
        const permission = ritualHeldRecoveryPermission(request);
        if (permission.kind !== "granted")
          throw Error("Expected fixture grant");
        return {
          ...permission,
          grant: { ...permission.grant, sourceEdit: false },
        };
      });
    render(<Harness owner={f.owner} />);
    await waitFor(() =>
      expect(["unavailable", "retired"]).toContain(f.owner.getSnapshot().phase),
    );
    expect(calls.adapters).not.toHaveBeenCalled();
    expect(f.controller.start).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(
      "Synthetic protected upgrade prose",
    );
  },
);

it("closes factory authority before synchronously removing hidden protected DOM", async () => {
  const f = fixture(),
    ui = render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  const permitted = calls.adapters.mock.calls[0][1] as () => boolean;
  ui.rerender(<Harness owner={f.owner} hidden />);
  expect(document.body.textContent).toContain(
    "Synthetic protected upgrade prose",
  );
  const retire = f.owner.protection.retire.bind(f.owner.protection);
  vi.spyOn(f.owner.protection, "retire").mockImplementation(() => {
    expect(permitted()).toBe(false);
    retire();
  });
  act(() => {
    f.emit({ phase: "locked", lockReason: "signout", generation: 2 });
    expect(document.body.textContent).not.toContain(
      "Synthetic protected upgrade prose",
    );
    expect(permitted()).toBe(false);
  });
  ui.rerender(<Harness owner={f.owner} />);
  expect(f.owner.getSnapshot().phase).toBe("retired");
  expect(f.controller.dispose).toHaveBeenCalledTimes(1);
  await f.owner.dispose();
  expect(f.controller.dispose).toHaveBeenCalledTimes(1);
});

it("keeps same-account cache revalidation and treats ordinary detach as URL-owner-independent", async () => {
  const f = fixture(),
    ui = render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  act(() =>
    f.emit({
      phase: "checking",
      revalidating: true,
      lockReason: "hidden",
      generation: 2,
    }),
  );
  expect(f.owner.actionCurrent()).toBe(true);
  expect(calls.invalidate).not.toHaveBeenCalled();
  ui.unmount();
  await waitFor(() => expect(f.controller.dispose).toHaveBeenCalledTimes(1));
  expect(calls.invalidate).not.toHaveBeenCalled();
  expect(f.listeners.size).toBe(0);
});

it("bounds an ignored startup and ignores its late rejection", async () => {
  vi.useFakeTimers();
  const f = fixture(),
    startup = deferred<void>();
  vi.mocked(f.runtime.start).mockReturnValue(startup.promise);
  render(<Harness owner={f.owner} />);
  await act(async () => {});
  await act(async () => vi.advanceTimersByTimeAsync(10_000));
  expect(f.owner.getSnapshot().phase).toBe("unavailable");
  await act(async () => startup.reject(Error("Synthetic late rejection")));
  expect(calls.verify).not.toHaveBeenCalled();
  expect(calls.adapters).not.toHaveBeenCalled();
});

it("issues no follow-up verification after the root disconnects ahead of cleanup observation", async () => {
  const f = fixture(),
    startup = deferred<void>();
  vi.mocked(f.runtime.start).mockReturnValue(startup.promise);
  const ui = render(<Harness owner={f.owner} />);
  await act(async () => {});
  await act(async () => {
    ui.container.remove();
    startup.resolve();
  });
  expect(f.runtime.refreshVerifiedAccount).not.toHaveBeenCalled();
  expect(calls.adapters).not.toHaveBeenCalled();
});

it("checks held metadata before creating a writer-bearing coordinator", async () => {
  const f = fixture();
  const recovery = getRitualEditorRecoveryV2(f.runtime.recovery);
  vi.spyOn(recovery.retired, "has").mockReturnValue([
    { entryId: createUuidV7(), status: "blocked", exportable: true },
  ]);
  render(<Harness owner={f.owner} />);
  await waitFor(() => expect(f.owner.getSnapshot().phase).toBe("held"));
  expect(calls.adapters).not.toHaveBeenCalled();
  expect(f.owner.getSnapshot().heldCount).toBe(1);
});

it("freshly verifies recovery after normal signout without refreshing or unfencing that runtime", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  act(() => f.emit({ phase: "locked", lockReason: "signout", generation: 2 }));
  const refreshes = vi.mocked(f.runtime.refreshVerifiedAccount).mock.calls
    .length;
  act(() => expect(f.owner.openRecovery()).toBe(true));
  const panel = f.owner.heldPanel!;
  const request = {
    version: 1 as const,
    requestId: createUuidV7(),
    expectedActorId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
  };
  expect(
    await panel.access.verify(request, new AbortController().signal),
  ).toMatchObject({ kind: "granted", requestId: request.requestId });
  expect(f.runtime.refreshVerifiedAccount).toHaveBeenCalledTimes(refreshes);
  expect(f.owner.actionCurrent()).toBe(false);
  expect(panel.access.current()).toBe(true);
  expect(calls.adapters).toHaveBeenCalledTimes(1);
});

it("aborts an old recovery generation and drops a late permission reply after close", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  act(() => {
    f.owner.openRecovery();
  });
  const old = f.owner.heldPanel!,
    pending = deferred<ReturnType<typeof ritualHeldRecoveryPermission>>();
  let signal!: AbortSignal;
  calls.verify.mockImplementation((_request, received) => {
    signal = received;
    return pending.promise;
  });
  const request = {
    version: 1 as const,
    requestId: createUuidV7(),
    expectedActorId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
  };
  const result = old.access.verify(request, new AbortController().signal);
  act(() => f.owner.closeRecovery());
  expect(signal.aborted).toBe(true);
  expect(old.access.current()).toBe(false);
  act(() => {
    f.owner.openRecovery();
  });
  expect(f.owner.heldPanel!.generation).not.toBe(old.generation);
  pending.resolve(ritualHeldRecoveryPermission(request));
  expect(await result).toBeNull();
});

it("forwards recovery UI fences and preserves initiated URL ownership on ordinary close", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  calls.download.mockReturnValue(true);
  act(() => {
    f.owner.openRecovery();
  });
  const panel = f.owner.heldPanel!;
  let visible = true;
  expect(panel.download('{"synthetic":true}', () => visible)).toBe(true);
  const current = calls.download.mock.calls[0][2] as () => boolean;
  expect(current()).toBe(true);
  visible = false;
  expect(current()).toBe(false);
  expect(panel.download('{"synthetic":true}', () => visible)).toBe(false);
  expect(calls.download).toHaveBeenCalledTimes(1);
  act(() => f.owner.closeRecovery());
  expect(calls.invalidate).not.toHaveBeenCalled();
  expect(current()).toBe(false);
});

it("closes a newly opened recovery action on another hard event even after normal retirement", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  act(() => f.emit({ phase: "locked", lockReason: "signout", generation: 2 }));
  act(() => {
    f.owner.openRecovery();
  });
  const old = f.owner.heldPanel!;
  expect(old.access.current()).toBe(true);
  act(() =>
    f.emit({
      account: { ownerId: f.scope.ownerId, epoch: createUuidV7() },
      generation: 3,
    }),
  );
  expect(old.access.current()).toBe(false);
  expect(f.owner.heldPanel).toBeNull();
});

// Noncooperative access double: no-republication/no-restart controls across
// redundant retirement fences. These do not attribute a particular guard;
// a grant has no activating effect on this recheck path.
it.each(
  (["signout", "account-change", "epoch-change", "dispose"] as const).flatMap(
    (cause) =>
      (["grant", "denial", "rejection"] as const).map((outcome) => ({
        cause,
        outcome,
      })),
  ),
)(
  "keeps the owner retired after a late recheck $outcome ($cause)",
  async ({ cause, outcome }) => {
    const f = fixture();
    render(<Harness owner={f.owner} />);
    await screen.findByText("Synthetic protected upgrade prose");
    expect(f.owner.actionCurrent()).toBe(true);
    const pending = deferred<ReturnType<typeof ritualHeldRecoveryPermission>>();
    let request: RitualPermissionRequestV1 | undefined;
    let signal: AbortSignal | undefined;
    calls.verify.mockImplementation((input, received) => {
      request = input;
      signal = received;
      return pending.promise;
    });
    await act(async () => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(calls.verify).toHaveBeenCalledTimes(2));
    expect(request).toMatchObject({
      expectedActorId: f.scope.ownerId,
      ritualId: f.scope.ritualId,
    });
    expect(signal?.aborted).toBe(false);
    expect(f.owner.actionCurrent()).toBe(true);

    await act(async () => {
      if (cause === "dispose") await f.owner.dispose();
      else
        f.emit({
          phase: cause === "signout" ? "locked" : "ready",
          lockReason: cause === "signout" ? "signout" : "account",
          generation: f.state.generation + 1,
          account:
            cause === "signout"
              ? null
              : {
                  ownerId:
                    cause === "epoch-change" ? f.scope.ownerId : createUuidV7(),
                  epoch: createUuidV7(),
                },
        });
    });
    expect(signal?.aborted).toBe(true);
    expect(f.owner.actionCurrent()).toBe(false);
    expect(document.body.textContent).not.toContain(
      "Synthetic protected upgrade prose",
    );
    expect(f.controller.dispose).toHaveBeenCalledOnce();
    const retired = f.owner.getSnapshot();
    expect(retired.phase).toBe(cause === "dispose" ? "disposed" : "retired");
    expect(retired.host).toBeNull();
    expect(retired.controller).toBeNull();
    const changed = vi.fn();
    const unsubscribe = f.owner.subscribe(changed);
    try {
      await act(async () => {
        if (outcome === "rejection")
          pending.reject(Error("Synthetic late permission failure"));
        else {
          if (!request) throw Error("Expected captured recheck");
          pending.resolve(
            outcome === "grant"
              ? ritualHeldRecoveryPermission(request)
              : deniedPermission(request),
          );
        }
        // Drain the late permission/recheck continuation before asserting absence.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      });
      // A subsequent trigger must not start another request for the retired load.
      await act(async () => window.dispatchEvent(new Event("focus")));
      expect(f.owner.getSnapshot()).toBe(retired);
      expect(changed).not.toHaveBeenCalled();
      expect(calls.verify).toHaveBeenCalledTimes(2);
      expect(calls.adapters).toHaveBeenCalledOnce();
      expect(f.adapters.createCoordinator).toHaveBeenCalledOnce();
      expect(f.controller.start).toHaveBeenCalledOnce();
      expect(calls.download).not.toHaveBeenCalled();
      expect(f.owner.actionCurrent()).toBe(false);
      expect(document.body.textContent).not.toContain(
        "Synthetic protected upgrade prose",
      );
    } finally {
      unsubscribe();
    }
  },
);

it("keeps an old verified body for a temporary recheck and retires it for a fresh explicit denial", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  calls.verify.mockResolvedValue(null);
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(f.owner.getSnapshot().phase).toBe("upgrade");
  calls.verify.mockImplementation(async (request) => deniedPermission(request));
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(f.owner.getSnapshot().phase).toBe("retired");
  expect(document.body.textContent).not.toContain(
    "Synthetic protected upgrade prose",
  );
});

it("does not treat first account activation as revocation of an existing owner", async () => {
  const f = fixture();
  f.emit({ phase: "locked", account: null, lockReason: "startup" });
  vi.mocked(f.runtime.refreshVerifiedAccount).mockImplementation(async () => {
    f.emit({
      phase: "checking",
      account: null,
      lockReason: "account",
      generation: 2,
    });
    f.emit({
      phase: "ready",
      account: { ownerId: f.scope.ownerId, epoch: createUuidV7() },
    });
    return true;
  });
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  expect(calls.invalidate).not.toHaveBeenCalled();
});

it("accepts a completed handoff only once", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  f.controller.view.phase = "handoff";
  const request = {
    version: 1 as const,
    requestId: createUuidV7(),
    expectedActorId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
  };
  const { source } = upgradeAdmissionDelivery();
  const permission = ritualHeldRecoveryPermission(request);
  if (permission.kind !== "granted") throw Error("Expected fixture grant");
  const delivery = {
    permission: {
      ...permission,
      editor: {
        currentRevisionId: source.revisionId,
        parentVersion: source.parentVersion,
      },
    },
    source,
  };
  act(() => {
    expect(f.owner.acceptHandoff(delivery)).toBe(true);
    expect(f.owner.acceptHandoff(delivery)).toBe(false);
  });
  expect(f.adapters.normalHost).toHaveBeenCalledTimes(1);
  // The factory is a test double here; real source/admission proof is in the
  // paired integration file, not manufactured by this owner-only control.
});

it("keeps explicit authentication denial hard even if the session refresh was temporarily unavailable", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  vi.mocked(f.runtime.refreshVerifiedAccount).mockResolvedValue(false);
  calls.verify.mockResolvedValue(null);
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(f.owner.getSnapshot().phase).toBe("upgrade");
  calls.verify.mockImplementation(async (request) => ({
    version: 1,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    ritualId: request.ritualId,
    kind: "authentication-required",
  }));
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(f.owner.getSnapshot().phase).toBe("retired");
});

it("waits for the existing coordinator to close before permitting a body-free reopen", async () => {
  const f = fixture(),
    closing = deferred<void>();
  f.controller.view.phase = "read-only";
  f.controller.dispose.mockReturnValue(closing.promise);
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  let finished = false;
  const reopen = f.owner
    .prepareReopen(new AbortController().signal)
    .then((ready) => {
      finished = true;
      return ready;
    });
  await act(async () => {});
  expect(finished).toBe(false);
  expect(f.controller.dispose).toHaveBeenCalledTimes(1);
  closing.resolve();
  expect(await reopen).toBe(true);
});

it("recovery verifier refuses foreign scope and contains transport exceptions", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  act(() => {
    f.owner.openRecovery();
  });
  const panel = f.owner.heldPanel!;
  calls.verify.mockClear();
  const request = {
    version: 1 as const,
    requestId: createUuidV7(),
    expectedActorId: createUuidV7(),
    ritualId: f.scope.ritualId,
  };
  expect(
    await panel.access.verify(request, new AbortController().signal),
  ).toBeNull();
  expect(calls.verify).not.toHaveBeenCalled();
  calls.verify.mockRejectedValue(Error("Synthetic transport failure"));
  expect(
    await panel.access.verify(
      { ...request, expectedActorId: f.scope.ownerId },
      new AbortController().signal,
    ),
  ).toBeNull();
  expect(f.owner.getSnapshot().phase).toBe("upgrade");
});

it("closes the normal lane and coordinator when guarded Host construction refuses the handoff", async () => {
  const f = fixture();
  f.adapters.normalHost.mockReturnValue(null);
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  f.controller.view.phase = "handoff";
  const request = {
    version: 1 as const,
    requestId: createUuidV7(),
    expectedActorId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
  };
  const { source } = upgradeAdmissionDelivery();
  const permission = ritualHeldRecoveryPermission(request);
  if (permission.kind !== "granted") throw Error("Expected fixture grant");
  act(() =>
    expect(
      f.owner.acceptHandoff({
        permission: {
          ...permission,
          editor: {
            currentRevisionId: source.revisionId,
            parentVersion: source.parentVersion,
          },
        },
        source,
      }),
    ).toBe(false),
  );
  expect(f.owner.getSnapshot().phase).toBe("unavailable");
  expect(f.owner.actionCurrent()).toBe(false);
  expect(f.owner.upgradeController).toBeNull();
  expect(f.controller.dispose).toHaveBeenCalledTimes(1);
});

it("keeps a failed coordinator closure from permitting reopen", async () => {
  const f = fixture();
  f.controller.view.phase = "read-only";
  f.controller.dispose.mockRejectedValue(Error("Synthetic close failure"));
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  let ready = true;
  await act(async () => {
    ready = await f.owner.prepareReopen(new AbortController().signal);
  });
  expect(ready).toBe(false);
  expect(f.owner.getSnapshot().phase).toBe("unavailable");
  expect(f.owner.getSnapshot().reopenBlocked).toBe(true);
  expect(canReopenVerifiedEditorV2(f.owner.getSnapshot())).toBe(false);
  act(() => expect(f.owner.openRecovery()).toBe(true));
  expect(f.owner.heldPanel!.access.current()).toBe(true);
});

it("does not let a coordinator notification after handoff republish or retire the normal Host", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  f.controller.view.phase = "handoff";
  const { source } = upgradeAdmissionDelivery();
  const permission = ritualHeldRecoveryPermission({
    version: 1,
    requestId: createUuidV7(),
    expectedActorId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
  });
  if (permission.kind !== "granted") throw Error("Expected fixture grant");
  act(() => {
    f.owner.acceptHandoff({
      permission: {
        ...permission,
        editor: {
          currentRevisionId: source.revisionId,
          parentVersion: source.parentVersion,
        },
      },
      source,
    });
  });
  expect(f.controller.dispose).toHaveBeenCalledTimes(1);
  f.controller.view.phase = "access-changed";
  act(() => f.notifyController());
  expect(f.owner.getSnapshot()).toMatchObject({
    phase: "normal",
    upgrade: null,
    controller: null,
  });
  expect(screen.getByText("Synthetic normal body")).toBeTruthy();
});

it("rechecks newly registered held memory after startup and before handoff", async () => {
  const f = fixture(),
    startup = deferred<void>();
  f.controller.start.mockReturnValue(startup.promise);
  render(<Harness owner={f.owner} />);
  await waitFor(() => expect(f.controller.start).toHaveBeenCalledTimes(1));
  const recovery = getRitualEditorRecoveryV2(f.runtime.recovery);
  vi.spyOn(recovery.retired, "has").mockReturnValue([
    { entryId: createUuidV7(), status: "blocked", exportable: true },
  ]);
  await act(async () => startup.resolve());
  expect(f.owner.getSnapshot().phase).toBe("held");
  expect(f.adapters.normalHost).not.toHaveBeenCalled();
  expect(f.controller.dispose).toHaveBeenCalledTimes(1);
  expect(f.owner.getSnapshot().controller).toBeNull();
});

it("shows unsupported-browser status without an endless reopen affordance", async () => {
  const f = fixture();
  vi.stubGlobal("navigator", { ...navigator, locks: undefined });
  render(<Harness owner={f.owner} />);
  await waitFor(() => expect(f.owner.getSnapshot().phase).toBe("unavailable"));
  expect(f.owner.getSnapshot().unavailableReason).toBe("browser");
  expect(calls.adapters).not.toHaveBeenCalled();
  expect(await f.owner.prepareReopen(new AbortController().signal)).toBe(false);
  act(() => expect(f.owner.openRecovery()).toBe(true));
});

it("keeps held recovery open when a refused handoff's coordinator notifies during closure", async () => {
  const f = fixture();
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  const recovery = getRitualEditorRecoveryV2(f.runtime.recovery);
  vi.spyOn(recovery.retired, "has").mockReturnValue([
    { entryId: createUuidV7(), status: "blocked", exportable: true },
  ]);
  f.controller.view.phase = "handoff";
  const { source } = upgradeAdmissionDelivery();
  const permission = ritualHeldRecoveryPermission({
    version: 1,
    requestId: createUuidV7(),
    expectedActorId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
  });
  if (permission.kind !== "granted") throw Error("Expected fixture grant");
  act(() => {
    expect(
      f.owner.acceptHandoff({
        permission: {
          ...permission,
          editor: {
            currentRevisionId: source.revisionId,
            parentVersion: source.parentVersion,
          },
        },
        source,
      }),
    ).toBe(false);
    expect(f.owner.openRecovery()).toBe(true);
  });
  const panel = f.owner.getSnapshot().heldPanel;
  expect(panel).not.toBeNull();
  expect(f.adapters.normalHost).not.toHaveBeenCalled();
  expect(f.controller.dispose).toHaveBeenCalledTimes(1);
  f.controller.view.phase = "access-changed";
  act(() => f.notifyController());
  expect(f.owner.getSnapshot()).toMatchObject({
    phase: "held",
    upgrade: null,
    controller: null,
    heldPanel: panel,
  });
  expect(panel!.access.current()).toBe(true);
  expect(calls.invalidate).not.toHaveBeenCalled();
});

async function enterNormal(f: ReturnType<typeof fixture>) {
  render(<Harness owner={f.owner} />);
  await screen.findByText("Synthetic protected upgrade prose");
  f.controller.view.phase = "handoff";
  const { source } = upgradeAdmissionDelivery();
  const permission = ritualHeldRecoveryPermission({
    version: 1,
    requestId: createUuidV7(),
    expectedActorId: f.scope.ownerId,
    ritualId: f.scope.ritualId,
  });
  if (permission.kind !== "granted") throw Error("Expected fixture grant");
  act(() =>
    expect(
      f.owner.acceptHandoff({
        permission: {
          ...permission,
          editor: {
            currentRevisionId: source.revisionId,
            parentVersion: source.parentVersion,
          },
        },
        source,
      }),
    ).toBe(true),
  );
}

it("requires a fresh nonce for each stored-copy read and honors fresh denial before storage", async () => {
  const f = fixture();
  await enterNormal(f);
  const signal = new AbortController().signal;
  expect(await f.owner.readStoredRecovery(signal, () => false)).toBeNull();
  expect(calls.verify).toHaveBeenCalledTimes(1);
  expect(await f.owner.readStoredRecovery(signal, () => true)).not.toBeNull();
  expect(calls.verify).toHaveBeenCalledTimes(2);
  expect(calls.verify.mock.calls[0][0].requestId).not.toBe(
    calls.verify.mock.calls[1][0].requestId,
  );
  expect(f.adapters.inspectLocalRecovery).toHaveBeenCalledTimes(1);
  calls.verify.mockImplementationOnce(async (request) => ({
    version: 1,
    requestId: request.requestId,
    ownerId: request.expectedActorId,
    ritualId: request.ritualId,
    kind: "denied",
  }));
  await act(async () =>
    expect(await f.owner.readStoredRecovery(signal, () => true)).toBeNull(),
  );
  expect(f.adapters.inspectLocalRecovery).toHaveBeenCalledTimes(1);
  expect(f.owner.getSnapshot().phase).toBe("retired");
  expect(calls.invalidate).toHaveBeenCalledTimes(1);
});

it("withholds an ignored stored-copy read after the account epoch changes", async () => {
  const f = fixture();
  await enterNormal(f);
  const reading = deferred<RitualUpgradeLocalRecoveryV2>();
  f.adapters.inspectLocalRecovery.mockReturnValueOnce(reading.promise);
  const result = f.owner.readStoredRecovery(
    new AbortController().signal,
    () => true,
  );
  await waitFor(() =>
    expect(f.adapters.inspectLocalRecovery).toHaveBeenCalledTimes(1),
  );
  act(() =>
    f.emit({ account: { ownerId: f.scope.ownerId, epoch: createUuidV7() } }),
  );
  reading.resolve({
    v1Draft: "Synthetic stale source",
    v1Publication: undefined,
    v2Draft: undefined,
    v2Publication: undefined,
  });
  expect(await result).toBeNull();
  expect(f.owner.getSnapshot().phase).toBe("retired");
});

it.each([false, true])(
  "honors a received stored-copy denial after the UI closes (abort=%s)",
  async (cancel) => {
    const f = fixture();
    await enterNormal(f);
    const reply = deferred<ReturnType<typeof ritualHeldRecoveryPermission>>();
    calls.verify.mockReturnValueOnce(reply.promise);
    let uiCurrent = true;
    const ui = new AbortController();
    const result = f.owner.readStoredRecovery(ui.signal, () => uiCurrent);
    await waitFor(() => expect(calls.verify).toHaveBeenCalledTimes(2));
    uiCurrent = false;
    if (cancel) ui.abort();
    const request = calls.verify.mock.calls[1][0];
    await act(async () =>
      reply.resolve({
        version: 1,
        requestId: request.requestId,
        ownerId: request.expectedActorId,
        ritualId: request.ritualId,
        kind: "denied",
      }),
    );
    expect(await result).toBeNull();
    expect(f.owner.getSnapshot().phase).toBe("retired");
    expect(calls.invalidate).toHaveBeenCalledTimes(1);
    expect(f.adapters.inspectLocalRecovery).not.toHaveBeenCalled();
  },
);

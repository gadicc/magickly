// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { ceremonyReaderFixture } from "../../tests/fixtures/ceremonyReader";
import { OfflineLifecycleCoordinator } from "../offline/lifecycle";
import { LockedRecoveryQueue } from "../offline/recovery";
import {
  type CeremonyReadingSelection,
  createPrivateParticipantSourceActions,
} from "./ritualParticipantSourceActions";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const close of cleanups.splice(0)) close();
  vi.restoreAllMocks();
});
async function fixture() {
  const f = await ceremonyReaderFixture();
  let ticket: object | null = {},
    generation = "one",
    timer = 0,
    visible = true;
  const coordinator = new OfflineLifecycleCoordinator(
    f.repo,
    {
      document: new EventTarget(),
      window: new EventTarget(),
      visible: () => visible,
      now: () => f.now,
      setTimer: () => ++timer,
      clearTimer() {},
      createObjectURL: () => "blob:synthetic-source-actions",
      revokeObjectURL() {},
      messages: { post() {}, subscribe: () => () => {} },
    },
    new LockedRecoveryQueue(),
  );
  const view = coordinator.register({
    ritualId: f.ritual,
    capability: "read",
    hide(reason) {
      ticket = null;
      f.memory.hide(reason);
    },
    available() {},
  });
  await coordinator.start();
  const commit = (write: () => void) => {
    const op = view.begin();
    if (!op) throw Error("Synthetic source begin refused");
    try {
      if (!coordinator.commit(op, write))
        throw Error("Synthetic source commit refused");
    } finally {
      coordinator.finish(op);
    }
  };
  commit(() => {
    f.memory.adopt(f.binding, f.binding);
    f.memory.useTempleContext();
  });
  ticket = {};
  const selection: CeremonyReadingSelection = {
    pin: f.original.pin,
    payloadSha256: f.original.payloadSha256,
    performanceInstantMs: 0,
    timeZone: "UTC",
  };
  const beforeSwitch = vi.fn(),
    selected = vi.fn(),
    closeChooser = vi.fn(),
    publish = vi.fn();
  const capture = () => {
    const capturedTicket = ticket,
      capturedGeneration = generation,
      marker = f.memory.templeIntent() ?? f.memory.ceremonyIntent();
    return createPrivateParticipantSourceActions({
      memory: f.memory,
      binding: { ritualId: f.ritual, contentSha256: f.binding.contentSha256 },
      view,
      coordinator,
      isCurrent: () =>
        ticket !== null &&
        ticket === capturedTicket &&
        generation === capturedGeneration &&
        marker !== null &&
        (f.memory.templeIntent() ?? f.memory.ceremonyIntent()) === marker,
      beforeSwitch,
      selected,
      closeChooser,
      publish,
    });
  };
  cleanups.push(() => {
    coordinator.dispose();
    f.db.close();
  });
  return {
    f,
    selection,
    capture,
    commit,
    beforeSwitch,
    selected,
    closeChooser,
    publish,
    coordinator,
    replaceTicket() {
      ticket = {};
    },
    replaceGeneration() {
      generation = "two";
    },
    hide() {
      visible = false;
    },
  };
}
it("switches inside a protected action and never calls C1 choose, detach or saved-choice erasure", async () => {
  const x = await fixture(),
    choose = vi.spyOn(x.f.memory, "chooseTemple"),
    detach = vi.spyOn(x.f.memory, "detachContext");
  const before = x.f.memory.templeIntent();
  expect(x.capture().select(x.selection)).toBe(true);
  expect(x.beforeSwitch).toHaveBeenCalledOnce();
  expect(x.f.memory.ceremonyIntent()).not.toBe(before);
  expect(x.selected).toHaveBeenCalledWith(x.selection);
  expect(x.closeChooser).toHaveBeenCalledOnce();
  expect(x.publish).toHaveBeenCalledOnce();
  expect(x.capture().returnToTemple()).toBe(true);
  expect(x.f.memory.contextView().status).toBe("detached");
  expect(choose).not.toHaveBeenCalled();
  expect(detach).not.toHaveBeenCalled();
});
it("same selected publication closes browsing without retiring or renewing the reader", async () => {
  const x = await fixture();
  x.capture().select(x.selection);
  x.beforeSwitch.mockClear();
  const marker = x.f.memory.ceremonyIntent(),
    begin = vi.spyOn(x.f.memory, "beginCeremony");
  expect(x.capture().select(x.selection)).toBe(true);
  expect(x.f.memory.ceremonyIntent()).toBe(marker);
  expect(x.beforeSwitch).not.toHaveBeenCalled();
  expect(begin).not.toHaveBeenCalled();
  expect(x.closeChooser).toHaveBeenCalledTimes(2);
});
it("rejects source ABA handlers with ticket and generation unchanged", async () => {
  const x = await fixture(),
    old = x.capture();
  expect(old.select(x.selection)).toBe(true);
  x.capture().returnToTemple();
  const count = x.publish.mock.calls.length;
  expect(old.select(x.selection)).toBe(false);
  expect(x.publish).toHaveBeenCalledTimes(count);
});
it.each(["ticket", "generation", "visibility"] as const)(
  "independently refuses a changed %s with the source marker unchanged",
  async (field) => {
    const x = await fixture(),
      actions = x.capture(),
      marker = x.f.memory.templeIntent();
    if (field === "ticket") x.replaceTicket();
    else if (field === "generation") x.replaceGeneration();
    else x.hide();
    expect(x.f.memory.templeIntent()).toBe(marker);
    expect(actions.select(x.selection)).toBe(false);
    expect(actions.returnToTemple()).toBe(false);
    expect(x.beforeSwitch).not.toHaveBeenCalled();
    expect(x.selected).not.toHaveBeenCalled();
    expect(x.publish).not.toHaveBeenCalled();
  },
);
it("rejects malformed or wrong-artifact metadata before retiring the original source", async () => {
  const x = await fixture(),
    actions = x.capture(),
    marker = x.f.memory.templeIntent();
  const invalid = [
    { ...x.selection, payloadSha256: "bad" },
    { ...x.selection, pin: { ...x.selection.pin, ritualId: "bad" } },
    {
      ...x.selection,
      pin: { ...x.selection.pin, contentSha256: "f".repeat(64) },
    },
    { ...x.selection, timeZone: "../UTC" },
    { ...x.selection, performanceInstantMs: -0 },
    { ...x.selection, label: "not selection data" },
  ];
  for (const value of invalid) expect(actions.select(value)).toBe(false);
  expect(x.f.memory.templeIntent()).toBe(marker);
  expect(x.beforeSwitch).not.toHaveBeenCalled();
  expect(x.publish).not.toHaveBeenCalled();
});
it("checks the actual ticket again inside the coordinator callback", async () => {
  const x = await fixture(),
    actions = x.capture(),
    original = x.coordinator.commit.bind(x.coordinator);
  vi.spyOn(x.coordinator, "commit").mockImplementation((operation, write) => {
    x.replaceTicket();
    return original(operation, write);
  });
  expect(actions.select(x.selection)).toBe(false);
  expect(x.beforeSwitch).not.toHaveBeenCalled();
  expect(x.publish).not.toHaveBeenCalled();
});

it("rejects accessor/proxy input without reading it and refuses a valid pin for another ritual", async () => {
  const x = await fixture(),
    actions = x.capture();
  let reads = 0;
  const value = { ...x.selection };
  Object.defineProperty(value, "pin", {
    enumerable: true,
    get() {
      reads++;
      throw Error("Synthetic getter");
    },
  });
  expect(actions.select(value)).toBe(false);
  expect(reads).toBe(0);
  expect(
    actions.select(
      new Proxy(
        {},
        {
          ownKeys() {
            throw Error("Synthetic proxy");
          },
        },
      ) as never,
    ),
  ).toBe(false);
  expect(
    actions.select({
      ...x.selection,
      pin: { ...x.selection.pin, ritualId: x.f.original.pin.templeId },
    }),
  ).toBe(false);
  expect(x.beforeSwitch).not.toHaveBeenCalled();
  expect(x.publish).not.toHaveBeenCalled();
});
it("an unavailable verified binding cannot be enabled by a valid metadata selection", async () => {
  const x = await fixture(),
    actions = x.capture();
  x.commit(() => x.f.memory.adopt(x.f.binding));
  expect(actions.select(x.selection)).toBe(true);
  expect(x.f.memory.readingPresentation().ceremony).toBeNull();
  expect(x.beforeSwitch).not.toHaveBeenCalled();
  expect(x.selected).not.toHaveBeenCalled();
  expect(actions.returnToTemple()).toBe(true);
  expect(x.beforeSwitch).not.toHaveBeenCalled();
});

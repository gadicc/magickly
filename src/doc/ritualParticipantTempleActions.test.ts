import { webcrypto } from "node:crypto";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createSyntheticReaderDelivery,
  installSyntheticReader,
  SYNTHETIC_READER_OWNER as OWNER,
  SYNTHETIC_READER_RITUAL as RITUAL,
} from "../../scripts/ritual-participants-feasibility/private-reader-seed";
import { createUuidV7 } from "../lib/ids";
import { OfflineLifecycleCoordinator } from "../offline/lifecycle";
import { LockedRecoveryQueue } from "../offline/recovery";
import { OfflineRitualRepository } from "../offline/repository";
import { RitualOfflineDatabase } from "../offline/storage";
import { readRitualParticipantBindingSchema } from "./ritualParticipantBindings";
import { RitualParticipantMemory } from "./ritualParticipantMemory";
import { createPrivateTempleContextActions } from "./ritualParticipantTempleActions";

const cleanups: (() => void)[] = [];
beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function fixture() {
  let now = 1000,
    visible = true,
    timer = 0;
  let ticket: object | null = null,
    generation: string | null = null;
  const database = new RitualOfflineDatabase(
    `synthetic-temple-actions-${createUuidV7()}`,
    { indexedDB: new IDBFactory(), IDBKeyRange },
  );
  const repository = new OfflineRitualRepository(database, () => now);
  const account = await repository.activateAccount(OWNER);
  const delivery = await createSyntheticReaderDelivery(account);
  await installSyntheticReader(repository, account, delivery);
  const schema = readRitualParticipantBindingSchema(
    delivery.bundle.renderedJson,
  );
  if (!schema) throw Error("Invalid synthetic temple action binding");
  const binding = { schema, contentSha256: delivery.bundle.renderedSha256 };
  const pin = {
    ...account,
    ritualId: RITUAL,
    bundleId: delivery.bundle.bundleId,
    manifestSha256: delivery.bundle.manifestSha256,
  };
  const memory = new RitualParticipantMemory(() => now);
  const coordinator = new OfflineLifecycleCoordinator(
    repository,
    {
      document: new EventTarget(),
      window: new EventTarget(),
      visible: () => visible,
      now: () => now,
      setTimer: () => ++timer,
      clearTimer() {},
      createObjectURL: () => "blob:synthetic-temple-actions",
      revokeObjectURL() {},
      messages: { post() {}, subscribe: () => () => {} },
    },
    new LockedRecoveryQueue(),
  );
  const view = coordinator.register({
    ritualId: RITUAL,
    capability: "read",
    hide(reason) {
      ticket = null;
      memory.hide(reason);
    },
    available() {},
  });
  cleanups.push(() => {
    coordinator.dispose();
    database.close();
  });
  await coordinator.start();
  const publication = vi.fn((clearChoices: boolean) => {
    memory.contextView();
    return clearChoices;
  });
  const refresh = vi.fn();
  function commit(write: () => void) {
    const operation = view.begin();
    if (!operation) throw Error("Synthetic temple content operation refused");
    try {
      if (!coordinator.commit(operation, write))
        throw Error("Synthetic temple content commit refused");
    } finally {
      coordinator.finish(operation);
    }
  }
  function capture() {
    const capturedTicket = ticket,
      capturedGeneration = generation,
      marker = memory.templeIntent();
    return createPrivateTempleContextActions({
      memory,
      view,
      coordinator,
      isCurrent: () =>
        marker !== null &&
        ticket === capturedTicket &&
        generation === capturedGeneration &&
        memory.templeIntent() === marker,
      publish: publication,
      refresh,
    });
  }
  function display() {
    let actions: ReturnType<typeof capture> | undefined;
    commit(() => {
      generation = memory.adopt(pin, binding);
      ticket = {};
      actions = capture();
    });
    if (!actions) throw Error("Synthetic temple channel missing");
    return actions;
  }
  const actions = display();
  const authorization = await database.authorizations.get([OWNER, RITUAL]);
  if (!authorization?.grant)
    throw Error("Missing actual synthetic content grant");
  return {
    memory,
    coordinator,
    view,
    pin,
    binding,
    actions,
    capture,
    display,
    commit,
    publication,
    refresh,
    scope: () => ({ ticket, generation }),
    deadline: authorization.grant.expiresAtMs,
    setNow(value: number) {
      now = value;
    },
    hideWithoutEvent() {
      visible = false;
    },
  };
}
const calls = {
  check: (a: ReturnType<typeof createPrivateTempleContextActions>) => a.check(),
  choose: (a: ReturnType<typeof createPrivateTempleContextActions>) =>
    a.choose("019b085c-0000-7000-8000-000000000005"),
  adopt: (a: ReturnType<typeof createPrivateTempleContextActions>) => a.adopt(),
  detach: (a: ReturnType<typeof createPrivateTempleContextActions>) =>
    a.detach(),
  resetAll: (a: ReturnType<typeof createPrivateTempleContextActions>) =>
    a.resetAll(),
  reapply: (a: ReturnType<typeof createPrivateTempleContextActions>) =>
    a.reapply(),
  discard: (a: ReturnType<typeof createPrivateTempleContextActions>) =>
    a.discard(),
};
for (const [name, invoke] of Object.entries(calls)) {
  it(`accepts a current content-authorized temple ${name} and preserves refresh/choice semantics`, async () => {
    const f = await fixture();
    expect(Object.isFrozen(f.actions)).toBe(true);
    expect(invoke(f.actions)).toBe(true);
    expect(f.publication).toHaveBeenCalledExactlyOnceWith(
      ["choose", "detach", "resetAll"].includes(name),
    );
    expect(f.refresh).toHaveBeenCalledTimes(
      ["check", "choose"].includes(name) ? 1 : 0,
    );
  });
  it(`refuses temple ${name} without hiding when the real content begin refuses`, async () => {
    const f = await fixture();
    f.hideWithoutEvent();
    expect(invoke(f.actions)).toBe(false);
    expect(f.publication).not.toHaveBeenCalled();
    expect(f.refresh).not.toHaveBeenCalled();
    expect(f.memory.templeIntent() !== null).toBe(true);
  });
  it(`retires old temple ${name} on a same-generation ready replacement while the marker stays valid`, async () => {
    const f = await fixture();
    const marker = f.memory.templeIntent(),
      before = f.scope();
    const current = f.display();
    expect(f.scope().generation).toBe(before.generation);
    expect(f.scope().ticket).not.toBe(before.ticket);
    expect(f.memory.templeIntent()).toBe(marker);
    expect(invoke(f.actions)).toBe(false);
    expect(f.publication).not.toHaveBeenCalled();
    expect(f.refresh).not.toHaveBeenCalled();
    expect(invoke(current)).toBe(true);
  });
}

it("refuses a stale intent after metadata ABA with a fixed display scope and still-valid content", async () => {
  const f = await fixture();
  const scope = f.scope(),
    before = f.memory.contextView();
  expect(before.baselineKey).toBe("none");
  let reopenedGeneration: string | null = null;
  f.commit(() => {
    f.memory.clear();
    reopenedGeneration = f.memory.adopt(f.pin, f.binding);
  });
  expect(reopenedGeneration).toBe(scope.generation);
  expect(f.scope()).toEqual(scope);
  expect(f.memory.contextView()).toMatchObject({
    baselineKey: "none",
    enabled: true,
  });
  for (const invoke of Object.values(calls))
    expect(invoke(f.actions)).toBe(false);
  expect(f.publication).not.toHaveBeenCalled();
  expect(f.refresh).not.toHaveBeenCalled();
  expect(f.capture().check()).toBe(true);
});

it("does not report acceptance or refresh if the source changes inside a successful commit", async () => {
  const f = await fixture();
  const original = f.coordinator.commit.bind(f.coordinator),
    finish = vi.spyOn(f.coordinator, "finish");
  vi.spyOn(f.coordinator, "commit").mockImplementation((operation, write) =>
    original(operation, (scope) => {
      f.memory.clear();
      f.memory.adopt(f.pin, f.binding);
      write(scope);
    }),
  );
  expect(f.actions.choose("019b085c-0000-7000-8000-000000000005")).toBe(false);
  expect(f.publication).not.toHaveBeenCalled();
  expect(f.refresh).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
});

it("finishes a real allocated operation while propagating a write exception", async () => {
  const f = await fixture(),
    finish = vi.spyOn(f.coordinator, "finish");
  vi.spyOn(f.memory, "detachContext").mockImplementation(() => {
    throw Error("Synthetic C1 write failure");
  });
  expect(() => f.actions.detach()).toThrow("Synthetic C1 write failure");
  expect(f.publication).not.toHaveBeenCalled();
  expect(f.refresh).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
});

for (const [name, invoke] of Object.entries(calls)) {
  for (const clock of ["expiry", "rollback"] as const) {
    it(`refuses temple ${name} through the actual content ${clock} check`, async () => {
      const f = await fixture();
      f.setNow(clock === "expiry" ? f.deadline : 999);
      expect(invoke(f.actions)).toBe(false);
      expect(f.publication).not.toHaveBeenCalled();
      expect(f.refresh).not.toHaveBeenCalled();
      expect(f.memory.templeIntent() !== null).toBe(false);
    });
  }
}

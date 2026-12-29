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
import { createPrivateParticipantActions } from "./ritualParticipantActions";
import { readRitualParticipantBindingSchema } from "./ritualParticipantBindings";
import { RitualParticipantMemory } from "./ritualParticipantMemory";
import { createEnglishParticipantSettings } from "./ritualParticipants";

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
    timer = 0,
    memoryClocks = 0;
  let liveTicket: object | null = null;
  const database = new RitualOfflineDatabase(
    `synthetic-actions-${createUuidV7()}`,
    {
      indexedDB: new IDBFactory(),
      IDBKeyRange,
    },
  );
  const repository = new OfflineRitualRepository(database, () => now);
  const account = await repository.activateAccount(OWNER);
  const delivery = await createSyntheticReaderDelivery(account);
  await installSyntheticReader(repository, account, delivery);
  const parsedSchema = readRitualParticipantBindingSchema(
    delivery.bundle.renderedJson,
  );
  if (!parsedSchema) throw Error("Invalid synthetic action binding");
  const schema = parsedSchema;
  const memory = new RitualParticipantMemory(() => {
    memoryClocks++;
    return now;
  });
  const coordinator = new OfflineLifecycleCoordinator(
    repository,
    {
      document: new EventTarget(),
      window: new EventTarget(),
      visible: () => visible,
      now: () => now,
      setTimer: () => ++timer,
      clearTimer() {},
      createObjectURL: () => "blob:synthetic-action",
      revokeObjectURL() {},
      messages: { post() {}, subscribe: () => () => {} },
    },
    new LockedRecoveryQueue(),
  );
  const view = coordinator.register({
    ritualId: RITUAL,
    capability: "read",
    hide(reason) {
      liveTicket = null;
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
  const pin = {
    ...account,
    ritualId: RITUAL,
    bundleId: delivery.bundle.bundleId,
    manifestSha256: delivery.bundle.manifestSha256,
  };
  function nextActions() {
    const operation = view.begin();
    if (!operation) throw Error("Synthetic protected action load refused");
    let actions: ReturnType<typeof createPrivateParticipantActions> | undefined;
    try {
      if (
        !coordinator.commit(operation, () => {
          memory.adopt(pin, {
            schema,
            contentSha256: delivery.bundle.renderedSha256,
          });
          const ticket = {};
          liveTicket = ticket;
          actions = createPrivateParticipantActions({
            memory,
            view,
            coordinator,
            isCurrent: () => liveTicket === ticket,
            publish: publication,
          });
        })
      )
        throw Error("Synthetic protected action commit refused");
    } finally {
      coordinator.finish(operation);
    }
    if (!actions) throw Error("Missing synthetic action channel");
    return actions;
  }
  const actions = nextActions();
  const authorization = await database.authorizations.get([OWNER, RITUAL]);
  if (!authorization?.grant) throw Error("Missing synthetic content grant");
  return {
    actions,
    memory,
    view,
    coordinator,
    publication,
    nextActions,
    deadline: authorization.grant.expiresAtMs,
    setNow(value: number) {
      now = value;
    },
    hideWithoutEvent() {
      visible = false;
    },
    clocks: () => memoryClocks,
  };
}
const own = createEnglishParticipantSettings({
  title: "Owned title",
  preset: "they",
});
it("runs real content-guarded writes before context publication and clears choices only for all-reset", async () => {
  const f = await fixture(),
    trace: string[] = [];
  const original = f.memory.apply.bind(f.memory);
  vi.spyOn(f.memory, "apply").mockImplementation((...args) => {
    trace.push("apply");
    original(...args);
  });
  const context = f.memory.contextView.bind(f.memory);
  vi.spyOn(f.memory, "contextView").mockImplementation(() => {
    trace.push("context");
    return context();
  });
  expect(Object.isFrozen(f.actions)).toBe(true);
  expect(f.actions.apply("stolistes", own)).toBe(true);
  expect(trace).toEqual(["apply", "context"]);
  expect(f.memory.readApplied()).toEqual({ stolistes: own });
  expect(f.publication).toHaveBeenLastCalledWith(false);
  expect(f.actions.resetRole("stolistes")).toBe(true);
  expect(f.memory.readApplied()).toEqual({});
  expect(f.publication).toHaveBeenLastCalledWith(false);
  const precheck = vi.spyOn(f.memory, "checkContext");
  const reset = vi.spyOn(f.memory, "resetToDocumentDefaults");
  expect(f.actions.resetAll()).toBe(true);
  expect(precheck).toHaveBeenCalledBefore(reset);
  expect(reset).toHaveBeenCalledOnce();
  expect(f.publication).toHaveBeenLastCalledWith(true);
});
it("verifies the actual content capability without a memory clock or publication", async () => {
  const f = await fixture(),
    before = f.clocks(),
    finish = vi.spyOn(f.coordinator, "finish");
  expect(f.actions.verify()).toBe(true);
  expect(f.clocks()).toBe(before);
  expect(f.publication).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
});
for (const method of ["apply", "resetRole", "resetAll", "verify"] as const) {
  it(`refuses ${method} without a hide when the page is not visible`, async () => {
    const f = await fixture();
    f.memory.apply("stolistes", own);
    const apply = vi.spyOn(f.memory, "apply"),
      reset = vi.spyOn(f.memory, "reset"),
      all = vi.spyOn(f.memory, "resetToDocumentDefaults");
    f.hideWithoutEvent();
    const result =
      method === "apply"
        ? f.actions.apply("stolistes", own)
        : method === "resetRole"
          ? f.actions.resetRole("stolistes")
          : f.actions[method]();
    expect(result).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
    expect(all).not.toHaveBeenCalled();
    expect(f.publication).not.toHaveBeenCalled();
    expect(f.memory.readApplied()).toEqual({ stolistes: own });
    expect(f.memory.templeIntent() !== null).toBe(true);
  });
  for (const clock of ["expiry", "rollback"] as const) {
    it(`refuses ${method} at content ${clock} through the real coordinator`, async () => {
      const f = await fixture();
      const apply = vi.spyOn(f.memory, "apply"),
        reset = vi.spyOn(f.memory, "reset"),
        all = vi.spyOn(f.memory, "resetToDocumentDefaults");
      f.setNow(clock === "expiry" ? f.deadline : 999);
      const result =
        method === "apply"
          ? f.actions.apply("stolistes", own)
          : method === "resetRole"
            ? f.actions.resetRole("stolistes")
            : f.actions[method]();
      expect(result).toBe(false);
      expect(apply).not.toHaveBeenCalled();
      expect(reset).not.toHaveBeenCalled();
      expect(all).not.toHaveBeenCalled();
      expect(f.publication).not.toHaveBeenCalled();
      expect(f.memory.templeIntent()).toBeNull();
      expect(f.memory.readApplied()).toEqual({});
      expect(f.memory.contextView().roles).toBeNull();
    });
  }
}
it("refuses an old channel after a protected same-binding load replaces its ticket", async () => {
  const f = await fixture();
  const previous = f.actions,
    replacement = f.nextActions();
  const apply = vi.spyOn(f.memory, "apply"),
    begin = vi.spyOn(f.view, "begin");
  expect(previous.apply("stolistes", own)).toBe(false);
  expect(previous.resetRole("stolistes")).toBe(false);
  expect(previous.resetAll()).toBe(false);
  expect(previous.verify()).toBe(false);
  expect(apply).not.toHaveBeenCalled();
  expect(begin).not.toHaveBeenCalled();
  expect(replacement.apply("stolistes", own)).toBe(true);
  expect(f.memory.readApplied()).toEqual({ stolistes: own });
});
it("does not report success when the display scope changes inside an accepted commit", async () => {
  const f = await fixture(),
    isCurrent = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
  const actions = createPrivateParticipantActions({
    memory: f.memory,
    view: f.view,
    coordinator: f.coordinator,
    isCurrent,
    publish: f.publication,
  });
  const apply = vi.spyOn(f.memory, "apply"),
    finish = vi.spyOn(f.coordinator, "finish");
  expect(actions.apply("stolistes", own)).toBe(false);
  expect(apply).not.toHaveBeenCalled();
  expect(f.publication).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
});
it("finishes an allocated operation and propagates a write exception without publication or fallback", async () => {
  const f = await fixture(),
    finish = vi.spyOn(f.coordinator, "finish");
  vi.spyOn(f.memory, "apply").mockImplementation(() => {
    throw Error("Synthetic owned write failure");
  });
  expect(() => f.actions.apply("stolistes", own)).toThrow(
    "Synthetic owned write failure",
  );
  expect(finish).toHaveBeenCalledOnce();
  expect(f.publication).not.toHaveBeenCalled();
});

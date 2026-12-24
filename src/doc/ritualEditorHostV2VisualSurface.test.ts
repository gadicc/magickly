// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { RitualEditorVisualInputV2 } from "./ritualEditorHostV2Session";
import {
  prepareRitualEditorVisualSurfaceV2,
  type RitualEditorVisualSurfaceOptionsV2,
} from "./ritualEditorHostV2Visual";
import { parseRitualSemanticV2Json } from "./semanticV2";

Object.defineProperty(Range.prototype, "getClientRects", {
  configurable: true,
  value: () => [],
});
Object.defineProperty(Range.prototype, "getBoundingClientRect", {
  configurable: true,
  value: () => new DOMRect(),
});
const dispose: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const close of dispose.splice(0)) close();
  document.body.replaceChildren();
});
function fixture() {
  const documentModel = parseRitualSemanticV2Json(
    JSON.stringify({
      format: "magickli-ritual",
      version: 2,
      nodes: [
        {
          kind: "element",
          tag: "title",
          id: "Head000000000001",
          attrs: { text: "Words" },
          children: [{ kind: "text", text: "Words" }],
        },
      ],
    }),
  )!;
  const element = document.createElement("div");
  document.body.append(element);
  let current = true;
  const capture = vi.fn<
    (input: Omit<RitualEditorVisualInputV2, "title">) => boolean
  >(() => true);
  const options: RitualEditorVisualSurfaceOptionsV2 = {
    element,
    label: "Synthetic Visual",
    current: () => current,
    capture,
  };
  const surface = prepareRitualEditorVisualSurfaceV2(
    { kind: "source", document: documentModel },
    options,
  )!;
  dispose.push(surface.dispose);
  return {
    surface,
    options,
    element,
    capture,
    deactivate() {
      current = false;
    },
  };
}
it("keeps staged PM read-only despite ordinary writable updates and suppresses initial captures", async () => {
  const f = fixture();
  expect(f.surface.inspect()).toMatchObject({
    validation: "valid",
    durability: "ready",
  });
  f.surface.setWritable(true);
  expect(f.surface.target.editor.isEditable).toBe(false);
  expect(f.surface.captureNow()).toBe("inactive");
  expect(f.surface.rememberBeforeDispose()).toBe("inactive");
  expect(await f.surface.checkSave()).toEqual({ kind: "unavailable" });
  expect(f.surface.target.activate()).toBe(true);
  expect(f.surface.target.editor.isEditable).toBe(true);
  expect(f.capture).not.toHaveBeenCalled();
  f.surface.target.editor.commands.insertContent(" continues");
  expect(f.capture).toHaveBeenCalled();
  expect(f.capture.mock.lastCall![0].rawJson).toContain("continues");
});
it("refreshes actual raw/status after the Save check and retires its proof on disposal", async () => {
  const f = fixture();
  expect(f.surface.activate()).toBe(true);
  const proof = await f.surface.checkSave();
  expect(proof.kind).toBe("valid");
  if (proof.kind !== "valid") throw Error("No synthetic proof");
  expect(f.capture.mock.lastCall![0].rawJson).toBe(proof.value.rawJson);
  expect(proof.value.current()).toBe(true);
  f.surface.dispose();
  expect(proof.value.current()).toBe(false);
  expect(f.surface.captureNow()).toBe("inactive");
  expect(await f.surface.checkSave()).toEqual({ kind: "unavailable" });
  expect(f.element.childElementCount).toBe(0);
});
it("captures synchronous blur input before physical disposal while still owned", () => {
  const f = fixture();
  f.surface.activate();
  const dom = f.surface.target.editor.view.dom;
  dom.setAttribute("tabindex", "0");
  dom.addEventListener(
    "blur",
    () => f.surface.target.editor.commands.insertContent(" final blur"),
    { once: true },
  );
  dom.focus();
  expect(document.activeElement).toBe(dom);
  expect(f.surface.rememberBeforeDispose()).toBe("captured");
  expect(f.capture.mock.lastCall![0].rawJson).toContain("final blur");
  f.surface.dispose();
  expect(f.surface.target.editor.isDestroyed).toBe(true);
});
it("restores settled invalid raw exactly without granting semantic Save authority", async () => {
  const f = fixture();
  f.surface.activate();
  f.surface.target.editor.view.dispatch(
    f.surface.target.editor.state.tr.delete(2, 7),
  );
  const invalid = f.surface.inspect();
  expect(invalid).toMatchObject({
    validation: "invalid",
    durability: "ready",
    documentJson: null,
  });
  f.surface.dispose();
  const restored = prepareRitualEditorVisualSurfaceV2(
    { kind: "recovery", recovery: invalid.recovery! },
    f.options,
  )!;
  dispose.push(restored.dispose);
  expect(restored.restoredAs).toBe("invalid");
  expect(restored.documentJson).toBeNull();
  expect(restored.inspect().rawJson).toBe(invalid.rawJson);
  expect(restored.activate()).toBe(true);
  expect(await restored.checkSave()).toEqual({ kind: "invalid" });
  expect(f.capture.mock.lastCall![0].rawJson).toBe(invalid.rawJson);
});
it("allows read-only updates only after activation and never revives stale scopes", () => {
  const f = fixture();
  expect(f.surface.activate()).toBe(true);
  f.surface.setWritable(false);
  expect(f.surface.target.editor.isEditable).toBe(false);
  f.surface.setWritable(true);
  expect(f.surface.target.editor.isEditable).toBe(true);
  f.deactivate();
  const calls = f.capture.mock.calls.length;
  expect(f.surface.captureNow()).toBe("inactive");
  expect(f.surface.rememberBeforeDispose()).toBe("inactive");
  expect(f.capture).toHaveBeenCalledTimes(calls);
});
it("inactive preparation creates no PM child", () => {
  const f = fixture();
  f.surface.dispose();
  f.deactivate();
  const model = parseRitualSemanticV2Json(
    '{"format":"magickli-ritual","version":2,"nodes":[]}',
  )!;
  expect(
    prepareRitualEditorVisualSurfaceV2(
      { kind: "source", document: model },
      f.options,
    ),
  ).toBeNull();
  expect(f.element.childElementCount).toBe(0);
});
it("refreshes translated accessibility text without replacing PM state or capture", () => {
  const f = fixture();
  expect(f.surface.activate()).toBe(true);
  f.surface.target.editor.commands.insertContent(" edited");
  const state = f.surface.target.editor.state;
  const captures = f.capture.mock.calls.length;
  f.surface.setLabel("עריכת טקס");
  expect(f.surface.target.editor.view.dom.getAttribute("aria-label")).toBe(
    "עריכת טקס",
  );
  expect(f.surface.target.editor.state).toBe(state);
  expect(f.capture).toHaveBeenCalledTimes(captures);
  f.surface.target.editor.commands.insertContent(" after label");
  expect(f.surface.target.editor.view.dom.getAttribute("aria-label")).toBe(
    "עריכת טקס",
  );
  expect(f.surface.target.editor.commands.undo()).toBe(true);
  expect(f.surface.inspect().rawJson).not.toContain("edited");
});
it("stale mounted surfaces can always freeze but cannot re-enable", () => {
  const f = fixture();
  f.surface.activate();
  f.deactivate();
  f.surface.setWritable(false);
  expect(f.surface.target.editor.isEditable).toBe(false);
  expect(f.surface.target.editor.view.dom.getAttribute("aria-readonly")).toBe(
    "true",
  );
  f.surface.setWritable(true);
  expect(f.surface.target.editor.isEditable).toBe(false);
});
it("reports refused and throwing captures instead of claiming a valid Save", async () => {
  const f = fixture(),
    issue = vi.fn();
  f.options.onIssue = issue;
  f.surface.activate();
  f.capture.mockReturnValue(false);
  expect(f.surface.captureNow()).toBe("refused");
  expect(await f.surface.checkSave()).toEqual({ kind: "busy" });
  expect(issue).toHaveBeenCalledWith("capture");
  f.capture.mockImplementation(() => {
    throw Error("Synthetic capture failure");
  });
  f.surface.target.editor.commands.insertContent(" pending capture");
  expect(issue).toHaveBeenCalledWith("capture");
  expect(f.surface.rememberBeforeDispose()).toBe("refused");
});
it("refuses changed staged PM and keeps repeated activation from destroying a live view", () => {
  const staged = fixture();
  staged.surface.target.editor.commands.insertContent(
    " unexpected staging edit",
  );
  expect(staged.surface.activate()).toBe(false);
  expect(staged.surface.target.editor.isDestroyed).toBe(true);
  staged.surface.setWritable(true);
  expect(staged.surface.captureNow()).toBe("inactive");
  const live = fixture();
  expect(live.surface.activate()).toBe(true);
  expect(
    live.surface.target.editor.view.dom.getAttribute("aria-readonly"),
  ).toBe("false");
  expect(live.surface.activate()).toBe(false);
  expect(live.surface.target.editor.isDestroyed).toBe(false);
  expect(live.surface.target.editor.isEditable).toBe(true);
});
it("post-detach fallback cannot perform the earlier connected blur", () => {
  const f = fixture();
  f.surface.activate();
  const dom = f.surface.target.editor.view.dom;
  dom.setAttribute("tabindex", "0");
  dom.focus();
  f.element.remove();
  const blur = vi.spyOn(dom, "blur");
  expect(f.surface.rememberBeforeDispose()).toBe("captured");
  expect(blur).not.toHaveBeenCalled();
});

it("prepares independent departure on the same Main and fences without content captures", async () => {
  const f = fixture(),
    signal = new AbortController().signal;
  expect(await f.surface.prepareDeparture(signal)).toBeNull();
  f.surface.activate();
  const snapshot = await f.surface.prepareDeparture(signal);
  expect(snapshot).not.toBeNull();
  expect(snapshot!.state).toBe(f.surface.target.editor.state);
  expect(f.capture.mock.lastCall![0].rawJson).toBe(snapshot!.rawJson);
  const count = f.capture.mock.calls.length;
  const held = f.surface.lockDeparture(snapshot!, () => true);
  expect(held).not.toBeNull();
  expect(f.surface.target.editor.isEditable).toBe(false);
  expect(f.surface.departureCurrent(snapshot!)).toBe(true);
  expect(f.capture.mock.calls.length).toBe(count);
  expect(held!.release()).toBe(true);
  expect(f.surface.target.editor.state).toBe(snapshot!.state);
  expect(f.capture.mock.calls.length).toBe(count);
});
it("keeps Source-transfer fencing separate from independent UI writable guards", async () => {
  const f = fixture();
  f.surface.activate();
  const snapshot = await f.surface.prepareDeparture(
    new AbortController().signal,
  );
  const held = f.surface.lockDeparture(snapshot!, () => true)!;
  f.surface.setWritable(true);
  expect(f.surface.target.editor.isEditable).toBe(false);
  f.surface.setWritable(false);
  expect(held.release()).toBe(true);
  expect(f.surface.target.editor.isEditable).toBe(false);
});
it("refuses delivered departure data after a late programmatic Main change and captures it", async () => {
  const f = fixture();
  f.surface.activate();
  const pending = f.surface.prepareDeparture(new AbortController().signal);
  pending.then(() =>
    f.surface.target.editor.commands.insertContent(" late actual"),
  );
  const snapshot = await pending;
  expect(snapshot).not.toBeNull();
  expect(f.surface.departureCurrent(snapshot!)).toBe(false);
  expect(f.surface.lockDeparture(snapshot!, () => true)).toBeNull();
  expect(f.capture.mock.lastCall![0].rawJson).toContain("late actual");
  expect(f.surface.target.editor.isEditable).toBe(true);
});
it("retains an active Main after a repeated activation refusal", () => {
  const f = fixture();
  expect(f.surface.activate()).toBe(true);
  expect(f.surface.activate()).toBe(false);
  expect(f.surface.current()).toBe(true);
  expect(f.surface.target.editor.isDestroyed).toBe(false);
});
it("terminates a failed first activation and leaves no departure authority", async () => {
  const f = fixture(),
    setEditable = f.surface.target.editor.setEditable.bind(
      f.surface.target.editor,
    );
  vi.spyOn(f.surface.target.editor, "setEditable").mockImplementation(
    (value, emit) => {
      setEditable(value, emit);
      if (value)
        f.surface.target.editor.commands.insertContent(
          " changed during enable",
        );
    },
  );
  expect(f.surface.activate()).toBe(false);
  expect(f.surface.current()).toBe(false);
  expect(f.surface.target.editor.isDestroyed).toBe(true);
  expect(
    await f.surface.prepareDeparture(new AbortController().signal),
  ).toBeNull();
  expect(f.element.childElementCount).toBe(0);
});

it("settles concurrent Save validation and departure without stale acceptance or a hang", async () => {
  const f = fixture();
  f.surface.activate();
  const [save, departure] = await Promise.all([
    f.surface.checkSave(),
    f.surface.prepareDeparture(new AbortController().signal),
  ]);
  expect(save.kind).toBe("valid");
  expect(departure).not.toBeNull();
  expect(f.surface.departureCurrent(departure!)).toBe(true);
  f.surface.dispose();
  expect(f.surface.departureCurrent(departure!)).toBe(false);
});

it("announces the actual fence through aria-readonly and tabindex without changing state", async () => {
  const f = fixture();
  f.surface.activate();
  const dom = f.surface.target.editor.view.dom;
  expect(dom.getAttribute("aria-label")).toBe("Synthetic Visual");
  expect(dom.getAttribute("aria-readonly")).toBe("false");
  expect(dom.getAttribute("tabindex")).toBe("0");
  const snapshot = await f.surface.prepareDeparture(
    new AbortController().signal,
  );
  const held = f.surface.lockDeparture(snapshot!, () => true)!;
  expect(dom.getAttribute("aria-readonly")).toBe("true");
  expect(dom.getAttribute("tabindex")).toBeNull();
  expect(held.release()).toBe(true);
  expect(dom.getAttribute("aria-readonly")).toBe("false");
  expect(dom.getAttribute("tabindex")).toBe("0");
  expect(f.surface.target.editor.state).toBe(snapshot!.state);
});
it("external Editor destruction detaches its public observer without recursively closing Main", () => {
  const observes = vi.spyOn(MutationObserver.prototype, "observe");
  const f = fixture();
  f.surface.activate();
  const index = observes.mock.calls.findIndex(
    ([, options]) =>
      options?.characterData &&
      options?.childList &&
      options?.subtree &&
      options.attributes === undefined,
  );
  expect(index).toBeGreaterThanOrEqual(0);
  const observer = observes.mock.contexts[index] as MutationObserver;
  const disconnect = vi.spyOn(observer, "disconnect");
  const dom = f.surface.target.editor.view.dom,
    remove = vi.spyOn(dom, "removeEventListener");
  f.surface.target.editor.destroy();
  expect(disconnect).toHaveBeenCalledTimes(1);
  const removed = remove.mock.calls
    .filter(([, , capture]) => capture === true)
    .map(([name]) => name);
  expect(removed).toEqual(
    expect.arrayContaining([
      "beforeinput",
      "input",
      "compositionstart",
      "compositionend",
      "dragstart",
      "dragend",
      "blur",
    ]),
  );
  expect(f.surface.current()).toBe(false);
  expect(f.surface.captureNow()).toBe("inactive");
  f.surface.dispose();
  expect(disconnect).toHaveBeenCalledTimes(1);
  observes.mockRestore();
});

it("retains final PM JSON when semantic capture refuses the teardown frame", () => {
  const f = fixture(),
    physical = vi.fn();
  f.options.onPhysical = physical;
  f.surface.activate();
  f.capture.mockImplementation(() => false);
  const dom = f.surface.target.editor.view.dom;
  dom.setAttribute("tabindex", "0");
  dom.addEventListener(
    "blur",
    () => f.surface.target.editor.commands.insertContent(" retained final"),
    { once: true },
  );
  dom.focus();
  expect(f.surface.rememberBeforeDispose()).toBe("refused");
  f.surface.dispose();
  expect(physical.mock.lastCall![0]).toMatchObject({
    encoding: "pm-json",
    unsettled: null,
  });
  expect(physical.mock.lastCall![0].text).toContain("retained final");
  expect(f.surface.target.editor.isDestroyed).toBe(true);
});
it("keeps the pre-blur composition fragment across duplicate teardown captures", () => {
  const f = fixture(),
    physical = vi.fn();
  f.options.onPhysical = physical;
  f.surface.activate();
  const dom = f.surface.target.editor.view.dom;
  dom.dispatchEvent(
    new CompositionEvent("compositionstart", { bubbles: true, data: "שלום" }),
  );
  dom.append(document.createTextNode("pending composition שלום"));
  f.surface.rememberBeforeDispose();
  f.surface.capturePhysical!();
  f.surface.dispose();
  expect(physical.mock.lastCall![0].unsettled).toMatchObject({
    reason: "composition",
    partial: false,
  });
  expect(physical.mock.lastCall![0].unsettled.domText).toContain(
    "pending composition שלום",
  );
});

it("retains a composition fragment even after semantic owner authority closes", () => {
  const f = fixture(),
    physical = vi.fn();
  f.options.onPhysical = physical;
  f.surface.activate();
  const dom = f.surface.target.editor.view.dom;
  dom.dispatchEvent(
    new CompositionEvent("compositionstart", { bubbles: true }),
  );
  dom.append(document.createTextNode("late composition שלום"));
  f.deactivate();
  expect(f.surface.rememberBeforeDispose()).toBe("inactive");
  f.surface.dispose();
  expect(physical.mock.lastCall![0].unsettled).toMatchObject({
    reason: "composition",
    domText: expect.stringContaining("late composition שלום"),
  });
});

// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { RitualEditorVisualSlotV2 } from "./RitualEditorVisualSlotV2";
import {
  prepareRitualEditorVisualSurfaceV2,
  type RitualEditorVisualSurfaceOptionsV2,
  type RitualEditorVisualSurfaceV2,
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
const close: (() => void)[] = [];
afterEach(() => {
  cleanup();
  for (const dispose of close.splice(0)) dispose();
});
function fixture() {
  const elementRef = React.createRef<HTMLDivElement>();
  let surface: RitualEditorVisualSurfaceV2 | null = null;
  const capture = vi.fn<RitualEditorVisualSurfaceOptionsV2["capture"]>(
      () => true,
    ),
    issue = vi.fn();
  const mount = (hidden = false) => (
    <React.Activity mode={hidden ? "hidden" : "visible"}>
      <RitualEditorVisualSlotV2
        elementRef={elementRef}
        getSurface={() => surface}
        onCaptureIssue={() => issue()}
      />
    </React.Activity>
  );
  const rendered = render(mount());
  const model = parseRitualSemanticV2Json(
    '{"format":"magickli-ritual","version":2,"nodes":[]}',
  )!;
  surface = prepareRitualEditorVisualSurfaceV2(
    { kind: "source", document: model },
    {
      element: elementRef.current!,
      label: "Synthetic Visual",
      current: () => true,
      capture,
    },
  )!;
  close.push(surface.dispose);
  expect(surface.activate()).toBe(true);
  const dom = surface.target.editor.view.dom;
  dom.tabIndex = 0;
  const blur = vi.fn(() => {
    expect(dom.isConnected).toBe(true);
    surface!.target.editor.commands.insertContent("Final connected blur");
  });
  dom.addEventListener("blur", blur);
  dom.focus();
  expect(document.activeElement).toBe(dom);
  return { rendered, mount, surface, capture, issue, blur, dom };
}
it("captures connected Visual blur before visible React deletion", () => {
  const f = fixture();
  f.rendered.unmount();
  expect(f.blur).toHaveBeenCalledTimes(1);
  expect(f.capture.mock.lastCall![0].rawJson).toContain("Final connected blur");
  expect(f.dom.isConnected).toBe(false);
  expect(f.issue).not.toHaveBeenCalled();
});
it("captures on Activity hide, preserves PM history on reveal, then deletes hidden DOM", () => {
  const f = fixture(),
    editor = f.surface.target.editor;
  f.rendered.rerender(f.mount(true));
  expect(f.blur).toHaveBeenCalledTimes(1);
  expect(f.capture.mock.lastCall![0].rawJson).toContain("Final connected blur");
  expect(editor.isDestroyed).toBe(false);
  f.rendered.rerender(f.mount());
  act(() => {
    expect(editor.commands.undo()).toBe(true);
  });
  expect(f.surface.inspect().rawJson).not.toContain("Final connected blur");
  f.rendered.rerender(f.mount(true));
  const calls = f.capture.mock.calls.length;
  f.rendered.unmount();
  expect(f.capture).toHaveBeenCalledTimes(calls);
  expect(f.dom.isConnected).toBe(false);
});
it("reports a refused connected cleanup capture", () => {
  const f = fixture();
  f.capture.mockReturnValue(false);
  f.rendered.unmount();
  expect(f.issue).toHaveBeenCalledTimes(1);
});

it("keeps focus when ordinary renders replace callbacks and contains cleanup diagnostics", () => {
  const f = fixture();
  f.rendered.rerender(f.mount());
  expect(f.blur).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(f.dom);
  f.capture.mockReturnValue(false);
  f.issue.mockImplementation(() => {
    throw Error("Synthetic UI diagnostic failure");
  });
  expect(() => f.rendered.unmount()).not.toThrow();
  expect(f.blur).toHaveBeenCalledTimes(1);
});

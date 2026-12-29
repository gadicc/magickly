// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { HallSheet, HallViewer } from "@/app/doc/[_id]/HallViewer";
import { PrivateDisplayProvider, usePrivateDisplay } from "./privateDisplay";
import GdHallDrawing from "./ritualBlocks/GdHallDrawing";
import { ritualHalls } from "./ritualHalls";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const caption = "Synthetic newly resolved private hall";
const hall = {
  type: "gdHall" as const,
  children: [{ type: "caption" as const, text: caption }],
};
const halls = ritualHalls({ children: [hall] });
const noop = () => {};
const surfaces = {
  HallSheet: () => (
    <HallSheet open halls={halls} onClose={noop} onPick={noop} />
  ),
  HallViewer: () => (
    <HallViewer
      halls={halls}
      index={0}
      onIndexChange={noop}
      onClose={noop}
      onGoTo={noop}
    />
  ),
  GdHallDrawing: () => <GdHallDrawing hall={hall} />,
};
for (const kind of Object.keys(surfaces) as (keyof typeof surfaces)[]) {
  for (const expired of [false, true]) {
    it(`${kind} checks its own deferred resolution (${expired ? "denied" : "positive"})`, async () => {
      let allowed = true,
        resolve!: (module: { default: React.ComponentType }) => void;
      const pending = new Promise<{ default: React.ComponentType }>((yes) => {
        resolve = yes;
      });
      const Lazy = React.lazy(() => pending);
      const gate = { allowed: vi.fn(() => allowed), close: vi.fn() };
      const parent = vi.fn();
      function Held() {
        parent();
        return (
          <React.Suspense fallback={<p>Waiting for synthetic chunk</p>}>
            <Lazy />
          </React.Suspense>
        );
      }
      render(
        <PrivateDisplayProvider value={gate}>
          <Held />
        </PrivateDisplayProvider>,
      );
      expect(screen.getByText("Waiting for synthetic chunk")).toBeTruthy();
      expect(document.body.textContent).not.toContain(caption);
      const added: string[] = [];
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes)
            added.push(node.textContent ?? "");
          if (record.type === "characterData")
            added.push(record.target.textContent ?? "");
        }
      });
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      try {
        allowed = !expired;
        await act(async () => {
          resolve({ default: surfaces[kind] });
          await pending;
        });
        expect(parent).toHaveBeenCalledOnce(); // Resolution skipped the outer render.
        expect(gate.allowed).toHaveBeenCalled();
        if (expired) {
          expect(gate.close).toHaveBeenCalled();
          expect(document.body.textContent).not.toContain(caption);
          expect(added.join(" ")).not.toContain(caption);
        } else {
          expect(document.body.textContent).toContain(caption);
          expect(added.join(" ")).toContain(caption);
          expect(gate.close).not.toHaveBeenCalled();
        }
      } finally {
        observer.disconnect();
      }
    });
  }
}
it("rechecks after a child layout effect crosses the deadline and closes before a frame", () => {
  let allowed = true;
  const close = vi.fn();
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  function CrossingChild() {
    React.useLayoutEffect(() => {
      allowed = false;
    }, []);
    return <p>Synthetic crossing body</p>;
  }
  function Boundary() {
    const { denied } = usePrivateDisplay();
    return denied ? null : <CrossingChild />;
  }
  function Owner() {
    const [shown, setShown] = React.useState(true);
    const gate = React.useMemo(
      () => ({
        allowed: () => allowed,
        close() {
          close();
          setShown(false);
        },
      }),
      [],
    );
    return (
      <PrivateDisplayProvider value={gate}>
        {shown ? <Boundary /> : <p>Closed before frame</p>}
      </PrivateDisplayProvider>
    );
  }
  render(<Owner />);
  expect(close).toHaveBeenCalledOnce();
  expect(screen.queryByText("Synthetic crossing body")).toBeNull();
  expect(screen.getByText("Closed before frame")).toBeTruthy();
  expect(errors.mock.calls.flat().join(" ")).not.toMatch(
    /while rendering a different component|update.*during.*render/i,
  );
});
it("leaves an ungated public/editor descendant available", () => {
  function Public() {
    const { gate, denied } = usePrivateDisplay();
    return (
      <p>
        {gate === null && !denied
          ? "Public reader available"
          : "Unexpected restriction"}
      </p>
    );
  }
  render(<Public />);
  expect(screen.getByText("Public reader available")).toBeTruthy();
});

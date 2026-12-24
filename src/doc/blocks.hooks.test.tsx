// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { type ReactElement, StrictMode } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Render } from "./blocks";
import DocContext from "./context";
import { projectPublicRitualV2 } from "./publicRitualV2Projection";
import { roles } from "./ritualBlocks/roles";
import {
  materializeRitualReaderV2,
  readRitualReaderV2,
} from "./ritualReaderV2";

vi.mock("server-only", () => ({}));

type Row = {
  type: string;
  children?: Row[];
  [name: string]: unknown;
};
const text = (value: string): Row => ({ type: "text", value });
const task = (value: string, children = [text(value)]): Row => ({
  type: "task",
  role: "hierophant",
  say: true,
  children,
});
const variable = (): Row => ({ type: "var", name: "motto" });
const link = (): Row => ({
  type: "a",
  href: "/doc/synthetic-hook-reading",
  children: [text("Synthetic link")],
});
const context = (
  selected = "hierophant",
  linksInNewTab = false,
  motto = "Synthetic motto",
) => ({
  vars: { myRole: { value: selected }, motto: { value: motto } },
  roles,
  linksInNewTab,
});
function liveTask(value: string, container: ParentNode = document) {
  const node = [
    ...container.querySelectorAll('[data-ritual-frame="task"]'),
  ].find((node) => node.textContent?.includes(value));
  if (!node) throw new Error(`Missing live task: ${value}`);
  return node;
}
function view(children: Row[], value = context()) {
  return (
    <DocContext.Provider value={value}>
      <Render doc={{ children }} onChange={undefined} />
    </DocContext.Provider>
  );
}
let errors: ReturnType<typeof vi.spyOn>;
const rootErrors = {
  onCaughtError: vi.fn(),
  onUncaughtError: vi.fn(),
  onRecoverableError: vi.fn(),
};
const windowError = vi.fn();
function mount(element: ReactElement) {
  return render(element, {
    onCaughtError: rootErrors.onCaughtError,
    onRecoverableError: rootErrors.onRecoverableError,
  });
}
beforeEach(() => {
  errors = vi.spyOn(console, "error");
  for (const callback of Object.values(rootErrors)) callback.mockClear();
  windowError.mockClear();
  window.addEventListener("error", windowError);
});
afterEach(() => {
  cleanup();
  window.removeEventListener("error", windowError);
  try {
    expect(errors).not.toHaveBeenCalled();
    expect(windowError).not.toHaveBeenCalled();
    for (const callback of Object.values(rootErrors))
      expect(callback).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
});

it("keeps hydrated task and todo DOM and context updates when public metadata is removed", async () => {
  const original = task("Metadata task", [
    variable(),
    link(),
    {
      type: "todo",
      id: "IgnoredTodo00001",
      _id: "IgnoredTodo00002",
      children: [text("Synthetic todo")],
    },
  ]);
  original.id = "IgnoredTask00001";
  original._id = "IgnoredTask00002";
  const source = JSON.stringify({
    version: 2,
    locale: "en",
    participantFallbacks: {},
    children: [original],
  });
  const projected = materializeRitualReaderV2(
    readRitualReaderV2(projectPublicRitualV2(source)!)!,
  ).document.children[0] as Row;
  expect(projected).not.toHaveProperty("id");
  expect(projected).not.toHaveProperty("_id");
  const content = (
    row: Row,
    selected = "hierophant",
    links = false,
    motto = "Synthetic motto",
  ) => <StrictMode>{view([row], context(selected, links, motto))}</StrictMode>;
  const container = document.createElement("div");
  container.innerHTML = renderToString(content(original));
  document.body.append(container);
  let root: Root | undefined;
  try {
    await act(async () => {
      root = hydrateRoot(container, content(original), rootErrors);
    });
    const div = liveTask("Synthetic motto", container);
    const todo = container.querySelector('[data-ritual-frame="todo"]');
    expect(div.isConnected).toBe(true);
    expect(todo?.textContent).toContain("Synthetic todo");
    expect(div.getAttribute("data-audience")).toBe("self");
    await act(async () => {
      root!.render(content(projected));
    });
    expect(liveTask("Synthetic motto", container)).toBe(div);
    expect(div.getAttribute("data-audience")).toBe("self");
    expect(container.querySelector('[data-ritual-frame="todo"]')).toBe(todo);
    expect(original).not.toHaveProperty("ref");
    await act(async () => {
      root!.render(content(projected, "keryx", true, "Updated metadata motto"));
    });
    expect(liveTask("Updated metadata motto", container)).toBe(div);
    expect(div.getAttribute("data-audience")).toBe("other");
    expect(container.querySelector('[data-audience="other"]')).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("target")).toBe("_blank");
    expect(screen.getByText("Updated metadata motto")).toBeTruthy();
  } finally {
    if (root) await act(async () => root!.unmount());
    container.remove();
  }
  expect(projected).not.toHaveProperty("ref");
});

it("inserts and removes task hooks without remounting the reader", () => {
  const mounted = mount(view([]));
  const first = task("First instruction"),
    second = task("Second instruction");
  mounted.rerender(view([first]));
  expect(screen.getByText("First instruction")).toBeTruthy();
  expect(liveTask("First instruction").isConnected).toBe(true);
  expect(liveTask("First instruction").getAttribute("data-audience")).toBe(
    "self",
  );
  mounted.rerender(view([first, second]));
  expect(screen.getByText("Second instruction")).toBeTruthy();
  expect(liveTask("Second instruction").isConnected).toBe(true);
  mounted.rerender(view([]));
  expect(screen.queryByText("First instruction")).toBeNull();
  for (const row of [first, second]) {
    expect(row).not.toHaveProperty("ref");
    expect(row).not.toHaveProperty("forMe");
  }
});

it.each(["root", "task", "list"] as const)(
  "changes task, variable and link kinds at the same %s position",
  (parent) => {
    const wrap = (child: Row): Row[] =>
      parent === "root"
        ? [child]
        : parent === "task"
          ? [task("Outer", [child])]
          : [{ type: "ul", children: [{ type: "li", children: [child] }] }];
    const oldTask = task("Replaceable instruction"),
      mounted = mount(view(wrap(oldTask)));
    expect(liveTask("Replaceable instruction").isConnected).toBe(true);
    expect(
      liveTask("Replaceable instruction").getAttribute("data-audience"),
    ).toBe("self");
    mounted.rerender(view(wrap(variable())));
    expect(screen.getByText("Synthetic motto")).toBeTruthy();
    expect(oldTask).not.toHaveProperty("ref");
    expect(oldTask).not.toHaveProperty("forMe");
    mounted.rerender(view(wrap(link())));
    expect(screen.getByRole("link", { name: "Synthetic link" })).toBeTruthy();
    mounted.rerender(view(wrap(task("Replacement task"))));
    expect(screen.getByText("Replacement task")).toBeTruthy();
  },
);

it("adds and removes context-only nodes with no development hook warnings", () => {
  const mounted = mount(view([variable(), text("Stable prose")]));
  mounted.rerender(view([variable(), text("Stable prose"), link()]));
  expect(screen.getByText("Synthetic motto")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Synthetic link" })).toBeTruthy();
  mounted.rerender(view([text("Stable prose")]));
  expect(screen.queryByText("Synthetic motto")).toBeNull();
});

it("updates task audience, variable and link context on a stable Render element", () => {
  const row = task("Context instruction", [variable(), link()]);
  const element = <Render doc={{ children: [row] }} onChange={undefined} />;
  const wrap = (selected: string, linksInNewTab: boolean, motto?: string) => (
    <DocContext.Provider value={context(selected, linksInNewTab, motto)}>
      {element}
    </DocContext.Provider>
  );
  const mounted = mount(wrap("hierophant", false));
  const div = liveTask("Synthetic motto");
  expect(div.isConnected).toBe(true);
  expect(div.getAttribute("data-audience")).toBe("self");
  expect(screen.getByRole("link").getAttribute("target")).toBeNull();
  mounted.rerender(wrap("keryx", true, "Updated motto"));
  expect(liveTask("Updated motto")).toBe(div);
  expect(div.getAttribute("data-audience")).toBe("other");
  expect(
    mounted.container.querySelector('[data-audience="other"]'),
  ).toBeTruthy();
  expect(screen.getByRole("link").getAttribute("target")).toBe("_blank");
  expect(screen.getByText("Updated motto")).toBeTruthy();
});

it("keeps this renderer's footnote plan across a shared-node context rerender", () => {
  const note = (value: string): Row => ({
    type: "footnote",
    children: [text(value)],
  });
  const shared = task("Shared task", [
    text("Shared body"),
    note("First shared note"),
    note("Second shared note"),
  ]);
  const first = <Render doc={{ children: [shared] }} onChange={undefined} />;
  // An editor's subtree preview has no task host. Its plan must not replace
  // the main reading's captured references when context alone updates.
  const second = (
    <Render doc={{ children: shared.children }} onChange={undefined} />
  );
  const wrap = (selected: string) => (
    <DocContext.Provider value={context(selected)}>
      <div data-testid="first-reading">{first}</div>
      <div data-testid="second-reading">{second}</div>
    </DocContext.Provider>
  );
  const mounted = mount(wrap("hierophant"));
  const numbers = () =>
    [...screen.getByTestId("first-reading").querySelectorAll("sup")].map(
      (node) => node.textContent,
    );
  expect(numbers()).toEqual(["1", "2"]);
  mounted.rerender(wrap("keryx"));
  expect(numbers()).toEqual(["1", "2"]);
  expect(screen.getByTestId("first-reading").textContent).toContain(
    "Second shared note",
  );
});

it("hydrates strictly through task insertion and replacement", async () => {
  const first = task("Hydrated first"),
    inserted = task("Inserted before"),
    replacement = task("Replaced at same key");
  const content = (rows: Row[]) => <StrictMode>{view(rows)}</StrictMode>;
  const container = document.createElement("div");
  container.innerHTML = renderToString(content([first]));
  document.body.append(container);
  let root: Root | undefined;
  try {
    await act(async () => {
      root = hydrateRoot(container, content([first]), rootErrors);
    });
    expect(liveTask("Hydrated first").isConnected).toBe(true);
    await act(async () => root!.render(content([inserted, first])));
    const firstAfterInsertion = liveTask("Hydrated first");
    expect(firstAfterInsertion.isConnected).toBe(true);
    const insertedDom = liveTask("Inserted before");
    expect(insertedDom.isConnected).toBe(true);
    await act(async () => root!.render(content([replacement, first])));
    expect(inserted).not.toHaveProperty("ref");
    expect(inserted).not.toHaveProperty("forMe");
    expect(liveTask("Replaced at same key")).toBe(insertedDom);
    expect(liveTask("Hydrated first")).toBe(firstAfterInsertion);
  } finally {
    if (root) await act(async () => root!.unmount());
    container.remove();
  }
  for (const row of [first, inserted, replacement]) {
    expect(row).not.toHaveProperty("ref");
    expect(row).not.toHaveProperty("forMe");
  }
});

it("leaves a rendered v1 document serializable and unchanged", () => {
  const rows = [task("Immutable instruction", [variable(), link()])];
  const before = JSON.stringify(rows);
  const mounted = mount(view(rows));
  expect(liveTask("Synthetic motto").getAttribute("data-audience")).toBe(
    "self",
  );
  expect(JSON.stringify(rows)).toBe(before);
  mounted.rerender(view(rows, context("keryx", true, "Updated motto")));
  expect(liveTask("Updated motto").getAttribute("data-audience")).toBe("other");
  expect(JSON.stringify(rows)).toBe(before);
});

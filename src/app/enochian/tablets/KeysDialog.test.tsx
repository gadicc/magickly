// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LocaleProvider from "@/i18n/LocaleProvider";
import { messages as hebrew } from "@/locales/he/messages.js";
import type { HeldMotion } from "@/three/glide";
import { PLACES, ZOOMS } from "@/three/orbit";
import KeysDialog from "./KeysDialog";
import { isKeysKey } from "./View3DControls";

// The locale provider refreshes the router; no app router is mounted here.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
}));

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
});

const opened = (ui = <KeysDialog open onClose={() => {}} />) => {
  render(ui);
  return screen.getByRole("dialog");
};

/** Each motion's group on the drawing, and the word in its cap. */
const DRAWN: Record<HeldMotion, { group: string; word?: string }> = {
  forward: { group: "move" },
  back: { group: "move" },
  leftward: { group: "move" },
  rightward: { group: "move" },
  // Q: the "left" step turns the viewer left.
  left: { group: "turn", word: "left" },
  right: { group: "turn", word: "right" },
  // R and Page Up: the "down" step raises the view, so "up".
  down: { group: "tilt", word: "up" },
  up: { group: "tilt", word: "down" },
  in: { group: "zoom", word: "in" },
  out: { group: "zoom", word: "out" },
};

/** The table's caps, by the key each names. */
const CAPS: Record<string, string> = {
  W: "KeyW",
  A: "KeyA",
  S: "KeyS",
  D: "KeyD",
  "↑": "ArrowUp",
  "←": "ArrowLeft",
  "↓": "ArrowDown",
  "→": "ArrowRight",
  Q: "KeyQ",
  E: "KeyE",
  R: "KeyR",
  F: "KeyF",
  PgUp: "PageUp",
  PgDn: "PageDown",
};
/** A cap's meaning: a place's motion, a zoom's, or 0's and Esc's. */
const meaning = (cap: string) =>
  CAPS[cap] ? PLACES[CAPS[cap]] : (ZOOMS[cap] ?? cap);

describe("the keys' dialog (plan 110)", () => {
  it("is titled Keys, with a row of caps and words for each group of keys", () => {
    const dialog = opened();
    expect(screen.getByRole("dialog", { name: "Keys" })).toBe(dialog);
    const rows = within(dialog)
      .getAllByRole("row")
      .map((row) =>
        [...row.querySelectorAll("td")].map((cell) => cell.textContent),
      );
    expect(rows).toEqual([
      ["WASD or ↑←↓→", "move across the tablet"],
      ["QE", "turn the view left, right"],
      ["RF or PgUpPgDn", "tilt the view up, down"],
      ["+−", "zoom in, out"],
      ["0", "back to the start"],
      ["Esc", "leave full screen"],
    ]);
    // Each key its own cap.
    expect(
      [...dialog.querySelectorAll("tr:first-child kbd")].map(
        (kbd) => kbd.textContent,
      ),
    ).toEqual(["W", "A", "S", "D", "↑", "←", "↓", "→"]);
    expect(
      within(dialog).getByText(
        "Press a key for one step, or hold it to keep going. The letters are where they sit on an English keyboard.",
      ),
    ).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy();
  });

  it("lists every key of plan 109 in its row, in the order its words give", () => {
    const dialog = opened();
    const rows = within(dialog)
      .getAllByRole("row")
      .map((row) =>
        [...row.querySelectorAll("td:first-child [class*=caps]")].map((group) =>
          [...group.querySelectorAll("kbd")].map((kbd) =>
            meaning(kbd.textContent as string),
          ),
        ),
      );
    const move = ["forward", "leftward", "back", "rightward"];
    expect(rows).toEqual([
      // W A S D, then ↑ ← ↓ →: ahead, left, back, right.
      [["forward", "leftward", "back", "rightward"], move],
      // "left, right": Q the "left" step, E the "right".
      [["left", "right"]],
      // "up, down": R and Page Up the "down" step, which raises the view.
      [
        ["down", "up"],
        ["down", "up"],
      ],
      // "in, out".
      [["in", "out"]],
      [["0"]],
      [["Esc"]],
    ]);
    // Every key the view reads by place is in the table.
    const listed = [...dialog.querySelectorAll("kbd")].map(
      (kbd) => CAPS[kbd.textContent as string],
    );
    for (const code of Object.keys(PLACES))
      expect(listed, code).toContain(code);
  });

  it("takes ? by the character, with AltGr, but not with Ctrl or ⌘, nor while composing", () => {
    const event = (init: {
      key?: string;
      ctrlKey?: boolean;
      altKey?: boolean;
      metaKey?: boolean;
      altGraph?: boolean;
      isComposing?: boolean;
    }) =>
      ({
        key: init.key ?? "?",
        ctrlKey: Boolean(init.ctrlKey),
        altKey: Boolean(init.altKey),
        metaKey: Boolean(init.metaKey),
        getModifierState: (name: string) =>
          name === "AltGraph" && Boolean(init.altGraph),
        nativeEvent: { isComposing: Boolean(init.isComposing) },
      }) as unknown as Parameters<typeof isKeysKey>[0];
    expect(isKeysKey(event({}))).toBe(true);
    expect(isKeysKey(event({ key: "/" }))).toBe(false);
    // AltGr: Ctrl and Alt on Windows, with AltGraph's state.
    expect(
      isKeysKey(event({ ctrlKey: true, altKey: true, altGraph: true })),
    ).toBe(true);
    expect(isKeysKey(event({ ctrlKey: true }))).toBe(false);
    expect(isKeysKey(event({ ctrlKey: true, altKey: true }))).toBe(false);
    expect(isKeysKey(event({ metaKey: true }))).toBe(false);
    expect(isKeysKey(event({ isComposing: true }))).toBe(false);
  });

  it("draws every key of plan 109 in its group's colour, with its word, hidden from screen readers", () => {
    const dialog = opened();
    const svg = dialog.querySelector("svg") as SVGSVGElement;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("direction")).toBe("ltr");
    const used = [...svg.querySelectorAll("[data-key]")];
    const expected: [string, { group: string; word?: string }][] = [
      ...Object.entries(PLACES).map(
        ([code, motion]) => [code, DRAWN[motion]] as [string, typeof DRAWN.in],
      ),
      // The zoom keys by the character drawn on them, + and −.
      ...(["+", "−"] as const).map(
        (key) => [key, DRAWN[ZOOMS[key]]] as [string, typeof DRAWN.in],
      ),
      ["0", { group: "misc" }],
      ["Escape", { group: "misc" }],
    ];
    expect(used.map((cap) => cap.getAttribute("data-key")).sort()).toEqual(
      expected.map(([key]) => key).sort(),
    );
    for (const [key, { group, word }] of expected) {
      const cap = svg.querySelector(`[data-key="${key}"]`) as SVGGElement;
      expect(cap.getAttribute("data-group"), key).toBe(group);
      const [outline, tint] = cap.querySelectorAll("rect");
      expect(outline.getAttribute("stroke"), key).toBe(`var(--keys-${group})`);
      expect(tint.style.fill, key).toBe(`var(--keys-${group})`);
      const texts = [...cap.querySelectorAll("text")].map(
        (text) => text.textContent,
      );
      expect(texts.slice(1), key).toEqual(word ? [word] : []);
    }
    // Each group named in its colour: two for moving and tilting.
    expect(
      [...svg.querySelectorAll("[data-label]")].map((label) => [
        label.getAttribute("data-label"),
        label.textContent,
        label.getAttribute("fill"),
      ]),
    ).toEqual(
      [
        ["misc", "Leave full screen"],
        ["zoom", "Zoom"],
        ["misc", "Start"],
        ["turn", "Turn"],
        ["tilt", "Tilt"],
        ["move", "Move"],
        ["tilt", "Tilt"],
        ["move", "Move"],
      ].map(([group, text]) => [group, text, `var(--keys-${group})`]),
    );
  });

  it("takes each group's colour from the theme, in light and dark", () => {
    const css = readFileSync(
      path.join(import.meta.dirname, "keysDialog.module.css"),
      "utf8",
    );
    const block = (selector: string) =>
      Object.fromEntries(
        [
          ...(
            new RegExp(`(?:^|\\n)${selector} \\{([^}]*)\\}`).exec(css)?.[1] ??
            ""
          ).matchAll(/--keys-(\w+): ([^;]+);/g),
        ].map(([, name, value]) => [name, value]),
      );
    expect(block("\\.keyboard")).toMatchObject({
      move: "var(--mui-palette-primary-dark)",
      turn: "var(--mui-palette-secondary-dark)",
      tilt: "var(--mui-palette-warning-dark)",
      zoom: "var(--mui-palette-success-main)",
      misc: "var(--mui-palette-text-secondary)",
      halo: "var(--mui-palette-background-paper)",
    });
    // Close is 44px tall on a touch screen; the keys' column wraps
    // between groups, each group on one line.
    expect(css).toMatch(
      /@media \(pointer: coarse\) \{\s*\.close \{\s*min-height: 44px;/,
    );
    expect(css).toMatch(/\.table td:first-child \{\s*width: 1%;\s*\}/);
    expect(css).toMatch(
      /@media \(min-width: 600px\) \{\s*\.table td:first-child \{\s*white-space: nowrap;/,
    );
    expect(css).toMatch(/\.caps \{[^}]*white-space: nowrap;/);
    expect(block(":global\\(\\.dark\\) \\.keyboard")).toMatchObject({
      move: "var(--mui-palette-primary-main)",
      turn: "var(--mui-palette-secondary-main)",
      tilt: "var(--mui-palette-warning-light)",
      zoom: "var(--mui-palette-success-light)",
    });
  });

  it("is in Hebrew, the keyboard and the caps still left to right", () => {
    const dialog = opened(
      <LocaleProvider locale="he" messages={hebrew}>
        <KeysDialog open onClose={() => {}} />
      </LocaleProvider>,
    );
    expect(screen.getByRole("dialog", { name: "מקשים" })).toBe(dialog);
    const svg = dialog.querySelector("svg") as SVGSVGElement;
    expect(svg.getAttribute("direction")).toBe("ltr");
    const labels = [...svg.querySelectorAll("[data-label]")].map(
      (label) => label.textContent,
    );
    expect(labels).toContain("תנועה");
    expect(labels).toContain("יציאה מהמסך המלא");
    expect(
      svg.querySelector('[data-key="KeyQ"] text:last-child')?.textContent,
    ).toBe("שמאלה");
    expect(
      svg.querySelector('[data-key="PageUp"] text:last-child')?.textContent,
    ).toBe("למעלה");
    const first = within(dialog).getAllByRole("row")[0];
    expect(first.textContent).toBe("WASD או ↑←↓→תנועה על פני הלוח");
    expect(within(dialog).getByRole("button", { name: "סגירה" })).toBeTruthy();
  });
});

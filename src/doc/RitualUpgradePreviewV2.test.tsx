// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import LocaleProvider from "../i18n/LocaleProvider";
import { messages as english } from "../locales/en/messages.js";
import { messages as hebrew } from "../locales/he/messages.js";
import { RitualUpgradePreviewV2 } from "./RitualUpgradePreviewV2";
import * as downloads from "./ritualUpgradeDownloadV2";
import type { RitualUpgradePreviewInputV2 } from "./ritualUpgradePreviewV2";
import * as codec from "./ritualUpgradeV2";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
// The review graph has no recovery or transport authority, including transitively.
vi.mock("./semanticDraft", () => {
  throw new Error("Preview must not load V1 drafts");
});
vi.mock("./semanticDraftV2", () => {
  throw new Error("Preview must not load V2 drafts");
});
vi.mock("./sqlEditorClient", () => {
  throw new Error("Preview must not load a write transport");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const wording = "Frater Stolistes, he holds his wand. 🌍";
const stored = (text = wording) =>
  ` \r\n${JSON.stringify({
    format: "magickli-ritual",
    version: 1,
    nodes: [{ kind: "text", text }],
  })}\r\n`;
function input(
  overrides: Partial<RitualUpgradePreviewInputV2> = {},
): RitualUpgradePreviewInputV2 {
  return {
    viewerId: "019a0000-0000-7000-8000-000000000001",
    accessGeneration: "synthetic-access-a",
    ritualId: "019a0000-0000-7000-8000-000000000002",
    baseRevisionId: "019a0000-0000-7000-8000-000000000003",
    baseVersion: 7,
    title: "Synthetic saved-parent preview",
    storedSemanticV1Json: stored(),
    ...overrides,
  };
}
function panel(
  snapshot: RitualUpgradePreviewInputV2,
  open = true,
  locale: "en" | "he" = "en",
) {
  return (
    <LocaleProvider
      locale={locale}
      messages={locale === "en" ? english : hebrew}
      policy="private"
    >
      <RitualUpgradePreviewV2 open={open} input={snapshot} onClose={() => {}} />
    </LocaleProvider>
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const prepare = () => fireEvent.click(button("Prepare preview"));
const projection = () =>
  screen.queryByRole("region", { name: "Editor projection" });

it("prepares only on request and exports the current saved parent, excluding drafts", () => {
  const snapshot = input();
  const original = snapshot.storedSemanticV1Json;
  const download = vi
    .spyOn(downloads, "downloadRitualUpgradeSourceV2")
    .mockImplementation(() => {});
  const run = vi.spyOn(codec, "prepareRitualUpgradeV2");
  render(panel(snapshot));
  expect(run).not.toHaveBeenCalled();
  expect(
    screen.getByText(
      "Saved version 7. Unsaved or pending changes in the old editor are not included.",
    ),
  ).toBeTruthy();
  expect(button("Download candidate source").hasAttribute("disabled")).toBe(
    true,
  );
  fireEvent.click(button("Download original source"));
  expect(download).toHaveBeenLastCalledWith(original, "original", 7);
  prepare();
  expect(run).toHaveBeenCalledExactlyOnceWith(original);
  expect(projection()?.textContent).toContain(wording);
  expect(projection()?.getAttribute("dir")).toBe("ltr");
  expect(projection()?.getAttribute("tabindex")).toBe("0");
  expect(document.activeElement).toBe(projection());
  expect(
    screen.getByText("This candidate is local and has not been saved."),
  ).toBeTruthy();
  expect(button("Prepare preview").hasAttribute("disabled")).toBe(true);
  fireEvent.click(button("Download candidate source"));
  const candidate = download.mock.calls.at(-1)!;
  expect(candidate.slice(1)).toEqual(["candidate", 7]);
  const checked = run.mock.results[0];
  if (checked.type !== "return" || checked.value.status !== "prepared")
    throw new Error("Expected a synthetic prepared fixture");
  expect(candidate[0]).toBe(checked.value.documentJson);
  expect(JSON.parse(candidate[0])).toEqual({
    format: "magickli-ritual",
    version: 2,
    nodes: [{ kind: "text", text: wording }],
  });
  expect(snapshot.storedSemanticV1Json).toBe(original);
  expect(screen.queryByRole("button", { name: "Save ritual" })).toBeNull();
});

it("hides stale same-parent candidates immediately and intentionally reuses exact A again", () => {
  const first = input();
  const second = input({
    title: "A different supplied title",
    storedSemanticV1Json: stored("Soror Dadouchos, she waits."),
  });
  const download = vi
    .spyOn(downloads, "downloadRitualUpgradeSourceV2")
    .mockImplementation(() => {});
  const view = render(panel(first));
  prepare();
  view.rerender(panel(second));
  expect(projection()).toBeNull();
  expect(document.body.textContent).not.toContain(wording);
  expect(button("Download candidate source").hasAttribute("disabled")).toBe(
    true,
  );
  fireEvent.click(button("Download original source"));
  expect(download).toHaveBeenLastCalledWith(
    second.storedSemanticV1Json,
    "original",
    7,
  );
  view.rerender(panel(first));
  expect(projection()?.textContent).toContain(wording);
  view.rerender(panel(second));
  prepare();
  expect(projection()?.textContent).toContain("Soror Dadouchos");
  view.rerender(panel(first));
  expect(projection()).toBeNull();
});

it("retires prepared state on viewer/load/parent changes and on closing", () => {
  const original = input();
  const view = render(panel(original));
  for (const change of [
    { viewerId: "019a0000-0000-7000-8000-000000000004" },
    { accessGeneration: "synthetic-access-b" },
    { ritualId: "019a0000-0000-7000-8000-000000000006" },
    { baseRevisionId: "019a0000-0000-7000-8000-000000000005" },
    { baseVersion: 8 },
  ]) {
    prepare();
    view.rerender(panel(input(change)));
    expect(projection()).toBeNull();
    expect(button("Download candidate source").hasAttribute("disabled")).toBe(
      true,
    );
    view.rerender(panel(original));
    expect(projection()).toBeNull();
  }
  prepare();
  view.rerender(panel(original, false));
  expect(document.body.textContent).not.toContain(wording);
  view.rerender(panel(original));
  expect(projection()).toBeNull();
});

it("keeps an exact original available after duplicate-key refusal and refuses lossy text", () => {
  const source =
    '{"format":"magickli-ritual","version":1,"version":1,"nodes":[]}';
  const download = vi
    .spyOn(downloads, "downloadRitualUpgradeSourceV2")
    .mockImplementation(() => {});
  const view = render(panel(input({ storedSemanticV1Json: source })));
  prepare();
  expect(
    screen.getByText(
      "The saved source needs repair before a preview can be prepared. Its original source remains available.",
    ),
  ).toBeTruthy();
  expect(button("Download candidate source").hasAttribute("disabled")).toBe(
    true,
  );
  fireEvent.click(button("Download original source"));
  expect(download).toHaveBeenLastCalledWith(source, "original", 7);
  view.rerender(panel(input({ storedSemanticV1Json: "broken\ud800" })));
  expect(button("Prepare preview").hasAttribute("disabled")).toBe(true);
  expect(button("Download original source").hasAttribute("disabled")).toBe(
    true,
  );
  expect(projection()).toBeNull();
});

it("refuses an over-budget original and keeps export after a codec budget refusal", () => {
  const run = vi.spyOn(codec, "prepareRitualUpgradeV2");
  const download = vi
    .spyOn(downloads, "downloadRitualUpgradeSourceV2")
    .mockImplementation(() => {});
  const view = render(
    panel(input({ storedSemanticV1Json: "a".repeat(4 * 1024 * 1024 + 1) })),
  );
  expect(
    screen.getByText(
      "The stored source is unavailable or exceeds the preview and export limit. Continue in the original editor to recover it.",
    ),
  ).toBeTruthy();
  expect(button("Download original source").hasAttribute("disabled")).toBe(
    true,
  );
  expect(button("Download candidate source").hasAttribute("disabled")).toBe(
    true,
  );
  expect(button("Prepare preview").hasAttribute("disabled")).toBe(true);
  expect(run).not.toHaveBeenCalled();
  run.mockReturnValue({ status: "json-budget" });
  const original = input();
  view.rerender(panel(original));
  prepare();
  const notice = screen.getByRole("alert");
  expect(notice.textContent).toBe(
    "This saved source cannot be previewed safely here. Its original source remains available.",
  );
  expect(document.activeElement).toBe(notice);
  expect(button("Download original source").hasAttribute("disabled")).toBe(
    false,
  );
  fireEvent.click(button("Download original source"));
  expect(download).toHaveBeenLastCalledWith(
    original.storedSemanticV1Json,
    "original",
    7,
  );
});

it("shortens only plain-text display while exporting the complete candidate", () => {
  const run = vi.spyOn(codec, "prepareRitualUpgradeV2");
  const text = `<img src=x onerror=alert(1)>${"a".repeat(32 * 1024)}🌍`;
  const download = vi
    .spyOn(downloads, "downloadRitualUpgradeSourceV2")
    .mockImplementation(() => {});
  render(panel(input({ storedSemanticV1Json: stored(text) })));
  prepare();
  const shown = projection()!;
  expect(shown.textContent!.length).toBeLessThanOrEqual(32 * 1024);
  expect(shown.textContent).toContain("<img");
  expect(shown.querySelector("img")).toBeNull();
  const checked = run.mock.results[0];
  if (checked.type !== "return" || checked.value.status !== "prepared")
    throw new Error("Expected a synthetic prepared fixture");
  const fullBytes = new TextEncoder().encode(
    checked.value.sourcePreview,
  ).byteLength;
  expect(
    screen.getByText(
      `Editor projection shortened; its full text is ${fullBytes} bytes. The candidate download contains the complete source.`,
    ),
  ).toBeTruthy();
  fireEvent.click(button("Download candidate source"));
  expect(JSON.parse(download.mock.calls.at(-1)![0]).nodes[0].text).toBe(text);
});

it("retains the current candidate after download failure without echoing diagnostics", () => {
  const download = vi
    .spyOn(downloads, "downloadRitualUpgradeSourceV2")
    .mockImplementation(() => {
      throw new Error("private synthetic diagnostic");
    });
  render(panel(input()));
  prepare();
  const text = projection()!.textContent;
  fireEvent.click(button("Download candidate source"));
  expect(
    screen.getByText(
      "The source download could not start. The original source and any prepared candidate are still available here.",
    ),
  ).toBeTruthy();
  expect(document.body.textContent).not.toContain(
    "private synthetic diagnostic",
  );
  expect(projection()!.textContent).toBe(text);
  expect(button("Download candidate source").hasAttribute("disabled")).toBe(
    false,
  );
  download.mockImplementation(() => {});
  fireEvent.click(button("Download candidate source"));
  expect(screen.queryByText(/The source download could not start/)).toBeNull();
});

it("withholds partial or thrown preparation results and keeps the original export", () => {
  const download = vi
    .spyOn(downloads, "downloadRitualUpgradeSourceV2")
    .mockImplementation(() => {});
  const run = vi
    .spyOn(codec, "prepareRitualUpgradeV2")
    .mockReturnValue({ status: "preview-limit" });
  const original = input();
  const view = render(panel(original));
  prepare();
  expect(projection()).toBeNull();
  expect(button("Download candidate source").hasAttribute("disabled")).toBe(
    true,
  );
  fireEvent.click(button("Download original source"));
  expect(download).toHaveBeenLastCalledWith(
    original.storedSemanticV1Json,
    "original",
    7,
  );
  run.mockImplementation(() => {
    throw new Error("private synthetic compiler diagnostic");
  });
  view.rerender(panel(input({ baseVersion: 8 })));
  prepare();
  expect(
    screen.getByText(
      "The preview could not be prepared. Its original source remains available.",
    ),
  ).toBeTruthy();
  expect(document.body.textContent).not.toContain(
    "private synthetic compiler diagnostic",
  );
  expect(button("Prepare preview").hasAttribute("disabled")).toBe(true);
  view.rerender(panel(input({ viewerId: "invalid" })));
  expect(
    screen.queryByRole("button", { name: "Download original source" }),
  ).toBeNull();
  expect(document.body.textContent).not.toContain(original.title);
});

it("explains the saved-parent boundary in Hebrew while preserving English source", () => {
  render(panel(input(), true, "he"));
  expect(
    screen.getByText(
      "גרסה שמורה 7. שינויים שלא נשמרו או שעדיין ממתינים בעורך הישן אינם כלולים.",
    ),
  ).toBeTruthy();
  fireEvent.click(button("הכנת תצוגה מקדימה"));
  const source = screen.getByRole("region", { name: "תצוגת העורך" });
  expect(source.getAttribute("dir")).toBe("ltr");
  expect(source.textContent).toContain(wording);
});

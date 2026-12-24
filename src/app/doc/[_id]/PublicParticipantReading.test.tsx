// @vitest-environment jsdom
import { fireEvent, within } from "@testing-library/react";
import { act, Suspense } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { projectPublicRitualV2 } from "@/doc/publicRitualV2Projection";
import LocaleProvider from "@/i18n/LocaleProvider";
import LocaleTheme from "@/i18n/LocaleTheme";
import { messages as english } from "@/locales/en/messages.js";
import { compilePublicReadFixture } from "../../../../tests/fixtures/public-ritual-reading";
import PublicParticipantReading from "./PublicParticipantReading";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function view(contentJson: string, generation: string) {
  return (
    <LocaleProvider locale="en" messages={english}>
      <LocaleTheme>
        <Suspense fallback={<div>Loading ritual...</div>}>
          <PublicParticipantReading
            contentJson={projectPublicRitualV2(contentJson)!}
            generation={generation}
          />
        </Suspense>
      </LocaleTheme>
    </LocaleProvider>
  );
}

it("hydrates its own server-rendered defaults, applies local choices without persistence and resets on artifact replacement", async () => {
  const { compiled } = compilePublicReadFixture();
  const element = view(compiled.contentJson, "public-generation-one");
  const recoverable: unknown[] = [],
    consoleErrors: unknown[][] = [];
  const error = vi.spyOn(console, "error").mockImplementation((...args) => {
    consoleErrors.push(args);
  });
  const container = document.createElement("div");
  let root: Root | undefined;
  try {
    // Own this proxy's HTML, independently of the Node streaming suite. React's
    // streaming SSR and client renderer share the primary context slot in one
    // process; synchronous SSR uses the secondary slot. This avoids framework
    // renderer warnings without suppressing console errors. Actual production
    // streaming/hydration still requires the Next/native PostgreSQL gate.
    const markup = renderToString(element);
    expect(markup).toContain("Frater");
    container.innerHTML = markup;
    document.body.append(container);
    await act(async () => {
      root = hydrateRoot(container, element, {
        onRecoverableError: (cause) => {
          recoverable.push(cause);
        },
      });
    });
    await act(async () => {});
    expect(recoverable).toEqual([]);
    expect(consoleErrors).toEqual([]);
    const reading = within(container).getByRole("region", {
      name: "Ritual reading",
    });
    expect(reading.textContent).toContain("Frater Stolistes. He is ready.");

    // Observe only settled local choices, after normal provider/theme startup.
    const storage = vi.spyOn(Storage.prototype, "setItem");
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    const clear = vi.spyOn(Storage.prototype, "clear");
    const cookie = vi.spyOn(document, "cookie", "set");
    const push = vi.spyOn(history, "pushState"),
      replace = vi.spyOn(history, "replaceState");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const open = vi.fn(),
      deleteDatabase = vi.fn();
    vi.stubGlobal("indexedDB", { open, deleteDatabase });
    const href = location.href;
    fireEvent.click(
      within(container)
        .getByText("Stolistes", { selector: "bdi" })
        .closest("summary")!,
    );
    const form = within(container).getByRole("form", {
      name: "Reading settings for Stolistes",
    });
    fireEvent.change(within(form).getByLabelText("Form of address"), {
      target: { value: "Soror" },
    });
    fireEvent.change(within(form).getByLabelText("Pronouns"), {
      target: { value: "she" },
    });
    fireEvent.click(
      within(form).getByRole("button", { name: "Apply to this reading" }),
    );
    expect(reading.textContent).toContain("Soror Stolistes. She is ready.");
    expect(reading.textContent).toContain("Address her with her title.");
    expect(reading.querySelector("b")?.textContent).toBe("Soror");
    expect(reading.textContent).toContain(
      "Literal quotation: “Frater Stolistes”.",
    );

    const currentForm = within(container).getByRole("form", {
      name: "Reading settings for Stolistes",
    });
    fireEvent.change(within(currentForm).getByLabelText("Form of address"), {
      target: { value: "Unapplied Adept" },
    });
    await act(async () => {
      root!.render(view(compiled.contentJson, "public-generation-one"));
    });
    expect(
      within(container).getByRole("region", { name: "Ritual reading" }),
    ).toBe(reading);
    expect(reading.textContent).toContain("Soror Stolistes. She is ready.");
    expect(
      (
        within(currentForm).getByLabelText(
          "Form of address",
        ) as HTMLInputElement
      ).value,
    ).toBe("Unapplied Adept");

    await act(async () => {
      root!.render(view(compiled.contentJson, "public-generation-two"));
    });
    const replacement = within(container).getByRole("region", {
      name: "Ritual reading",
    });
    expect(replacement.textContent).toContain("Frater Stolistes. He is ready.");
    expect(replacement).not.toBe(reading);
    for (const write of [
      storage,
      remove,
      clear,
      cookie,
      push,
      replace,
      fetch,
      open,
      deleteDatabase,
    ])
      expect(write).not.toHaveBeenCalled();
    expect(location.href).toBe(href);
    expect(recoverable).toEqual([]);
    expect(consoleErrors).toEqual([]);
  } finally {
    await act(async () => {
      root?.unmount();
    });
    container.remove();
    error.mockRestore();
  }
});

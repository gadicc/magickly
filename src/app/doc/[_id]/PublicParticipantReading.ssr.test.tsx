import { MessageFormat } from "messageformat";
import { type ReactNode, Suspense } from "react";
import { prerender } from "react-dom/static";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createParticipantLimitFixture } from "@/doc/fixtures/ritualParticipantReading";
import { projectPublicRitualV2 } from "@/doc/publicRitualV2Projection";
import { readRitualReaderV2 } from "@/doc/ritualReaderV2";
import { semanticV2ToJrt } from "@/doc/semanticV2";
import LocaleProvider from "@/i18n/LocaleProvider";
import LocaleTheme from "@/i18n/LocaleTheme";
import { messages as english } from "@/locales/en/messages.js";
import { compilePublicReadFixture } from "../../../../tests/fixtures/public-ritual-reading";
import PublicParticipantReading from "./PublicParticipantReading";

vi.mock("server-only", () => ({}));
afterEach(() => vi.restoreAllMocks());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
// Retain the real dynamic drawing. As in gdHallReader.test, warm its large
// module graph before timing the stream; no next/dynamic or drawing mock.
beforeAll(async () => {
  await import("@/doc/ritualBlocks/GdHallDrawing");
}, 60_000);

function view(contentJson: string, title = "Synthetic adopted public title") {
  return (
    <LocaleProvider locale="en" messages={english}>
      <LocaleTheme>
        <h1>{title}</h1>
        <Suspense fallback={<div>Loading ritual...</div>}>
          <PublicParticipantReading
            contentJson={projectPublicRitualV2(contentJson)!}
            generation="synthetic-public-generation"
          />
        </Suspense>
      </LocaleTheme>
    </LocaleProvider>
  );
}
async function stream(element: ReactNode) {
  const errors: unknown[] = [];
  const { prelude } = await prerender(element, {
    progressiveChunkSize: Number.POSITIVE_INFINITY,
    onError: (error) => {
      errors.push(error);
    },
  });
  return { markup: await new Response(prelude).text(), errors };
}

describe("public participant entry React streaming proxy", () => {
  it("shows only the generic message warning, never projected diagnostic identities", async () => {
    const { compiled } = compilePublicReadFixture();
    vi.spyOn(MessageFormat.prototype, "formatToParts").mockImplementation(
      () => {
        throw Error("Synthetic message runtime failure");
      },
    );
    const { markup, errors } = await stream(view(compiled.contentJson));
    expect(errors).toEqual([]);
    expect(markup).toContain("Some content uses its authored fallback.");
    expect(markup).not.toMatch(/Public\d{10}/);
    expect(markup).not.toContain("referenceId");
  });
  it("streams document defaults and prose in React rendered markup", async () => {
    const { compiled } = compilePublicReadFixture();
    const { markup, errors } = await stream(view(compiled.contentJson));
    expect(errors).toEqual([]);
    expect(markup).toContain("Synthetic adopted public title");
    expect(markup).toContain("Frater");
    expect(markup).toContain("Stolistes");
    expect(markup).toContain("Literal quotation:");
    expect(markup).toContain('aria-label="Ritual reading"');
    // Next Flight separately serializes contentJson; this proxy asserts only
    // React rendered markup, never absence from a complete Next HTML response.
    expect(markup).not.toContain('"participantFallbacks"');
    expect(markup).not.toContain('"referenceId"');
    expect(markup).not.toContain("Loading ritual...");
  });

  it("streams the actual dynamic hall SVG and hoisted font sheet with zero onError calls", async () => {
    const { compiled } = compilePublicReadFixture();
    const content = JSON.parse(compiled.contentJson);
    content.children.push({
      type: "gdHall",
      children: [{ type: "caption", text: "Synthetic public hall" }],
    });
    const raw = JSON.stringify(content);
    expect(readRitualReaderV2(raw)).not.toBeNull();
    const { markup, errors } = await stream(view(raw));
    expect(errors).toEqual([]);
    expect(markup).toContain('data-ritual-frame="gdHall"');
    expect(markup).toMatch(/<svg[^>]*role="img"/);
    expect(markup).toContain('data-href="gd-hall-fonts"');
    expect(markup).toContain("Synthetic public hall");
    expect(markup).not.toMatch(/hallPlaceholder|<template/);
  });

  it("preserves an image's original source, alt, dimensions and legacy style", async () => {
    const { compiled } = compilePublicReadFixture();
    const content = JSON.parse(compiled.contentJson);
    Object.assign(
      content.children.find((row: { type: string }) => row.type === "img"),
      {
        width: 240,
        height: 120,
        style: JSON.stringify({ float: "right", marginLeft: 8 }),
      },
    );
    const { markup, errors } = await stream(view(JSON.stringify(content)));
    expect(errors).toEqual([]);
    const image = markup.match(
      /<img\b[^>]*alt="Synthetic illustration"[^>]*>/,
    )?.[0];
    expect(image).toBeDefined();
    expect(image).toContain('src="/synthetic-participant.svg"');
    expect(image).toContain('width="240"');
    expect(image).toContain('height="120"');
    expect(image).toContain("float:right");
    expect(image).toContain("margin-left:8px");
  });

  it("characterizes accepted opaque legacy SSR failure: outer title and existing Suspense fallback", async () => {
    const { compiled } = compilePublicReadFixture();
    const content = JSON.parse(compiled.contentJson);
    content.children.push({
      type: "img",
      src: "/synthetic-bad-style.svg",
      style: "{invalid",
    });
    const raw = JSON.stringify(content);
    expect(readRitualReaderV2(raw)).not.toBeNull();
    const { markup, errors } = await stream(view(raw));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(SyntaxError);
    expect(markup).toContain("Synthetic adopted public title");
    expect(markup).toContain("Loading ritual...");
    expect(markup).not.toContain("Literal quotation:");
    expect(markup).not.toContain('aria-label="Ritual reading"');
    expect(markup).not.toContain('"participantFallbacks"');
  });

  it("retains the adopted page title and exact session warning when defaults exceed the output limit", async () => {
    const raw = JSON.stringify(
      semanticV2ToJrt(createParticipantLimitFixture()),
    );
    expect(readRitualReaderV2(raw)).not.toBeNull();
    const { markup, errors } = await stream(view(raw));
    expect(errors).toEqual([]);
    expect(markup).toContain("Synthetic adopted public title");
    expect(markup).toContain('role="alert"');
    expect(markup).toContain(
      "This reading is too large to display with its document defaults.",
    );
    expect(markup).not.toContain(
      "This ritual is too large to display with these participant settings.",
    );
    expect(markup).not.toContain('aria-label="Ritual reading"');
    expect(markup).not.toContain("Loading ritual...");
  });
});

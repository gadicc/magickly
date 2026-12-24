// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

const catalog = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/app/gd/rituals/RitualsPage", () => ({ default: catalog }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import Page, { generateMetadata } from "./page";

const props = (locale: string) => ({
  params: Promise.resolve({ locale }),
  searchParams: Promise.resolve({ deleted: "original-id" }),
});

it("uses the request-scoped catalog with Hebrew UI, preserving incoming search parameters", async () => {
  const request = props("he");
  await Page(request);
  expect(catalog).toHaveBeenLastCalledWith({
    locale: "he",
    searchParams: request.searchParams,
  });
  const metadata = await generateMetadata(request);
  expect(metadata.alternates).toEqual({ canonical: "/he/gd/rituals" });
  expect(metadata.robots).toEqual({ index: false, follow: true });
});

it("rejects unsupported aliases before invoking the authenticated catalog", async () => {
  catalog.mockClear();
  for (const locale of ["en", "fr"]) {
    await expect(Page(props(locale))).rejects.toThrow("NOT_FOUND");
    await expect(generateMetadata(props(locale))).rejects.toThrow("NOT_FOUND");
  }
  expect(catalog).not.toHaveBeenCalled();
});

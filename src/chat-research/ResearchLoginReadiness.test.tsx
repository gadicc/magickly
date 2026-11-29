// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ResearchLoginReadiness } from "./ResearchLoginReadiness";

vi.mock("@/i18n/UiText", () => ({
  default: ({ message }: { message: string }) => message,
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("presents login-only status without a catalog, question form or action buttons", () => {
  render(<ResearchLoginReadiness expiresAt={Date.now() + 60000} />);
  expect(screen.getByRole("heading").textContent).toMatch(/login verified/);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
});
it("drops the success hint when the session/readiness cap expires", () => {
  vi.useFakeTimers();
  render(<ResearchLoginReadiness expiresAt={Date.now() + 1000} />);
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.getByText(/has expired/)).toBeTruthy();
});
it("rechecks expiry on return from a suspended/background tab", () => {
  vi.useFakeTimers();
  render(<ResearchLoginReadiness expiresAt={Date.now() + 60000} />);
  vi.setSystemTime(Date.now() + 60001);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(screen.queryByRole("heading")).toBeNull();
});

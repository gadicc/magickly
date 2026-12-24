import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { messages as english } from "@/locales/en/messages.js";
import { messages as hebrew } from "@/locales/he/messages.js";
import EditorFeedback, { type UiMessage } from "./EditorFeedback";
import LocaleProvider from "./LocaleProvider";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
function feedback(
  message: string | UiMessage | null | undefined,
  locale: "en" | "he",
) {
  return renderToStaticMarkup(
    <LocaleProvider
      locale={locale}
      messages={locale === "en" ? english : hebrew}
    >
      <EditorFeedback message={message} />
    </LocaleProvider>,
  );
}
it("translates registered feedback and keeps unknown diagnostics escaped in their original wording", () => {
  expect(feedback(null, "he")).toBe("");
  expect(feedback(undefined, "en")).toBe("");
  expect(feedback("Task deleted", "he")).toContain("המשימה נמחקה");
  const raw = "<script>malformed source</script>";
  const english = feedback(raw, "en");
  expect(english).toContain("&lt;script&gt;malformed source&lt;/script&gt;");
  const hebrew = feedback(raw, "he");
  expect(hebrew).toContain("בנוסח המקורי");
  expect(hebrew).toContain('<bdi lang="en" dir="ltr">&lt;script&gt;');
  expect(hebrew).not.toContain("<script>");
  expect(feedback({ message: raw }, "en")).toContain("&lt;script&gt;");
});
it("interpolates whole messages, isolates source names in Hebrew and keeps ICU counts numeric", () => {
  const message = {
    message: "Moved {name} to place {place} of {total} in its row",
    values: { name: "Custom <name>", place: 2, total: 3 },
  };
  expect(feedback(message, "en")).toContain(
    "Moved Custom &lt;name&gt; to place 2 of 3 in its row",
  );
  const he = feedback(message, "he");
  expect(he).toContain("⁨Custom &lt;name&gt;⁩");
  expect(he).toContain("2 מתוך 3");
  expect(
    feedback(
      {
        message: "{count, plural, one {# warning} other {# warnings}}",
        values: { count: 1 },
      },
      "he",
    ),
  ).toContain("אזהרה אחת");
  expect(
    feedback(
      {
        message: "{count, plural, one {# warning} other {# warnings}}",
        values: { count: 3 },
      },
      "he",
    ),
  ).toContain("3 אזהרות");
});

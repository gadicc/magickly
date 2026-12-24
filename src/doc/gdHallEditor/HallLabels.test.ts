import { setupI18n } from "@lingui/core";
import { expect, it } from "vitest";
import { messages as hebrew } from "@/locales/he/messages.js";
import { hallEditorName, hallLabel } from "./HallLabels";
import { hallNodeName } from "./hallEdits";
import type { HallElement } from "./hallModel";

const i18n = setupI18n({ locale: "he", messages: { he: hebrew } });
const t = (message: string, values?: Record<string, string | number>) =>
  i18n._(message, values);
const node = (
  tag: string,
  attrs: Record<string, string | number> = {},
): HallElement => ({
  kind: "element",
  id: "Example000000001",
  tag,
  attrs,
  children: [],
});
it("translates presentation vocabulary while keeping custom labels, roles and protocol values intact", () => {
  expect(hallLabel("White altar", t)).toBe("מזבח לבן");
  expect(hallLabel("source-enum", t)).toBe("source-enum");
  for (const tag of ["label", "marker"])
    expect(hallEditorName(node(tag, { text: "Altar" }), t)).toBe("Altar");
  for (const tag of ["officer", "lamen"])
    expect(hallEditorName(node(tag, { role: "hierophant" }), t)).toBe(
      "Hierophant",
    );
  for (const n of [
    node("label"),
    node("marker", { text: " " }),
    node("officer"),
    node("lamen"),
    node("item", { kind: "gong" }),
    node("altar"),
    node("pillar", { kind: "black" }),
    node("banner", { kind: "east" }),
    node("tablet", { element: "fire" }),
    node("tablet", { element: "union" }),
    node("hebrewLetter", { letter: "א" }),
    node("tarotKey", { n: 2 }),
    node("board", { kind: "flamingSword" }),
    node("card", { kind: "pan" }),
    node("kamea", { planet: "saturn" }),
    node("seal", { planet: "sun" }),
    node("door", { side: "west" }),
  ]) {
    const before = structuredClone(n);
    const name = hallEditorName(n, t);
    expect(name).toMatch(/[א-ת]/);
    expect(
      hallEditorName(n, (message, values) =>
        message.replace(/\{value\}/g, String(values?.value)),
      ),
    ).toBe(hallNodeName(n));
    expect(n).toEqual(before);
  }
});

// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { formatter } from "@lingui/format-po";
import { expect, it } from "vitest";
import { CEREMONY_CONSENT_NOTICE_VERSION } from "@/temples/ceremonyCommands";
import { ceremonyConsentNotice } from "./ceremonyConsentNotice";

it("pins notice version 1 to the reviewed complete English and Hebrew text", async () => {
  const format = formatter({ lineNumbers: false });
  const en = await format.parse(
    readFileSync("src/locales/en/messages.po", "utf8"),
    {
      locale: "en",
      sourceLocale: "en",
      filename: "src/locales/en/messages.po",
    },
  );
  const he = await format.parse(
    readFileSync("src/locales/he/messages.po", "utf8"),
    {
      locale: "he",
      sourceLocale: "en",
      filename: "src/locales/he/messages.po",
    },
  );
  const sources = [
    ceremonyConsentNotice.heading,
    ...ceremonyConsentNotice.paragraphs,
  ];
  const messages = sources.map((source) => {
    const id = Object.keys(en).find((id) => en[id].translation === source);
    expect(id).toBeTruthy();
    const translation = id ? he[id]?.translation : undefined;
    expect(typeof translation).toBe("string");
    expect(translation).not.toBe(source);
    expect(translation).toMatch(/[א-ת]/);
    expect(he[id!]?.extra?.flags ?? []).not.toContain("fuzzy");
    return { source, he: translation };
  });
  const digest = createHash("sha256")
    .update(
      JSON.stringify({ version: CEREMONY_CONSENT_NOTICE_VERSION, messages }),
    )
    .digest("hex");
  expect(CEREMONY_CONSENT_NOTICE_VERSION).toBe(1);
  expect(digest).toBe(
    "963a45d481958b1b6b0b178e681e623f39964797c82cbdae37d8f685f5edef7f",
  );
});

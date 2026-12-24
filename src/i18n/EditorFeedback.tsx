"use client";
import { messages as english } from "@/locales/en/messages.js";
import EnglishText from "./EnglishText";
import { useUiLanguage } from "./LocaleProvider";
import UiRichText from "./UiRichText";
import UiText from "./UiText";

/** A presentation-only message; never persist it or use it as a protocol value. */
export interface UiMessage {
  message: string;
  values?: Record<string, string | number>;
}

/** Translate registered first-party feedback; retain unrecognized technical details verbatim. */
export default function EditorFeedback({
  message,
}: {
  message: string | UiMessage | null | undefined;
}) {
  const { locale } = useUiLanguage();
  if (!message) return null;
  const source = typeof message === "string" ? message : message.message;
  const values = typeof message === "string" ? undefined : message.values;
  if (Object.hasOwn(english, source))
    return (
      <UiText
        message={source}
        values={
          values &&
          Object.fromEntries(
            Object.entries(values).map(([key, value]) => [
              key,
              locale === "he" && typeof value === "string"
                ? "\u2068" + value + "\u2069"
                : value,
            ]),
          )
        }
      />
    );
  if (locale === "en") return <EnglishText>{source}</EnglishText>;
  return (
    <UiRichText
      message={
        /*i18n*/ "Technical detail (original wording): <detail>{detail}</detail>"
      }
      values={{ detail: source }}
      components={{ detail: <bdi lang="en" dir="ltr" /> }}
    />
  );
}

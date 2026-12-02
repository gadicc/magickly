import { Box } from "@mui/material";
import keys from "magick-data/enochian/keys";
import React from "react";
import UiText from "@/i18n/UiText";
import { keyEnglish, keyName, keyOpening, keyPath } from "@/seo/enochianKeys";
import Link from "@/ui/Link";

/**
 * The index's list of the nineteen Keys (plan 115, D6): each Key's number,
 * its name linked, when it was received, and how it opens, its first six
 * words in Enochian and nine in English. One column on a phone, three from
 * 1,200 px. Crowley's forms, where Keys 14 to 16 open with them, are in
 * italics, as the Key's page shows them.
 */
export default function KeyList() {
  return (
    <>
      {/* The list's label, translated, for screen readers; never shown. */}
      <span id="key-list-label" hidden>
        <UiText message={/*i18n*/ "The nineteen Keys"} />
      </span>
      <Box
        component="ol"
        aria-labelledby="key-list-label"
        sx={{
          listStyle: "none",
          m: 0,
          paddingInline: 2,
          paddingBlock: 2,
          marginInline: "auto",
          maxInlineSize: "calc(32rem + 32px)",
          display: "grid",
          "@media (min-width: 1200px)": {
            maxInlineSize: "calc(66rem + 32px)",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            columnGap: 3,
          },
          "& li": {
            display: "grid",
            gridTemplateColumns: "2.5rem minmax(0, 1fr)",
            columnGap: 1,
            alignContent: "start",
            paddingBlock: 1.5,
            borderBlockEnd: "1px solid",
            borderColor: "divider",
          },
          "& .key-n": {
            gridRow: "span 4",
            fontSize: 28,
            lineHeight: 1,
            fontWeight: 300,
            color: "text.secondary",
            fontVariantNumeric: "tabular-nums",
            textAlign: "end",
            paddingInlineEnd: 0.5,
          },
          "& .key-title": { fontWeight: 500, fontSize: 18 },
          // The whole name is the target, 24 px at least, 44 by touch.
          "& .key-title a": {
            display: "inline-block",
            minBlockSize: 24,
            "@media (pointer: coarse)": { minBlockSize: 44, paddingBlock: 1 },
          },
          "& .key-received": { fontSize: 14, color: "text.secondary" },
          "& .key-enochian": { letterSpacing: "0.04em", fontSize: 15, mt: 0.5 },
          "& .key-enochian i": { letterSpacing: 0 },
          "& .key-english": { fontSize: 14, fontStyle: "italic" },
        }}
      >
        {keys.map((key) => (
          <li key={key.key}>
            <span className="key-n" aria-hidden>
              {key.key}
            </span>
            <span className="key-title">
              <Link href={keyPath(key.key)}>{keyName(key.key)}</Link>
            </span>
            <span className="key-received">{key.received?.text}</span>
            <span className="key-enochian">
              {keyOpening(key, 6).map((word, i) => (
                // The opening's words are distinct, and never reordered.
                <React.Fragment key={`${word.word} ${word.english}`}>
                  {i > 0 && " "}
                  {word.from === "equinox1912no8" ? (
                    <i>{word.word}</i>
                  ) : (
                    word.word
                  )}
                </React.Fragment>
              ))}
              {"\u00a0…"}
            </span>
            <span className="key-english">
              “{keyEnglish(key, 9)}
              {"\u00a0…”"}
            </span>
          </li>
        ))}
      </Box>
    </>
  );
}

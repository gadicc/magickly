import {
  checkedText,
  type EnochianKey,
  type KeySource,
  type KeyWorkId,
  keyByNumber,
  keyWork,
} from "magick-data/enochian/keys";
import EnglishText from "@/i18n/EnglishText";
import UiText from "@/i18n/UiText";
import { KEYS_PATH, keyName, keyPath } from "@/seo/enochianKeys";
import Cite from "@/sources/Cite";
import { WORKS, type WorkId } from "@/sources/works";
import Link from "@/ui/Link";

/**
 * The parts of a Key's page that the server writes around the text
 * (plan 115, D6): the heading with when the Key was received, the
 * previous and next Keys, and "About this Key".
 */

/** A work the site's registry can link a page of. */
const linked = (work: KeyWorkId): work is KeyWorkId & WorkId => work in WORKS;

/** A work by the short name a citation in brackets gives it. */
const WORK_NAMES: Record<KeyWorkId, string> = {
  casaubon1659: "Casaubon",
  equinox1912no8: "The Equinox I(8)",
  equinox1911no5: "The Equinox I(5)",
  sloane3191: "Sloane MS 3191",
};

/** A source's page as a link to its scan: "p. 118", or a leaf with no page number. */
function PageCite({ source }: { source: KeySource }) {
  const label = source.page ? (
    <UiText message={/*i18n*/ "p. {page}"} values={{ page: source.page }} />
  ) : (
    <UiText
      message={/*i18n*/ "leaf {leaf}"}
      values={{ leaf: source.leaf ?? 0 }}
    />
  );
  const { work, leaf } = source;
  return leaf && linked(work) ? (
    <Cite work={work} leaf={leaf}>
      {label}
    </Cite>
  ) : (
    <>{label}</>
  );
}

/** The links back to the list, the heading, and when the Key was received. */
export function KeyHead({ keyNumber }: { keyNumber: number }) {
  const key = keyByNumber(keyNumber) as EnochianKey;
  const received = key.received;
  return (
    <header>
      <p className="key-back">
        <Link href={KEYS_PATH}>
          <UiText message={/*i18n*/ "The Enochian Keys"} />
        </Link>
      </p>
      <h1>{keyName(keyNumber)}</h1>
      {received && (
        <p className="key-received">
          <EnglishText>{received.text}</EnglishText>{" "}
          {/* Each work cited, by its name, then its pages. */}
          {[...new Set(received.sources.map((one) => one.work))].map((work) => (
            <span className="key-cite" key={work}>
              ({WORK_NAMES[work]}
              {received.sources
                .filter((source) => source.work === work)
                .map((source) => (
                  <span key={`${source.page}-${source.leaf}`}>
                    , <PageCite source={source} />
                  </span>
                ))}
              ){" "}
            </span>
          ))}
        </p>
      )}
    </header>
  );
}

/** The previous and next Keys. */
export function KeyNav({ keyNumber }: { keyNumber: number }) {
  const previous = keyByNumber(keyNumber - 1);
  const next = keyByNumber(keyNumber + 1);
  return (
    <nav aria-labelledby="key-pager-label" className="key-pager">
      {/* The label, translated, for the landmark; never shown. */}
      <span id="key-pager-label" hidden>
        <UiText message={/*i18n*/ "The previous and next Keys"} />
      </span>
      {previous && (
        <Link href={keyPath(previous.key)} rel="prev">
          ← {keyName(previous.key)}
        </Link>
      )}
      {next && (
        <Link href={keyPath(next.key)} rel="next" className="key-next">
          {keyName(next.key)} →
        </Link>
      )}
    </nav>
  );
}

/** The fields a source was read for, in words. */
const FIELDS = {
  enochian: /*i18n*/ "the Enochian",
  english: /*i18n*/ "the English",
  gd: /*i18n*/ "the Golden Dawn's reading",
} as const;

/**
 * Each work the Key is read from, once, with its pages: for each field read
 * there, or all of them, the pages as links to the scan.
 */
function Sources({ sources }: { sources: readonly KeySource[] }) {
  const works = [...new Set(sources.map((source) => source.work))];
  return (
    <ul>
      {works.map((work: KeyWorkId) => {
        const own = sources.filter((source) => source.work === work);
        const fields = [...new Set(own.map((source) => source.field))];
        return (
          <li key={work}>
            {keyWork(work).title}:{" "}
            {fields.map((field, i) => (
              <span key={field ?? "all"}>
                {i > 0 && "; "}
                {field && (
                  <>
                    <UiText message={FIELDS[field]} />,{" "}
                  </>
                )}
                {own
                  .filter((source) => source.field === field)
                  .map((source, j) => (
                    <span key={`${source.page}-${source.leaf}`}>
                      {j > 0 && ", "}
                      <PageCite source={source} />
                    </span>
                  ))}
              </span>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * About this Key: the notes on its dictation and its record, what it was
 * checked against, and its sources, page by page.
 */
export function KeyAbout({ keyNumber }: { keyNumber: number }) {
  const key = keyByNumber(keyNumber) as EnochianKey;
  return (
    <section aria-labelledby="key-about" className="key-about">
      <h2 id="key-about">
        <UiText message={/*i18n*/ "About this Key"} />
      </h2>
      {key.dictated && (
        <p>
          <UiText message={/*i18n*/ "Dictated:"} />{" "}
          <EnglishText>{key.dictated}</EnglishText>
        </p>
      )}
      {key.note && (
        <p>
          <EnglishText>{key.note}</EnglishText>
        </p>
      )}
      <p>
        <EnglishText>{checkedText(key.checked)}</EnglishText>
      </p>
      <h3>
        <UiText message={/*i18n*/ "Sources"} />
      </h3>
      <Sources sources={key.sources} />
    </section>
  );
}

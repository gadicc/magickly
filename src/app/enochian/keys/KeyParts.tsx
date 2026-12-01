import {
  checkedText,
  type EnochianKey,
  type KeySource,
  type KeyWorkId,
  keyByNumber,
  keyWork,
} from "magick-data/enochian/keys";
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

/** A source's page as a link to its scan: "p. 118", or a leaf with no page number. */
function PageCite({ source }: { source: KeySource }) {
  const label = source.page ? `p. ${source.page}` : `leaf ${source.leaf}`;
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
        <Link href={KEYS_PATH}>The Enochian Keys</Link>
      </p>
      <h1>{keyName(keyNumber)}</h1>
      {received && (
        <p className="key-received">
          {received.text}{" "}
          <span className="key-cite">
            (Casaubon,{" "}
            {received.sources.map((source, i) => (
              <span key={`${source.page}-${source.leaf}`}>
                {i > 0 && " and "}
                <PageCite source={source} />
              </span>
            ))}
            )
          </span>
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
    <nav aria-label="Keys" className="key-pager">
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
  enochian: "the Enochian",
  english: "the English",
  gd: "the Golden Dawn's reading",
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
                {field && `${FIELDS[field]}, `}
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
      <h2 id="key-about">About this Key</h2>
      {key.dictated && <p>Dictated: {key.dictated}</p>}
      {key.note && <p>{key.note}</p>}
      <p>{checkedText(key.checked)}</p>
      <h3>Sources</h3>
      <Sources sources={key.sources} />
    </section>
  );
}

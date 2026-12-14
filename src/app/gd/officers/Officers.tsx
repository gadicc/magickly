"use client";
import Image from "next/image";
import NextLink from "next/link";
import { useRouter, useSelectedLayoutSegment } from "next/navigation";
import React from "react";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import Cite from "@/sources/Cite";
import Link from "@/ui/Link";
import type Portrait from "./_three/Portrait";
import { carries, lamen, offices } from "./offices";
import {
  groupAlt,
  groupPortrait,
  officeAlt,
  officerPath,
  portrait,
  slugOf,
} from "./stills";
import styles from "./study.module.css";

export default function Officers() {
  const { t, locale } = useUiLanguage();
  const slug = useSelectedLayoutSegment();
  const router = useRouter();
  const prefix = locale === "he" ? "/he" : "";
  const index = Math.max(
    0,
    offices.findIndex((o) => slugOf(o.role) === slug),
  );
  const href = (i: number) =>
    prefix + officerPath(offices[(i + offices.length) % offices.length].role);
  const [View, load] = React.useState<typeof Portrait>();
  const [failed, fail] = React.useState(false);
  const unavailable = React.useCallback(() => fail(true), []);
  const inspect = React.useRef<(part: string) => void>(null);
  const roster = React.useRef<HTMLDivElement>(null);
  const o = offices[index];
  React.useEffect(() => {
    if (slug) return;
    const sync = () => {
      const legacy = offices.find((o) => o.role === location.hash.slice(1));
      if (legacy)
        router.replace(prefix + officerPath(legacy.role), { scroll: false });
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [slug, router, prefix]);
  React.useEffect(() => {
    if (failed || View) return;
    let current = true;
    import(/* webpackChunkName: "officer3d" */ "./_three/Portrait").then(
      (m) => current && load(() => m.default),
      () => current && fail(true),
    );
    return () => {
      current = false;
    };
  }, [failed, View]);
  React.useEffect(() => {
    const row = roster.current;
    const item = row?.children[index] as HTMLElement | undefined;
    if (!row || !item) return;
    // The vertical roster becomes a strip when the window narrows.
    const observer = new ResizeObserver(() => {
      if (row.scrollWidth <= row.clientWidth) return;
      const bounds = row.getBoundingClientRect(),
        choice = item.getBoundingClientRect();
      row.scrollLeft +=
        choice.left - bounds.left + (choice.width - bounds.width) / 2;
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [index]);
  const Name = slug ? "h1" : "h2";
  const image = slug ? portrait(o.role) : groupPortrait;
  const alt = slug
    ? t(officeAlt, { name: t(o.name), robe: t(o.robe) })
    : t(groupAlt);
  const rows = [
    [t(/*i18n*/ "Station"), o.station],
    [t(/*i18n*/ "Duties"), o.duties],
    [t(/*i18n*/ "Robe"), o.robe, "robe"],
    [t(/*i18n*/ "Sashes"), o.sashes, "sashes"],
    [t(/*i18n*/ "Nemyss"), o.nemyss, "nemyss"],
    [t(/*i18n*/ "Collar"), o.collar, "collar"],
    [t(/*i18n*/ "Lamen"), o.lamen, "lamen"],
    [t(/*i18n*/ "Implements"), o.implements, "implements"],
  ] as const;
  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <div>
          <Link href="/gd/halls/neophyte">
            {t(/*i18n*/ "Neophyte Hall")} · <bdi>0=0</bdi>
          </Link>
          {slug ? (
            <NextLink
              className={styles.title}
              href={prefix + "/gd/officers"}
              scroll={false}
              replace
            >
              {t(/*i18n*/ "Temple Officers")}
            </NextLink>
          ) : (
            <h1>{t(/*i18n*/ "Temple Officers")}</h1>
          )}
        </div>
        <div className={styles.pager}>
          <NextLink
            replace={!!slug}
            scroll={false}
            aria-label={t(/*i18n*/ "Previous officer")}
            href={href(index - 1)}
          >
            ‹
          </NextLink>
          <bdi>
            {String(index + 1).padStart(2, "0")} / {offices.length}
          </bdi>
          <NextLink
            replace={!!slug}
            scroll={false}
            aria-label={t(/*i18n*/ "Next officer")}
            href={href(index + 1)}
          >
            ›
          </NextLink>
        </div>
      </header>
      <div className={styles.layout}>
        <div
          ref={roster}
          className={styles.roster}
          role="group"
          aria-label={t(/*i18n*/ "Choose an officer")}
        >
          {offices.map((entry, i) => (
            <NextLink
              replace={!!slug}
              scroll={false}
              aria-current={i === index ? (slug ? "page" : "true") : undefined}
              key={entry.role}
              href={href(i)}
            >
              <Image width={34} height={34} alt="" src={lamen(entry)} />
              {t(entry.name)}
            </NextLink>
          ))}
        </div>
        <section
          className={styles.stage}
          aria-label={t(/*i18n*/ "Officer in 3D")}
        >
          {View && !failed ? (
            <View ref={inspect} officer={o} unavailable={unavailable} />
          ) : (
            <div className={styles.poster}>
              <Image
                className={styles.still}
                loading="eager"
                unoptimized
                width={1056}
                height={1224}
                alt={alt}
                src={image}
              />
              {failed ? (
                <>
                  <p>
                    {t(
                      /*i18n*/ "The 3D figure could not load. You can still study the lamen and the office below.",
                    )}
                  </p>
                  <button type="button" onClick={() => fail(false)}>
                    {t(/*i18n*/ "Try again")}
                  </button>
                </>
              ) : (
                t(/*i18n*/ "Loading the 3D view…")
              )}
            </div>
          )}
        </section>
        <section className={styles.profile} aria-labelledby="office">
          <div className={styles.identity}>
            <div aria-live="polite" aria-atomic="true">
              <Name id="office">{t(o.name)}</Name>
              <div className={styles.caption}>
                {t(/*i18n*/ "Egyptian godform")}
              </div>
              <strong>{t(o.godform)}</strong>
            </div>
            <Image src={lamen(o)} height={80} width={80} alt={t(o.lamen)} />
          </div>
          <dl>
            {rows.map(([label, value, part]) => (
              <div key={label}>
                <dt>
                  {View &&
                  !failed &&
                  part &&
                  (part !== "implements" || carries(o.role)) ? (
                    <button
                      type="button"
                      onClick={() => inspect.current?.(part)}
                    >
                      {label}
                    </button>
                  ) : (
                    label
                  )}
                </dt>
                <dd>{t(value)}</dd>
              </div>
            ))}
          </dl>
          <div className={styles.links}>
            {slug && (
              <Link href={prefix + "/gd/officers"} scroll={false} replace>
                {t(/*i18n*/ "All officers")}
              </Link>
            )}
            <a href={portrait(o.role)}>{t(/*i18n*/ "View portrait")}</a>
            {!slug && (
              <a href={groupPortrait}>{t(/*i18n*/ "Group portrait")}</a>
            )}
          </div>
          <details>
            <summary>{t(/*i18n*/ "Sources and variations")}</summary>
            <p>
              {t(
                /*i18n*/ "This study arranges the offices by seniority. The ritual has its own sequences. The Keryx leads the opening procession and takes the Mystic Repast last.",
              )}
            </p>
            <p>
              {t(
                /*i18n*/ "The nemyss is the headcloth. The lamen is the emblem worn on the chest. The small icons on the floor plan use different rims to help distinguish the offices.",
              )}
            </p>
            <p>
              {t(
                /*i18n*/ "The model illustrates one interpretation. The headcloths and shoes follow the modern list. The five officers on the eastern dais wear gold shoes. The others wear red.",
              )}
            </p>
            <p>
              {t(
                /*i18n*/ "Z.1 assigns crossed sashes to members of the Second Order. We show them on the five eastern officers. A wearer’s grade can vary independently of the office.",
              )}
            </p>
            <p>
              {t(
                /*i18n*/ "The mantles have white cords and tassels. Their cut and the proportions of the stage props are artistic choices.",
              )}
            </p>
            <ul>
              <li>
                <Cite work="regardie1938" leaf={3}>
                  {t(/*i18n*/ "Hall plan")}
                </Cite>{" "}
                · Regardie II, 11
              </li>
              <li>
                <Cite work="regardie1939" leaf={74}>
                  {t(/*i18n*/ "The three Chiefs in Z.1")}
                </Cite>{" "}
                · Regardie III, 82
              </li>
              <li>
                <Cite work="regardie1938" leaf={9}>
                  {t(/*i18n*/ "Opening procession")}
                </Cite>{" "}
                · Regardie II, 17
              </li>
              <li>
                <Cite work="regardie1938" leaf={35}>
                  {t(/*i18n*/ "Mystic Repast")}
                </Cite>{" "}
                · Regardie II, 42
              </li>
              <li>
                <Cite work="regardie1939" leaf={o.leaf}>
                  {t(/*i18n*/ "Office and insignia")}
                </Cite>{" "}
                · Regardie III, {o.leaf + 8}
              </li>
              {o.leaf !== 105 && (
                <li>
                  <Cite work="regardie1939" leaf={105}>
                    {t(/*i18n*/ "Officers’ lamens")}
                  </Cite>{" "}
                  · Regardie III, 113
                </li>
              )}
              <li>
                <Cite work="regardie1939" leaf={77}>
                  {t(/*i18n*/ "Gowns, sashes and cords")}
                </Cite>{" "}
                · Regardie III, 85
              </li>
              <li>
                <Cite work="regardie1939" leaf={103}>
                  {t(/*i18n*/ "Mantles")}
                </Cite>{" "}
                · Regardie III, 111
              </li>
              <li>
                <Cite work="regardie1939" leaf={104}>
                  {t(/*i18n*/ "Grade sash")}
                </Cite>{" "}
                · Regardie III, 112
              </li>
              <li>
                <Cite work="regardie1940" leaf={307}>
                  {t(/*i18n*/ "Selected godforms")}
                </Cite>{" "}
                · Regardie IV, 315
              </li>
              <li>
                <a href="https://www.hermeticulture.org/hermetic-audio-glossary/golden-dawn/coptic-names-of-the-godforms/">
                  {t(/*i18n*/ "Godforms of the visible stations")}
                </a>{" "}
                · Hermeticulture
              </li>
              <li>
                <a href="https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Ritual_Neophyte.html">
                  {t(/*i18n*/ "Modern list and opening duties")}
                </a>{" "}
                · Thelemagick
              </li>
              <li>
                <a href="https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Ritual_Equinox.html">
                  {t(/*i18n*/ "The three Chiefs")}
                </a>{" "}
                · Thelemagick
              </li>
            </ul>
          </details>
        </section>
      </div>
      {!slug && (
        <table className={styles.comparison}>
          <caption>{t(/*i18n*/ "Officers by seniority")}</caption>
          <thead>
            <tr>
              <th scope="col">{t(/*i18n*/ "Office")}</th>
              <th scope="col">{t(/*i18n*/ "Station")}</th>
              <th scope="col">{t(/*i18n*/ "Egyptian godform")}</th>
            </tr>
          </thead>
          <tbody>
            {offices.map((entry, i) => (
              <tr key={entry.role}>
                <th scope="row">
                  <NextLink
                    href={href(i)}
                    scroll={false}
                    onNavigate={() =>
                      window.scrollTo({ top: 0, behavior: "instant" })
                    }
                  >
                    {t(entry.name)}
                  </NextLink>
                </th>
                <td>{t(entry.station)}</td>
                <td>{t(entry.godform)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

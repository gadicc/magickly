"use client";
import Image from "next/image";
import Link from "next/link";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import { publicEdition } from "@/i18n/publications";
import styles from "./gateway.module.css";

export function Destinations({
  temple,
  field,
}: {
  temple: string;
  field: string;
}) {
  const { t, locale } = useUiLanguage();
  return (
    <div className={styles.columns}>
      {[
        {
          path: "/vr/temples",
          picture: temple,
          title: t(/*i18n*/ "Golden Dawn temples"),
          intro: t(/*i18n*/ "Visit fourteen halls, from Neophyte to Portal."),
        },
        {
          path: "/vr/enochian",
          picture: field,
          title: t(/*i18n*/ "Enochian tablets"),
          intro: t(
            /*i18n*/ "Walk the five tablets and scry inside the pyramids.",
          ),
        },
      ].map(({ path, picture, title, intro }) => (
        <Link
          key={path}
          className={styles.destination}
          href={publicEdition(path, locale) ?? path}
          prefetch={false}
        >
          <Image
            src={picture}
            alt=""
            width={800}
            height={500}
            sizes="(min-width: 768px) 560px, 100vw"
            loading="eager"
          />
          <h2>
            {title}{" "}
            <span aria-hidden="true">{locale === "he" ? "←" : "→"}</span>
          </h2>
          <p>{intro}</p>
        </Link>
      ))}
    </div>
  );
}

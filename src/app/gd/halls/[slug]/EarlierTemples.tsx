import DownloadOutlined from "@mui/icons-material/DownloadOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import GitHub from "@mui/icons-material/GitHub";
import Language from "@mui/icons-material/Language";
import SportsEsportsOutlined from "@mui/icons-material/SportsEsportsOutlined";
import YouTube from "@mui/icons-material/YouTube";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import Link from "@/ui/Link";
import { earlierTemples } from "../earlierTemples";
import styles from "./hallPage.module.css";

const icons = {
  video: YouTube,
  game: SportsEsportsOutlined,
  download: DownloadOutlined,
  source: GitHub,
  website: Language,
};

export default function EarlierTemples() {
  return (
    <section
      className={styles.temples}
      aria-labelledby="earlier-virtual-temples"
    >
      <h2 id="earlier-virtual-temples">
        <UiText message={/*i18n*/ "Earlier virtual temples"} />
      </h2>
      <p>
        <UiText
          message={
            /*i18n*/ "We thank the creators of two earlier projects that brought the Golden Dawn’s Neophyte Hall into virtual reality."
          }
        />
      </p>
      {earlierTemples.map(({ title, year, creator, description, links }) => (
        <article key={title}>
          <h3 lang="en" dir="ltr">
            {title}
          </h3>
          <div className={styles.byline} dir="ltr">
            {creator} · {year}
          </div>
          <p>
            <UiText message={description} />
          </p>
          <div className={styles.resources}>
            {links.map((link) => {
              const Icon = icons[link.icon];
              return (
                <Link key={link.href} href={link.href}>
                  <Icon fontSize="small" />
                  {"name" in link ? link.name : <UiText message={link.label} />}
                </Link>
              );
            })}
          </div>
        </article>
      ))}
      <h3>
        <UiText message={/*i18n*/ "Our approach"} />
      </h3>
      <p>
        <UiRichText
          message={
            /*i18n*/ "Anyone can create or edit a hall on Magick.ly, including layouts for <0>private temples</0>. The floor plan, 3D view and VR walkthrough all use the same layout. Move the altar in the Hall Editor and it moves in every view."
          }
          components={{ 0: <Link href="/temples" /> }}
        />
      </p>
      <p>
        <UiText
          message={
            /*i18n*/ "Explore in your browser or step inside with a WebXR headset. We keep the halls lightweight, especially for standalone headsets like Quest 3, so you can visit without a PC or console."
          }
        />
      </p>
      <p>
        <UiText
          message={
            /*i18n*/ "We plan to connect movements and spoken parts to ritual texts, including your own, so you can rehearse a ceremony in the hall."
          }
        />
      </p>
      <div className={styles.resources}>
        <Link href="/gd/halls/editor#preset=neophyte">
          <EditOutlined fontSize="small" />
          <UiText message={/*i18n*/ "Open the Hall Editor"} />
        </Link>
        <Link href="/open-source">
          <GitHub fontSize="small" />
          <UiText message={/*i18n*/ "Open source"} />
        </Link>
      </div>
    </section>
  );
}

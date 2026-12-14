import DownloadOutlined from "@mui/icons-material/DownloadOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import GitHub from "@mui/icons-material/GitHub";
import Language from "@mui/icons-material/Language";
import SportsEsportsOutlined from "@mui/icons-material/SportsEsportsOutlined";
import YouTube from "@mui/icons-material/YouTube";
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
        <UiText
          message={
            /*i18n*/ "Magick.ly draws the floor plan and builds the 3D hall from the same editable description. Move the altar in the Hall Editor and you can see its new position in both views. Explore in your browser or step inside with a WebXR-compatible headset."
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

import { Container } from "@mui/material";
import { PageBreadcrumbs } from "@/seo/Breadcrumbs";
import JsonLd from "@/seo/JsonLd";
import { pageMetadata } from "@/seo/metadata";
import { pyramidsJsonLd } from "@/seo/tablets";
import PyramidsText, {
  PyramidsLede,
} from "../../../../enochian/tablets/PyramidsText";
import PyramidsView from "../../../../enochian/tablets/PyramidsView";
import styles from "../../../../enochian/tablets/pyramidsPage.module.css";
import {
  pyramidsPosters,
  pyramidsSides,
  pyramidsViews,
} from "../../../../enochian/tablets/pyramidsPageData";

export const metadata = pageMetadata("/enochian/tablets/pyramids");

/**
 * The Enochian pyramids in 3D (plan 104): the tablets as the Golden
 * Dawn's truncated pyramids, Fire first, with their text. One prerendered
 * file: the tablet a link names is read in the browser. The server builds
 * the five tablets, their pyramids' sides (plan 108) and the stills' list,
 * so the browser is sent no tablet data module and none of the pyramids'
 * rules.
 */
export default function PyramidsPage() {
  const views = pyramidsViews();
  return (
    <>
      <PageBreadcrumbs path="/enochian/tablets/pyramids" />
      <JsonLd data={pyramidsJsonLd()} />
      <Container maxWidth="xl" className={styles.page}>
        <PyramidsLede />
        <PyramidsView
          views={views}
          sides={pyramidsSides(views)}
          posters={pyramidsPosters()}
        />
        <div className={styles.text}>
          <PyramidsText />
        </div>
      </Container>
    </>
  );
}
